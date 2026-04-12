import { getSafeAsyncStorage } from '@/src/storage/safe-async-storage';

const memoryStore = new Map<string, string>();
let hasWarned = false;

function warnFallback(error: unknown) {
  if (hasWarned) return;
  hasWarned = true;
  console.warn('[auth-storage] Falling back to in-memory storage.', error);
}

export async function getStoredValue(key: string): Promise<string | null> {
  const as = getSafeAsyncStorage();
  if (!as) {
    return memoryStore.get(key) ?? null;
  }
  try {
    return await as.getItem(key);
  } catch (error) {
    warnFallback(error);
    return memoryStore.get(key) ?? null;
  }
}

export async function setStoredValue(key: string, value: string): Promise<void> {
  const as = getSafeAsyncStorage();
  if (!as) {
    memoryStore.set(key, value);
    return;
  }
  try {
    await as.setItem(key, value);
  } catch (error) {
    warnFallback(error);
    memoryStore.set(key, value);
  }
}

export async function removeStoredValue(key: string): Promise<void> {
  const as = getSafeAsyncStorage();
  if (!as) {
    memoryStore.delete(key);
    return;
  }
  try {
    await as.removeItem(key);
  } catch (error) {
    warnFallback(error);
    memoryStore.delete(key);
  }
}
