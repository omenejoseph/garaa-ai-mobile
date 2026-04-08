import { signOut } from 'firebase/auth';
import { useLayoutEffect } from 'react';

import { ensureFirebaseCustomTokenSession } from '@/src/firebase/ensure-firebase-custom-token-session';
import { getFirebaseAuth } from '@/src/firebase/auth';
import { getFirebaseApp } from '@/src/firebase/app';
import { firebaseLog } from '@/src/firebase/logging';

async function signOutFirebaseOnly(): Promise<void> {
  const app = getFirebaseApp();
  if (!app) return;
  const auth = getFirebaseAuth(app);
  try {
    if (auth.currentUser) {
      await signOut(auth);
      firebaseLog('auth', 'Firebase session cleared');
    }
  } catch {
    /* ignore */
  }
}

/**
 * Signs into Firebase for RTDB rules. Uses `firebase_token` from the auth API response when present,
 * otherwise `GET /user/firebase-custom-token` (for older stored sessions).
 */
export function useFirebaseAuthSync(params: {
  isHydrating: boolean;
  isAuthenticated: boolean;
  userId: string | null | undefined;
  firebaseToken: string | null | undefined;
  onFirebaseTokenRefreshed?: (token: string) => void | Promise<void>;
}): void {
  const { isHydrating, isAuthenticated, userId, firebaseToken, onFirebaseTokenRefreshed } = params;

  useLayoutEffect(() => {
    if (isHydrating) return;

    let cancelled = false;

    (async () => {
      if (!isAuthenticated || !userId?.trim()) {
        await signOutFirebaseOnly();
        return;
      }

      const app = getFirebaseApp();
      if (!app) {
        firebaseLog('auth', 'Skipping Firebase sign-in (app not configured)');
        return;
      }

      if (cancelled) return;
      const ok = await ensureFirebaseCustomTokenSession({
        userId: userId.trim(),
        firebaseToken,
      });
      if (cancelled) return;
      if (!ok) {
        firebaseLog('auth', 'Firebase custom token failed — RTDB falls back to API counts');
        await signOutFirebaseOnly();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isHydrating, isAuthenticated, userId, firebaseToken, onFirebaseTokenRefreshed]);
}
