import { Redirect } from 'expo-router';

/** Legacy route: product tour is `/welcome` (pre-auth); first-login pitch is `/subscribe` (non-blocking). */
export default function OnboardingScreen() {
  return <Redirect href="/(tabs)" />;
}
