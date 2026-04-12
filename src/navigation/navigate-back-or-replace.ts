import type { Href, Router } from 'expo-router';

/** Default when the stack has no history (deep link, cold start, or broken back stack). */
export const APP_HOME_HREF: Href = '/(tabs)';

type MinimalRouter = Pick<Router, 'canGoBack' | 'back' | 'replace'>;

/** Structural type so Expo Router’s `RootParamList` navigation matches without fighting generics. */
export type BackCapableNavigation = {
  canGoBack(): boolean;
  goBack(): void;
};

/**
 * Prefer popping the navigation stack when possible; otherwise `router.replace(fallback)`.
 * Pass `navigation` when you have it — React Navigation’s `canGoBack` / `goBack` is often more reliable than `router` alone.
 */
export function navigateBackOrReplace(
  router: MinimalRouter,
  options?: {
    fallback?: Href;
    navigation?: BackCapableNavigation;
  }
): void {
  const fallback = options?.fallback ?? APP_HOME_HREF;
  const navigation = options?.navigation;

  if (navigation?.canGoBack()) {
    navigation.goBack();
    return;
  }
  if (router.canGoBack()) {
    router.back();
    return;
  }
  router.replace(fallback);
}
