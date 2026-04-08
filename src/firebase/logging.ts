function isTruthyEnv(value?: string): boolean {
  if (!value) return false;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

/** Matches `EXPO_PUBLIC_API_LOGGING` used by `src/services/api.ts`. */
export function isFirebaseLoggingEnabled(): boolean {
  return isTruthyEnv(process.env.EXPO_PUBLIC_API_LOGGING);
}

export function firebaseLog(scope: string, message: string, payload?: unknown): void {
  if (!isFirebaseLoggingEnabled()) return;
  const prefix = `[firebase][${scope}] ${message}`;
  if (payload === undefined) {
    console.log(prefix);
    return;
  }
  try {
    console.log(prefix + '\n' + JSON.stringify(payload, null, 2));
  } catch {
    console.log(prefix, payload);
  }
}
