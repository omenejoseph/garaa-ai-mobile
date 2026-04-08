import { api } from '@/src/services/api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

export type RegisterPushTokenInput = {
  token: string;
  deviceName?: string | null;
  platform?: 'ios' | 'android';
};

/**
 * POST /user/push-tokens — register Expo push token for the authenticated user.
 */
export async function registerPushToken(input: RegisterPushTokenInput): Promise<void> {
  const body: Record<string, unknown> = { token: input.token.trim() };
  if (input.deviceName != null && String(input.deviceName).trim()) {
    body.device_name = String(input.deviceName).trim();
  }
  if (input.platform != null) {
    body.platform = input.platform;
  }
  await api.post<{ message: string }>(`${API_PREFIX}/user/push-tokens`, body);
}

/**
 * DELETE /user/push-tokens — remove token (body: `{ token }`).
 */
export async function removePushToken(token: string): Promise<void> {
  await api.delete<void>(`${API_PREFIX}/user/push-tokens`, {
    body: { token: token.trim() },
  });
}
