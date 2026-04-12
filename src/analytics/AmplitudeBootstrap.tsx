import { useEffect } from 'react';

import { initAmplitude, isAmplitudeConfigured } from '@/src/analytics/amplitude';
import { getSafeAsyncStorage } from '@/src/storage/safe-async-storage';

/** One-time SDK init; safe when no API key is set. */
export function AmplitudeBootstrap() {
  useEffect(() => {
    if (!isAmplitudeConfigured() || !getSafeAsyncStorage()) return;
    void initAmplitude();
  }, []);
  return null;
}
