import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/auth-context';
import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import { listConnections, type HouseholdConnectionRecord } from '@/src/services/connections-api';
import { createLinkup } from '@/src/services/linkups-api';

type ProposedRow = {
  key: string;
  date: Date;
  hasStart: boolean;
  start: Date;
  hasEnd: boolean;
  end: Date;
};

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function toISODate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function toHHMM(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

let keySeq = 0;
function nextKey(): string {
  keySeq += 1;
  return `pd-${keySeq}`;
}

export default function CreateLinkupScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const { householdId } = useAuth();
  const [connections, setConnections] = useState<HouseholdConnectionRecord[]>([]);
  const [loadingConn, setLoadingConn] = useState(true);
  const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<ProposedRow[]>(() => {
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const t = new Date();
    t.setHours(18, 0, 0, 0);
    const e = new Date();
    e.setHours(20, 0, 0, 0);
    return [
      {
        key: nextKey(),
        date: new Date(today),
        hasStart: false,
        start: new Date(t),
        hasEnd: false,
        end: new Date(e),
      },
    ];
  });
  const [submitting, setSubmitting] = useState(false);
  const [picker, setPicker] = useState<{
    rowKey: string;
    field: 'date' | 'start' | 'end';
  } | null>(null);

  useEffect(() => {
    if (!householdId) {
      setConnections([]);
      setSelectedConnectionId(null);
      setLoadingConn(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoadingConn(true);
      try {
        const { connections: c } = await listConnections(householdId, { perPage: 100 });
        // This endpoint is accepted-only per API — use rows as-is. Filtering `status === 'accepted'`
        // breaks when the payload omits status (mapper defaults to 'pending') and disables Propose forever.
        if (!cancelled) {
          setConnections(c);
          if (c.length === 0) {
            setSelectedConnectionId(null);
          } else {
            // Default to first household so "Propose" isn’t stuck disabled when users skip tapping a row.
            setSelectedConnectionId((prev) =>
              prev && c.some((x) => x.id === prev) ? prev : (c[0]?.id ?? null)
            );
          }
        }
      } catch (e) {
        if (!cancelled) {
          Alert.alert('Connections', e instanceof Error ? e.message : 'Could not load.');
          setConnections([]);
          setSelectedConnectionId(null);
        }
      } finally {
        if (!cancelled) setLoadingConn(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [householdId]);

  useEffect(() => {
    if (!loadingConn && connections.length === 0) {
      setPicker(null);
    }
  }, [loadingConn, connections.length]);

  const addRow = useCallback(() => {
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const t = new Date();
    t.setHours(18, 0, 0, 0);
    const e = new Date();
    e.setHours(20, 0, 0, 0);
    setRows((r) => [
      ...r,
      {
        key: nextKey(),
        date: new Date(today),
        hasStart: false,
        start: new Date(t),
        hasEnd: false,
        end: new Date(e),
      },
    ]);
  }, []);

  const removeRow = useCallback((key: string) => {
    setRows((r) => (r.length <= 1 ? r : r.filter((x) => x.key !== key)));
  }, []);

  const updateRow = useCallback((key: string, patch: Partial<ProposedRow>) => {
    setRows((r) => r.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }, []);

  async function onSubmit() {
    if (!householdId || submitting) return;
    const connId = selectedConnectionId;
    if (!connId) {
      Alert.alert('Connection', 'Select a connected household.');
      return;
    }
    const t = title.trim();
    if (!t) {
      Alert.alert('Title', 'Enter a title for this linkup.');
      return;
    }
    const proposed = rows.map((row) => ({
      date: toISODate(row.date),
      startTime: row.hasStart ? toHHMM(row.start) : null,
      endTime: row.hasEnd ? toHHMM(row.end) : null,
    }));
    try {
      setSubmitting(true);
      const linkup = await createLinkup({
        title: t,
        notes: notes.trim() ? notes.trim() : null,
        householdConnectionId: connId,
        proposedDates: proposed,
      });
      router.replace(`/linkups/${linkup.id}`);
    } catch (e) {
      Alert.alert('Create linkup', e instanceof Error ? e.message : 'Could not create.');
    } finally {
      setSubmitting(false);
    }
  }

  const hasConnections = !loadingConn && connections.length > 0;

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.section}>Connected household</Text>
        {loadingConn ? (
          <ActivityIndicator color={theme.brand} />
        ) : connections.length === 0 ? (
          <View style={styles.noConnCard}>
            <MaterialIcons name="groups" size={40} color={theme.brand} style={styles.noConnIcon} />
            <Text style={styles.noConnTitle}>Connect a household first</Text>
            <Text style={styles.noConnBody}>
              A linkup is a scheduling request to another household. You don&apos;t have any accepted connections yet, so
              you can&apos;t create a linkup until you connect with someone from Connections and they accept.
            </Text>
            <Pressable onPress={() => router.push('/connections')} style={styles.noConnCta}>
              <MaterialIcons name="arrow-forward" size={18} color="#111827" />
              <Text style={styles.noConnCtaText}>Go to Connections</Text>
            </Pressable>
          </View>
        ) : (
          connections.map((c) => (
            <Pressable
              key={c.id}
              onPress={() => setSelectedConnectionId(c.id)}
              style={[styles.connRow, selectedConnectionId === c.id && styles.connRowActive]}>
              <MaterialIcons
                name={selectedConnectionId === c.id ? 'radio-button-checked' : 'radio-button-off'}
                size={22}
                color={selectedConnectionId === c.id ? theme.brand : theme.textSecondary}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.connName}>{c.connectedHousehold.name}</Text>
                {c.connectedHousehold.username ? (
                  <Text style={styles.connUser}>@{c.connectedHousehold.username}</Text>
                ) : null}
              </View>
            </Pressable>
          ))
        )}

        {hasConnections ? (
          <>
            <Text style={styles.section}>Title</Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder="e.g. Weekend dinner"
              placeholderTextColor={theme.textSecondary}
              style={styles.input}
            />

            <Text style={styles.section}>Notes (optional)</Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Anything the other household should know"
              placeholderTextColor={theme.textSecondary}
              style={[styles.input, styles.notesInput]}
              multiline
            />

            <View style={styles.proposedHeader}>
              <Text style={styles.section}>Proposed dates</Text>
              <Pressable onPress={addRow} style={styles.addDateBtn}>
                <MaterialIcons name="add" size={20} color={theme.brand} />
                <Text style={styles.addDateText}>Add</Text>
              </Pressable>
            </View>
            <Text style={styles.hint}>Add at least one date. Times are optional.</Text>
          </>
        ) : null}

        {hasConnections
          ? rows.map((row, idx) => (
          <View key={row.key} style={styles.dateCard}>
            <View style={styles.dateCardTop}>
              <Text style={styles.dateCardLabel}>Option {idx + 1}</Text>
              {rows.length > 1 ? (
                <Pressable onPress={() => removeRow(row.key)} hitSlop={8}>
                  <MaterialIcons name="delete-outline" size={22} color={theme.danger} />
                </Pressable>
              ) : null}
            </View>
            <Pressable onPress={() => setPicker({ rowKey: row.key, field: 'date' })} style={styles.dateBtn}>
              <MaterialIcons name="calendar-today" size={18} color={theme.textSecondary} />
              <Text style={styles.dateBtnText}>{toISODate(row.date)}</Text>
            </Pressable>

            <View style={styles.timeToggleRow}>
              <Text style={styles.timeToggleLabel}>Start time</Text>
              <Pressable
                onPress={() => updateRow(row.key, { hasStart: !row.hasStart })}
                style={[styles.miniSwitch, row.hasStart && styles.miniSwitchOn]}>
                <Text style={styles.miniSwitchText}>{row.hasStart ? 'On' : 'Off'}</Text>
              </Pressable>
            </View>
            {row.hasStart ? (
              <Pressable onPress={() => setPicker({ rowKey: row.key, field: 'start' })} style={styles.dateBtn}>
                <MaterialIcons name="schedule" size={18} color={theme.textSecondary} />
                <Text style={styles.dateBtnText}>{toHHMM(row.start)}</Text>
              </Pressable>
            ) : null}

            <View style={styles.timeToggleRow}>
              <Text style={styles.timeToggleLabel}>End time</Text>
              <Pressable
                onPress={() => updateRow(row.key, { hasEnd: !row.hasEnd })}
                style={[styles.miniSwitch, row.hasEnd && styles.miniSwitchOn]}>
                <Text style={styles.miniSwitchText}>{row.hasEnd ? 'On' : 'Off'}</Text>
              </Pressable>
            </View>
            {row.hasEnd ? (
              <Pressable onPress={() => setPicker({ rowKey: row.key, field: 'end' })} style={styles.dateBtn}>
                <MaterialIcons name="schedule" size={18} color={theme.textSecondary} />
                <Text style={styles.dateBtnText}>{toHHMM(row.end)}</Text>
              </Pressable>
            ) : null}
          </View>
        ))
          : null}

        {hasConnections && picker ? (
          <DateTimePicker
            value={
              (() => {
                const row = rows.find((r) => r.key === picker.rowKey);
                if (!row) return new Date();
                if (picker.field === 'date') return row.date;
                if (picker.field === 'start') return row.start;
                return row.end;
              })()
            }
            mode={picker.field === 'date' ? 'date' : 'time'}
            display={Platform.OS === 'ios' ? 'spinner' : 'default'}
            onChange={(ev: DateTimePickerEvent, d?: Date) => {
              if (Platform.OS === 'android') {
                setPicker(null);
              }
              if (ev.type === 'dismissed' && Platform.OS === 'ios') {
                setPicker(null);
                return;
              }
              if (!d) return;
              const row = rows.find((r) => r.key === picker.rowKey);
              if (!row) return;
              if (picker.field === 'date') {
                const next = new Date(row.date);
                next.setFullYear(d.getFullYear(), d.getMonth(), d.getDate());
                updateRow(picker.rowKey, { date: next });
              } else if (picker.field === 'start') {
                const next = new Date(row.start);
                next.setHours(d.getHours(), d.getMinutes(), 0, 0);
                updateRow(picker.rowKey, { start: next });
              } else {
                const next = new Date(row.end);
                next.setHours(d.getHours(), d.getMinutes(), 0, 0);
                updateRow(picker.rowKey, { end: next });
              }
            }}
          />
        ) : null}
        {hasConnections && picker && Platform.OS === 'ios' ? (
          <Pressable onPress={() => setPicker(null)} style={styles.iosPickerDone}>
            <Text style={styles.iosPickerDoneText}>Done</Text>
          </Pressable>
        ) : null}

        {hasConnections ? (
          <Pressable
            onPress={() => void onSubmit()}
            disabled={submitting || loadingConn}
            style={[styles.submitBtn, (submitting || loadingConn) && styles.submitBtnDisabled]}>
            <Text style={styles.submitBtnText}>{submitting ? 'Sending…' : 'Propose linkup'}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    content: {
      padding: spacing.md,
      paddingBottom: spacing.xl,
      gap: spacing.sm,
    },
    section: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '700',
      marginTop: spacing.sm,
    },
    hint: { color: theme.textSecondary, fontSize: 13, lineHeight: 20 },
    noConnCard: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      padding: spacing.md,
      marginTop: spacing.xs,
      alignItems: 'center',
      gap: spacing.sm,
    },
    noConnIcon: { marginBottom: spacing.xs },
    noConnTitle: {
      color: theme.textPrimary,
      fontSize: 17,
      fontWeight: '800',
      textAlign: 'center',
    },
    noConnBody: {
      color: theme.textSecondary,
      fontSize: 14,
      lineHeight: 22,
      textAlign: 'center',
    },
    noConnCta: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: theme.brand,
      paddingVertical: 12,
      paddingHorizontal: spacing.md,
      borderRadius: radius.md,
      marginTop: spacing.sm,
      alignSelf: 'stretch',
    },
    noConnCtaText: { color: '#111827', fontWeight: '800', fontSize: 15 },
    input: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      borderRadius: radius.md,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: theme.textPrimary,
      fontSize: 15,
    },
    notesInput: { minHeight: 88, textAlignVertical: 'top' },
    connRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.sm,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      marginBottom: spacing.xs,
    },
    connRowActive: {
      borderColor: theme.brand,
      backgroundColor: 'rgba(245, 200, 66, 0.08)',
    },
    connName: { color: theme.textPrimary, fontWeight: '700', fontSize: 15 },
    connUser: { color: theme.textSecondary, fontSize: 13 },
    proposedHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: spacing.sm,
    },
    addDateBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    addDateText: { color: theme.brand, fontWeight: '700' },
    dateCard: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      borderRadius: radius.md,
      padding: spacing.sm,
      gap: spacing.xs,
      marginTop: spacing.xs,
    },
    dateCardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    dateCardLabel: { color: theme.textSecondary, fontWeight: '700', fontSize: 12 },
    dateBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 10,
      paddingHorizontal: 10,
      borderRadius: radius.sm,
      backgroundColor: theme.surfaceAlt,
    },
    dateBtnText: { color: theme.textPrimary, fontWeight: '600' },
    timeToggleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: spacing.xs,
    },
    timeToggleLabel: { color: theme.textSecondary, fontSize: 13, fontWeight: '600' },
    miniSwitch: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceAlt,
    },
    miniSwitchOn: { borderColor: theme.brand },
    miniSwitchText: { color: theme.textPrimary, fontSize: 12, fontWeight: '700' },
    iosPickerDone: {
      alignSelf: 'flex-end',
      paddingVertical: 8,
      paddingHorizontal: 12,
    },
    iosPickerDoneText: { color: theme.brand, fontWeight: '700' },
    submitBtn: {
      backgroundColor: theme.brand,
      paddingVertical: 14,
      borderRadius: radius.md,
      alignItems: 'center',
      marginTop: spacing.xl + spacing.md,
    },
    submitBtnDisabled: { opacity: 0.5 },
    submitBtnText: { color: '#111827', fontWeight: '800', fontSize: 16 },
  });
