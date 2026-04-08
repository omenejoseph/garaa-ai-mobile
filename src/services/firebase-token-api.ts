import { api, getUserFriendlyApiMessage } from '@/src/services/api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

type ApiEnvelope<T> = { data: T };

function extractTokenFromData(d: Record<string, unknown>): string | null {
  const candidates = [
    d.firebase_token,
    d.firebaseToken,
    d.custom_token,
    d.customToken,
    d.token,
  ];
  for (const c of candidates) {
    if (typeof c === 'string') {
      const t = c.trim();
      if (t) return t;
    }
  }
  return null;
}

/**
 * POST /auth/firebase-token — fresh custom token when the session-stored token is invalid/expired.
 */
export async function refreshFirebaseCustomToken(): Promise<string> {
  try {
    const res = await api.post<ApiEnvelope<Record<string, unknown>>>(`${API_PREFIX}/auth/firebase-token`, {});
    const d = res.data as Record<string, unknown> | undefined;
    if (!d || typeof d !== 'object') {
      throw new Error('Invalid firebase token response.');
    }
    const token = extractTokenFromData(d);
    if (!token) {
      throw new Error('Invalid firebase token response.');
    }
    return token;
  } catch (e) {
    throw new Error(getUserFriendlyApiMessage(e));
  }
}

/**
 * JWT for Firebase Auth `signInWithCustomToken`.
 * Backend must use Admin SDK: `createCustomToken($laravelUserId)` so `auth.uid` matches
 * `notification_counts/{userId}` and RTDB rules can use `auth.uid == $userId`.
 */
export async function getFirebaseCustomToken(): Promise<string> {
  try {
    const res = await api.get<ApiEnvelope<Record<string, unknown>>>(`${API_PREFIX}/user/firebase-custom-token`);
    const d = res.data as Record<string, unknown>;
    const token = extractTokenFromData(d);
    if (!token) {
      throw new Error('Invalid firebase token response.');
    }
    return token;
  } catch (e) {
    throw new Error(getUserFriendlyApiMessage(e));
  }
}
