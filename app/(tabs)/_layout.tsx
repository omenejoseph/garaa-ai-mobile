import { FloatingAssistantFab } from '@/components/floating-assistant-fab';
import { HapticTab } from '@/components/haptic-tab';
import { Tabs, useSegments } from 'expo-router';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmailVerificationBanner } from '@/src/components/email-verification-banner';
import { useAppTheme } from '@/src/design-system/theme';

/** Default tab bar content height; safe-area inset is added for home-indicator devices. */
const TAB_BAR_BASE_HEIGHT = 49;
const FAB_CLEARANCE = 12;

export default function TabLayout() {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const segments = useSegments();
  const onAssistantScreen = (segments as string[]).includes('assistant');

  const fabBottomOffset = TAB_BAR_BASE_HEIGHT + insets.bottom + FAB_CLEARANCE;

  return (
    <View style={styles.root}>
      <EmailVerificationBanner />
      <View style={styles.tabsContainer}>
        <Tabs
        screenOptions={{
          tabBarActiveTintColor: theme.brand,
          tabBarInactiveTintColor: theme.textSecondary,
          tabBarStyle: {
            backgroundColor: theme.surface,
            borderTopColor: theme.border,
          },
          headerShown: false,
          tabBarButton: HapticTab,
        }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color }: { color: string }) => (
            <MaterialIcons size={24} name="home-filled" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="tasks"
        options={{
          title: 'Tasks',
          tabBarIcon: ({ color }: { color: string }) => (
            <MaterialIcons size={24} name="check-circle" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="planner"
        options={{
          title: 'Calendar',
          tabBarIcon: ({ color }: { color: string }) => (
            <MaterialIcons size={24} name="event" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="shopping"
        options={{
          title: 'Shopping',
          tabBarIcon: ({ color }: { color: string }) => (
            <MaterialIcons size={24} name="shopping-cart" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="assistant"
        options={{
          title: 'Assistant',
          href: null,
        }}
      />
      <Tabs.Screen
        name="menu"
        options={{
          title: 'Menu',
          tabBarIcon: ({ color }: { color: string }) => (
            <MaterialIcons size={24} name="menu" color={color} />
          ),
        }}
      />
    </Tabs>
      </View>
      {!onAssistantScreen ? <FloatingAssistantFab bottomOffset={fabBottomOffset} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  tabsContainer: { flex: 1 },
});
