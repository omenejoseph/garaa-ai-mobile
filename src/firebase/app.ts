import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';

import { firebaseLog } from '@/src/firebase/logging';

/**
 * Minimal Firebase client config for Realtime Database (public client keys).
 * Set in `.env`: EXPO_PUBLIC_FIREBASE_*.
 *
 * Note: RTDB security rules must allow this client to read `notification_counts/{userId}`
 * (e.g. public read for dev, or Firebase Auth / custom token in production).
 */
export function getFirebaseApp(): FirebaseApp | null {
  const existing = getApps()[0];
  if (existing) return existing;

  const apiKey = process.env.EXPO_PUBLIC_FIREBASE_API_KEY?.trim();
  const databaseURL = process.env.EXPO_PUBLIC_FIREBASE_DATABASE_URL?.trim();
  if (!apiKey || !databaseURL) return null;

  const projectId = process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID?.trim();
  const authDomain =
    process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() ||
    (projectId ? `${projectId}.firebaseapp.com` : undefined);

  const app = initializeApp({
    apiKey,
    ...(projectId ? { projectId } : {}),
    ...(authDomain ? { authDomain } : {}),
    databaseURL,
  });
  firebaseLog('app', 'Firebase app initialized (Realtime DB)', {
    databaseURL,
    projectId: projectId ?? null,
    authDomain: authDomain ?? null,
  });
  return app;
}
