import { onAuthStateChanged } from 'firebase/auth';
import { getDatabase, onValue, ref } from 'firebase/database';
import { useEffect, useRef, useState } from 'react';

import { getFirebaseAuth } from '@/src/firebase/auth';
import { getFirebaseApp } from '@/src/firebase/app';
import { firebaseLog } from '@/src/firebase/logging';
import { retainRtdbSyncConnection } from '@/src/firebase/rtdb-sync-connection';

function normalizeNotificationCount(val: unknown): number {
  if (val == null) return 0;
  if (typeof val === 'number' && !Number.isNaN(val)) return Math.max(0, Math.floor(val));
  if (typeof val === 'object') {
    const o = val as Record<string, unknown>;
    const u = o.unread ?? o.count ?? o.unread_count;
    if (typeof u === 'number' && !Number.isNaN(u)) return Math.max(0, Math.floor(u));
    if (typeof u === 'string' && u.trim() !== '') {
      const n = Number(u);
      if (!Number.isNaN(n)) return Math.max(0, Math.floor(n));
    }
  }
  return 0;
}

export type UseNotificationCountRtdbOptions = {
  /**
   * When false, tears down listeners and releases the shared RTDB sync connection ref-count
   * (see `retainRtdbSyncConnection`) so e.g. another screen can be the sole consumer.
   * @default true
   */
  active?: boolean;
};

/**
 * Subscribes to `notification_counts/{userId}` after Firebase Auth matches that id (custom token).
 * Use `active: useIsFocused()` on the Home screen so the RTDB connection is released when the user leaves.
 */
export function useNotificationCountRtdb(
  userId: string | null | undefined,
  options?: UseNotificationCountRtdbOptions
): {
  unread: number;
  /** When true, `unread` is driven by RTDB; otherwise rely on API polling. */
  isLive: boolean;
} {
  const active = options?.active ?? true;
  const [unread, setUnread] = useState(0);
  const [isLive, setIsLive] = useState(false);

  const didLogSubscribeRef = useRef(false);
  const prevUnreadLoggedRef = useRef<number | null>(null);

  useEffect(() => {
    didLogSubscribeRef.current = false;
    prevUnreadLoggedRef.current = null;

    if (!active) {
      firebaseLog('rtdb', 'notification_counts skipped (inactive — connection not held)');
      setUnread(0);
      setIsLive(false);
      return;
    }

    if (!userId?.trim()) {
      firebaseLog('rtdb', 'notification_counts listener skipped (no user id)');
      setUnread(0);
      setIsLive(false);
      return;
    }

    const app = getFirebaseApp();
    if (!app) {
      firebaseLog('rtdb', 'notification_counts listener skipped (Firebase not configured)', {
        hint: 'Set EXPO_PUBLIC_FIREBASE_API_KEY and EXPO_PUBLIC_FIREBASE_DATABASE_URL',
      });
      setUnread(0);
      setIsLive(false);
      return;
    }

    const path = `notification_counts/${userId.trim()}`;
    const auth = getFirebaseAuth(app);
    const db = getDatabase(app);
    const releaseRtdb = retainRtdbSyncConnection(app);
    firebaseLog('rtdb', 'retained sync connection for notification_counts', { path });

    let rtdbUnsub: (() => void) | undefined;

    const authUnsub = onAuthStateChanged(auth, (fbUser) => {
      rtdbUnsub?.();
      rtdbUnsub = undefined;
      setIsLive(false);

      if (!fbUser || fbUser.uid !== userId.trim()) {
        setUnread(0);
        firebaseLog('rtdb', 'Waiting for Firebase Auth before RTDB subscribe', {
          path,
          firebaseUid: fbUser?.uid ?? null,
          expectedUid: userId.trim(),
        });
        return;
      }

      const r = ref(db, path);

      firebaseLog('rtdb', 'Subscribing to notification_counts', { path, firebaseUid: fbUser.uid });

      rtdbUnsub = onValue(
        r,
        (snap) => {
          const normalized = normalizeNotificationCount(snap.val());
          setUnread(normalized);
          setIsLive(true);

          if (!didLogSubscribeRef.current) {
            didLogSubscribeRef.current = true;
            prevUnreadLoggedRef.current = normalized;
            firebaseLog('rtdb', 'Subscription active — first snapshot received', {
              path,
              exists: snap.exists(),
              raw: snap.val(),
              unread: normalized,
            });
          } else if (prevUnreadLoggedRef.current !== normalized) {
            prevUnreadLoggedRef.current = normalized;
            firebaseLog('rtdb', 'Unread count changed', {
              path,
              exists: snap.exists(),
              raw: snap.val(),
              unread: normalized,
            });
          }
        },
        (err) => {
          setIsLive(false);
          firebaseLog('rtdb', 'Subscription error / cancelled', {
            path,
            expectedUid: userId.trim(),
            firebaseUid: auth.currentUser?.uid ?? null,
            error: err instanceof Error ? { name: err.name, message: err.message } : String(err),
            hint:
              'If message is permission_denied: ensure GET /user/firebase-custom-token works, Admin createCustomToken(uid) uses the same id as this path, and RTDB rules allow read for auth.uid == $uid.',
          });
        }
      );
    });

    return () => {
      firebaseLog('rtdb', 'Tear down notification_counts listener', { path });
      rtdbUnsub?.();
      authUnsub();
      setIsLive(false);
      setUnread(0);
      releaseRtdb();
    };
  }, [active, userId]);

  return { unread, isLive };
}
