import { BottomTabBarButtonProps } from '@react-navigation/bottom-tabs';
import { PlatformPressable } from '@react-navigation/elements';
import * as Haptics from 'expo-haptics';
import type { GestureResponderEvent } from 'react-native';

import { useQuickCreate } from '@/contexts/quick-create-context';

/** Center tab: opens quick-create menu instead of navigating. */
export function QuickCreateTabButton(props: BottomTabBarButtonProps) {
  const { openMenu } = useQuickCreate();

  return (
    <PlatformPressable
      {...props}
      onPressIn={(ev: GestureResponderEvent) => {
        if (process.env.EXPO_OS === 'ios') {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        }
        props.onPressIn?.(ev);
      }}
      onPress={() => openMenu()}
    />
  );
}
