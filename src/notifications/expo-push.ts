import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Alert, Platform } from 'react-native';

import {
  NOTIFICATION_PERMISSION_MESSAGE,
  NOTIFICATION_PERMISSION_TITLE,
} from '@/src/notifications/notification-permission-copy';

let handlerConfigured = false;

export { NOTIFICATION_PERMISSION_TITLE, NOTIFICATION_PERMISSION_MESSAGE };

export function ensurePushNotificationHandler(): void {
  if (handlerConfigured) return;
  handlerConfigured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

export async function ensureAndroidPushChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: 'Household updates',
    description:
      'Appointment reminders and updates, task status changes, and morning and evening daily summaries for your household.',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

function confirmNotificationPermissionAlert(): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(NOTIFICATION_PERMISSION_TITLE, NOTIFICATION_PERMISSION_MESSAGE, [
      { text: 'Not now', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Continue', onPress: () => resolve(true) },
    ]);
  });
}

export type GetExpoPushTokenOptions = {
  /**
   * Shown before `requestPermissionsAsync` when prompting is needed.
   * Prefer the themed modal from `PushTokenSync`; Alert fallback is used if omitted.
   */
  confirmPrePrompt?: () => Promise<boolean>;
};

/**
 * Requests permission (when needed) and returns an `ExponentPushToken[…]` string, or null on web / simulator / denied.
 */
export async function getExpoPushTokenOrNull(options?: GetExpoPushTokenOptions): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  if (!Device.isDevice) return null;

  const existing = await Notifications.getPermissionsAsync();

  if (!existing.granted) {
    if (!existing.canAskAgain) {
      return null;
    }
    const confirm = options?.confirmPrePrompt ?? confirmNotificationPermissionAlert;
    const ok = await confirm();
    if (!ok) return null;
    const requested = await Notifications.requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowBadge: true,
        allowSound: true,
      },
    });
    if (!requested.granted) {
      return null;
    }
  }

  const projectId =
    (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ??
    Constants.easConfig?.projectId;
  if (!projectId) {
    console.warn('[push] Missing expo.extra.eas.projectId; cannot obtain Expo push token.');
    return null;
  }

  const result = await Notifications.getExpoPushTokenAsync({ projectId });
  return result.data;
}
