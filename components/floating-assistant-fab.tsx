import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native';

import { useAppTheme } from '@/src/design-system/theme';
import { useSubscription } from '@/src/subscription/subscription-context';

type Props = {
  /** Distance from the bottom of the screen to the FAB’s bottom edge (tab bar + margin). */
  bottomOffset: number;
};

export function FloatingAssistantFab({ bottomOffset }: Props) {
  const theme = useAppTheme();
  const { isSubscribed, backendLoaded } = useSubscription();

  return (
    <View style={[styles.anchor, { bottom: bottomOffset }]} pointerEvents="box-none">
      <Pressable
        onPress={() => {
          if (Platform.OS === 'ios') {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          }
          if (backendLoaded && !isSubscribed) {
            Alert.alert(
              'Garaa+',
              'The AI assistant is included with Garaa+. Subscribe to unlock it for your household.',
              [
                { text: 'Not now', style: 'cancel' },
                { text: 'View plans', onPress: () => router.push({ pathname: '/subscribe', params: { feature: 'assistant' } }) },
              ],
            );
            return;
          }
          router.push('/assistant');
        }}
        style={({ pressed }: { pressed: boolean }) => [
          styles.fab,
          {
            backgroundColor: theme.brand,
            opacity: pressed ? 0.9 : 1,
          },
        ]}
        accessibilityRole="button"
        accessibilityLabel="Open AI assistant">
        <MaterialIcons name="smart-toy" size={28} color="#111827" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: {
    position: 'absolute',
    right: 18,
    zIndex: 200,
    pointerEvents: 'box-none',
  },
  fab: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.38,
    shadowRadius: 9,
  },
});
