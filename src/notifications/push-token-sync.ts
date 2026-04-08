import { getStoredValue, removeStoredValue, setStoredValue } from '@/src/auth/session-storage';
import { REGISTERED_EXPO_PUSH_TOKEN_KEY } from '@/src/storage/app-storage-keys';
import { ensureAndroidPushChannel, ensurePushNotificationHandler, getExpoPushTokenOrNull } from '@/src/notifications/expo-push';
import { registerPushToken, removePushToken } from '@/src/services/push-tokens-api';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

export async function syncExpoPushTokenWithBackend(): Promise<void> {
  if (Platform.OS === 'web') return;

  ensurePushNotificationHandler();
  await ensureAndroidPushChannel();

  const token = await getExpoPushTokenOrNull();
  if (!token) return;

  const previouslyRegistered = await getStoredValue(REGISTERED_EXPO_PUSH_TOKEN_KEY);
  if (previouslyRegistered === token) return;

  try {
    const deviceName = [Device.manufacturer, Device.modelName].filter(Boolean).join(' ').trim() || Device.deviceName || null;
    await registerPushToken({
      token,
      deviceName,
      platform: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : undefined,
    });
    await setStoredValue(REGISTERED_EXPO_PUSH_TOKEN_KEY, token);
  } catch (e) {
    console.warn('[push] Failed to register push token with API.', e);
  }
}

/**
 * Call while still authenticated (before clearing the session token) so DELETE succeeds.
 */
export async function unregisterStoredPushTokenFromBackend(): Promise<void> {
  const token = await getStoredValue(REGISTERED_EXPO_PUSH_TOKEN_KEY);
  if (!token) return;
  try {
    await removePushToken(token);
  } catch {
    // Best-effort; still clear local token so next login re-registers.
  } finally {
    await removeStoredValue(REGISTERED_EXPO_PUSH_TOKEN_KEY);
  }
}
