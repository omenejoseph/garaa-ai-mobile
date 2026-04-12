import { useCallback, useEffect, useRef, useState } from 'react';
import { useSegments } from 'expo-router';

import { useAuth } from '@/src/auth/auth-context';
import { getUserProfile, updateUserOnboarding, type UserProfile } from '@/src/services/user-settings-api';
import { useSubscription } from '@/src/subscription/subscription-context';

export type OnboardingGateState = {
  loading: boolean;
  needsOnboarding: boolean;
  profile: UserProfile | null;
  refresh: () => Promise<void>;
};

export function useOnboardingGate(): OnboardingGateState {
  const segments = useSegments();
  const { isAuthenticated, isHydrating } = useAuth();
  const { isSubscribed, backendLoaded } = useSubscription();
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const wasSubscribeGateRef = useRef(false);

  const fetchProfile = useCallback(async (mode: 'blocking' | 'background' = 'blocking') => {
    if (!isAuthenticated) {
      setProfile(null);
      setLoading(false);
      return;
    }
    if (mode === 'blocking') {
      setLoading(true);
    }
    try {
      const p = await getUserProfile();
      setProfile(p);
    } catch {
      setProfile(null);
    } finally {
      if (mode === 'blocking') {
        setLoading(false);
      }
    }
  }, [isAuthenticated]);

  const refresh = useCallback(() => fetchProfile('blocking'), [fetchProfile]);

  useEffect(() => {
    if (isHydrating) return;
    void fetchProfile('blocking');
  }, [isHydrating, fetchProfile]);

  useEffect(() => {
    const onSubscribeGate = segments[0] === 'subscribe';
    /**
     * After Garaa+ / subscribe, refresh profile without toggling the global gate loading flag.
     * Otherwise `RootNavigator` swaps the whole stack for a spinner and you briefly see `(auth)` /
     * the wrong route while the navigator remounts.
     */
    if (wasSubscribeGateRef.current && !onSubscribeGate && isAuthenticated) {
      void fetchProfile('background');
    }
    wasSubscribeGateRef.current = onSubscribeGate;
  }, [segments, isAuthenticated, fetchProfile]);

  /** Active subscribers skip onboarding; sync completed flag server-side. */
  useEffect(() => {
    if (!isAuthenticated || isHydrating || loading || !profile) return;
    if (profile.onboarding_completed === true) return;
    if (!backendLoaded || !isSubscribed) return;
    let cancelled = false;
    (async () => {
      try {
        const next = await updateUserOnboarding({ onboarding_completed: true });
        if (!cancelled) setProfile(next);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, isHydrating, loading, profile, backendLoaded, isSubscribed]);

  const subscribedSkips = backendLoaded && isSubscribed;
  const serverIncomplete = profile != null && profile.onboarding_completed !== true;
  const needsOnboarding =
    isAuthenticated &&
    !isHydrating &&
    !loading &&
    Boolean(serverIncomplete && !subscribedSkips);

  return {
    loading: isAuthenticated && !isHydrating && loading,
    needsOnboarding,
    profile,
    refresh,
  };
}
