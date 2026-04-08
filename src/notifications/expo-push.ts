import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Alert, Platform } from 'react-native';

let handlerConfigured = false;

/** Shown in the pre-prompt before the system notification permission sheet (iOS / Android). */
export const NOTIFICATION_PERMISSION_TITLE = 'Stay on top of your household';

/** Matches App Review expectations: spell out what we notify about. */
export const NOTIFICATION_PERMISSION_MESSAGE =
  'Garaa can notify you about:\n\n' +
  '• Appointments — reminders before events and important updates\n' +
  '• Tasks — when task status changes (for example started or completed)\n' +
  '• Daily summaries — morning and evening briefings for your home\n\n' +
  'We also use the app icon badge for unread counts when you allow it. You can change this anytime in Settings.';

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

function confirmNotificationPermissionPrePrompt(): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (v: boolean) => {
      resolve(v);
    };
    Alert.alert(NOTIFICATION_PERMISSION_TITLE, NOTIFICATION_PERMISSION_MESSAGE, [
      { text: 'Not now', style: 'cancel', onPress: () => finish(false) },
      { text: 'Continue', onPress: () => finish(true) },
    ]);
  });
}

/**
 * Requests permission (when needed) and returns an `ExponentPushToken[…]` string, or null on web / simulator / denied.
 */
export async function getExpoPushTokenOrNull(): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  if (!Device.isDevice) return null;

  const existing = await Notifications.getPermissionsAsync();

  if (!existing.granted) {
    if (!existing.canAskAgain) {
      return null;
    }
    const ok = await confirmNotificationPermissionPrePrompt();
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
