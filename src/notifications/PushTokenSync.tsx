import { useAuth } from '@/src/auth/auth-context';
import { resolvePathFromPushData } from '@/src/notifications/push-navigation';
import { NotificationPermissionPrePromptModal } from '@/src/notifications/NotificationPermissionPrePromptModal';
import { syncExpoPushTokenWithBackend } from '@/src/notifications/push-token-sync';
import * as Notifications from 'expo-notifications';
import { Href, router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { InteractionManager } from 'react-native';

let lastPushNavigation: { path: string; at: number } = { path: '', at: 0 };

function navigateFromPush(path: string) {
  const now = Date.now();
  if (path === lastPushNavigation.path && now - lastPushNavigation.at < 2000) return;
  lastPushNavigation = { path, at: now };
  router.push(path as Href);
}

/** Registers Expo push token after sign-in and navigates when the user opens a notification. */
export function PushTokenSync() {
  const { isAuthenticated, isHydrating } = useAuth();
  const ready = isAuthenticated && !isHydrating;
  const pendingPathRef = useRef<string | null>(null);

  const [permissionModalVisible, setPermissionModalVisible] = useState(false);
  const permissionResolveRef = useRef<((value: boolean) => void) | null>(null);

  const presentNotificationPrePrompt = useCallback((): Promise<boolean> => {
    return new Promise((resolve) => {
      permissionResolveRef.current = resolve;
      setPermissionModalVisible(true);
    });
  }, []);

  const finishPermissionPrePrompt = useCallback((allowed: boolean) => {
    setPermissionModalVisible(false);
    permissionResolveRef.current?.(allowed);
    permissionResolveRef.current = null;
  }, []);

  const tryNavigate = useCallback(
    (path: string) => {
      if (!ready) {
        pendingPathRef.current = path;
        return;
      }
      pendingPathRef.current = null;
      navigateFromPush(path);
    },
    [ready]
  );

  useEffect(() => {
    if (!ready) return;
    const pending = pendingPathRef.current;
    if (pending) {
      pendingPathRef.current = null;
      navigateFromPush(pending);
    }
  }, [ready]);

  useEffect(() => {
    if (isHydrating || !isAuthenticated) return;

    let cleanedUp = false;
    let afterInteractionsTimeoutId: ReturnType<typeof setTimeout> | undefined;
    let fallbackTimeoutId: ReturnType<typeof setTimeout> | undefined;
    let startedSync = false;

    const clearScheduledTimeouts = () => {
      if (afterInteractionsTimeoutId !== undefined) {
        clearTimeout(afterInteractionsTimeoutId);
        afterInteractionsTimeoutId = undefined;
      }
      if (fallbackTimeoutId !== undefined) {
        clearTimeout(fallbackTimeoutId);
        fallbackTimeoutId = undefined;
      }
    };

    const runSyncOnce = () => {
      if (cleanedUp || startedSync) return;
      startedSync = true;
      clearScheduledTimeouts();
      void syncExpoPushTokenWithBackend({ confirmPrePrompt: presentNotificationPrePrompt });
    };

    /**
     * Google / Apple web flows return through ASWebAuthenticationSession or Chrome Custom Tabs.
     * InteractionManager can stay "busy" for a long time after that, so a fallback ensures we
     * still request the push permission + token like email/password sign-in.
     */
    const interaction = InteractionManager.runAfterInteractions(() => {
      if (cleanedUp) return;
      afterInteractionsTimeoutId = setTimeout(runSyncOnce, 450);
    });

    fallbackTimeoutId = setTimeout(runSyncOnce, 3500);

    return () => {
      cleanedUp = true;
      interaction.cancel();
      clearScheduledTimeouts();
      permissionResolveRef.current?.(false);
      permissionResolveRef.current = null;
      setPermissionModalVisible(false);
    };
  }, [isHydrating, isAuthenticated, presentNotificationPrePrompt]);

  const coldStartHandledRef = useRef(false);

  useEffect(() => {
    const handle = (response: Notifications.NotificationResponse) => {
      const raw = response.notification.request.content.data;
      const data =
        raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
      tryNavigate(resolvePathFromPushData(data));
    };

    if (!coldStartHandledRef.current) {
      coldStartHandledRef.current = true;
      const last = Notifications.getLastNotificationResponse();
      if (last) handle(last);
    }

    const sub = Notifications.addNotificationResponseReceivedListener(handle);
    return () => sub.remove();
  }, [tryNavigate]);

  return (
    <NotificationPermissionPrePromptModal
      visible={permissionModalVisible}
      onContinue={() => finishPermissionPrePrompt(true)}
      onNotNow={() => finishPermissionPrePrompt(false)}
    />
  );
}
