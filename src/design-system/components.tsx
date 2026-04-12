import { PropsWithChildren } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';

const DEFAULT_SCREEN_SAFE_AREA_EDGES: Edge[] = ['top', 'left', 'right', 'bottom'];

type ScreenProps = PropsWithChildren<{
  title?: string;
  subtitle?: string;
  onRefresh?: () => void | Promise<void>;
  refreshing?: boolean;
  /** Omit `bottom` on tab screens so the bottom bar owns the home-indicator inset (avoids a gap above the tab bar). */
  safeAreaEdges?: readonly Edge[];
}>;

export function Screen({
  title,
  subtitle,
  children,
  onRefresh,
  refreshing,
  safeAreaEdges = DEFAULT_SCREEN_SAFE_AREA_EDGES,
}: ScreenProps) {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const showHeader = Boolean((title != null && title.trim() !== '') || (subtitle != null && subtitle.trim() !== ''));

  return (
    <SafeAreaView style={styles.safeArea} edges={safeAreaEdges}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={Boolean(refreshing)}
              onRefresh={() => {
                void Promise.resolve(onRefresh());
              }}
              tintColor={theme.textSecondary}
              colors={[theme.brand]}
            />
          ) : undefined
        }>
        {showHeader ? (
          <View style={styles.header}>
            {title != null && title.trim() !== '' ? <Text style={styles.title}>{title}</Text> : null}
            {subtitle != null && subtitle.trim() !== '' ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
          </View>
        ) : null}
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export function SectionTitle({ label }: { label: string }) {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  return <Text style={styles.sectionTitle}>{label}</Text>;
}

export function Card({ children }: PropsWithChildren) {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  return <View style={styles.card}>{children}</View>;
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: theme.background,
    },
    content: {
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
      paddingBottom: spacing.xl,
      gap: spacing.md,
    },
    header: {
      gap: spacing.xs,
    },
    title: {
      color: theme.textPrimary,
      fontSize: 30,
      fontWeight: '700',
      letterSpacing: -0.4,
    },
    subtitle: {
      color: theme.textSecondary,
      fontSize: 15,
      lineHeight: 22,
    },
    sectionTitle: {
      color: theme.textPrimary,
      fontSize: 18,
      fontWeight: '700',
    },
    card: {
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: theme.border,
      gap: spacing.sm,
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.12,
      shadowRadius: 12,
      elevation: 1,
    },
  });
