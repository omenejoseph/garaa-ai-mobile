import { getStoredValue, removeStoredValue, setStoredValue } from '@/src/auth/session-storage';
import { REGISTERED_EXPO_PUSH_TOKEN_KEY } from '@/src/storage/app-storage-keys';
import {
  ensureAndroidPushChannel,
  ensurePushNotificationHandler,
  getExpoPushTokenOrNull,
  type GetExpoPushTokenOptions,
} from '@/src/notifications/expo-push';
import { registerPushToken, removePushToken } from '@/src/services/push-tokens-api';
import { ApiError } from '@/src/services/api-errors-core';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

let pushSyncInFlight = false;

function logPushApiFailure(context: string, error: unknown): void {
  if (error instanceof ApiError) {
    console.warn(`[push] ${context}`, {
      status: error.status,
      method: error.method,
      url: error.url,
      payload: error.payload,
    });
    return;
  }
  console.warn(`[push] ${context}`, error);
}

export async function syncExpoPushTokenWithBackend(
  options?: Pick<GetExpoPushTokenOptions, 'confirmPrePrompt'>
): Promise<void> {
  if (Platform.OS === 'web') return;
  if (pushSyncInFlight) return;
  pushSyncInFlight = true;
  try {
    ensurePushNotificationHandler();
    await ensureAndroidPushChannel();

    const token = await getExpoPushTokenOrNull(options);
    if (!token) {
      return;
    }

    const previouslyRegistered = await getStoredValue(REGISTERED_EXPO_PUSH_TOKEN_KEY);
    if (previouslyRegistered === token) {
      return;
    }

    try {
      const deviceName =
        [Device.manufacturer, Device.modelName].filter(Boolean).join(' ').trim() || Device.deviceName || null;
      await registerPushToken({
        token,
        deviceName,
        platform: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : undefined,
      });
      await setStoredValue(REGISTERED_EXPO_PUSH_TOKEN_KEY, token);
      console.info('[push] POST /user/push-tokens completed successfully.');
    } catch (e) {
      logPushApiFailure('Failed to register push token with API.', e);
    }
  } catch (e) {
    logPushApiFailure('Push token sync failed before calling registration API.', e);
  } finally {
    pushSyncInFlight = false;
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
