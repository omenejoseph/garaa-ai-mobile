import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import {
  cancelLinkup,
  confirmLinkup,
  getLinkup,
  selectLinkupDates,
  type LinkupProposedDateRecord,
  type LinkupRecord,
  type LinkupStatus,
} from '@/src/services/linkups-api';
import { listHouseholdMembersDetailed, type HouseholdMember } from '@/src/services/members-api';
import { useRequestGeneration } from '@/src/utils/request-generation';

function canManageLinkups(members: HouseholdMember[], userId: string | undefined): boolean {
  if (!userId) return false;
  const m = members.find((x) => x.userId === userId);
  return m?.role === 'owner' || m?.role === 'partner';
}

function statusLabel(s: LinkupStatus): string {
  switch (s) {
    case 'proposed':
      return 'Proposed';
    case 'date_selected':
      return 'Dates picked';
    case 'confirmed':
      return 'Confirmed';
    case 'cancelled':
      return 'Cancelled';
  }
}

function formatProposedSlot(d: LinkupProposedDateRecord): string {
  let s = d.proposedDate;
  if (d.proposedStartTime) s += ` · starts ${d.proposedStartTime}`;
  if (d.proposedEndTime) s += ` · ends ${d.proposedEndTime}`;
  return s;
}

export default function LinkupDetailScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { householdId, user } = useAuth();
  const [linkup, setLinkup] = useState<LinkupRecord | null>(null);
  const [members, setMembers] = useState<HouseholdMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmPickId, setConfirmPickId] = useState<string | null>(null);
  const [appointmentTitleOverride, setAppointmentTitleOverride] = useState('');
  const [appointmentNotesOverride, setAppointmentNotesOverride] = useState('');

  const writer = useMemo(() => canManageLinkups(members, user?.id), [members, user?.id]);

  const linkupIdRef = useRef(id);
  linkupIdRef.current = typeof id === 'string' ? id : '';
  const householdIdRef = useRef(householdId);
  householdIdRef.current = householdId ?? null;
  const detailReq = useRequestGeneration();

  const load = useCallback(async () => {
    if (!id || typeof id !== 'string' || !householdId) return;
    const targetId = id;
    const targetHid = householdId;
    const gen = detailReq.next();
    setLoading(true);
    try {
      const [lu, mem] = await Promise.all([getLinkup(targetId), listHouseholdMembersDetailed(targetHid)]);
      if (!detailReq.isCurrent(gen) || linkupIdRef.current !== targetId || householdIdRef.current !== targetHid) {
        return;
      }
      setLinkup(lu);
      setMembers(mem);
      const pre = new Set(lu.proposedDates.filter((p) => p.selectedByRecipient).map((p) => p.id));
      setSelectedIds(pre);
      if (lu.status === 'date_selected') {
        const firstSel = lu.proposedDates.find((p) => p.selectedByRecipient);
        setConfirmPickId(firstSel?.id ?? null);
      } else {
        setConfirmPickId(null);
      }
    } catch (e) {
      if (detailReq.isCurrent(gen) && linkupIdRef.current === targetId && householdIdRef.current === targetHid) {
        setLinkup(null);
        Alert.alert('Linkup', e instanceof Error ? e.message : 'Could not load.');
      }
    } finally {
      if (detailReq.isCurrent(gen) && linkupIdRef.current === targetId && householdIdRef.current === targetHid) {
        setLoading(false);
      }
    }
  }, [id, householdId, detailReq]);

  const loadRef = useRef(load);
  loadRef.current = load;

  useFocusEffect(
    useCallback(() => {
      void loadRef.current();
    }, [])
  );

  const isCreator = householdId && linkup ? linkup.creatorHousehold.id === householdId : false;
  const isRecipient = householdId && linkup ? linkup.recipientHousehold.id === householdId : false;
  const otherHousehold = linkup
    ? isCreator
      ? linkup.recipientHousehold
      : linkup.creatorHousehold
    : null;

  function toggleSelected(pid: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(pid)) next.delete(pid);
      else next.add(pid);
      return next;
    });
  }

  async function submitRecipientSelections() {
    if (!linkup || busy) return;
    const ids = [...selectedIds];
    if (ids.length === 0) {
      Alert.alert('Dates', 'Pick at least one time that works.');
      return;
    }
    try {
      setBusy(true);
      const next = await selectLinkupDates(linkup.id, ids);
      setLinkup(next);
    } catch (e) {
      Alert.alert('Submit', e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  }

  async function submitCreatorConfirm() {
    if (!linkup || !confirmPickId || busy) return;
    const row = linkup.proposedDates.find((p) => p.id === confirmPickId);
    if (!row?.selectedByRecipient) {
      Alert.alert('Confirm', 'Pick one of the dates the other household selected.');
      return;
    }
    try {
      setBusy(true);
      const next = await confirmLinkup(linkup.id, {
        confirmedDateId: confirmPickId,
        appointmentTitle: appointmentTitleOverride.trim() || null,
        appointmentNotes: appointmentNotesOverride.trim() || null,
      });
      setLinkup(next);
      setAppointmentTitleOverride('');
      setAppointmentNotesOverride('');
    } catch (e) {
      Alert.alert('Confirm', e instanceof Error ? e.message : 'Could not confirm.');
    } finally {
      setBusy(false);
    }
  }

  function promptCancel() {
    if (!linkup || busy || linkup.status === 'cancelled') return;
    Alert.alert('Cancel linkup?', 'The other household will be notified.', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Cancel linkup',
        style: 'destructive',
        onPress: async () => {
          try {
            setBusy(true);
            await cancelLinkup(linkup.id);
            await load();
          } catch (e) {
            Alert.alert('Cancel', e instanceof Error ? e.message : 'Could not cancel.');
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  }

  if (loading || !householdId) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <ActivityIndicator color={theme.brand} style={styles.loader} />
      </SafeAreaView>
    );
  }

  if (!linkup) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <Text style={styles.error}>Linkup not found.</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.headerRow}>
          <Text style={styles.title}>{linkup.title}</Text>
          <View style={styles.statusBadge}>
            <Text style={styles.statusBadgeText}>{statusLabel(linkup.status)}</Text>
          </View>
        </View>
        {linkup.notes ? <Text style={styles.notes}>{linkup.notes}</Text> : null}

        <Text style={styles.meta}>
          Creator: {linkup.creatorHousehold.name}
          {linkup.creatorHousehold.username ? ` (@${linkup.creatorHousehold.username})` : ''}
        </Text>
        <Text style={styles.meta}>
          With: {linkup.recipientHousehold.name}
          {linkup.recipientHousehold.username ? ` (@${linkup.recipientHousehold.username})` : ''}
        </Text>
        {otherHousehold ? (
          <Text style={styles.metaMuted}>You&apos;re coordinating with {otherHousehold.name}.</Text>
        ) : null}

        <Text style={styles.section}>Proposed times</Text>
        {linkup.proposedDates.map((p) => {
          const isConfirmed = linkup.confirmedDate?.id === p.id || p.confirmed;
          const showCheckbox = isRecipient && linkup.status === 'proposed' && writer;
          const selected = selectedIds.has(p.id);
          const recipientPicked = p.selectedByRecipient;

          return (
            <View
              key={p.id}
              style={[
                styles.slotRow,
                isConfirmed && styles.slotRowConfirmed,
                recipientPicked && !isConfirmed && styles.slotRowHighlight,
              ]}>
              <View style={styles.slotMain}>
                {showCheckbox ? (
                  <Pressable onPress={() => toggleSelected(p.id)} hitSlop={8}>
                    <MaterialIcons
                      name={selected ? 'check-box' : 'check-box-outline-blank'}
                      size={24}
                      color={selected ? theme.brand : theme.textSecondary}
                    />
                  </Pressable>
                ) : isConfirmed ? (
                  <MaterialIcons name="check-circle" size={24} color={theme.success} />
                ) : recipientPicked ? (
                  <MaterialIcons name="star" size={22} color="#93C5FD" />
                ) : (
                  <MaterialIcons name="event" size={22} color={theme.textSecondary} />
                )}
                <Text style={styles.slotText}>{formatProposedSlot(p)}</Text>
              </View>
              {linkup.status === 'date_selected' && isCreator && writer ? (
                <Pressable
                  onPress={() => setConfirmPickId(p.id === confirmPickId ? null : p.id)}
                  disabled={!p.selectedByRecipient}
                  style={[
                    styles.pickBtn,
                    confirmPickId === p.id && styles.pickBtnActive,
                    !p.selectedByRecipient && styles.pickBtnDisabled,
                  ]}>
                  <Text style={styles.pickBtnText}>{confirmPickId === p.id ? 'Selected' : 'Pick'}</Text>
                </Pressable>
              ) : null}
            </View>
          );
        })}

        {isRecipient && linkup.status === 'proposed' && writer ? (
          <Pressable
            onPress={() => void submitRecipientSelections()}
            disabled={busy}
            style={[styles.primaryBtn, busy && styles.primaryBtnDisabled]}>
            <Text style={styles.primaryBtnText}>{busy ? 'Saving…' : 'Submit my available dates'}</Text>
          </Pressable>
        ) : null}

        {isCreator && linkup.status === 'date_selected' && writer ? (
          <>
            <Text style={styles.hint}>Choose one highlighted date to confirm. You can override the appointment title
              and notes below.</Text>
            <Text style={styles.fieldLabel}>Appointment title (optional)</Text>
            <TextInput
              value={appointmentTitleOverride}
              onChangeText={setAppointmentTitleOverride}
              placeholder={linkup.title}
              placeholderTextColor={theme.textSecondary}
              style={styles.input}
            />
            <Text style={styles.fieldLabel}>Appointment notes (optional)</Text>
            <TextInput
              value={appointmentNotesOverride}
              onChangeText={setAppointmentNotesOverride}
              placeholder={linkup.notes ?? 'Notes for the calendar event'}
              placeholderTextColor={theme.textSecondary}
              style={[styles.input, styles.notesInput]}
              multiline
            />
            <Pressable
              onPress={() => void submitCreatorConfirm()}
              disabled={busy || !confirmPickId}
              style={[styles.primaryBtn, (busy || !confirmPickId) && styles.primaryBtnDisabled]}>
              <Text style={styles.primaryBtnText}>{busy ? 'Confirming…' : 'Confirm & create appointment'}</Text>
            </Pressable>
          </>
        ) : null}

        {linkup.status === 'confirmed' && linkup.appointment ? (
          <Pressable
            onPress={() => router.push(`/appointments/${linkup.appointment!.id}`)}
            style={styles.appointmentCard}>
            <MaterialIcons name="event-available" size={28} color={theme.brand} />
            <View style={{ flex: 1 }}>
              <Text style={styles.appointmentCardTitle}>View appointment</Text>
              <Text style={styles.appointmentCardSub}>{linkup.appointment.title}</Text>
              <Text style={styles.appointmentCardSub}>Messaging, meals, and invites live here.</Text>
            </View>
            <MaterialIcons name="chevron-right" size={24} color={theme.textSecondary} />
          </Pressable>
        ) : null}

        {linkup.status !== 'cancelled' && writer ? (
          <Pressable onPress={promptCancel} disabled={busy} style={styles.dangerBtn}>
            <Text style={styles.dangerBtnText}>Cancel linkup</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    loader: { marginTop: spacing.lg },
    content: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.sm },
    error: { color: theme.danger, fontSize: 15 },
    headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
    title: {
      color: theme.textPrimary,
      fontSize: 22,
      fontWeight: '800',
      flex: 1,
    },
    statusBadge: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 8,
      backgroundColor: theme.surfaceAlt,
    },
    statusBadgeText: { color: theme.textSecondary, fontSize: 11, fontWeight: '800' },
    notes: { color: theme.textPrimary, fontSize: 15, lineHeight: 22 },
    meta: { color: theme.textSecondary, fontSize: 14 },
    metaMuted: { color: theme.textSecondary, fontSize: 13, fontStyle: 'italic' },
    section: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '700',
      marginTop: spacing.sm,
    },
    slotRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      padding: spacing.sm,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
    },
    slotRowHighlight: {
      borderColor: '#3B82F6',
      backgroundColor: 'rgba(59, 130, 246, 0.08)',
    },
    slotRowConfirmed: {
      borderColor: theme.success,
      backgroundColor: 'rgba(34, 197, 94, 0.1)',
    },
    slotMain: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1 },
    slotText: { color: theme.textPrimary, fontSize: 14, flex: 1 },
    pickBtn: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.border,
    },
    pickBtnActive: { borderColor: theme.brand, backgroundColor: 'rgba(245, 200, 66, 0.15)' },
    pickBtnDisabled: { opacity: 0.35 },
    pickBtnText: { color: theme.textPrimary, fontWeight: '700', fontSize: 12 },
    hint: { color: theme.textSecondary, fontSize: 13, lineHeight: 20 },
    fieldLabel: { color: theme.textSecondary, fontSize: 12, fontWeight: '700' },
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
    notesInput: { minHeight: 72, textAlignVertical: 'top' },
    primaryBtn: {
      backgroundColor: theme.brand,
      paddingVertical: 14,
      borderRadius: radius.md,
      alignItems: 'center',
      marginTop: spacing.sm,
    },
    primaryBtnDisabled: { opacity: 0.5 },
    primaryBtnText: { color: '#111827', fontWeight: '800', fontSize: 15 },
    appointmentCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.brand,
      backgroundColor: 'rgba(245, 200, 66, 0.1)',
      marginTop: spacing.md,
    },
    appointmentCardTitle: { color: theme.textPrimary, fontWeight: '800', fontSize: 16 },
    appointmentCardSub: { color: theme.textSecondary, fontSize: 13, marginTop: 2 },
    dangerBtn: {
      marginTop: spacing.lg,
      paddingVertical: 12,
      alignItems: 'center',
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.danger,
    },
    dangerBtnText: { color: theme.danger, fontWeight: '700' },
  });
