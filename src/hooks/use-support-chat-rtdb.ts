import { onAuthStateChanged } from 'firebase/auth';
import { getDatabase, onDisconnect, onValue, ref, remove, serverTimestamp, set } from 'firebase/database';
import { useEffect, useRef, useState } from 'react';

import { getFirebaseAuth } from '@/src/firebase/auth';
import { getFirebaseApp } from '@/src/firebase/app';
import { ensureFirebaseCustomTokenSession } from '@/src/firebase/ensure-firebase-custom-token-session';
import { firebaseLog } from '@/src/firebase/logging';
import { retainRtdbSyncConnection } from '@/src/firebase/rtdb-sync-connection';

export type SupportChatRtdbParams = {
  ticketId: string;
  userId: string | null | undefined;
  /** When false, tears down listeners and sync connection (leave ticket / blur). */
  active: boolean;
  /**
   * When false, do not write presence/typing (read-only ticket). Still subscribe so online/typing
   * from support can be shown whenever the backend keeps the RTDB node alive.
   */
  canReply: boolean;
  /** Current composer text (typing indicator debounce, 3s). */
  replyText: string;
  /** Latest message id already in the thread (avoid redundant refresh on unchanged last_message). */
  latestMessageIdInThread: string | null | undefined;
  /** Fetch full ticket when `last_message` signals a new message. */
  onNewMessageSignal: () => void;
  /** Session token from auth API — avoids extra round-trip; falls back to GET /user/firebase-custom-token. */
  firebaseToken?: string | null;
  onFirebaseTokenRefreshed?: (token: string) => void | Promise<void>;
};

export type SupportChatRtdbState = {
  supportOnline: boolean;
  otherTyping: boolean;
};

function truthyRtdb(val: unknown): boolean {
  return val === true || val === 'true' || val === 1;
}

function isAgentPresence(entry: unknown): boolean {
  if (!entry || typeof entry !== 'object') return false;
  const o = entry as { online?: unknown; role?: unknown };
  if (!truthyRtdb(o.online)) return false;
  const role = o.role;
  if (typeof role !== 'string') return true;
  return role !== 'user';
}

/**
 * Realtime for `support_chats/{ticketId}`: `last_message`, `presence`, `typing`.
 * `active` controls subscription (focused on ticket); `canReply` controls client writes only.
 * Requires Firebase Auth (custom token) with uid matching `userId`.
 */
