import { FloatingAssistantFab } from "@/components/floating-assistant-fab";
import { HapticTab } from "@/components/haptic-tab";
import { QuickCreateTabButton } from "@/components/quick-create-tab-button";
import type { BottomTabBarButtonProps } from "@react-navigation/bottom-tabs";
import { QuickCreateProvider } from "@/contexts/quick-create-context";
import { Tabs, useSegments } from "expo-router";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmailVerificationBanner } from "@/src/components/email-verification-banner";
import { useAppTheme } from "@/src/design-system/theme";

/** Default tab bar content height; safe-area inset is added for home-indicator devices. */
const TAB_BAR_BASE_HEIGHT = 49;
const FAB_CLEARANCE = 12;

export default function TabLayout() {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const segments = useSegments();
  const onAssistantScreen = (segments as string[]).includes("assistant");

  const fabBottomOffset = TAB_BAR_BASE_HEIGHT + insets.bottom + FAB_CLEARANCE;

  return (
    <QuickCreateProvider>
      <View style={styles.root}>
        <EmailVerificationBanner />
        <View style={styles.tabsContainer}>
          <Tabs
            screenOptions={{
              tabBarActiveTintColor: theme.brand,
              tabBarInactiveTintColor: theme.textSecondary,
              tabBarShowLabel: false,
              tabBarStyle: {
                backgroundColor: theme.surface,
                borderTopColor: theme.border,
              },
              headerShown: false,
              tabBarButton: HapticTab,
            }}
          >
          <Tabs.Screen
            name="index"
            options={{
              title: "Home",
              tabBarIcon: ({ color }: { color: string }) => (
                <MaterialIcons size={24} name="home-filled" color={color} />
              ),
            }}
          />
          <Tabs.Screen
            name="tasks"
            options={{
              title: "Tasks",
              href: null,
              tabBarIcon: ({ color }: { color: string }) => (
                <MaterialIcons size={24} name="check-circle" color={color} />
              ),
            }}
          />
          <Tabs.Screen
            name="planner"
            options={{
              title: "Calendar",
              tabBarIcon: ({ color }: { color: string }) => (
                <MaterialIcons size={24} name="event" color={color} />
              ),
            }}
          />
          <Tabs.Screen
            name="quick-create"
            options={{
              title: "",
              tabBarIcon: () => (
                <View
                  style={{
                    marginTop: -4,
                    backgroundColor: theme.brand,
                    borderRadius: 999,
                    width: 48,
                    height: 48,
                    alignItems: "center",
                    justifyContent: "center",
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 2 },
                    shadowOpacity: 0.35,
                    shadowRadius: 4,
                    elevation: 6,
                  }}>
                  <MaterialIcons size={30} name="add" color="#111827" />
                </View>
              ),
              tabBarButton: (props: BottomTabBarButtonProps) => <QuickCreateTabButton {...props} />,
            }}
          />
          <Tabs.Screen
            name="shopping"
            options={{
              title: "Shopping",
              tabBarIcon: ({ color }: { color: string }) => (
                <MaterialIcons size={24} name="shopping-cart" color={color} />
              ),
            }}
          />
          <Tabs.Screen
            name="assistant"
            options={{
              title: "Assistant",
              href: null,
            }}
          />
          <Tabs.Screen
            name="menu"
            options={{
              title: "Menu",
              tabBarIcon: ({ color }: { color: string }) => (
                <MaterialIcons size={24} name="menu" color={color} />
              ),
            }}
          />
          </Tabs>
        </View>
        {!onAssistantScreen ? (
          <FloatingAssistantFab bottomOffset={fabBottomOffset} />
        ) : null}
      </View>
    </QuickCreateProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  tabsContainer: { flex: 1 },
});
