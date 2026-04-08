import { Redirect } from 'expo-router';

/** Legacy route: product tour moved to `/welcome` (pre-auth); paywall is `/subscribe`. */
export default function OnboardingScreen() {
  return <Redirect href="/subscribe" />;
}
