import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAppTheme } from '@/src/design-system/theme';
import { getSafeAsyncStorage } from '@/src/storage/safe-async-storage';
import { radius, spacing } from '@/src/design-system/tokens';
import {
  dateFromHhmm,
  formatReadableMinutes,
  getDeviceTimeZone,
  hhmmFromDate,
  minutesFromRow,
  minutesToRowParts,
  newReminderRowId,
  reminderRowsToSortedMinutes,
  type ReminderIntervalRow,
} from '@/src/services/notification-reminder-utils';
import {
  getNotificationPreferences,
  type KeepInTouchWeekday,
  type NotificationPreferences,
  updateNotificationPreferences,
} from '@/src/services/user-settings-api';
import { useRequestGeneration } from '@/src/utils/request-generation';

const KIT_INTRO_STORAGE_KEY = 'garaaai_keep_in_touch_intro_v1';

const KIT_WEEKDAYS: { value: KeepInTouchWeekday; label: string }[] = [
  { value: 'monday', label: 'Mon' },
  { value: 'tuesday', label: 'Tue' },
  { value: 'wednesday', label: 'Wed' },
  { value: 'thursday', label: 'Thu' },
  { value: 'friday', label: 'Fri' },
  { value: 'saturday', label: 'Sat' },
  { value: 'sunday', label: 'Sun' },
];

function formatKitDayLabel(day: KeepInTouchWeekday | null): string {
  if (!day) return '—';
  return day.charAt(0).toUpperCase() + day.slice(1);
}

type CollapsibleHeaderProps = {
  title: string;
  preview: string;
  expanded: boolean;
  onToggle: () => void;
  theme: ReturnType<typeof useAppTheme>;
};

function CollapsibleHeader({ title, preview, expanded, onToggle, theme }: CollapsibleHeaderProps) {
  const styles = makeStyles(theme);
  return (
    <Pressable
      onPress={onToggle}
      style={styles.sectionHeader}
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      accessibilityLabel={`${title}. ${expanded ? 'Collapse' : 'Expand'} section.`}>
      <View style={styles.sectionHeaderText}>
        <Text style={styles.sectionHeaderTitle}>{title}</Text>
        <Text style={styles.sectionPreview} numberOfLines={2}>
          {preview}
        </Text>
      </View>
      <MaterialIcons
        name={expanded ? 'expand-less' : 'expand-more'}
        size={28}
        color={theme.textSecondary}
      />
    </Pressable>
  );
}

