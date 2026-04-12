import type { FirebaseApp } from 'firebase/app';
import { getAuth, initializeAuth, type Auth, type Persistence } from 'firebase/auth';

import { getSafeAsyncStorage } from '@/src/storage/safe-async-storage';

const authByAppName = new Map<string, Auth>();

/**
 * Single Auth instance per Firebase app. On React Native, uses AsyncStorage persistence
 * so `signInWithCustomToken` credentials apply to Realtime Database reads.
 */
export function getFirebaseAuth(app: FirebaseApp): Auth {
  const key = app.name;
  const cached = authByAppName.get(key);
  if (cached) return cached;

  let auth: Auth;
  try {
    // Metro resolves `firebase/auth` to the RN build, which includes `getReactNativePersistence`.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('firebase/auth') as {
      getReactNativePersistence?: (storage: NonNullable<ReturnType<typeof getSafeAsyncStorage>>) => unknown;
      initializeAuth: typeof initializeAuth;
      getAuth: typeof getAuth;
    };

    const storage = getSafeAsyncStorage();
    if (typeof mod.getReactNativePersistence === 'function' && storage) {
      auth = mod.initializeAuth(app, {
        persistence: mod.getReactNativePersistence(storage) as Persistence,
      });
    } else {
      auth = mod.getAuth(app);
    }
  } catch {
    auth = getAuth(app);
  }

  authByAppName.set(key, auth);
  return auth;
}
