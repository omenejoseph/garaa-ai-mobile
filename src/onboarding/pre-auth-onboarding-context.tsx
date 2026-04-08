import { createContext, type PropsWithChildren, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { getStoredValue, setStoredValue } from '@/src/auth/session-storage';
import { PRE_AUTH_ONBOARDING_COMPLETE_KEY } from '@/src/storage/app-storage-keys';

type PreAuthOnboardingContextValue = {
  ready: boolean;
  completed: boolean;
  markCompleted: () => Promise<void>;
  refreshFromStorage: () => Promise<void>;
};

const PreAuthOnboardingContext = createContext<PreAuthOnboardingContextValue | null>(null);

function readCompleted(value: string | null): boolean {
  return value === '1';
}

export function PreAuthOnboardingProvider({ children }: PropsWithChildren) {
  const [ready, setReady] = useState(false);
  const [completed, setCompleted] = useState(false);

  const refreshFromStorage = useCallback(async () => {
    const v = await getStoredValue(PRE_AUTH_ONBOARDING_COMPLETE_KEY);
    setCompleted(readCompleted(v));
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const v = await getStoredValue(PRE_AUTH_ONBOARDING_COMPLETE_KEY);
        if (!cancelled) setCompleted(readCompleted(v));
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const markCompleted = useCallback(async () => {
    await setStoredValue(PRE_AUTH_ONBOARDING_COMPLETE_KEY, '1');
    setCompleted(true);
  }, []);

  const value = useMemo(
    () => ({
      ready,
      completed,
      markCompleted,
      refreshFromStorage,
    }),
    [ready, completed, markCompleted, refreshFromStorage]
  );

  return <PreAuthOnboardingContext.Provider value={value}>{children}</PreAuthOnboardingContext.Provider>;
}

export function usePreAuthOnboarding() {
  const ctx = useContext(PreAuthOnboardingContext);
  if (!ctx) {
    throw new Error('usePreAuthOnboarding must be used within PreAuthOnboardingProvider.');
  }
  return ctx;
}