export default function UserSettingsScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [morningEnabled, setMorningEnabled] = useState(false);
  const [morningTime, setMorningTime] = useState('08:00');
  const [eveningEnabled, setEveningEnabled] = useState(false);
  const [eveningTime, setEveningTime] = useState('20:00');
  const [deviceTimezone, setDeviceTimezone] = useState(getDeviceTimeZone);
  const [apptRemindersEnabled, setApptRemindersEnabled] = useState(true);
  const [reminderRows, setReminderRows] = useState<ReminderIntervalRow[]>(() => [
    { id: newReminderRowId(), amount: '15', unit: 'minutes' },
  ]);

  const [showMorningPicker, setShowMorningPicker] = useState(false);
  const [showEveningPicker, setShowEveningPicker] = useState(false);

  const [kitEnabled, setKitEnabled] = useState(false);
  const [kitDay, setKitDay] = useState<KeepInTouchWeekday | null>(null);
  const [kitIntroVisible, setKitIntroVisible] = useState(false);

  const [summariesOpen, setSummariesOpen] = useState(false);
  const [kitOpen, setKitOpen] = useState(false);
  const [apptOpen, setApptOpen] = useState(false);

  const [savingSettings, setSavingSettings] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const summariesPreview = useMemo(
    () =>
      `${morningEnabled ? `Morning ${morningTime}` : 'Morning off'} · ${
        eveningEnabled ? `Evening ${eveningTime}` : 'Evening off'
      }`,
    [morningEnabled, morningTime, eveningEnabled, eveningTime]
  );

  const kitPreview = useMemo(
    () => (kitEnabled ? `On · ${formatKitDayLabel(kitDay)}` : 'Off'),
    [kitEnabled, kitDay]
  );

  const apptPreview = useMemo(
    () =>
      apptRemindersEnabled
        ? `${reminderRows.length} reminder lead time${reminderRows.length === 1 ? '' : 's'}`
        : 'Off',
    [apptRemindersEnabled, reminderRows.length]
  );

  const prefsReq = useRequestGeneration();

  const applyPreferences = useCallback((n: NotificationPreferences) => {
    setMorningEnabled(n.morning_summary_enabled);
    setMorningTime(n.morning_summary_time);
    setEveningEnabled(n.evening_summary_enabled);
    setEveningTime(n.evening_summary_time);
    setApptRemindersEnabled(n.appointment_reminders_enabled);
    const fromApi = n.appointment_reminder_intervals;
    setReminderRows(
      fromApi.length > 0
        ? fromApi.map((mins) => {
            const parts = minutesToRowParts(mins);
            return { id: newReminderRowId(), amount: parts.amount, unit: parts.unit };
          })
        : [{ id: newReminderRowId(), amount: '15', unit: 'minutes' }]
    );
    setKitEnabled(n.keep_in_touch_enabled);
    setKitDay(n.keep_in_touch_day ?? null);
  }, []);

  useFocusEffect(
    useCallback(() => {
      const gen = prefsReq.next();
      void (async () => {
        setIsLoading(true);
        setLoadError(null);
        setDeviceTimezone(getDeviceTimeZone());
        try {
          const prefs = await getNotificationPreferences();
          if (!prefsReq.isCurrent(gen)) return;
          applyPreferences(prefs);
          try {
            const as = getSafeAsyncStorage();
            const seen = as ? await as.getItem(KIT_INTRO_STORAGE_KEY) : null;
            if (!prefsReq.isCurrent(gen)) return;
            if (seen !== '1') setKitIntroVisible(true);
          } catch {
            if (prefsReq.isCurrent(gen)) setKitIntroVisible(true);
          }
        } catch (e) {
          if (prefsReq.isCurrent(gen)) {
            setLoadError(e instanceof Error ? e.message : 'Could not load settings.');
          }
        } finally {
          if (prefsReq.isCurrent(gen)) setIsLoading(false);
        }
      })();
    }, [applyPreferences, prefsReq])
  );

  const addReminderRow = () => {
    setReminderRows((rows) => {
      if (rows.length >= 5) return rows;
      return [...rows, { id: newReminderRowId(), amount: '15', unit: 'minutes' }];
    });
  };

  const removeReminderRow = (rowId: string) => {
    setReminderRows((rows) => {
      if (rows.length <= 1) return rows;
      return rows.filter((r) => r.id !== rowId);
    });
  };

  const updateReminderRow = (rowId: string, patch: Partial<Pick<ReminderIntervalRow, 'amount' | 'unit'>>) => {
    setReminderRows((rows) => rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)));
  };

  const bumpReminderAmount = (rowId: string, delta: number) => {
    setReminderRows((rows) =>
      rows.map((r) => {
        if (r.id !== rowId) return r;
        const n = parseInt(r.amount.trim(), 10);
        const base = Number.isFinite(n) && n >= 1 ? n : 1;
        const next = Math.max(1, base + delta);
        return { ...r, amount: String(next) };
      })
    );
  };

  const onSaveSettings = async () => {
    const built = reminderRowsToSortedMinutes(reminderRows);
    if (!built.ok) {
      Alert.alert('Appointment reminders', built.message);
      return;
    }
    const timezone = getDeviceTimeZone();
    setSavingSettings(true);
    setActionError(null);
    try {
      const updated = await updateNotificationPreferences({
        morning_summary_enabled: morningEnabled,
        morning_summary_time: morningTime,
        evening_summary_enabled: eveningEnabled,
        evening_summary_time: eveningTime,
        timezone,
        appointment_reminders_enabled: apptRemindersEnabled,
        appointment_reminder_intervals: built.minutes,
        keep_in_touch_enabled: kitEnabled,
        keep_in_touch_day: kitEnabled ? kitDay ?? 'sunday' : null,
      });
      applyPreferences(updated);
      Alert.alert('Saved', 'Your settings were updated.');
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Could not save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  if (isLoading) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={theme.brand} />
          <Text style={styles.loadingText}>Loading settings…</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}>
          {loadError ? (
            <View style={styles.errorBanner}>
              <MaterialIcons name="error-outline" size={20} color={theme.danger} />
              <Text style={styles.errorBannerText}>{loadError}</Text>
            </View>
          ) : null}
          {actionError ? (
            <View style={styles.errorBanner}>
              <MaterialIcons name="error-outline" size={20} color={theme.danger} />
              <Text style={styles.errorBannerText}>{actionError}</Text>
            </View>
          ) : null}

          <Text style={styles.lead}>
            Expand a section to change it. Everything is saved together when you tap Save.
          </Text>

          <View style={styles.card}>
            <CollapsibleHeader
              title="Daily summaries"
              preview={summariesPreview}
              expanded={summariesOpen}
              onToggle={() => setSummariesOpen((v) => !v)}
              theme={theme}
            />
            {summariesOpen ? (
              <>
                <View style={styles.switchRow}>
                  <Text style={styles.switchLabel}>Morning summary</Text>
                  <Switch
                    value={morningEnabled}
                    onValueChange={setMorningEnabled}
                    trackColor={{ false: theme.border, true: 'rgba(245, 200, 66, 0.35)' }}
                    thumbColor={morningEnabled ? theme.brand : theme.surfaceAlt}
                  />
                </View>
                <Text style={styles.fieldLabel}>Morning time (local)</Text>
                <Pressable onPress={() => setShowMorningPicker(true)} style={styles.timeBtn}>
                  <MaterialIcons name="schedule" size={18} color={theme.textSecondary} />
                  <Text style={styles.timeBtnText}>{morningTime}</Text>
                </Pressable>
                {showMorningPicker ? (
                  <DateTimePicker
                    value={dateFromHhmm(morningTime)}
                    mode="time"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    onChange={(_e: DateTimePickerEvent, date?: Date) => {
                      if (Platform.OS === 'android') setShowMorningPicker(false);
                      if (date) setMorningTime(hhmmFromDate(date));
                    }}
                  />
                ) : null}
                {Platform.OS === 'ios' && showMorningPicker ? (
                  <Pressable onPress={() => setShowMorningPicker(false)} style={styles.pickerDismiss}>
                    <Text style={styles.pickerDismissText}>Done</Text>
                  </Pressable>
                ) : null}

                <View style={[styles.switchRow, styles.switchRowSpaced]}>
                  <Text style={styles.switchLabel}>Evening summary</Text>
                  <Switch
                    value={eveningEnabled}
                    onValueChange={setEveningEnabled}
                    trackColor={{ false: theme.border, true: 'rgba(245, 200, 66, 0.35)' }}
                    thumbColor={eveningEnabled ? theme.brand : theme.surfaceAlt}
                  />
                </View>
                <Text style={styles.fieldLabel}>Evening time (local)</Text>
                <Pressable onPress={() => setShowEveningPicker(true)} style={styles.timeBtn}>
                  <MaterialIcons name="schedule" size={18} color={theme.textSecondary} />
                  <Text style={styles.timeBtnText}>{eveningTime}</Text>
                </Pressable>
                {showEveningPicker ? (
                  <DateTimePicker
                    value={dateFromHhmm(eveningTime)}
                    mode="time"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    onChange={(_e: DateTimePickerEvent, date?: Date) => {
                      if (Platform.OS === 'android') setShowEveningPicker(false);
                      if (date) setEveningTime(hhmmFromDate(date));
                    }}
                  />
                ) : null}
                {Platform.OS === 'ios' && showEveningPicker ? (
                  <Pressable onPress={() => setShowEveningPicker(false)} style={styles.pickerDismiss}>
                    <Text style={styles.pickerDismissText}>Done</Text>
                  </Pressable>
                ) : null}

                <Text style={styles.fieldLabel}>Timezone</Text>
                <Text style={styles.readOnlyField}>{deviceTimezone}</Text>
                <Text style={styles.hintSmall}>
                  Taken from this device. Saving updates the server (for example after you travel).
                </Text>
              </>
            ) : null}
          </View>

          <View style={styles.card}>
            <CollapsibleHeader
              title="Keep in touch"
              preview={kitPreview}
              expanded={kitOpen}
              onToggle={() => setKitOpen((v: boolean) => !v)}
              theme={theme}
            />
            {kitOpen ? (
              <>
                <Text style={styles.hintSmall}>
                  Weekly reminders to reach out to people in your contacts. Manage people under Menu → Contacts.
                </Text>
                <View style={styles.switchRow}>
                  <Text style={styles.switchLabel}>Enabled</Text>
                  <Switch
                    value={kitEnabled}
                    onValueChange={(v: boolean) => {
                      setKitEnabled(v);
                      if (v && kitDay == null) setKitDay('sunday');
                    }}
                    trackColor={{ false: theme.border, true: 'rgba(245, 200, 66, 0.35)' }}
                    thumbColor={kitEnabled ? theme.brand : theme.surfaceAlt}
                  />
                </View>
                {kitEnabled ? (
                  <>
                    <Text style={styles.fieldLabel}>Weekly day</Text>
                    <View style={styles.unitPillRow}>
                      {KIT_WEEKDAYS.map(({ value, label }) => (
                        <Pressable
                          key={value}
                          onPress={() => setKitDay(value)}
                          style={[styles.unitPill, kitDay === value && styles.unitPillActive]}>
                          <Text
                            style={[styles.unitPillText, kitDay === value && styles.unitPillTextActive]}>
                            {label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                    <Text style={styles.hintSmall}>
                      On that day you&apos;ll get a keep-in-touch list. You can adjust who is on each week&apos;s
                      appointment before it arrives.
                    </Text>
                  </>
                ) : null}
              </>
            ) : null}
          </View>

          <View style={styles.card}>
            <CollapsibleHeader
              title="Appointment reminders"
              preview={apptPreview}
              expanded={apptOpen}
              onToggle={() => setApptOpen((v) => !v)}
              theme={theme}
            />
            {apptOpen ? (
              <>
                <View style={styles.switchRow}>
                  <Text style={styles.switchLabel}>Enabled</Text>
                  <Switch
                    value={apptRemindersEnabled}
                    onValueChange={setApptRemindersEnabled}
                    trackColor={{ false: theme.border, true: 'rgba(245, 200, 66, 0.35)' }}
                    thumbColor={apptRemindersEnabled ? theme.brand : theme.surfaceAlt}
                  />
                </View>
                <Text style={styles.fieldLabel}>Remind me before the appointment</Text>
                <Text style={styles.hintSmall}>
                  Up to five unique lead times. Stored in minutes on the server (5 minutes to 7 days).
                </Text>
                {reminderRows.map((row, index) => {
                  const mins = minutesFromRow(row.amount, row.unit);
                  const readable =
                    Number.isFinite(mins) && !Number.isNaN(mins) ? formatReadableMinutes(mins) : '—';
                  return (
                    <View key={row.id} style={styles.reminderRowCard}>
                      <View style={styles.reminderRowTop}>
                        <Text style={styles.reminderRowTitle}>Reminder {index + 1}</Text>
                        <Pressable
                          onPress={() => removeReminderRow(row.id)}
                          disabled={reminderRows.length <= 1}
                          style={[styles.reminderRemoveBtn, reminderRows.length <= 1 && styles.btnMuted]}
                          accessibilityRole="button"
                          accessibilityLabel="Remove this reminder">
                          <MaterialIcons
                            name="remove"
                            size={22}
                            color={reminderRows.length <= 1 ? theme.textSecondary : theme.danger}
                          />
                        </Pressable>
                      </View>
                      <Text style={styles.reminderReadable}>{readable} before start</Text>
                      <Text style={styles.subLabel}>Amount</Text>
                      <View style={styles.reminderAmountRow}>
                        <Pressable
                          onPress={() => bumpReminderAmount(row.id, -1)}
                          style={styles.amountStepBtn}
                          accessibilityRole="button"
                          accessibilityLabel="Decrease amount">
                          <MaterialIcons name="remove" size={18} color={theme.textPrimary} />
                        </Pressable>
                        <TextInput
                          value={row.amount}
                          onChangeText={(t: string) => updateReminderRow(row.id, { amount: t.replace(/\D/g, '') })}
                          placeholder="15"
                          placeholderTextColor={theme.textSecondary}
                          style={styles.reminderAmountInput}
                          keyboardType="number-pad"
                          maxLength={5}
                        />
                        <Pressable
                          onPress={() => bumpReminderAmount(row.id, 1)}
                          style={styles.amountStepBtn}
                          accessibilityRole="button"
                          accessibilityLabel="Increase amount">
                          <MaterialIcons name="add" size={18} color={theme.textPrimary} />
                        </Pressable>
                      </View>
                      <Text style={styles.subLabel}>Unit</Text>
                      <View style={styles.unitPillRow}>
                        {(
                          [
                            { unit: 'minutes' as const, label: 'Min' },
                            { unit: 'hours' as const, label: 'Hr' },
                            { unit: 'days' as const, label: 'Day' },
                          ] as const
                        ).map(({ unit, label }) => (
                          <Pressable
                            key={unit}
                            onPress={() => updateReminderRow(row.id, { unit })}
                            style={[styles.unitPill, row.unit === unit && styles.unitPillActive]}>
                            <Text
                              style={[styles.unitPillText, row.unit === unit && styles.unitPillTextActive]}>
                              {label}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    </View>
                  );
                })}
                <Pressable
                  onPress={addReminderRow}
                  disabled={reminderRows.length >= 5}
                  style={[styles.addReminderBtn, reminderRows.length >= 5 && styles.btnMuted]}
                  accessibilityRole="button"
                  accessibilityLabel="Add another reminder time">
                  <MaterialIcons
                    name="add"
                    size={22}
                    color={reminderRows.length >= 5 ? theme.textSecondary : theme.brand}
                  />
                  <Text
                    style={[
                      styles.addReminderBtnText,
                      reminderRows.length >= 5 && styles.addReminderBtnTextMuted,
                    ]}>
                    Add reminder
                  </Text>
                </Pressable>
              </>
            ) : null}
          </View>

          <Pressable
            onPress={() => void onSaveSettings()}
            disabled={savingSettings}
            style={[styles.primaryBtn, savingSettings && styles.btnDisabled]}
            accessibilityRole="button"
            accessibilityLabel="Save user settings">
            {savingSettings ? (
              <ActivityIndicator color={theme.background} />
            ) : (
              <Text style={styles.primaryBtnText}>Save settings</Text>
            )}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={kitIntroVisible} transparent animationType="fade">
        <View style={styles.introBackdrop}>
          <View style={styles.introCard}>
            <Text style={styles.introTitle}>New: Keep in touch</Text>
            <ScrollView style={styles.introScroll} showsVerticalScrollIndicator={false}>
              <Text style={styles.introBody}>
                Open &quot;Keep in touch&quot; below, turn it on, and pick a weekday. Add contacts from the menu. Each
                week you&apos;ll see who to reach out to and can check them off in your appointments.
              </Text>
            </ScrollView>
            <Pressable
              onPress={() => {
                void (async () => {
                  try {
                    const as = getSafeAsyncStorage();
                    if (as) await as.setItem(KIT_INTRO_STORAGE_KEY, '1');
                  } catch {
                    /* ignore */
                  }
                  setKitIntroVisible(false);
                })();
              }}
              style={styles.introBtn}>
              <Text style={styles.introBtnText}>Got it</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    flex: { flex: 1 },
    safe: { flex: 1, backgroundColor: theme.background },
    scrollContent: {
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
      paddingBottom: spacing.xl,
      gap: spacing.lg,
    },
    lead: {
      color: theme.textSecondary,
      fontSize: 14,
      lineHeight: 20,
      marginBottom: -spacing.sm,
    },
    loadingWrap: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
    },
    loadingText: { color: theme.textSecondary, fontSize: 15 },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radius.md,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.danger,
    },
    errorBannerText: { flex: 1, color: theme.danger, fontSize: 14, lineHeight: 20 },
    card: {
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.border,
      padding: spacing.lg,
      gap: spacing.sm,
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginBottom: spacing.xs,
    },
    sectionHeaderText: { flex: 1, minWidth: 0 },
    sectionHeaderTitle: {
      color: theme.textPrimary,
      fontSize: 18,
      fontWeight: '800',
    },
    sectionPreview: {
      color: theme.textSecondary,
      fontSize: 13,
      lineHeight: 18,
      marginTop: 4,
    },
    hintSmall: {
      color: theme.textSecondary,
      fontSize: 12,
      lineHeight: 18,
      marginTop: -spacing.xs,
    },
    fieldLabel: {
      color: theme.textSecondary,
      fontSize: 13,
      fontWeight: '600',
      marginTop: spacing.sm,
    },
    readOnlyField: {
      color: theme.textPrimary,
      fontSize: 16,
      paddingVertical: spacing.sm,
    },
    timeBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      backgroundColor: theme.background,
    },
    timeBtnText: { color: theme.textPrimary, fontSize: 16, fontWeight: '600' },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: spacing.sm,
    },
    switchRowSpaced: { marginTop: spacing.lg },
    switchLabel: { color: theme.textPrimary, fontSize: 16, flex: 1, paddingRight: spacing.md },
    pickerDismiss: { alignSelf: 'flex-end', paddingVertical: spacing.sm },
    pickerDismissText: { color: theme.brand, fontWeight: '700', fontSize: 16 },
    primaryBtn: {
      marginTop: spacing.md,
      backgroundColor: theme.brand,
      borderRadius: radius.md,
      paddingVertical: spacing.md,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 48,
    },
    btnDisabled: { opacity: 0.6 },
    primaryBtnText: { color: theme.background, fontSize: 16, fontWeight: '800' },
    btnMuted: { opacity: 0.45 },
    reminderRowCard: {
      marginTop: spacing.md,
      padding: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.background,
      gap: spacing.xs,
    },
    reminderRowTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    reminderRowTitle: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '700',
    },
    reminderRemoveBtn: {
      padding: spacing.xs,
      borderRadius: radius.sm,
    },
    reminderReadable: {
      color: theme.textSecondary,
      fontSize: 14,
      lineHeight: 20,
      marginBottom: spacing.xs,
    },
    subLabel: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '600',
      marginTop: spacing.sm,
    },
    reminderAmountRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginTop: spacing.xs,
    },
    amountStepBtn: {
      width: 40,
      height: 40,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    reminderAmountInput: {
      flex: 1,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
      fontSize: 18,
      fontWeight: '700',
      color: theme.textPrimary,
      textAlign: 'center',
      backgroundColor: theme.surface,
    },
    unitPillRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      marginTop: spacing.xs,
    },
    unitPill: {
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceAlt,
    },
    unitPillActive: {
      borderColor: theme.brand,
      backgroundColor: theme.brand,
    },
    unitPillText: {
      fontSize: 14,
      fontWeight: '700',
      color: theme.textSecondary,
    },
    unitPillTextActive: {
      color: theme.background,
    },
    addReminderBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      marginTop: spacing.md,
      paddingVertical: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceAlt,
    },
    addReminderBtnText: {
      fontSize: 16,
      fontWeight: '700',
      color: theme.textPrimary,
    },
    addReminderBtnTextMuted: {
      color: theme.textSecondary,
    },
    introBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.55)',
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.lg,
    },
    introCard: {
      width: '100%',
      maxWidth: 400,
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.border,
      padding: spacing.lg,
      gap: spacing.md,
    },
    introTitle: { color: theme.textPrimary, fontSize: 20, fontWeight: '800' },
    introScroll: { maxHeight: 220 },
    introBody: { color: theme.textSecondary, fontSize: 15, lineHeight: 22 },
    introBtn: {
      backgroundColor: theme.brand,
      borderRadius: radius.md,
      paddingVertical: spacing.md,
      alignItems: 'center',
    },
    introBtnText: { color: theme.background, fontSize: 16, fontWeight: '800' },
  });
