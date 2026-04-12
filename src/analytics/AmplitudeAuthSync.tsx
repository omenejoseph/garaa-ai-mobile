import { useEffect } from 'react';

import { initAmplitude, isAmplitudeConfigured, setAmplitudeUser } from '@/src/analytics/amplitude';
import { useAuth } from '@/src/auth/auth-context';

/** Binds Amplitude user id / traits after login; clears on logout. */
export function AmplitudeAuthSync() {
  const { user, isHydrating } = useAuth();

  useEffect(() => {
    if (!isAmplitudeConfigured() || isHydrating) return;
    void initAmplitude().then(() => {
      if (user?.id) {
        setAmplitudeUser(user.id, { email: user.email });
      } else {
        setAmplitudeUser(null);
      }
    });
  }, [isHydrating, user?.id, user?.email]);

  return null;
}
