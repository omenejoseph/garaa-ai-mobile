import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useAppTheme } from '@/src/design-system/theme';
import { radius } from '@/src/design-system/tokens';
import {
  parseRecurrenceInterval,
  recurrenceIntervalMaxCount,
  type RecurrenceIntervalUnit,
} from '@/src/utils/recurrence';

type Props = {
  countInput: string;
  onChangeCount: (value: string) => void;
  unit: RecurrenceIntervalUnit;
  onChangeUnit: (unit: RecurrenceIntervalUnit) => void;
};

const UNITS: { key: RecurrenceIntervalUnit; label: string }[] = [
  { key: 'days', label: 'Days' },
  { key: 'weeks', label: 'Weeks' },
  { key: 'months', label: 'Months' },
];

export function RecurrenceIntervalEditor({ countInput, onChangeCount, unit, onChangeUnit }: Props) {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const parsedDays = parseRecurrenceInterval(countInput, unit);
  const max = recurrenceIntervalMaxCount(unit);
  const unitHint =
    unit === 'days' ? 'days' : unit === 'weeks' ? 'weeks' : 'months (30 days each)';

  return (
    <View style={styles.wrap}>
      <Text style={styles.fieldLabel}>Repeat every</Text>
      <View style={styles.countAndUnits}>
        <TextInput
          keyboardType="number-pad"
          onChangeText={onChangeCount}
          placeholder="1"
          placeholderTextColor="#6F7B9A"
          style={styles.countInput}
          value={countInput}
        />
        <View style={styles.pillRow}>
          {UNITS.map(({ key, label }) => (
            <Pressable
              key={key}
              onPress={() => onChangeUnit(key)}
              style={[styles.pill, unit === key && styles.pillActive]}>
              <Text style={[styles.pillText, unit === key && styles.pillTextActive]}>{label}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <Text style={styles.hint}>
        {parsedDays != null
          ? `That works out to every ${parsedDays} days between occurrences.`
          : `Enter 1–${max} ${unitHint}.`}
      </Text>
    </View>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    wrap: {
      gap: 6,
    },
    fieldLabel: {
      color: '#8E95B0',
      fontSize: 12,
      fontWeight: '700',
    },
    countAndUnits: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flexWrap: 'wrap',
    },
    countInput: {
      minWidth: 64,
      maxWidth: 88,
      height: 40,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      paddingHorizontal: 12,
      color: '#F0F2F8',
      fontSize: 16,
      fontWeight: '600',
    },
    pillRow: {
      flex: 1,
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      minWidth: 120,
    },
    pill: {
      borderRadius: radius.full,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    pillActive: {
      borderColor: theme.brand,
      backgroundColor: '#2A2208',
    },
    pillText: {
      color: '#CBD5E1',
      fontSize: 12,
      fontWeight: '700',
    },
    pillTextActive: {
      color: theme.brand,
    },
    hint: {
      color: '#6F7B9A',
      fontSize: 11,
      lineHeight: 15,
    },
  });
