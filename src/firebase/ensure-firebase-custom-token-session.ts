import { signInWithCustomToken, signOut } from 'firebase/auth';

import { getFirebaseAuth } from '@/src/firebase/auth';
import { getFirebaseApp } from '@/src/firebase/app';
import { firebaseLog } from '@/src/firebase/logging';
import { getFirebaseCustomToken, refreshFirebaseCustomToken } from '@/src/services/firebase-token-api';

const inflightByUserId = new Map<string, Promise<boolean>>();

/**
 * Ensures Firebase Auth matches the API user (custom token) for RTDB rules.
 * Safe to call from multiple hooks; concurrent calls for the same user share one sign-in.
 * If `signInWithCustomToken` fails (stale session token), calls POST /auth/firebase-token and retries once.
 */
export function ensureFirebaseCustomTokenSession(options: {
  userId: string;
  firebaseToken?: string | null;
  /** Persist a newly issued token from `refreshFirebaseCustomToken` into app session storage. */
  onFirebaseTokenRefreshed?: (token: string) => void | Promise<void>;
}): Promise<boolean> {
  const uid = options.userId.trim();
  if (!uid) return Promise.resolve(false);

  const app = getFirebaseApp();
  if (!app) {
    firebaseLog('auth', 'ensure session skipped (Firebase not configured)');
    return Promise.resolve(false);
  }

  const auth = getFirebaseAuth(app);
  if (auth.currentUser?.uid === uid) return Promise.resolve(true);

  const existing = inflightByUserId.get(uid);
  if (existing) return existing;

  const p = (async (): Promise<boolean> => {
    const signOutQuiet = async () => {
      try {
        if (auth.currentUser) await signOut(auth);
      } catch {
        /* ignore */
      }
    };

    try {
      let token = options.firebaseToken?.trim() ?? '';
      let tokenSource: 'session' | 'api' | 'refresh' = 'session';

      if (!token) {
        tokenSource = 'api';
        token = await getFirebaseCustomToken();
      }

      const completeSignIn = async (t: string, source: typeof tokenSource) => {
        const cred = await signInWithCustomToken(auth, t);
        if (cred.user.uid !== uid) {
          firebaseLog('auth', 'Firebase uid mismatch after signIn', {
            expectedUid: uid,
            firebaseUid: cred.user.uid,
          });
          await signOutQuiet();
          return false;
        }
        firebaseLog('auth', 'Firebase signed in (custom token)', { tokenSource: source, uid });
        return true;
      };

      try {
        if (await completeSignIn(token, tokenSource)) return true;
        return false;
      } catch (firstError) {
        firebaseLog('auth', 'Firebase signInWithCustomToken failed, trying refresh', {
          tokenSource,
          error: firstError instanceof Error ? firstError.message : String(firstError),
        });
        try {
          token = await refreshFirebaseCustomToken();
          tokenSource = 'refresh';
          await options.onFirebaseTokenRefreshed?.(token);
          if (await completeSignIn(token, tokenSource)) return true;
          return false;
        } catch (refreshError) {
          firebaseLog('auth', 'ensure session failed after refresh', {
            error: refreshError instanceof Error ? refreshError.message : String(refreshError),
          });
          await signOutQuiet();
          return false;
        }
      }
    } catch (e) {
      firebaseLog('auth', 'ensure session failed', {
        error: e instanceof Error ? { name: e.name, message: e.message } : String(e),
      });
      await signOutQuiet();
      return false;
    }
  })();

  inflightByUserId.set(uid, p);
  void p.finally(() => {
    if (inflightByUserId.get(uid) === p) inflightByUserId.delete(uid);
  });

  return p;
}
