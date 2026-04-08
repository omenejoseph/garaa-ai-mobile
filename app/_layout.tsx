import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Redirect, Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import 'react-native-reanimated';

import { AuthProvider, useAuth } from '@/src/auth/auth-context';
import { PreAuthOnboardingProvider, usePreAuthOnboarding } from '@/src/onboarding/pre-auth-onboarding-context';
import { useOnboardingGate } from '@/src/onboarding/use-onboarding-gate';
import { PushTokenSync } from '@/src/notifications/PushTokenSync';
import { SubscriptionProvider } from '@/src/subscription/subscription-context';

export const unstable_settings = {
  anchor: '(tabs)',
};

export default function RootLayout() {
  return (
    <AuthProvider>
      <PreAuthOnboardingProvider>
        <SubscriptionProvider>
          <PushTokenSync />
          <RootNavigator />
        </SubscriptionProvider>
      </PreAuthOnboardingProvider>
    </AuthProvider>
  );
}

function RootNavigator() {
  const colorScheme = 'dark';
  const segments = useSegments();
  const router = useRouter();
  const { isAuthenticated, isHydrating } = useAuth();
  const preAuth = usePreAuthOnboarding();
  const onboarding = useOnboardingGate();
  const inAuthGroup = segments[0] === '(auth)';
  const onPublicInvitationAccept = segments[0] === 'invitations' && segments[1] === 'accept';
  /** Deep link from email may open while another session is still active — allow completing reset. */
  const onPasswordResetFromEmail = segments[0] === '(auth)' && segments[1] === 'reset-password';
  const segmentTop = segments[0];
  /** Logged-in users who have not completed paywall may only use subscribe (+ auth/invite exceptions). */
  const allowedDuringPaywallGate =
    segmentTop === 'subscribe' || segmentTop === '(auth)' || segmentTop === 'invitations';

  /**
   * Never return a bare `<Redirect />` for these pre-auth routes: it unmounts the root `<Stack>`,
   * so `router.replace('/login')` then has no navigator to handle the `(auth)` group (dev warning:
   * action REPLACE … "(auth)" was not handled).
   */
  useEffect(() => {
    if (isAuthenticated || isHydrating || !preAuth.ready) return;

    const top = segments[0];
    const sec = segments[1];
    const allowAuthWithoutWelcome =
      (top === '(auth)' && sec === 'reset-password') || (top === 'invitations' && sec === 'accept');

    if (!preAuth.completed) {
      if (!allowAuthWithoutWelcome && top !== 'welcome') {
        router.replace('/welcome');
      }
      return;
    }

    if (top === 'welcome') {
      router.replace('/login');
      return;
    }

    if (top !== '(auth)' && !allowAuthWithoutWelcome) {
      router.replace('/login');
    }
  }, [isAuthenticated, isHydrating, preAuth.ready, preAuth.completed, segments, router]);

  if (isHydrating || !preAuth.ready) {
    return (
      <View style={styles.loadingWrap}>
        <ActivityIndicator size="large" color="#F5C842" />
      </View>
    );
  }

  if (isAuthenticated && inAuthGroup && !onPasswordResetFromEmail) {
    return <Redirect href="/(tabs)" />;
  }

  if (isAuthenticated && onboarding.loading) {
    return (
      <View style={styles.loadingWrap}>
        <ActivityIndicator size="large" color="#F5C842" />
      </View>
    );
  }

  if (isAuthenticated && onboarding.needsOnboarding && !allowedDuringPaywallGate) {
    return <Redirect href="/subscribe" />;
  }

  if (isAuthenticated && segmentTop === 'onboarding') {
    return <Redirect href="/subscribe" />;
  }

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <Stack
        screenOptions={{
          /** Icon-only back button; avoids showing the "(tabs)" route name beside the chevron (iOS / native stack). */
          headerBackButtonDisplayMode: 'minimal',
          headerStyle: { backgroundColor: '#121827' },
          headerTintColor: '#F5F7FF',
        }}>
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen
          name="welcome"
          options={{
            headerShown: false,
            animation: 'fade',
          }}
        />
        <Stack.Screen
          name="onboarding"
          options={{
            headerShown: false,
            animation: 'fade',
          }}
        />
        <Stack.Screen
          name="invitations"
          options={{
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="(tabs)"
          options={{
            headerShown: false,
            /** If a back label is ever shown, use a real word instead of the route group "(tabs)". */
            title: 'Home',
          }}
        />
        <Stack.Screen
          name="household"
          options={{
            title: 'Household',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="connections/index"
          options={{
            title: 'Connections',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="connections/[id]"
          options={{
            title: 'Connection',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="linkups/index"
          options={{
            title: 'Linkups',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="linkups/create"
          options={{
            title: 'New linkup',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="linkups/[id]"
          options={{
            title: 'Linkup',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="documents"
          options={{
            title: 'Documents',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="profile"
          options={{
            title: 'Profile',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="contacts"
          options={{
            title: 'Contacts',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="contact/[id]"
          options={{
            title: 'Contact',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="user-settings"
          options={{
            title: 'User settings',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="calendar-settings"
          options={{
            title: 'Calendar sync',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="subscribe"
          options={{
            title: 'Garaa+',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="support/index"
          options={{
            title: 'Help & support',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="support/[id]"
          options={{
            title: 'Support request',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="notifications"
          options={{
            title: 'User settings',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="user-summaries"
          options={{
            title: 'Daily summaries',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="summaries/[id]"
          options={{
            title: 'Summary',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="task/[id]"
          options={{
            title: 'Task',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="appointments/[id]"
          options={{
            title: 'Appointment',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="shopping-item/[id]"
          options={{
            title: 'Item',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="stores"
          options={{
            title: 'Stores',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="meal-plans"
          options={{
            title: 'Meal plans',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="meal-plan/[id]"
          options={{
            title: 'Meal plan',
            headerShown: true,
          }}
        />
        <Stack.Screen
          name="meal/[mealPlanId]/[mealId]"
          options={{
            title: 'Meal',
            headerShown: true,
          }}
        />
        <Stack.Screen name="modal" options={{ presentation: 'modal', title: 'Modal' }} />
      </Stack>
      <StatusBar style="light" />
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0B0F17',
  },
});
