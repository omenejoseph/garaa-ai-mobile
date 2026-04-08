import { Redirect } from 'expo-router';

/** @deprecated Use `/user-settings` — kept for older links and bookmarks. */
export default function NotificationsRedirectScreen() {
  return <Redirect href="/user-settings" />;
}