export function useSupportChatRtdb(params: SupportChatRtdbParams): SupportChatRtdbState {
  const {
    ticketId,
    userId,
    active,
    canReply,
    replyText,
    latestMessageIdInThread,
    onNewMessageSignal,
    firebaseToken,
    onFirebaseTokenRefreshed,
  } = params;
  const [supportOnline, setSupportOnline] = useState(false);
  const [otherTyping, setOtherTyping] = useState(false);
  /** Bumps typing effect when auth becomes ready (ref alone does not re-render). */
  const [rtdbSignedIn, setRtdbSignedIn] = useState(false);
  /**
   * Same flush as `onAuthStateChanged`: updated before `setRtdbSignedIn` so the typing effect
   * (next in this hook) never sees stale `rtdbSignedIn === true` while `currentUser` is null.
   */
  const rtdbWriteAllowedRef = useRef(false);

  const latestThreadIdRef = useRef<string | null>(null);
  useEffect(() => {
    latestThreadIdRef.current = latestMessageIdInThread ?? null;
  }, [latestMessageIdInThread]);

  const onSignalRef = useRef(onNewMessageSignal);
  onSignalRef.current = onNewMessageSignal;

  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!active || !ticketId.trim() || !userId?.trim()) {
      rtdbWriteAllowedRef.current = false;
      setSupportOnline(false);
      setOtherTyping(false);
      setRtdbSignedIn(false);
      return;
    }

    const app = getFirebaseApp();
    if (!app) {
      rtdbWriteAllowedRef.current = false;
      setRtdbSignedIn(false);
      firebaseLog('support_rtdb', 'skipped (Firebase not configured)');
      return;
    }

    const uid = userId.trim();
    const base = `support_chats/${ticketId.trim()}`;
    const auth = getFirebaseAuth(app);
    const db = getDatabase(app);
    const releaseRtdb = retainRtdbSyncConnection(app);
    firebaseLog('support_rtdb', 'retained sync connection', { ticketId: ticketId.trim() });

    void ensureFirebaseCustomTokenSession({
      userId: uid,
      firebaseToken,
      onFirebaseTokenRefreshed,
    }).then((ok) => {
      if (!ok) {
        firebaseLog('support_rtdb', 'Firebase custom token session missing — RTDB chat features disabled', {
          ticketId: ticketId.trim(),
          hint: 'Ensure login returns firebase_token or GET /user/firebase-custom-token succeeds',
        });
      }
    });

    let lastMsgUnsub: (() => void) | undefined;
    let presenceUnsub: (() => void) | undefined;
    let typingListenUnsub: (() => void) | undefined;

    const authUnsub = onAuthStateChanged(auth, (fbUser) => {
      lastMsgUnsub?.();
      presenceUnsub?.();
      typingListenUnsub?.();
      lastMsgUnsub = undefined;
      presenceUnsub = undefined;
      typingListenUnsub = undefined;
      setSupportOnline(false);
      setOtherTyping(false);

      const authed = Boolean(fbUser && fbUser.uid === uid);
      rtdbWriteAllowedRef.current = authed;
      setRtdbSignedIn(authed);
      if (!authed) {
        firebaseLog('support_rtdb', 'waiting for Firebase auth', {
          ticketId,
          expectedUid: uid,
          firebaseUid: fbUser?.uid ?? null,
        });
        return;
      }

      const lastRef = ref(db, `${base}/last_message`);
      lastMsgUnsub = onValue(lastRef, (snap) => {
        const v = snap.val() as { id?: string } | null;
        const mid = typeof v?.id === 'string' ? v.id : null;
        if (!mid) return;
        const threadLatest = latestThreadIdRef.current;
        if (threadLatest && mid === threadLatest) return;
        firebaseLog('support_rtdb', 'last_message signal', { id: mid });
        onSignalRef.current();
      });

      const presenceRoot = ref(db, `${base}/presence`);
      presenceUnsub = onValue(presenceRoot, (snap) => {
        const val = snap.val() as Record<string, { online?: boolean; role?: string }> | null;
        let online = false;
        if (val) {
          for (const [key, p] of Object.entries(val)) {
            if (key === uid) continue;
            if (isAgentPresence(p)) {
              online = true;
              break;
            }
          }
        }
        setSupportOnline(online);
      });

      const typingRoot = ref(db, `${base}/typing`);
      typingListenUnsub = onValue(typingRoot, (snap) => {
        const val = snap.val() as Record<string, boolean> | null;
        let typing = false;
        if (val) {
          for (const [key, t] of Object.entries(val)) {
            if (key === uid) continue;
            if (truthyRtdb(t)) {
              typing = true;
              break;
            }
          }
        }
        setOtherTyping(typing);
      });
    });

    return () => {
      authUnsub();
      lastMsgUnsub?.();
      presenceUnsub?.();
      typingListenUnsub?.();
      setSupportOnline(false);
      setOtherTyping(false);
      rtdbWriteAllowedRef.current = false;
      setRtdbSignedIn(false);
      releaseRtdb();

      void (async () => {
        try {
          if (getFirebaseAuth(app).currentUser?.uid !== uid) return;
          const presenceRef = ref(db, `${base}/presence/${uid}`);
          const typingRef = ref(db, `${base}/typing/${uid}`);
          await remove(presenceRef);
          await remove(typingRef);
        } catch {
          /* ignore */
        }
      })();
    };
  }, [active, firebaseToken, onFirebaseTokenRefreshed, ticketId, userId]);

  /** Write user presence only when the ticket allows replies; listeners stay in the main effect above. */
  useEffect(() => {
    if (!active || !canReply || !ticketId.trim() || !userId?.trim() || !rtdbSignedIn) return;

    const app = getFirebaseApp();
    if (!app) return;

    const uid = userId.trim();
    const auth = getFirebaseAuth(app);
    if (auth.currentUser?.uid !== uid) return;

    const base = `support_chats/${ticketId.trim()}`;
    const db = getDatabase(app);
    let cancelled = false;

    void (async () => {
      try {
        const presenceRef = ref(db, `${base}/presence/${uid}`);
        await onDisconnect(presenceRef).remove();
        if (cancelled) return;
        await set(presenceRef, {
          online: true,
          role: 'user',
          last_seen: serverTimestamp(),
        });
        firebaseLog('support_rtdb', 'presence set', { path: `${base}/presence/${uid}` });
      } catch (e) {
        firebaseLog('support_rtdb', 'presence setup failed', {
          error: e instanceof Error ? e.message : String(e),
        });
      }
    })();

    return () => {
      cancelled = true;
      void (async () => {
        try {
          if (getFirebaseAuth(app).currentUser?.uid !== uid) return;
          await remove(ref(db, `${base}/presence/${uid}`));
        } catch {
          /* ignore */
        }
      })();
    };
  }, [active, canReply, rtdbSignedIn, ticketId, userId]);

  useEffect(() => {
    if (!active || !canReply || !ticketId.trim() || !userId?.trim()) return;

    const app = getFirebaseApp();
    if (!app) return;

    const uid = userId.trim();
    const db = getDatabase(app);
    const typingRef = ref(db, `support_chats/${ticketId.trim()}/typing/${uid}`);
    const auth = getFirebaseAuth(app);
    const uidLive = auth.currentUser?.uid === uid;

    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }

    if (!rtdbWriteAllowedRef.current || !uidLive) {
      /** Do not `remove` while unauthenticated — RTDB still counts it as a write and logs permission_denied. */
      return;
    }

    if (!replyText.trim()) {
      void remove(typingRef).catch(() => {});
      return;
    }

    void (async () => {
      try {
        if (getFirebaseAuth(app).currentUser?.uid !== uid) return;
        await onDisconnect(typingRef).remove();
        await set(typingRef, true);
      } catch {
        /* ignore */
      }
    })();
    typingTimerRef.current = setTimeout(() => {
      typingTimerRef.current = null;
      if (getFirebaseAuth(app).currentUser?.uid === uid) {
        void remove(typingRef).catch(() => {});
      }
    }, 3000);

    return () => {
      if (typingTimerRef.current) {
        clearTimeout(typingTimerRef.current);
        typingTimerRef.current = null;
      }
    };
  }, [active, canReply, replyText, rtdbSignedIn, ticketId, userId]);

  return { supportOnline, otherTyping };
}
