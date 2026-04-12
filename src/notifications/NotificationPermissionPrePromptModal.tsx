import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import {
  NOTIFICATION_PERMISSION_FOOTNOTE,
  NOTIFICATION_PERMISSION_INTRO,
  NOTIFICATION_PERMISSION_ITEMS,
  NOTIFICATION_PERMISSION_TITLE,
} from '@/src/notifications/notification-permission-copy';

type Props = {
  visible: boolean;
  onContinue: () => void;
  onNotNow: () => void;
};

export function NotificationPermissionPrePromptModal({ visible, onContinue, onNotNow }: Props) {
  const theme = useAppTheme();
  const styles = makeStyles(theme);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      presentationStyle={Platform.OS === 'ios' ? 'overFullScreen' : undefined}
      onRequestClose={onNotNow}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onNotNow} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={styles.card} accessibilityViewIsModal>
          <View style={styles.iconRow}>
            <View style={styles.iconCircle}>
              <MaterialIcons name="notifications-active" size={28} color="#111827" />
            </View>
          </View>
          <Text style={styles.title}>{NOTIFICATION_PERMISSION_TITLE}</Text>
          <Text style={styles.intro}>{NOTIFICATION_PERMISSION_INTRO}</Text>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            nestedScrollEnabled>
            {NOTIFICATION_PERMISSION_ITEMS.map((item) => (
              <View key={item.title} style={styles.item}>
                <View style={styles.itemAccent} />
                <View style={styles.itemTextCol}>
                  <Text style={styles.itemTitle}>{item.title}</Text>
                  <Text style={styles.itemBody}>{item.body}</Text>
                </View>
              </View>
            ))}
          </ScrollView>
          <Text style={styles.footnote}>{NOTIFICATION_PERMISSION_FOOTNOTE}</Text>
          <View style={styles.actions}>
            <Pressable
              onPress={onContinue}
              style={({ pressed }: { pressed: boolean }) => [styles.primaryBtn, pressed && styles.primaryBtnPressed]}
              accessibilityRole="button"
              accessibilityLabel="Continue to allow notifications">
              <Text style={styles.primaryBtnText}>Continue</Text>
            </Pressable>
            <Pressable
              onPress={onNotNow}
              style={({ pressed }: { pressed: boolean }) => [styles.secondaryBtn, pressed && styles.secondaryBtnPressed]}
              accessibilityRole="button"
              accessibilityLabel="Not now">
              <Text style={styles.secondaryBtnText}>Not now</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function makeStyles(theme: ReturnType<typeof useAppTheme>) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.55)',
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.lg,
    },
    card: {
      width: '100%',
      maxWidth: 400,
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.border,
      padding: spacing.lg,
      gap: spacing.md,
    },
    iconRow: {
      alignItems: 'center',
    },
    iconCircle: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: theme.brand,
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: {
      color: theme.textPrimary,
      fontSize: 20,
      fontWeight: '800',
      textAlign: 'center',
    },
    intro: {
      color: theme.textSecondary,
      fontSize: 14,
      lineHeight: 21,
      textAlign: 'center',
    },
    scroll: {
      maxHeight: 220,
    },
    scrollContent: {
      gap: spacing.sm,
      paddingVertical: spacing.xs,
    },
    item: {
      flexDirection: 'row',
      gap: spacing.sm,
      alignItems: 'flex-start',
    },
    itemAccent: {
      width: 3,
      borderRadius: 2,
      backgroundColor: theme.brand,
      opacity: 0.85,
      marginTop: 6,
      minHeight: 36,
    },
    itemTextCol: {
      flex: 1,
      gap: 2,
    },
    itemTitle: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '800',
    },
    itemBody: {
      color: theme.textSecondary,
      fontSize: 13,
      lineHeight: 19,
    },
    footnote: {
      color: theme.textSecondary,
      fontSize: 12,
      lineHeight: 17,
    },
    actions: {
      gap: spacing.sm,
      marginTop: spacing.xs,
    },
    primaryBtn: {
      backgroundColor: theme.brand,
      borderRadius: radius.md,
      paddingVertical: spacing.md,
      alignItems: 'center',
      minHeight: 48,
      justifyContent: 'center',
    },
    primaryBtnPressed: {
      opacity: 0.92,
    },
    primaryBtnText: {
      color: '#111827',
      fontSize: 16,
      fontWeight: '900',
    },
    secondaryBtn: {
      paddingVertical: spacing.sm,
      alignItems: 'center',
    },
    secondaryBtnPressed: {
      opacity: 0.75,
    },
    secondaryBtnText: {
      color: theme.textSecondary,
      fontSize: 15,
      fontWeight: '700',
    },
  });
}
