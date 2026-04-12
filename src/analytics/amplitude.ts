import { Platform } from 'react-native';

import { getSafeAsyncStorage } from '@/src/storage/safe-async-storage';

const apiKey = process.env.EXPO_PUBLIC_AMPLITUDE_API_KEY?.trim() ?? '';

type AmplitudeNs = typeof import('@amplitude/analytics-react-native');
/** `undefined` = not loaded yet, `null` = load failed (e.g. Expo Go / missing native rebuild) */
let ampModule: AmplitudeNs | null | undefined;

async function getAmplitude(): Promise<AmplitudeNs | null> {
  if (Platform.OS === 'web') return null;
  if (ampModule === null) return null;
  if (ampModule) return ampModule;
  /**
   * Amplitude's SDK imports AsyncStorage at load time. Require a working app storage
   * first so Metro resolves one AsyncStorage version (see package.json overrides) and
   * we never load Amplitude when native storage is missing.
   */
  if (!getSafeAsyncStorage()) return null;
  try {
    ampModule = await import('@amplitude/analytics-react-native');
    return ampModule;
  } catch {
    ampModule = null;
    return null;
  }
}

let initPromise: Promise<void> | null = null;

export function isAmplitudeConfigured(): boolean {
  return apiKey.length > 0;
}

/**
 * Initializes the SDK once. Safe when the key is missing. Fails softly when native modules
 * are unavailable (rebuild dev client after adding Amplitude, or use a build with the native module).
 */
export function initAmplitude(): Promise<void> {
  if (!apiKey || Platform.OS === 'web') {
    return Promise.resolve();
  }
  if (!getSafeAsyncStorage()) {
    return Promise.resolve();
  }
  if (!initPromise) {
    initPromise = (async () => {
      const mod = await getAmplitude();
      if (!mod) return;
      try {
        await mod.init(apiKey, undefined, {
          trackingSessionEvents: true,
        }).promise;
      } catch {
        /* native bridge not ready or incompatible binary */
      }
    })();
  }
  return initPromise;
}

type PropValue = string | number | boolean | null | undefined;

function compactProps(
  eventProperties?: Record<string, PropValue>
): Record<string, string | number | boolean> | undefined {
  if (!eventProperties) return undefined;
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(eventProperties)) {
    if (v === undefined || v === null) continue;
    out[k] = v as string | number | boolean;
  }
  return Object.keys(out).length ? out : undefined;
}

export function trackEvent(eventName: string, eventProperties?: Record<string, PropValue>): void {
  if (!apiKey || Platform.OS === 'web' || !getSafeAsyncStorage()) return;
  void initAmplitude().then(async () => {
    const mod = await getAmplitude();
    if (!mod) return;
    try {
      const props = compactProps(eventProperties);
      if (props) {
        mod.track(eventName, props);
      } else {
        mod.track(eventName);
      }
    } catch {
      /* avoid breaking UX if the SDK fails */
    }
  });
}

export function setAmplitudeUser(userId: string | null, traits?: { email?: string | null }): void {
  if (!apiKey || Platform.OS === 'web' || !getSafeAsyncStorage()) return;
  void initAmplitude().then(async () => {
    const mod = await getAmplitude();
    if (!mod) return;
    try {
      if (!userId) {
        mod.reset();
        return;
      }
      mod.setUserId(userId);
      const email = traits?.email?.trim();
      if (email) {
        const id = new mod.Identify();
        id.set('email', email);
        mod.identify(id);
      }
    } catch {
      /* ignore */
    }
  });
}
