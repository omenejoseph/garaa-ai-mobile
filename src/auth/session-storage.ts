import AsyncStorage from '@react-native-async-storage/async-storage';

const memoryStore = new Map<string, string>();
let hasWarned = false;

function warnFallback(error: unknown) {
  if (hasWarned) return;
  hasWarned = true;
  console.warn('[auth-storage] Falling back to in-memory storage.', error);
}

export async function getStoredValue(key: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(key);
  } catch (error) {
    warnFallback(error);
    return memoryStore.get(key) ?? null;
  }
}

export async function setStoredValue(key: string, value: string): Promise<void> {
  try {
    await AsyncStorage.setItem(key, value);
  } catch (error) {
    warnFallback(error);
    memoryStore.set(key, value);
  }
}

export async function removeStoredValue(key: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(key);
  } catch (error) {
    warnFallback(error);
    memoryStore.delete(key);
  }
}
