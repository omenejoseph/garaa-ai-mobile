import AsyncStorage from '@react-native-async-storage/async-storage';
import type { FirebaseApp } from 'firebase/app';
import { getAuth, initializeAuth, type Auth, type Persistence } from 'firebase/auth';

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
      getReactNativePersistence?: (storage: typeof AsyncStorage) => unknown;
      initializeAuth: typeof initializeAuth;
      getAuth: typeof getAuth;
    };

    if (typeof mod.getReactNativePersistence === 'function') {
      auth = mod.initializeAuth(app, {
        persistence: mod.getReactNativePersistence(AsyncStorage) as Persistence,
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
