import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { Href } from 'expo-router';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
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

import { useAuth } from '@/src/auth/auth-context';
import { AssigneePicker } from '@/src/components/AssigneePicker';
import { ConnectionSearchFlatList } from '@/src/components/ConnectionSearchFlatList';
import { useAppTheme } from '@/src/design-system/theme';
import { spacing } from '@/src/design-system/tokens';
import { getAppointment, updateAppointment, type AppointmentRecord } from '@/src/services/appointments-api';
import type { HouseholdConnectionRecord } from '@/src/services/connections-api';
import { listHouseholdMembersDetailed, type HouseholdMember, type MemberOption } from '@/src/services/members-api';
import {
  formatRecurrenceDays,
  type RecurrenceScope,
} from '@/src/utils/recurrence';
import { APP_HOME_HREF, navigateBackOrReplace } from '@/src/navigation/navigate-back-or-replace';
import { useRequestGeneration } from '@/src/utils/request-generation';

export default function EditAppointmentScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const navigation = useNavigation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { householdId, user } = useAuth();
  const viewerHouseholdId = (householdId && String(householdId).trim()) || '';

  const leaveEdit = useCallback(() => {
    const fallback: Href =
      typeof id === 'string' && id.trim() ? (`/appointments/${id.trim()}` as Href) : APP_HOME_HREF;
    navigateBackOrReplace(router, { navigation, fallback });
  }, [router, navigation, id]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [appointment, setAppointment] = useState<AppointmentRecord | null>(null);

  const [titleInput, setTitleInput] = useState('');
  const [locationInput, setLocationInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [startsAt, setStartsAt] = useState<Date>(new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [assigneeMembershipId, setAssigneeMembershipId] = useState<string | null>(null);
  const [shareWithHousehold, setShareWithHousehold] = useState(false);
  const [shareWithAllConnections, setShareWithAllConnections] = useState(false);
  const [shareConnectionIds, setShareConnectionIds] = useState<string[]>([]);
  const [householdMembers, setHouseholdMembers] = useState<HouseholdMember[]>([]);
  const [isLoadingMembers, setIsLoadingMembers] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [updateScope, setUpdateScope] = useState<RecurrenceScope>('this');
  const [seriesIsRecurring, setSeriesIsRecurring] = useState(false);
  const [seriesRecurrenceDays, setSeriesRecurrenceDays] = useState<number | null>(null);
  const [timeReadOnly, setTimeReadOnly] = useState(false);

  const appointmentIdRef = useRef(id);
  appointmentIdRef.current = typeof id === 'string' ? id : '';
  const detailReq = useRequestGeneration();

  const assigneePickerMembers = useMemo((): MemberOption[] => {
    return householdMembers.map((m) => ({
      membershipId: m.id,
      label: m.user.name?.trim() || 'Member',
    }));
  }, [householdMembers]);

  const canMutateAppointment = useMemo(() => {
    if (!user?.id) return false;
    const m = householdMembers.find((x) => x.userId === user.id);
    return m?.role === 'owner' || m?.role === 'partner';
  }, [householdMembers, user?.id]);

  useEffect(() => {
    if (!id || typeof id !== 'string') {
      setLoadError('Missing appointment.');
      setLoading(false);
      return;
    }
    const targetId = id;
    const gen = detailReq.next();
    void (async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const row = await getAppointment(targetId, { householdId: viewerHouseholdId || null });
        if (!detailReq.isCurrent(gen) || appointmentIdRef.current !== targetId) return;
        if (row.isFromConnection) {
          Alert.alert('Read-only', 'Appointments from connections cannot be edited here.', [
            { text: 'OK', onPress: () => leaveEdit() },
          ]);
          setLoading(false);
          return;
        }
        if (row.status === 'cancelled') {
          Alert.alert('Cancelled', 'This event was cancelled and can’t be edited.', [
            { text: 'OK', onPress: () => leaveEdit() },
          ]);
          setLoading(false);
          return;
        }
        setAppointment(row);
        setTimeReadOnly(Boolean(row.isExternal));
        setTitleInput(row.title);
        setLocationInput(row.location?.trim() ?? '');
        setNotesInput(row.notes?.trim() ?? '');
        setStartsAt(new Date(row.startsAt));
        setAssigneeMembershipId(row.assignedToMembershipId ?? null);
        setShareWithHousehold(row.sharedWithHousehold);
        setShareWithAllConnections(row.sharedWithAllConnections);
        setShareConnectionIds([...row.sharedConnectionIds]);
        setShowDatePicker(false);
        setShowTimePicker(false);
        setUpdateScope('this');
        setSeriesIsRecurring(row.isRecurring);
        setSeriesRecurrenceDays(row.recurrenceDays ?? null);

        if (viewerHouseholdId) {
          try {
            setIsLoadingMembers(true);
            const mem = await listHouseholdMembersDetailed(viewerHouseholdId);
            if (!detailReq.isCurrent(gen) || appointmentIdRef.current !== targetId) return;
            setHouseholdMembers(mem);
          } catch (error) {
            if (detailReq.isCurrent(gen) && appointmentIdRef.current === targetId) {
              const message = error instanceof Error ? error.message : 'Failed to load members.';
              Alert.alert('Members', message);
            }
          } finally {
            if (detailReq.isCurrent(gen) && appointmentIdRef.current === targetId) {
              setIsLoadingMembers(false);
            }
          }
        }
      } catch (e) {
        if (detailReq.isCurrent(gen) && appointmentIdRef.current === targetId) {
          setAppointment(null);
          setLoadError(e instanceof Error ? e.message : 'Could not load appointment.');
        }
      } finally {
        if (detailReq.isCurrent(gen) && appointmentIdRef.current === targetId) {
          setLoading(false);
        }
      }
    })();
  }, [id, viewerHouseholdId, leaveEdit, detailReq]);

  useLayoutEffect(() => {
    navigation.setOptions({ title: 'Edit appointment' });
  }, [navigation]);

  function toggleShareConnectionId(connectionId: string) {
    setShareConnectionIds((prev) =>
      prev.includes(connectionId) ? prev.filter((x) => x !== connectionId) : [...prev, connectionId]
    );
  }

  async function onSave() {
    if (!id || typeof id !== 'string' || !appointment || isSaving) return;
    if (appointment.status === 'cancelled') {
      Alert.alert('Cancelled', 'This event can’t be edited.');
      return;
    }
    const title = titleInput.trim();
    if (!title) {
      Alert.alert('Title required', 'Please enter an appointment title.');
      return;
    }
    try {
      setIsSaving(true);
      await updateAppointment(id, {
        title,
        location: locationInput.trim() || null,
        notes: notesInput.trim() || null,
        ...(timeReadOnly ? {} : { startsAt: startsAt.toISOString() }),
        sharedWithHousehold: shareWithHousehold,
        sharedWithAllConnections: shareWithAllConnections,
        sharedWithConnectionIds: shareWithAllConnections ? [] : shareConnectionIds,
        assignedToMembershipId: assigneeMembershipId,
        ...(seriesIsRecurring ? { scope: updateScope } : {}),
      });
      leaveEdit();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update appointment.';
      Alert.alert('Unable to save appointment', message);
    } finally {
      setIsSaving(false);
    }
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.centered} edges={['bottom']}>
        <ActivityIndicator color={theme.brand} size="large" />
      </SafeAreaView>
    );
  }

  if (loadError || !appointment) {
    return (
      <SafeAreaView style={styles.centered} edges={['bottom']}>
        <Text style={styles.errorText}>{loadError ?? 'Not found.'}</Text>
        <Pressable onPress={() => leaveEdit()} style={styles.backLink}>
          <Text style={styles.backLinkText}>Go back</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 64 : 0}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag">
          <Text style={styles.screenHint}>Changes save to Garaa. Imported events may lock start time.</Text>

          <Text style={styles.fieldLabel}>Title</Text>
          <TextInput
            onChangeText={setTitleInput}
            placeholder="Title"
            placeholderTextColor="#6F7B9A"
            style={styles.input}
            value={titleInput}
          />
          <Text style={styles.fieldLabel}>Location</Text>
          <TextInput
            onChangeText={setLocationInput}
            placeholder="Location"
            placeholderTextColor="#6F7B9A"
            style={styles.input}
            value={locationInput}
          />
          <Text style={styles.fieldLabel}>Notes</Text>
          <TextInput
            multiline
            onChangeText={setNotesInput}
            placeholder="Notes (optional)"
            placeholderTextColor="#6F7B9A"
            style={styles.textArea}
            textAlignVertical="top"
            value={notesInput}
          />

          <Text style={styles.fieldLabel}>Starts</Text>
          {timeReadOnly ? (
            <Text style={styles.timeLockedHint}>
              Time comes from your subscribed calendar. Change details here, or edit the source calendar — start time
              updates aren&apos;t applied for imported events.
            </Text>
          ) : null}
          <View style={styles.dateRow}>
            <Pressable
              onPress={() => !timeReadOnly && setShowDatePicker(true)}
              disabled={timeReadOnly}
              style={[styles.dateBtn, timeReadOnly && styles.dateBtnDisabled]}>
              <MaterialIcons name="calendar-today" size={14} color="#CBD5E1" />
              <Text style={styles.dateBtnText}>
                {startsAt.toLocaleDateString(undefined, {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => !timeReadOnly && setShowTimePicker(true)}
              disabled={timeReadOnly}
              style={[styles.dateBtn, timeReadOnly && styles.dateBtnDisabled]}>
              <MaterialIcons name="schedule" size={14} color="#CBD5E1" />
              <Text style={styles.dateBtnText}>
                {startsAt.toLocaleTimeString(undefined, {
                  hour: 'numeric',
                  minute: '2-digit',
                })}
              </Text>
            </Pressable>
          </View>

          {showDatePicker && !timeReadOnly ? (
            <DateTimePicker
              value={startsAt}
              mode="date"
              display="default"
              onChange={(_event: DateTimePickerEvent, selectedDate?: Date) => {
                if (Platform.OS === 'android') {
                  setShowDatePicker(false);
                }
                if (!selectedDate) return;
                const updated = new Date(startsAt);
                updated.setFullYear(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate());
                setStartsAt(updated);
              }}
            />
          ) : null}
          {showTimePicker && !timeReadOnly ? (
            <DateTimePicker
              value={startsAt}
              mode="time"
              display="default"
              onChange={(_event: DateTimePickerEvent, selectedTime?: Date) => {
                if (Platform.OS === 'android') {
                  setShowTimePicker(false);
                }
                if (!selectedTime) return;
                const updated = new Date(startsAt);
                updated.setHours(selectedTime.getHours(), selectedTime.getMinutes(), 0, 0);
                setStartsAt(updated);
              }}
            />
          ) : null}

          <View style={styles.shareRow}>
            <View style={styles.shareRowText}>
              <Text style={styles.fieldLabel}>Share with household</Text>
              <Text style={styles.shareHint}>When off, only you see this appointment.</Text>
            </View>
            <Switch
              value={shareWithHousehold}
              onValueChange={setShareWithHousehold}
              trackColor={{ false: '#374151', true: '#854d0e' }}
              thumbColor={shareWithHousehold ? '#FCD34D' : '#9CA3AF'}
            />
          </View>

          <View style={styles.shareRow}>
            <View style={styles.shareRowText}>
              <Text style={styles.fieldLabel}>Share with all connections</Text>
              <Text style={styles.shareHint}>Visible to every connected household.</Text>
            </View>
            <Switch
              value={shareWithAllConnections}
              onValueChange={(v: boolean) => {
                setShareWithAllConnections(v);
                if (v) setShareConnectionIds([]);
              }}
              trackColor={{ false: '#374151', true: '#115e59' }}
              thumbColor={shareWithAllConnections ? '#5EEAD4' : '#9CA3AF'}
            />
          </View>

          {!shareWithAllConnections ? (
            <>
              <Text style={styles.fieldLabel}>Share with specific connections</Text>
              <Text style={styles.shareHint}>Search by name or username. Tap Load more for additional connections.</Text>
              <ConnectionSearchFlatList
                householdId={viewerHouseholdId || null}
                enabled={Boolean(viewerHouseholdId && appointment)}
                embeddedInParentScrollView
                bootstrapConnectionIds={shareConnectionIds}
                renderItem={({ item: c }: { item: HouseholdConnectionRecord }) => (
                  <Pressable key={c.id} onPress={() => toggleShareConnectionId(c.id)} style={styles.connPickRow}>
                    <MaterialIcons
                      name={shareConnectionIds.includes(c.id) ? 'check-box' : 'check-box-outline-blank'}
                      size={22}
                      color={shareConnectionIds.includes(c.id) ? '#5EEAD4' : '#6B7280'}
                    />
                    <Text style={styles.connPickLabel}>{c.connectedHousehold.name}</Text>
                  </Pressable>
                )}
              />
            </>
          ) : null}

          <AssigneePicker
            label="Assign to"
            members={assigneePickerMembers}
            selectedMembershipId={assigneeMembershipId}
            onSelect={setAssigneeMembershipId}
            isLoading={isLoadingMembers}
          />

          {seriesIsRecurring ? (
            <>
              <Text style={styles.fieldLabel}>Recurrence</Text>
              <Text style={styles.recurrenceHint}>
                {formatRecurrenceDays(seriesRecurrenceDays) ?? 'Repeating'} — interval can’t be changed here; delete and
                recreate if needed.
              </Text>
              <Text style={styles.fieldLabel}>Apply changes to</Text>
              <View style={styles.scopePillRow}>
                {(
                  [
                    ['this', 'This only'],
                    ['this_and_future', 'This & future'],
                    ['all', 'All'],
                  ] as const
                ).map(([key, label]) => (
                  <Pressable
                    key={key}
                    onPress={() => setUpdateScope(key)}
                    style={[styles.scopePill, updateScope === key && styles.scopePillActive]}>
                    <Text style={[styles.scopePillText, updateScope === key && styles.scopePillTextActive]}>{label}</Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}

          <View style={styles.actions}>
            <Pressable onPress={() => leaveEdit()} style={styles.cancelBtn}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
            <Pressable onPress={() => void onSave()} style={styles.saveBtn} disabled={isSaving}>
              <Text style={styles.saveText}>{isSaving ? 'Saving…' : 'Save'}</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: '#0C1324' },
    flex: { flex: 1 },
    centered: {
      flex: 1,
      backgroundColor: '#0C1324',
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.md,
    },
    scroll: { flex: 1 },
    scrollContent: {
      padding: spacing.md,
      paddingBottom: spacing.xl * 2,
      gap: spacing.sm,
    },
    screenHint: {
      color: '#8E95B0',
      fontSize: 12,
      lineHeight: 17,
      marginBottom: spacing.xs,
    },
    fieldLabel: {
      color: '#8E95B0',
      fontSize: 12,
      fontWeight: '700',
      marginTop: 2,
    },
    input: {
      height: 42,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#0F1527',
      color: '#F0F2F8',
      paddingHorizontal: 12,
    },
    textArea: {
      minHeight: 88,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#0F1527',
      color: '#F0F2F8',
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    timeLockedHint: {
      color: '#93C5FD',
      fontSize: 11,
      lineHeight: 15,
      marginBottom: 4,
    },
    dateRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    dateBtn: {
      flex: 1,
      height: 40,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingHorizontal: 8,
    },
    dateBtnText: {
      color: '#CBD5E1',
      fontSize: 12,
      fontWeight: '700',
    },
    dateBtnDisabled: {
      opacity: 0.45,
    },
    shareRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingVertical: 6,
    },
    shareRowText: { flex: 1 },
    shareHint: {
      color: '#8E95B0',
      fontSize: 11,
      marginTop: 2,
    },
    connPickRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 8,
    },
    connPickLabel: { color: theme.textPrimary, fontSize: 14, flex: 1 },
    recurrenceHint: {
      color: '#9FB0D6',
      fontSize: 12,
      lineHeight: 17,
    },
    scopePillRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    scopePill: {
      borderRadius: 999,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    scopePillActive: {
      borderColor: '#FCD34D',
      backgroundColor: '#2A2208',
    },
    scopePillText: {
      color: '#CBD5E1',
      fontSize: 11,
      fontWeight: '700',
    },
    scopePillTextActive: {
      color: '#FCD34D',
    },
    actions: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: spacing.sm,
      marginTop: spacing.md,
    },
    cancelBtn: {
      paddingVertical: 8,
      paddingHorizontal: 4,
      justifyContent: 'center',
    },
    cancelText: {
      color: '#B7C3E0',
      fontWeight: '700',
      fontSize: 13,
    },
    saveBtn: {
      height: 38,
      paddingHorizontal: 14,
      borderRadius: 10,
      backgroundColor: '#FCD34D',
      justifyContent: 'center',
      alignItems: 'center',
    },
    saveText: {
      color: '#111827',
      fontWeight: '800',
      fontSize: 13,
    },
    errorText: {
      color: theme.danger,
      fontSize: 14,
      textAlign: 'center',
    },
    backLink: { marginTop: spacing.md },
    backLinkText: { color: theme.brand, fontWeight: '700' },
  });
