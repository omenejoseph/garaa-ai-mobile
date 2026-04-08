import { PropsWithChildren } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';

type ScreenProps = PropsWithChildren<{
  title: string;
  subtitle?: string;
  onRefresh?: () => void | Promise<void>;
  refreshing?: boolean;
}>;

export function Screen({ title, subtitle, children, onRefresh, refreshing }: ScreenProps) {
  const theme = useAppTheme();
  const styles = makeStyles(theme);

  return (
    <SafeAreaView style={styles.safeArea}>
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
        <View style={styles.header}>
          <Text style={styles.title}>{title}</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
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
