/**
 * AsyncStorage must not be imported at module scope: if the native module is missing
 * (e.g. dev client not rebuilt after adding deps), the package throws during evaluation
 * and triggers LogBox on every refresh. Load lazily and degrade gracefully.
 */
export type SafeAsyncStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
  getAllKeys?: () => Promise<readonly string[]>;
};

let cached: SafeAsyncStorage | null | undefined;

export function getSafeAsyncStorage(): SafeAsyncStorage | null {
  if (cached !== undefined) return cached;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@react-native-async-storage/async-storage') as { default: SafeAsyncStorage };
    cached = mod.default;
    return cached;
  } catch {
    cached = null;
    return null;
  }
}
