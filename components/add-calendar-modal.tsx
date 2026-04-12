import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useEffect, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useAppTheme } from '@/src/design-system/theme';
import { spacing } from '@/src/design-system/tokens';
import { createCalendarSubscription } from '@/src/services/calendar-subscriptions-api';

const GOOGLE_CALENDAR_ICS_HELP_URL = 'https://support.google.com/calendar/answer/37648';
const APPLE_ICLOUD_CALENDAR_HELP_URL = 'https://support.apple.com/guide/icloud/mm6b1a9479/icloud';

export type AddCalendarModalProps = {
  visible: boolean;
  onRequestClose: () => void;
  /** Called after a successful subscribe (reload lists). */
  onSuccess?: () => void | Promise<void>;
  /** Extra top padding so the sheet sits lower (e.g. below a stack header). */
  sheetTopInset?: number;
};

export function AddCalendarModal({ visible, onRequestClose, onSuccess, sheetTopInset = 0 }: AddCalendarModalProps) {
  const theme = useAppTheme();
  const styles = makeStyles(theme);

  const [addIcsName, setAddIcsName] = useState('');
  const [addIcsFeedUrl, setAddIcsFeedUrl] = useState('');
  const [addIcsColor, setAddIcsColor] = useState('');
  const [addIcsInterval, setAddIcsInterval] = useState('60');
  const [addIcsBusy, setAddIcsBusy] = useState(false);
  const [addIcsHelpExpanded, setAddIcsHelpExpanded] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setAddIcsName('');
    setAddIcsFeedUrl('');
    setAddIcsColor('');
    setAddIcsInterval('60');
    setAddIcsHelpExpanded(false);
  }, [visible]);

  async function submit() {
    const name = addIcsName.trim();
    const feed = addIcsFeedUrl.trim();
    if (!name || !feed) {
      Alert.alert('Required', 'Enter a name and calendar URL.');
      return;
    }
    const interval = Number.parseInt(addIcsInterval, 10);
    if (!Number.isFinite(interval) || interval < 15 || interval > 1440) {
      Alert.alert('Sync interval', 'Use 15–1440 minutes.');
      return;
    }
    const colorRaw = addIcsColor.trim();
    const color =
      colorRaw === ''
        ? undefined
        : /^#[0-9a-fA-F]{6}$/.test(colorRaw)
          ? colorRaw
          : null;
    if (colorRaw !== '' && color === null) {
      Alert.alert('Color', 'Use a hex color like #FF5733 or leave blank.');
      return;
    }
    try {
      setAddIcsBusy(true);
      await createCalendarSubscription({
        name,
        feedUrl: feed,
        color: color ?? undefined,
        syncIntervalMinutes: interval,
      });
      onRequestClose();
      await onSuccess?.();
      Alert.alert('Subscribed', 'Initial sync has started. Events will appear as appointments shortly.');
    } catch (e) {
      Alert.alert('Subscribe', e instanceof Error ? e.message : 'Could not add calendar.');
    } finally {
      setAddIcsBusy(false);
    }
  }

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={() => !addIcsBusy && onRequestClose()}>
      <KeyboardAvoidingView
        style={styles.addIcsKav}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}>
        <View style={styles.addIcsBackdrop}>
          <Pressable
            style={styles.addIcsBackdropDismiss}
            onPress={() => !addIcsBusy && onRequestClose()}
            accessibilityLabel="Dismiss"
          />
          <ScrollView
            style={styles.addIcsScroll}
            contentContainerStyle={[
              styles.addIcsScrollContent,
              sheetTopInset > 0 ? { paddingTop: spacing.lg + sheetTopInset } : null,
            ]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
            bounces={false}
            nestedScrollEnabled>
            <View style={styles.addIcsSheet}>
              <Text style={styles.modalTitle}>Add calendar</Text>
              <Text style={styles.icsHelpLead}>
                Paste a calendar URL that ends in <Text style={styles.icsMono}>.ics</Text> (webcal or https).
              </Text>
              <Pressable
                onPress={() => setAddIcsHelpExpanded((v) => !v)}
                style={styles.icsHelpToggle}
                accessibilityRole="button"
                accessibilityState={{ expanded: addIcsHelpExpanded }}
                accessibilityLabel={
                  addIcsHelpExpanded
                    ? 'Hide help for Google Calendar, Apple Calendar, and ICS links'
                    : 'Show help for Google Calendar, Apple Calendar, and ICS links'
                }>
                <MaterialIcons name="help-outline" size={20} color="#94A3B8" style={styles.icsHelpToggleIcon} />
                <Text style={styles.icsHelpToggleText}>
                  {addIcsHelpExpanded ? 'Hide' : 'Show'} help (Google, Apple & ICS)
                </Text>
                <MaterialIcons name={addIcsHelpExpanded ? 'expand-less' : 'expand-more'} size={22} color="#94A3B8" />
              </Pressable>
              {addIcsHelpExpanded ? (
                <>
                  <View style={styles.icsHelpVendorCard}>
                    <Text style={styles.icsHelpVendorTitle}>Google Calendar</Text>
                    <Text style={styles.icsHelpBody}>
                      Use a desktop browser at calendar.google.com — the mobile app alone does not expose the full ICS link
                      flow.
                    </Text>
                    <Text style={styles.icsHelpBody}>
                      Open Settings (gear) → Settings for my calendars → choose your calendar. Scroll to{' '}
                      <Text style={styles.icsHelpEm}>Integrate calendar</Text>. Copy the URL from{' '}
                      <Text style={styles.icsHelpEm}>Secret address in iCal format</Text> (private syncing) or{' '}
                      <Text style={styles.icsHelpEm}>Public address in iCal format</Text> if the calendar is public.
                    </Text>
                    <Text style={styles.icsHelpBody}>
                      <Text style={styles.icsHelpEm}>Privacy:</Text> Secret links grant full access — do not share. For a public
                      address, enable “Make available to public” under Access permissions for events first.
                    </Text>
                    <Pressable
                      onPress={() => void Linking.openURL(GOOGLE_CALENDAR_ICS_HELP_URL)}
                      style={styles.icsHelpLinkBtn}
                      accessibilityRole="link"
                      accessibilityLabel="Open Google Calendar help in browser">
                      <Text style={styles.icsHelpLinkText}>Google Calendar help (official)</Text>
                      <MaterialIcons name="open-in-new" size={18} color="#7DD3FC" />
                    </Pressable>
                  </View>

                  <View style={[styles.icsHelpVendorCard, styles.icsHelpVendorCardGap]}>
                    <Text style={styles.icsHelpVendorTitle}>Apple Calendar (iCloud)</Text>
                    <Text style={styles.icsHelpBody}>
                      For an Apple Calendar subscription link (usually a <Text style={styles.icsMono}>.ics</Text> URL), use a{' '}
                      <Text style={styles.icsHelpEm}>desktop browser</Text> at icloud.com/calendar (not only the phone app).
                    </Text>
                    <Text style={styles.icsHelpBody}>
                      Click the <Text style={styles.icsHelpEm}>sharing icon</Text> next to the calendar name, turn on{' '}
                      <Text style={styles.icsHelpEm}>Public Calendar</Text>, then use <Text style={styles.icsHelpEm}>Share Link</Text>{' '}
                      to copy the URL. You can use that link in Garaa and other apps or devices.
                    </Text>
                    <Pressable
                      onPress={() => void Linking.openURL(APPLE_ICLOUD_CALENDAR_HELP_URL)}
                      style={styles.icsHelpLinkBtn}
                      accessibilityRole="link"
                      accessibilityLabel="Open Apple iCloud calendar sharing help in browser">
                      <Text style={styles.icsHelpLinkText}>Apple iCloud calendar sharing (official)</Text>
                      <MaterialIcons name="open-in-new" size={18} color="#7DD3FC" />
                    </Pressable>
                  </View>

                  <Pressable
                    onPress={() => setAddIcsHelpExpanded(false)}
                    style={[styles.icsHelpToggle, styles.icsHelpToggleBottom]}
                    accessibilityRole="button"
                    accessibilityLabel="Hide calendar help">
                    <MaterialIcons name="expand-less" size={22} color="#94A3B8" />
                    <Text style={styles.icsHelpToggleText}>Hide help</Text>
                  </Pressable>
                </>
              ) : null}

              <View style={styles.icsFormSection}>
                <Text style={styles.icsFormSectionLabel}>Calendar details</Text>
                <TextInput
                  value={addIcsName}
                  onChangeText={setAddIcsName}
                  placeholder="Name (e.g. Work calendar)"
                  placeholderTextColor="#6F7B9A"
                  style={styles.modalInput}
                />
                <TextInput
                  value={addIcsFeedUrl}
                  onChangeText={setAddIcsFeedUrl}
                  placeholder="https://…/calendar.ics"
                  placeholderTextColor="#6F7B9A"
                  style={styles.modalInput}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                <TextInput
                  value={addIcsColor}
                  onChangeText={setAddIcsColor}
                  placeholder="Color #RRGGBB (optional)"
                  placeholderTextColor="#6F7B9A"
                  style={styles.modalInput}
                  autoCapitalize="characters"
                />
                <TextInput
                  value={addIcsInterval}
                  onChangeText={setAddIcsInterval}
                  placeholder="Sync interval (minutes, 15–1440)"
                  placeholderTextColor="#6F7B9A"
                  style={styles.modalInput}
                  keyboardType="number-pad"
                />
              </View>

              <View style={styles.addIcsActionsRow}>
                <Pressable onPress={() => !addIcsBusy && onRequestClose()} style={styles.modalCancelBtn}>
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </Pressable>
                <Pressable onPress={() => void submit()} disabled={addIcsBusy} style={styles.modalAddBtn}>
                  <Text style={styles.modalAddText}>{addIcsBusy ? 'Adding…' : 'Add calendar'}</Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function makeStyles(theme: ReturnType<typeof useAppTheme>) {
  return StyleSheet.create({
    addIcsKav: { flex: 1 },
    addIcsBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(2, 6, 23, 0.74)',
    },
    addIcsBackdropDismiss: {
      ...StyleSheet.absoluteFillObject,
      zIndex: 0,
    },
    addIcsScroll: { flex: 1, zIndex: 1 },
    addIcsScrollContent: {
      paddingHorizontal: spacing.md,
      paddingTop: spacing.lg,
      paddingBottom: spacing.xl * 2,
      alignItems: 'stretch',
    },
    addIcsSheet: {
      borderRadius: 18,
      borderWidth: 1,
      borderColor: '#28314A',
      backgroundColor: '#0C1324',
      padding: spacing.md,
      width: '100%',
      maxWidth: 440,
      alignSelf: 'center',
      gap: spacing.sm,
    },
    modalTitle: {
      color: theme.textPrimary,
      fontSize: 17,
      fontWeight: '800',
    },
    modalInput: {
      height: 42,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#0F1527',
      color: '#F0F2F8',
      paddingHorizontal: 12,
    },
    modalCancelBtn: {
      height: 38,
      paddingHorizontal: 14,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#2A3552',
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: '#10182D',
    },
    modalCancelText: { color: '#B7C3E0', fontWeight: '700', fontSize: 13 },
    modalAddBtn: {
      height: 38,
      paddingHorizontal: 14,
      borderRadius: 10,
      backgroundColor: '#FCD34D',
      justifyContent: 'center',
      alignItems: 'center',
    },
    modalAddText: { color: '#111827', fontWeight: '800', fontSize: 13 },
    icsHelpVendorCard: {
      gap: spacing.sm,
      padding: spacing.sm,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: '#2D3F5C',
      backgroundColor: '#080C14',
    },
    icsHelpVendorCardGap: { marginTop: spacing.sm },
    icsHelpVendorTitle: {
      color: theme.textPrimary,
      fontSize: 14,
      fontWeight: '800',
    },
    icsFormSection: {
      gap: spacing.sm,
      marginTop: spacing.sm,
      paddingTop: spacing.md,
      borderTopWidth: 1,
      borderTopColor: '#25324A',
    },
    icsFormSectionLabel: {
      color: '#8E95B0',
      fontSize: 12,
      fontWeight: '700',
      marginBottom: 2,
    },
    addIcsActionsRow: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      alignItems: 'center',
      gap: spacing.sm,
      marginTop: spacing.md,
      paddingTop: spacing.md,
      borderTopWidth: 1,
      borderTopColor: '#28314A',
    },
    icsHelpLead: {
      color: '#94A3B8',
      fontSize: 13,
      lineHeight: 20,
      marginBottom: spacing.xs,
    },
    icsHelpToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 10,
      paddingHorizontal: 10,
      marginBottom: spacing.sm,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
    },
    icsHelpToggleBottom: { marginTop: spacing.xs },
    icsHelpToggleIcon: { marginRight: 2 },
    icsHelpToggleText: {
      flex: 1,
      color: '#CBD5E1',
      fontSize: 14,
      fontWeight: '700',
    },
    icsMono: {
      fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
      color: '#FCD34D',
    },
    icsHelpBody: {
      color: '#94A3B8',
      fontSize: 13,
      lineHeight: 20,
    },
    icsHelpEm: {
      color: '#E2E8F0',
      fontWeight: '600',
    },
    icsHelpLinkBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      alignSelf: 'flex-start',
      paddingVertical: spacing.sm,
      marginBottom: spacing.xs,
    },
    icsHelpLinkText: {
      color: '#7DD3FC',
      fontSize: 14,
      fontWeight: '700',
      textDecorationLine: 'underline',
    },
  });
}
