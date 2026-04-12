import { getSafeAsyncStorage } from '@/src/storage/safe-async-storage';

/**
 * Removes persisted Garaa app data from AsyncStorage so cold start behaves like a fresh install.
 * Only runs in development builds (`__DEV__`).
 */
export async function clearGaraaLocalStorageForDev(): Promise<void> {
  if (!__DEV__) return;

  const as = getSafeAsyncStorage();
  if (!as?.getAllKeys) return;

  const keys = await as.getAllKeys();
  const toRemove = keys.filter((k) => k.startsWith('garaaai') || k.startsWith('assistant.'));
  await Promise.all(toRemove.map((k) => as.removeItem(k)));
}
