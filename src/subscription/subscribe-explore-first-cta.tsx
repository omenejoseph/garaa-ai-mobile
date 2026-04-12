import { Pressable, StyleSheet, Text } from 'react-native';

import { useAppTheme } from '@/src/design-system/theme';

type Props = {
  onPress: () => void;
  disabled?: boolean;
};

/**
 * Tertiary escape hatch on the Garaa+ screen — muted text pinned to the bottom, easy to miss at first glance.
 */
export function SubscribeExploreFirstCta({ onPress, disabled }: Props) {
  const theme = useAppTheme();
  const styles = makeStyles(theme);

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={14}
      style={({ pressed }: { pressed: boolean }) => [styles.hit, pressed && !disabled && styles.hitPressed, disabled && styles.hitDisabled]}
      accessibilityRole="button"
      accessibilityLabel="Explore the app without subscribing">
      <Text style={styles.label}>Continue without subscribing</Text>
    </Pressable>
  );
}

function makeStyles(theme: ReturnType<typeof useAppTheme>) {
  return StyleSheet.create({
    hit: {
      paddingVertical: 6,
      paddingHorizontal: 16,
    },
    hitPressed: {
      opacity: 0.82,
    },
    hitDisabled: {
      opacity: 0.35,
    },
    label: {
      color: theme.textSecondary,
      fontSize: 11,
      fontWeight: '600',
      letterSpacing: 0.2,
      textAlign: 'center',
      opacity: 0.42,
    },
  });
}
