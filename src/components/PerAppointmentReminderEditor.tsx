import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { useAppTheme } from '@/src/design-system/theme';
import { spacing } from '@/src/design-system/tokens';
import {
  APPOINTMENT_REMINDER_MAX_INTERVALS,
  formatReadableMinutes,
  minutesFromRow,
  minutesToRowParts,
  newReminderRowId,
  type ReminderIntervalRow,
} from '@/src/services/notification-reminder-utils';

type Props = {
  customEnabled: boolean;
  onCustomEnabledChange: (value: boolean) => void;
  rows: ReminderIntervalRow[];
  onRowsChange: (rows: ReminderIntervalRow[]) => void;
  /** When false, only the interval rows are shown (e.g. edit modal with its own headings). */
  showEnableSwitch?: boolean;
  fieldLabel?: string;
  hint?: string;
};

const UNIT_OPTIONS = [
  { unit: 'minutes' as const, label: 'Min' },
  { unit: 'hours' as const, label: 'Hr' },
  { unit: 'days' as const, label: 'Day' },
];

export function PerAppointmentReminderEditor({
  customEnabled,
  onCustomEnabledChange,
  rows,
  onRowsChange,
  showEnableSwitch = true,
  fieldLabel = 'Custom reminder times',
  hint = 'Up to ten lead times before start (5 minutes to 4 weeks). You always get a notification when the event starts unless you mute reminders.',
}: Props) {
  const theme = useAppTheme();
  const styles = makeStyles(theme);

  const addRow = () => {
    if (rows.length >= APPOINTMENT_REMINDER_MAX_INTERVALS) return;
    onRowsChange([...rows, { id: newReminderRowId(), amount: '15', unit: 'minutes' }]);
  };

  const removeRow = (rowId: string) => {
    if (rows.length <= 1) return;
    onRowsChange(rows.filter((r) => r.id !== rowId));
  };

  const updateRow = (rowId: string, patch: Partial<Pick<ReminderIntervalRow, 'amount' | 'unit'>>) => {
    onRowsChange(rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)));
  };

  const bumpAmount = (rowId: string, delta: number) => {
    onRowsChange(
      rows.map((r) => {
        if (r.id !== rowId) return r;
        const n = parseInt(r.amount.trim(), 10);
        const base = Number.isFinite(n) && n >= 1 ? n : 1;
        const next = Math.max(1, base + delta);
        return { ...r, amount: String(next) };
      })
    );
  };

  const showRows = !showEnableSwitch || customEnabled;

  return (
    <>
      {showEnableSwitch ? (
        <View style={styles.shareRow}>
          <View style={styles.shareRowText}>
            <Text style={styles.fieldLabel}>{fieldLabel}</Text>
            <Text style={styles.hint}>{hint}</Text>
          </View>
          <Switch
            value={customEnabled}
            onValueChange={onCustomEnabledChange}
            trackColor={{ false: '#374151', true: '#854d0e' }}
            thumbColor={customEnabled ? '#FCD34D' : '#9CA3AF'}
          />
        </View>
      ) : null}

      {showRows ? (
        <>
          {rows.map((row, index) => {
            const mins = minutesFromRow(row.amount, row.unit);
            const readable =
              Number.isFinite(mins) && !Number.isNaN(mins) ? formatReadableMinutes(mins) : '—';
            return (
              <View key={row.id} style={styles.reminderRowCard}>
                <View style={styles.reminderRowTop}>
                  <Text style={styles.reminderRowTitle}>Reminder {index + 1}</Text>
                  <Pressable
                    onPress={() => removeRow(row.id)}
                    disabled={rows.length <= 1}
                    style={[styles.reminderRemoveBtn, rows.length <= 1 && styles.btnMuted]}
                    accessibilityRole="button"
                    accessibilityLabel="Remove this reminder">
                    <MaterialIcons
                      name="remove"
                      size={22}
                      color={rows.length <= 1 ? theme.textSecondary : theme.danger}
                    />
                  </Pressable>
                </View>
                <Text style={styles.reminderReadable}>{readable} before start</Text>
                <Text style={styles.subLabel}>Amount</Text>
                <View style={styles.reminderAmountRow}>
                  <Pressable
                    onPress={() => bumpAmount(row.id, -1)}
                    style={styles.amountStepBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Decrease amount">
                    <MaterialIcons name="remove" size={18} color={theme.textPrimary} />
                  </Pressable>
                  <TextInput
                    value={row.amount}
                    onChangeText={(t: string) => updateRow(row.id, { amount: t.replace(/\D/g, '') })}
                    placeholder="15"
                    placeholderTextColor={theme.textSecondary}
                    style={styles.reminderAmountInput}
                    keyboardType="number-pad"
                    maxLength={5}
                  />
                  <Pressable
                    onPress={() => bumpAmount(row.id, 1)}
                    style={styles.amountStepBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Increase amount">
                    <MaterialIcons name="add" size={18} color={theme.textPrimary} />
                  </Pressable>
                </View>
                <Text style={styles.subLabel}>Unit</Text>
                <View style={styles.unitPillRow}>
                  {UNIT_OPTIONS.map(({ unit, label }) => (
                    <Pressable
                      key={unit}
                      onPress={() => updateRow(row.id, { unit })}
                      style={[styles.unitPill, row.unit === unit && styles.unitPillActive]}>
                      <Text style={[styles.unitPillText, row.unit === unit && styles.unitPillTextActive]}>
                        {label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            );
          })}
          <Pressable
            onPress={addRow}
            disabled={rows.length >= APPOINTMENT_REMINDER_MAX_INTERVALS}
            style={[styles.addReminderBtn, rows.length >= APPOINTMENT_REMINDER_MAX_INTERVALS && styles.btnMuted]}
            accessibilityRole="button"
            accessibilityLabel="Add another reminder time">
            <MaterialIcons
              name="add"
              size={22}
              color={rows.length >= APPOINTMENT_REMINDER_MAX_INTERVALS ? theme.textSecondary : theme.brand}
            />
            <Text
              style={[
                styles.addReminderBtnText,
                rows.length >= APPOINTMENT_REMINDER_MAX_INTERVALS && styles.addReminderBtnTextMuted,
              ]}>
              Add reminder
            </Text>
          </Pressable>
        </>
      ) : null}
    </>
  );
}

function makeStyles(theme: ReturnType<typeof useAppTheme>) {
  return StyleSheet.create({
    shareRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      marginBottom: spacing.sm,
    },
    shareRowText: { flex: 1 },
    fieldLabel: {
      color: theme.textPrimary,
      fontSize: 14,
      fontWeight: '600',
    },
    hint: {
      color: theme.textSecondary,
      fontSize: 12,
      marginTop: 4,
      lineHeight: 16,
    },
    reminderRowCard: {
      backgroundColor: theme.surfaceAlt,
      borderRadius: 12,
      padding: spacing.md,
      marginBottom: spacing.sm,
      borderWidth: 1,
      borderColor: theme.border,
    },
    reminderRowTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    reminderRowTitle: {
      color: theme.textPrimary,
      fontSize: 14,
      fontWeight: '600',
    },
    reminderRemoveBtn: { padding: 4 },
    btnMuted: { opacity: 0.5 },
    reminderReadable: {
      color: theme.textSecondary,
      fontSize: 13,
      marginTop: 6,
      marginBottom: spacing.sm,
    },
    subLabel: {
      color: theme.textSecondary,
      fontSize: 12,
      marginBottom: 6,
    },
    reminderAmountRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginBottom: spacing.sm,
    },
    amountStepBtn: {
      padding: 8,
      borderRadius: 8,
      backgroundColor: theme.background,
      borderWidth: 1,
      borderColor: theme.border,
    },
    reminderAmountInput: {
      flex: 1,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: theme.textPrimary,
      fontSize: 16,
      backgroundColor: theme.background,
      textAlign: 'center',
    },
    unitPillRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    unitPill: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.background,
    },
    unitPillActive: {
      borderColor: theme.brand,
      backgroundColor: 'rgba(245, 200, 66, 0.15)',
    },
    unitPillText: {
      fontSize: 13,
      color: theme.textSecondary,
      fontWeight: '500',
    },
    unitPillTextActive: {
      color: theme.brand,
    },
    addReminderBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: spacing.sm,
    },
    addReminderBtnText: {
      color: theme.brand,
      fontSize: 14,
      fontWeight: '600',
    },
    addReminderBtnTextMuted: {
      color: theme.textSecondary,
    },
  });
}

export function minutesListToReminderRows(minutes: number[]): ReminderIntervalRow[] {
  return minutes.map((m) => {
    const parts = minutesToRowParts(m);
    return { id: newReminderRowId(), amount: parts.amount, unit: parts.unit };
  });
}
