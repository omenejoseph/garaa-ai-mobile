import { useAuth } from '@/src/auth/auth-context';
import { resolvePathFromPushData } from '@/src/notifications/push-navigation';
import { syncExpoPushTokenWithBackend } from '@/src/notifications/push-token-sync';
import * as Notifications from 'expo-notifications';
import { Href, router } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';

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
    void syncExpoPushTokenWithBackend();
  }, [isHydrating, isAuthenticated]);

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

  return null;
}
