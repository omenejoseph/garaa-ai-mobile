import { usePathname } from 'expo-router';
import { useEffect, useRef } from 'react';

import { initAmplitude, isAmplitudeConfigured, trackEvent } from '@/src/analytics/amplitude';

/**
 * Emits a `screen_view` on route changes (Expo Router pathname).
 * Funnels and paths in Amplitude can segment on `route_path`.
 */
export function AmplitudeNavigationTracker() {
  const pathname = usePathname();
  const previousPath = useRef<string | null>(null);

  useEffect(() => {
    if (!isAmplitudeConfigured()) return;
    if (pathname === previousPath.current) return;
    previousPath.current = pathname;
    void initAmplitude().then(() => {
      trackEvent('screen_view', {
        route_path: pathname ?? '',
      });
    });
  }, [pathname]);

  return null;
}
