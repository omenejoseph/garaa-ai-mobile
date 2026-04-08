import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useRouter } from 'expo-router';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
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
import { PerAppointmentReminderEditor } from '@/src/components/PerAppointmentReminderEditor';
import { RecurrenceIntervalEditor } from '@/src/components/RecurrenceIntervalEditor';
import { useAppTheme } from '@/src/design-system/theme';
import { spacing } from '@/src/design-system/tokens';
import {
  createAppointment,
  deleteAppointment,
  updateAppointment,
  type AppointmentRecord,
} from '@/src/services/appointments-api';
import { listConnections, type HouseholdConnectionRecord } from '@/src/services/connections-api';
import { listHouseholdMembers, type MemberOption } from '@/src/services/members-api';
import { listUserAppointments } from '@/src/services/user-appointments-api';
import {
  newReminderRowId,
  reminderRowsToSortedMinutesForAppointment,
  type ReminderIntervalRow,
} from '@/src/services/notification-reminder-utils';
import { useSubscription } from '@/src/subscription/subscription-context';
import {
  formatRecurrenceDays,
  parseRecurrenceInterval,
  type RecurrenceIntervalUnit,
  type RecurrenceScope,
} from '@/src/utils/recurrence';

type DueFilter = 'all' | 'today' | 'tomorrow' | 'week' | 'month' | 'past';

function startOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

/** Local calendar date `YYYY-MM-DD` (not UTC) for reliable day buckets. */
function localYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseLocalYmd(key: string): Date {
  const [ys, ms, ds] = key.split('-');
  const y = Number(ys);
  const mo = Number(ms) - 1;
  const d = Number(ds);
  return new Date(y, mo, d);
}

function getDefaultStartDate(): Date {
  const now = new Date();
  const next = new Date(now);
  next.setMinutes(0, 0, 0);
  next.setHours(now.getHours() + 1);
  return next;
}

export default function PlannerScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const { isSubscribed } = useSubscription();
  const { householdId, user } = useAuth();
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [dueFilter, setDueFilter] = useState<DueFilter>('week');
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [titleInput, setTitleInput] = useState('');
  const [locationInput, setLocationInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [startsAt, setStartsAt] = useState<Date>(getDefaultStartDate());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [deletingAppointmentId, setDeletingAppointmentId] = useState<string | null>(null);
  const [assigneeMembershipId, setAssigneeMembershipId] = useState<string | null>(null);
  const [shareWithHousehold, setShareWithHousehold] = useState(false);
  const [shareWithAllConnections, setShareWithAllConnections] = useState(false);
  const [shareConnectionIds, setShareConnectionIds] = useState<string[]>([]);
  const [acceptedConnections, setAcceptedConnections] = useState<HouseholdConnectionRecord[]>([]);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [isLoadingMembers, setIsLoadingMembers] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingAppointmentId, setEditingAppointmentId] = useState<string | null>(null);
  const [editTitleInput, setEditTitleInput] = useState('');
  const [editLocationInput, setEditLocationInput] = useState('');
  const [editNotesInput, setEditNotesInput] = useState('');
  const [editStartsAt, setEditStartsAt] = useState<Date>(getDefaultStartDate());
  const [editShowDatePicker, setEditShowDatePicker] = useState(false);
  const [editShowTimePicker, setEditShowTimePicker] = useState(false);
  const [editAssigneeMembershipId, setEditAssigneeMembershipId] = useState<string | null>(null);
  const [editShareWithHousehold, setEditShareWithHousehold] = useState(false);
  const [editShareWithAllConnections, setEditShareWithAllConnections] = useState(false);
  const [editShareConnectionIds, setEditShareConnectionIds] = useState<string[]>([]);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [appointmentRepeats, setAppointmentRepeats] = useState(false);
  const [appointmentRecurrenceCountInput, setAppointmentRecurrenceCountInput] = useState('1');
  const [appointmentRecurrenceUnit, setAppointmentRecurrenceUnit] = useState<RecurrenceIntervalUnit>('weeks');
  const [editUpdateScope, setEditUpdateScope] = useState<RecurrenceScope>('this');
  const [editSeriesIsRecurring, setEditSeriesIsRecurring] = useState(false);
  const [createReminderCustom, setCreateReminderCustom] = useState(false);
  const [createReminderRows, setCreateReminderRows] = useState<ReminderIntervalRow[]>(() => [
    { id: newReminderRowId(), amount: '15', unit: 'minutes' },
  ]);
  const [editSeriesRecurrenceDays, setEditSeriesRecurrenceDays] = useState<number | null>(null);
  /** Imported ICS rows: API ignores starts_at / ends_at on update. */
  const [editTimeReadOnly, setEditTimeReadOnly] = useState(false);
  const [plannerView, setPlannerView] = useState<'list' | 'calendar'>('list');
  const [calendarMonth, setCalendarMonth] = useState<Date>(() => startOfMonth(startOfToday()));
  const [selectedDayKey, setSelectedDayKey] = useState<string>(() => localYmd(startOfToday()));
  const [calendarMonthAppointments, setCalendarMonthAppointments] = useState<AppointmentRecord[]>([]);
  const [calendarLoading, setCalendarLoading] = useState(false);

  const loadAppointments = useCallback(async (opts?: { asRefresh?: boolean }) => {
    const asRefresh = opts?.asRefresh ?? false;
    try {
      if (asRefresh) setRefreshing(true);
      else setIsLoading(true);
      setErrorMessage(null);
      const list = await listUserAppointments({ perPage: 500 });
      setAppointments(list);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load appointments.';
      setErrorMessage(message);
    } finally {
      if (asRefresh) setRefreshing(false);
      else setIsLoading(false);
    }
  }, []);

  const loadCalendarMonth = useCallback(async (month: Date, opts?: { quiet?: boolean }) => {
    const y = month.getFullYear();
    const m = month.getMonth();
    const from = new Date(y, m, 1, 0, 0, 0, 0);
    const to = new Date(y, m + 1, 0, 23, 59, 59, 999);
    const quiet = opts?.quiet ?? false;
    try {
      if (!quiet) setCalendarLoading(true);
      setErrorMessage(null);
      const list = await listUserAppointments({
        from: from.toISOString(),
        to: to.toISOString(),
        perPage: 500,
      });
      setCalendarMonthAppointments(list);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load appointments for this month.';
      setErrorMessage(message);
      setCalendarMonthAppointments([]);
    } finally {
      if (!quiet) setCalendarLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAppointments();
  }, [loadAppointments]);

  useEffect(() => {
    if (plannerView !== 'calendar') return;
    void loadCalendarMonth(calendarMonth);
  }, [plannerView, calendarMonth, loadCalendarMonth]);

  /** Keep selected day inside the month shown when user changes month. */
  useEffect(() => {
    if (plannerView !== 'calendar') return;
    setSelectedDayKey((prev) => {
      const sel = parseLocalYmd(prev);
      const cy = calendarMonth.getFullYear();
      const cm = calendarMonth.getMonth();
      if (sel.getFullYear() === cy && sel.getMonth() === cm) return prev;
      const today = startOfToday();
      if (today.getFullYear() === cy && today.getMonth() === cm) {
        return localYmd(today);
      }
      return localYmd(new Date(cy, cm, 1));
    });
  }, [calendarMonth, plannerView]);

  const loadMembersForModal = useCallback(async () => {
    if (!householdId) return;
    try {
      setIsLoadingMembers(true);
      setMembers(await listHouseholdMembers(householdId));
      try {
        const { connections } = await listConnections(householdId, { perPage: 100 });
        setAcceptedConnections(connections.filter((c) => c.status === 'accepted'));
      } catch {
        setAcceptedConnections([]);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load members.';
      Alert.alert('Members', message);
    } finally {
      setIsLoadingMembers(false);
    }
  }, [householdId]);

  function toggleShareConnectionId(id: string, forEdit: boolean) {
    if (forEdit) {
      setEditShareConnectionIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    } else {
      setShareConnectionIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    }
  }

  useEffect(() => {
    if ((!showAddModal && !showEditModal) || !householdId) return;
    void loadMembersForModal();
  }, [showAddModal, showEditModal, householdId, loadMembersForModal]);

  const filteredAppointments = useMemo(() => {
    const today = startOfToday();
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);
    const dayAfterTomorrow = new Date(tomorrow);
    dayAfterTomorrow.setDate(tomorrow.getDate() + 1);
    const weekEnd = new Date(today);
    weekEnd.setDate(today.getDate() + 7);
    const monthEnd = new Date(today);
    monthEnd.setDate(today.getDate() + 30);

    return appointments.filter((item) => {
      const date = new Date(item.startsAt);
      if (Number.isNaN(date.getTime())) return false;
      if (dueFilter === 'all') return true;
      if (dueFilter === 'today') return date >= today && date < tomorrow;
      if (dueFilter === 'tomorrow') return date >= tomorrow && date < dayAfterTomorrow;
      if (dueFilter === 'week') return date >= today && date < weekEnd;
      if (dueFilter === 'month') return date >= today && date < monthEnd;
      if (dueFilter === 'past') return date < today;
      return true;
    });
  }, [appointments, dueFilter]);

  const groupedByDay = useMemo(() => {
    const groups = new Map<string, { label: string; sort: number; items: AppointmentRecord[] }>();

    filteredAppointments.forEach((item) => {
      const date = new Date(item.startsAt);
      if (Number.isNaN(date.getTime())) return;

      const key = date.toISOString().slice(0, 10);
      const today = startOfToday();
      const tomorrow = new Date(today);
      tomorrow.setDate(today.getDate() + 1);
      const dayAfterTomorrow = new Date(tomorrow);
      dayAfterTomorrow.setDate(tomorrow.getDate() + 1);

      let label = date.toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      });
      if (date >= today && date < tomorrow) label = 'Today';
      if (date >= tomorrow && date < dayAfterTomorrow) label = 'Tomorrow';

      const existing = groups.get(key);
      if (existing) {
        existing.items.push(item);
      } else {
        groups.set(key, {
          label,
          sort: date.getTime(),
          items: [item],
        });
      }
    });

    return Array.from(groups.values()).sort((a, b) => a.sort - b.sort);
  }, [filteredAppointments]);

  const calendarMonthDayKeys = useMemo(() => {
    const set = new Set<string>();
    for (const item of calendarMonthAppointments) {
      const date = new Date(item.startsAt);
      if (Number.isNaN(date.getTime())) continue;
      set.add(localYmd(date));
    }
    return set;
  }, [calendarMonthAppointments]);

  const appointmentsForSelectedCalendarDay = useMemo(() => {
    return calendarMonthAppointments
      .filter((item) => {
        const date = new Date(item.startsAt);
        if (Number.isNaN(date.getTime())) return false;
        return localYmd(date) === selectedDayKey;
      })
      .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  }, [calendarMonthAppointments, selectedDayKey]);

  const calendarCells = useMemo(() => {
    const y = calendarMonth.getFullYear();
    const m = calendarMonth.getMonth();
    const firstDow = new Date(y, m, 1).getDay();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const todayKey = localYmd(new Date());
    const cells: (
      | { type: 'empty' }
      | { type: 'day'; day: number; key: string; isToday: boolean }
    )[] = [];
    for (let i = 0; i < firstDow; i++) cells.push({ type: 'empty' });
    for (let day = 1; day <= daysInMonth; day++) {
      const key = localYmd(new Date(y, m, day));
      cells.push({ type: 'day', day, key, isToday: key === todayKey });
    }
    return cells;
  }, [calendarMonth]);

  function goCalendarPrevMonth() {
    setCalendarMonth((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1));
  }

  function goCalendarNextMonth() {
    setCalendarMonth((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1));
  }

  async function handleCreateAppointment() {
    if (isCreating) return;
    const title = titleInput.trim();
    if (!title) {
      Alert.alert('Title required', 'Please enter an appointment title.');
      return;
    }

    let recurrenceDays: number | undefined;
    if (appointmentRepeats) {
      const parsed = parseRecurrenceInterval(appointmentRecurrenceCountInput, appointmentRecurrenceUnit);
      if (parsed == null) {
        Alert.alert(
          'Repeat interval',
          'Enter a valid amount: days 1–365, weeks 1–52, or months 1–12 (each month counts as 30 days).'
        );
        return;
      }
      recurrenceDays = parsed;
    }

    let reminderIntervals: number[] | undefined;
    if (createReminderCustom) {
      const built = reminderRowsToSortedMinutesForAppointment(createReminderRows);
      if (!built.ok) {
        Alert.alert('Reminders', built.message);
        return;
      }
      reminderIntervals = built.minutes;
    }

    try {
      setIsCreating(true);
      await createAppointment({
        title,
        startsAt: startsAt.toISOString(),
        location: locationInput.trim() || undefined,
        notes: notesInput.trim() || undefined,
        assignedToMembershipId: assigneeMembershipId ?? undefined,
        sharedWithHousehold: shareWithHousehold,
        sharedWithAllConnections: shareWithAllConnections,
        sharedWithConnectionIds: shareWithAllConnections ? [] : shareConnectionIds,
        recurrenceDays: appointmentRepeats ? recurrenceDays : undefined,
        ...(reminderIntervals ? { reminderIntervals } : {}),
      });
      setShowAddModal(false);
      setTitleInput('');
      setLocationInput('');
      setNotesInput('');
      setStartsAt(getDefaultStartDate());
      setAssigneeMembershipId(null);
      setShareWithHousehold(false);
      setShareWithAllConnections(false);
      setShareConnectionIds([]);
      setAppointmentRepeats(false);
      setAppointmentRecurrenceCountInput('1');
      setAppointmentRecurrenceUnit('weeks');
      setCreateReminderCustom(false);
      setCreateReminderRows([{ id: newReminderRowId(), amount: '15', unit: 'minutes' }]);
      await loadAppointments();
      void loadCalendarMonth(calendarMonth, { quiet: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to create appointment.';
      Alert.alert('Unable to create appointment', message);
    } finally {
      setIsCreating(false);
    }
  }

  function requestDeleteAppointment(item: AppointmentRecord) {
    if (deletingAppointmentId) return;
    if (item.isFromConnection) {
      Alert.alert('Cannot delete', 'This appointment belongs to a connected household.');
      return;
    }

    const runDelete = async (scope?: RecurrenceScope) => {
      try {
        setDeletingAppointmentId(item.id);
        await deleteAppointment(item.id, scope, {
          householdId: item.sourceHouseholdId ?? undefined,
        });
        await loadAppointments();
        void loadCalendarMonth(calendarMonth, { quiet: true });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to delete appointment.';
        Alert.alert('Unable to delete appointment', message);
      } finally {
        setDeletingAppointmentId(null);
      }
    };

    if (!item.isRecurring) {
      Alert.alert('Delete appointment?', `Delete "${item.title}"? This cannot be undone.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void runDelete() },
      ]);
      return;
    }

    Alert.alert('Delete recurring appointment?', `Remove occurrences of "${item.title}".`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'This occurrence only', style: 'destructive', onPress: () => void runDelete('this') },
      {
        text: 'More…',
        onPress: () =>
          Alert.alert('Delete more occurrences', undefined, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'This and future', style: 'destructive', onPress: () => void runDelete('this_and_future') },
            { text: 'Entire series', style: 'destructive', onPress: () => void runDelete('all') },
          ]),
      },
    ]);
  }

  function appointmentHostLabel(event: AppointmentRecord): string | null {
    if (event.isFromConnection && event.sourceHouseholdName?.trim()) {
      return `From ${event.sourceHouseholdName.trim()}`;
    }
    if (!event.owner) return null;
    const o = event.owner.email?.trim().toLowerCase();
    const v = user?.email?.trim().toLowerCase();
    if (o && v && o === v) return 'You';
    return event.owner.name?.trim() || event.owner.email?.trim() || null;
  }

  function openAppointmentDetail(event: AppointmentRecord) {
    router.push(`/appointments/${event.id}`);
  }

  function openEditAppointment(event: AppointmentRecord) {
    if (event.isFromConnection) {
      Alert.alert('Read-only', 'Appointments from connections cannot be edited here.');
      return;
    }
    setEditTimeReadOnly(Boolean(event.isExternal));
    setEditingAppointmentId(event.id);
    setEditTitleInput(event.title);
    setEditLocationInput(event.location?.trim() ?? '');
    setEditNotesInput(event.notes?.trim() ?? '');
    setEditStartsAt(new Date(event.startsAt));
    setEditAssigneeMembershipId(event.assignedToMembershipId ?? null);
    setEditShareWithHousehold(event.sharedWithHousehold);
    setEditShareWithAllConnections(event.sharedWithAllConnections);
    setEditShareConnectionIds([...event.sharedConnectionIds]);
    setEditShowDatePicker(false);
    setEditShowTimePicker(false);
    setEditUpdateScope('this');
    setEditSeriesIsRecurring(event.isRecurring);
    setEditSeriesRecurrenceDays(event.recurrenceDays ?? null);
    setShowEditModal(true);
  }

  async function handleSaveEditedAppointment() {
    if (!editingAppointmentId || isSavingEdit) return;
    const title = editTitleInput.trim();
    if (!title) {
      Alert.alert('Title required', 'Please enter an appointment title.');
      return;
    }

    try {
      setIsSavingEdit(true);
      await updateAppointment(editingAppointmentId, {
        title,
        location: editLocationInput.trim() || null,
        notes: editNotesInput.trim() || null,
        ...(editTimeReadOnly ? {} : { startsAt: editStartsAt.toISOString() }),
        sharedWithHousehold: editShareWithHousehold,
        sharedWithAllConnections: editShareWithAllConnections,
        sharedWithConnectionIds: editShareWithAllConnections ? [] : editShareConnectionIds,
        assignedToMembershipId: editAssigneeMembershipId,
        ...(editSeriesIsRecurring ? { scope: editUpdateScope } : {}),
      });
      setShowEditModal(false);
      setEditingAppointmentId(null);
      await loadAppointments();
      void loadCalendarMonth(calendarMonth, { quiet: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update appointment.';
      Alert.alert('Unable to save appointment', message);
    } finally {
      setIsSavingEdit(false);
    }
  }

  function renderEventCard(event: AppointmentRecord) {
    const starts = new Date(event.startsAt);
    const timeText = starts.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    const periodText = starts.toLocaleTimeString(undefined, { hour: 'numeric' }).includes('PM') ? 'PM' : 'AM';
    const host = appointmentHostLabel(event);
    const recurrenceLabel = event.isRecurring ? formatRecurrenceDays(event.recurrenceDays) ?? 'Repeating' : null;
    const accentColor = event.type === 'holiday'
      ? '#FB7185'
      : event.isExternal
        ? '#38BDF8'
        : event.isFromConnection
          ? '#14B8A6'
          : '#8B5CF6';

    const visibilityLabel = event.type === 'holiday'
      ? 'Holiday'
      : event.isExternal
        ? 'Imported'
        : event.isFromConnection
          ? 'Connection'
          : event.sharedWithHousehold
            ? 'Household'
            : 'Private';

    return (
      <View style={styles.eventCard}>
        <View style={[styles.eventAccent, { backgroundColor: accentColor }]} />
        <Pressable
          onPress={() => openAppointmentDetail(event)}
          style={styles.eventBody}
          accessibilityRole="button"
          accessibilityLabel={`View details: ${event.title}`}>
          <View style={styles.eventTitleRow}>
            <Text numberOfLines={2} ellipsizeMode="tail" style={styles.eventTitle}>
              {event.title}
            </Text>
            <Text
              style={[
                styles.visibilityBadge,
                event.type === 'holiday' || event.isExternal
                  ? styles.visibilityHoliday
                  : event.sharedWithHousehold
                    ? styles.visibilityShared
                    : styles.visibilityPrivate,
              ]}>
              {visibilityLabel}
            </Text>
          </View>
          {host ? (
            <Text numberOfLines={1} ellipsizeMode="tail" style={styles.eventOwner}>
              Owner: {host}
            </Text>
          ) : null}
          <Text numberOfLines={1} ellipsizeMode="tail" style={styles.eventSub}>
            {event.location?.trim() ? event.location : 'No location'}
          </Text>
          {recurrenceLabel ? (
            <Text numberOfLines={1} ellipsizeMode="tail" style={styles.eventRecurrence}>
              Repeats: {recurrenceLabel}
            </Text>
          ) : null}
          <Text numberOfLines={2} ellipsizeMode="tail" style={styles.eventNotes}>
            {event.notes?.trim() ? event.notes : 'No notes'}
          </Text>
          <Text style={styles.eventTapHint}>Tap for chat, tasks &amp; invites</Text>
        </Pressable>
        <View style={styles.eventTimeWrap}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={styles.eventTime}>
            {timeText}
          </Text>
          <Text style={styles.eventPeriod}>{periodText}</Text>
          <View style={styles.eventActions}>
            {!event.isFromConnection ? (
              <Fragment>
                <Pressable hitSlop={8} onPress={() => openEditAppointment(event)} style={styles.iconAction}>
                  <MaterialIcons name="edit" size={16} color="#9FB0D6" />
                </Pressable>
                <Pressable
                  hitSlop={8}
                  onPress={() => requestDeleteAppointment(event)}
                  disabled={deletingAppointmentId === event.id}
                  style={styles.iconAction}>
                  <MaterialIcons
                    name={deletingAppointmentId === event.id ? 'hourglass-empty' : 'delete-outline'}
                    size={16}
                    color="#F87171"
                  />
                </Pressable>
              </Fragment>
            ) : null}
          </View>
        </View>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing || (plannerView === 'calendar' && calendarLoading)}
            onRefresh={() => {
              if (plannerView === 'calendar') {
                void loadCalendarMonth(calendarMonth);
              } else {
                void loadAppointments({ asRefresh: true });
              }
            }}
            tintColor={theme.textSecondary}
            colors={[theme.brand]}
          />
        }>
        <View style={styles.headerBlock}>
          <View style={styles.headerTopRow}>
            <View style={styles.headerTitleCol}>
              <Text style={styles.title}>Calendar</Text>
              <Text style={styles.subtitle}>Appointments</Text>
            </View>
            <Pressable
              onPress={() => {
                if (!isSubscribed) {
                  Alert.alert(
                    'Garaa+',
                    'Calendar sync is included with Garaa+. Subscribe to unlock it for your household.',
                    [
                      { text: 'Not now', style: 'cancel' },
                      { text: 'View plans', onPress: () => router.push('/subscribe') },
                    ]
                  );
                  return;
                }
                router.push('/calendar-settings');
              }}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Calendar subscriptions, holidays, and export"
              style={styles.plannerSettingsBtn}>
              <MaterialIcons name="sync" size={22} color="#FCD34D" />
            </Pressable>
            <View style={styles.viewToggle}>
              <Pressable
                onPress={() => setPlannerView('list')}
                style={[styles.viewToggleBtn, plannerView === 'list' && styles.viewToggleBtnActive]}
                accessibilityRole="button"
                accessibilityLabel="List view">
                <MaterialIcons name="view-list" size={20} color={plannerView === 'list' ? '#FCD34D' : '#6F7B9A'} />
              </Pressable>
              <Pressable
                onPress={() => {
                  setPlannerView('calendar');
                  const t = startOfToday();
                  setCalendarMonth(startOfMonth(t));
                  setSelectedDayKey(localYmd(t));
                }}
                style={[styles.viewToggleBtn, plannerView === 'calendar' && styles.viewToggleBtnActive]}
                accessibilityRole="button"
                accessibilityLabel="Calendar view">
                <MaterialIcons
                  name="calendar-month"
                  size={20}
                  color={plannerView === 'calendar' ? '#FCD34D' : '#6F7B9A'}
                />
              </Pressable>
            </View>
          </View>
          <View style={styles.headerAddRow}>
            <Pressable
              style={styles.addButton}
              onPress={() => {
                setAssigneeMembershipId(null);
                setShareWithHousehold(false);
                setShareWithAllConnections(false);
                setShareConnectionIds([]);
                setAppointmentRepeats(false);
                setAppointmentRecurrenceCountInput('1');
                setAppointmentRecurrenceUnit('weeks');
                setCreateReminderCustom(false);
                setCreateReminderRows([{ id: newReminderRowId(), amount: '15', unit: 'minutes' }]);
                setShowAddModal(true);
              }}>
              <MaterialIcons name="add" size={16} color="#151B2E" />
              <Text style={styles.addButtonText}>Appointment</Text>
            </Pressable>
          </View>
        </View>

        {plannerView === 'list' ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filtersRow}>
            {[
              { key: 'all', label: 'All' },
              { key: 'today', label: 'Today' },
              { key: 'tomorrow', label: 'Tomorrow' },
              { key: 'week', label: 'This week' },
              { key: 'month', label: '30 days' },
              { key: 'past', label: 'Past' },
            ].map((filter) => (
              <Pressable
                key={filter.key}
                onPress={() => setDueFilter(filter.key as DueFilter)}
                style={[styles.filterChip, dueFilter === filter.key && styles.filterChipActive]}>
                <Text style={[styles.filterText, dueFilter === filter.key && styles.filterTextActive]}>{filter.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}

        {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}
        {isLoading ? <Text style={styles.metaText}>Loading appointments...</Text> : null}
        {plannerView === 'list' && !isLoading && groupedByDay.length === 0 ? (
          <Text style={styles.metaText}>No appointments for this filter.</Text>
        ) : null}

        {plannerView === 'list'
          ? groupedByDay.map((group) => (
              <View key={String(group.sort)} style={styles.groupWrap}>
                <Text style={styles.section}>{group.label}</Text>
                {group.items.map((event) => (
                  <Fragment key={event.id}>{renderEventCard(event)}</Fragment>
                ))}
              </View>
            ))
          : null}

        {plannerView === 'calendar' ? (
          <>
            {calendarLoading ? <Text style={styles.metaText}>Loading this month…</Text> : null}
            <View style={styles.calCard}>
              <View style={styles.calNav}>
                <Pressable onPress={goCalendarPrevMonth} style={styles.calNavBtn} accessibilityLabel="Previous month">
                  <MaterialIcons name="chevron-left" size={26} color="#CBD5E1" />
                </Pressable>
                <Text style={styles.calNavTitle} numberOfLines={1}>
                  {calendarMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
                </Text>
                <Pressable onPress={goCalendarNextMonth} style={styles.calNavBtn} accessibilityLabel="Next month">
                  <MaterialIcons name="chevron-right" size={26} color="#CBD5E1" />
                </Pressable>
              </View>
              <View style={styles.calWeekRow}>
                {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((w, i) => (
                  <Text key={`${i}-${w}`} style={styles.calWeekLabel}>
                    {w}
                  </Text>
                ))}
              </View>
              <View style={styles.calGrid}>
                {calendarCells.map((cell, idx) =>
                  cell.type === 'empty' ? (
                    <View key={`cal-empty-${idx}`} style={styles.calDayCellEmpty} />
                  ) : (
                    <Pressable
                      key={cell.key}
                      onPress={() => setSelectedDayKey(cell.key)}
                      style={[
                        styles.calDayCell,
                        cell.isToday && styles.calDayCellToday,
                        selectedDayKey === cell.key && styles.calDayCellSelected,
                      ]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: selectedDayKey === cell.key }}
                      accessibilityHint={
                        calendarMonthDayKeys.has(cell.key)
                          ? 'Appointments scheduled this day'
                          : 'No appointments this day'
                      }
                      accessibilityLabel={`Day ${cell.day}`}>
                      <Text style={styles.calDayNum}>{cell.day}</Text>
                      {calendarMonthDayKeys.has(cell.key) ? <View style={styles.calDot} /> : <View style={styles.calDotPlaceholder} />}
                    </Pressable>
                  )
                )}
              </View>
            </View>

            <Text style={styles.section}>
              {parseLocalYmd(selectedDayKey).toLocaleDateString(undefined, {
                weekday: 'long',
                month: 'long',
                day: 'numeric',
              })}
            </Text>
            {!calendarLoading && appointmentsForSelectedCalendarDay.length === 0 ? (
              <Text style={styles.metaText}>No appointments on this day.</Text>
            ) : null}
            <View style={styles.calDayList}>
              {appointmentsForSelectedCalendarDay.map((event) => (
                <Fragment key={event.id}>{renderEventCard(event)}</Fragment>
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>

      <Modal animationType="fade" transparent visible={showAddModal} onRequestClose={() => setShowAddModal(false)}>
        <Pressable style={styles.modalBackdrop} onPress={Keyboard.dismiss}>
          <Pressable style={styles.modalCard} onPress={Keyboard.dismiss}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.modalScrollContent}>
              <Text style={styles.modalTitle}>Add Appointment</Text>
              <TextInput
                autoFocus
                onChangeText={setTitleInput}
                placeholder="Title"
                placeholderTextColor="#6F7B9A"
                style={styles.modalInput}
                value={titleInput}
              />
              <TextInput
                onChangeText={setLocationInput}
                placeholder="Location"
                placeholderTextColor="#6F7B9A"
                style={styles.modalInput}
                value={locationInput}
              />
              <TextInput
                multiline
                onChangeText={setNotesInput}
                placeholder="Notes (optional)"
                placeholderTextColor="#6F7B9A"
                style={styles.modalTextArea}
                textAlignVertical="top"
                value={notesInput}
              />

              <Text style={styles.fieldLabel}>Starts</Text>
              <View style={styles.dateRow}>
                <Pressable onPress={() => setShowDatePicker(true)} style={styles.dateBtn}>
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
                <Pressable onPress={() => setShowTimePicker(true)} style={styles.dateBtn}>
                  <MaterialIcons name="schedule" size={14} color="#CBD5E1" />
                  <Text style={styles.dateBtnText}>
                    {startsAt.toLocaleTimeString(undefined, {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </Text>
                </Pressable>
              </View>

              {showDatePicker ? (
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
              {showTimePicker ? (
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

              {!shareWithAllConnections && acceptedConnections.length > 0 ? (
                <>
                  <Text style={styles.fieldLabel}>Share with specific connections</Text>
                  {acceptedConnections.map((c) => (
                    <Pressable
                      key={c.id}
                      onPress={() => toggleShareConnectionId(c.id, false)}
                      style={styles.connPickRow}>
                      <MaterialIcons
                        name={shareConnectionIds.includes(c.id) ? 'check-box' : 'check-box-outline-blank'}
                        size={22}
                        color={shareConnectionIds.includes(c.id) ? '#5EEAD4' : '#6B7280'}
                      />
                      <Text style={styles.connPickLabel}>{c.connectedHousehold.name}</Text>
                    </Pressable>
                  ))}
                </>
              ) : null}

              <AssigneePicker
                label="Assign to"
                members={members}
                selectedMembershipId={assigneeMembershipId}
                onSelect={setAssigneeMembershipId}
                isLoading={isLoadingMembers}
              />

              <View style={styles.shareRow}>
                <View style={styles.shareRowText}>
                  <Text style={styles.fieldLabel}>Repeat</Text>
                  <Text style={styles.shareHint}>Choose how often this slot repeats.</Text>
                </View>
                <Switch
                  value={appointmentRepeats}
                  onValueChange={setAppointmentRepeats}
                  trackColor={{ false: '#374151', true: '#854d0e' }}
                  thumbColor={appointmentRepeats ? '#FCD34D' : '#9CA3AF'}
                />
              </View>
              {appointmentRepeats ? (
                <RecurrenceIntervalEditor
                  countInput={appointmentRecurrenceCountInput}
                  onChangeCount={setAppointmentRecurrenceCountInput}
                  unit={appointmentRecurrenceUnit}
                  onChangeUnit={setAppointmentRecurrenceUnit}
                />
              ) : null}

              <PerAppointmentReminderEditor
                customEnabled={createReminderCustom}
                onCustomEnabledChange={setCreateReminderCustom}
                rows={createReminderRows}
                onRowsChange={setCreateReminderRows}
              />

              <View style={styles.modalActions}>
                <Pressable onPress={() => setShowAddModal(false)} style={styles.modalCancelBtn}>
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </Pressable>
                <Pressable onPress={() => void handleCreateAppointment()} style={styles.modalAddBtn}>
                  <Text style={styles.modalAddText}>{isCreating ? 'Adding...' : 'Add'}</Text>
                </Pressable>
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        animationType="fade"
        transparent
        visible={showEditModal}
        onRequestClose={() => {
          setShowEditModal(false);
          setEditingAppointmentId(null);
          setEditTimeReadOnly(false);
        }}>
        <Pressable style={styles.modalBackdrop} onPress={Keyboard.dismiss}>
          <Pressable style={styles.modalCard} onPress={Keyboard.dismiss}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.modalScrollContent}>
              <Text style={styles.modalTitle}>Edit appointment</Text>
              <TextInput
                onChangeText={setEditTitleInput}
                placeholder="Title"
                placeholderTextColor="#6F7B9A"
                style={styles.modalInput}
                value={editTitleInput}
              />
              <TextInput
                onChangeText={setEditLocationInput}
                placeholder="Location"
                placeholderTextColor="#6F7B9A"
                style={styles.modalInput}
                value={editLocationInput}
              />
              <TextInput
                multiline
                onChangeText={setEditNotesInput}
                placeholder="Notes (optional)"
                placeholderTextColor="#6F7B9A"
                style={styles.modalTextArea}
                textAlignVertical="top"
                value={editNotesInput}
              />

              <Text style={styles.fieldLabel}>Starts</Text>
              {editTimeReadOnly ? (
                <Text style={styles.editScheduleLockedHint}>
                  Time comes from your subscribed calendar. Change details here, or edit the source calendar — start time
                  updates aren&apos;t applied for imported events.
                </Text>
              ) : null}
              <View style={styles.dateRow}>
                <Pressable
                  onPress={() => !editTimeReadOnly && setEditShowDatePicker(true)}
                  disabled={editTimeReadOnly}
                  style={[styles.dateBtn, editTimeReadOnly && styles.dateBtnDisabled]}>
                  <MaterialIcons name="calendar-today" size={14} color="#CBD5E1" />
                  <Text style={styles.dateBtnText}>
                    {editStartsAt.toLocaleDateString(undefined, {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => !editTimeReadOnly && setEditShowTimePicker(true)}
                  disabled={editTimeReadOnly}
                  style={[styles.dateBtn, editTimeReadOnly && styles.dateBtnDisabled]}>
                  <MaterialIcons name="schedule" size={14} color="#CBD5E1" />
                  <Text style={styles.dateBtnText}>
                    {editStartsAt.toLocaleTimeString(undefined, {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </Text>
                </Pressable>
              </View>

              {editShowDatePicker && !editTimeReadOnly ? (
                <DateTimePicker
                  value={editStartsAt}
                  mode="date"
                  display="default"
                  onChange={(_event: DateTimePickerEvent, selectedDate?: Date) => {
                    if (Platform.OS === 'android') {
                      setEditShowDatePicker(false);
                    }
                    if (!selectedDate) return;
                    const updated = new Date(editStartsAt);
                    updated.setFullYear(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate());
                    setEditStartsAt(updated);
                  }}
                />
              ) : null}
              {editShowTimePicker && !editTimeReadOnly ? (
                <DateTimePicker
                  value={editStartsAt}
                  mode="time"
                  display="default"
                  onChange={(_event: DateTimePickerEvent, selectedTime?: Date) => {
                    if (Platform.OS === 'android') {
                      setEditShowTimePicker(false);
                    }
                    if (!selectedTime) return;
                    const updated = new Date(editStartsAt);
                    updated.setHours(selectedTime.getHours(), selectedTime.getMinutes(), 0, 0);
                    setEditStartsAt(updated);
                  }}
                />
              ) : null}

              <View style={styles.shareRow}>
                <View style={styles.shareRowText}>
                  <Text style={styles.fieldLabel}>Share with household</Text>
                  <Text style={styles.shareHint}>When off, only you see this appointment.</Text>
                </View>
                <Switch
                  value={editShareWithHousehold}
                  onValueChange={setEditShareWithHousehold}
                  trackColor={{ false: '#374151', true: '#854d0e' }}
                  thumbColor={editShareWithHousehold ? '#FCD34D' : '#9CA3AF'}
                />
              </View>

              <View style={styles.shareRow}>
                <View style={styles.shareRowText}>
                  <Text style={styles.fieldLabel}>Share with all connections</Text>
                  <Text style={styles.shareHint}>Visible to every connected household.</Text>
                </View>
                <Switch
                  value={editShareWithAllConnections}
                  onValueChange={(v: boolean) => {
                    setEditShareWithAllConnections(v);
                    if (v) setEditShareConnectionIds([]);
                  }}
                  trackColor={{ false: '#374151', true: '#115e59' }}
                  thumbColor={editShareWithAllConnections ? '#5EEAD4' : '#9CA3AF'}
                />
              </View>

              {!editShareWithAllConnections && acceptedConnections.length > 0 ? (
                <>
                  <Text style={styles.fieldLabel}>Share with specific connections</Text>
                  {acceptedConnections.map((c) => (
                    <Pressable
                      key={c.id}
                      onPress={() => toggleShareConnectionId(c.id, true)}
                      style={styles.connPickRow}>
                      <MaterialIcons
                        name={editShareConnectionIds.includes(c.id) ? 'check-box' : 'check-box-outline-blank'}
                        size={22}
                        color={editShareConnectionIds.includes(c.id) ? '#5EEAD4' : '#6B7280'}
                      />
                      <Text style={styles.connPickLabel}>{c.connectedHousehold.name}</Text>
                    </Pressable>
                  ))}
                </>
              ) : null}

              <AssigneePicker
                label="Assign to"
                members={members}
                selectedMembershipId={editAssigneeMembershipId}
                onSelect={setEditAssigneeMembershipId}
                isLoading={isLoadingMembers}
              />

              {editSeriesIsRecurring ? (
                <>
                  <Text style={styles.fieldLabel}>Recurrence</Text>
                  <Text style={styles.editRecurrenceHint}>
                    {formatRecurrenceDays(editSeriesRecurrenceDays) ?? 'Repeating'} — interval can’t be changed here;
                    delete and recreate if needed.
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
                        onPress={() => setEditUpdateScope(key)}
                        style={[styles.scopePill, editUpdateScope === key && styles.scopePillActive]}>
                        <Text
                          style={[styles.scopePillText, editUpdateScope === key && styles.scopePillTextActive]}>
                          {label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : null}

              <View style={styles.modalActions}>
                <Pressable
                  onPress={() => {
                    setShowEditModal(false);
                    setEditingAppointmentId(null);
                    setEditTimeReadOnly(false);
                  }}
                  style={styles.modalCancelBtn}>
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={() => void handleSaveEditedAppointment()}
                  style={styles.modalAddBtn}
                  disabled={isSavingEdit}>
                  <Text style={styles.modalAddText}>{isSavingEdit ? 'Saving…' : 'Save'}</Text>
                </Pressable>
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: '#060A13' },
    content: {
      padding: spacing.md,
      backgroundColor: '#0C1324',
      margin: spacing.sm,
      borderRadius: 30,
      borderWidth: 1,
      borderColor: '#1A2440',
      gap: spacing.md,
    },
    headerBlock: {
      gap: spacing.sm,
    },
    headerTopRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    headerTitleCol: {
      flex: 1,
      minWidth: 0,
    },
    plannerSettingsBtn: {
      alignSelf: 'center',
      padding: 6,
      marginRight: 4,
    },
    headerAddRow: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
    },
    viewToggle: {
      flexDirection: 'row',
      borderRadius: 12,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      overflow: 'hidden',
    },
    viewToggleBtn: {
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    viewToggleBtnActive: {
      backgroundColor: '#2A2208',
    },
    title: { color: theme.textPrimary, fontSize: 39, fontWeight: '700' },
    subtitle: { color: '#6F7B9A', fontSize: 14, marginTop: -4 },
    addButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: '#FCD34D',
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    addButtonText: {
      color: '#151B2E',
      fontSize: 12,
      fontWeight: '800',
    },
    filtersRow: {
      flexDirection: 'row',
      gap: spacing.xs,
      marginBottom: spacing.xs,
    },
    filterChip: {
      borderRadius: 999,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    filterChipActive: {
      borderColor: '#FCD34D',
      backgroundColor: '#2A2208',
    },
    filterText: {
      color: '#CBD5E1',
      fontSize: 12,
      fontWeight: '700',
    },
    filterTextActive: {
      color: '#FCD34D',
    },
    groupWrap: {
      gap: spacing.xs,
      marginBottom: spacing.sm,
    },
    section: { color: '#9FB0D6', fontSize: 22, fontWeight: '700', marginTop: spacing.xs },
    eventCard: {
      backgroundColor: '#1A233B',
      borderRadius: 14,
      padding: spacing.sm,
      flexDirection: 'row',
      alignItems: 'stretch',
      gap: spacing.sm,
    },
    eventAccent: { width: 4, alignSelf: 'stretch', borderRadius: 6 },
    eventBody: { flex: 1, minWidth: 0, gap: 3, justifyContent: 'center' },
    eventTitleRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      flexWrap: 'wrap',
    },
    eventTitle: { color: theme.textPrimary, fontSize: 17, fontWeight: '700', lineHeight: 22, flex: 1, minWidth: 120 },
    visibilityBadge: {
      fontSize: 10,
      fontWeight: '800',
      textTransform: 'uppercase',
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
      overflow: 'hidden',
    },
    visibilityShared: {
      color: '#A78BFA',
      backgroundColor: 'rgba(139, 92, 246, 0.2)',
    },
    visibilityPrivate: {
      color: '#9CA3AF',
      backgroundColor: 'rgba(148, 163, 184, 0.15)',
    },
    visibilityHoliday: {
      color: '#FECDD3',
      backgroundColor: 'rgba(251, 113, 133, 0.22)',
    },
    eventOwner: { color: '#C4B5FD', fontSize: 12, fontWeight: '600' },
    eventSub: { color: '#9FB0D6', fontSize: 12 },
    eventRecurrence: { color: '#A78BFA', fontSize: 11, fontWeight: '600', marginTop: 2 },
    eventNotes: { color: '#6F7B9A', fontSize: 11 },
    eventTapHint: { color: '#5C657A', fontSize: 10, fontWeight: '600', marginTop: 4 },
    eventTimeWrap: { width: 74, alignItems: 'flex-end', justifyContent: 'center', gap: 4 },
    eventTime: {
      color: theme.textPrimary,
      fontSize: 26,
      fontWeight: '700',
      lineHeight: 28,
      textAlign: 'right',
      includeFontPadding: false,
    },
    eventPeriod: { color: '#6F7B9A', fontSize: 12, textTransform: 'uppercase' },
    eventActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      marginTop: 4,
    },
    iconAction: {
      width: 28,
      height: 28,
      alignItems: 'center',
      justifyContent: 'center',
    },
    shareRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginTop: 4,
    },
    shareRowText: { flex: 1 },
    shareHint: { color: '#6F7B9A', fontSize: 11, marginTop: 2 },
    connPickRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: 8,
    },
    connPickLabel: { color: theme.textPrimary, fontSize: 14, flex: 1 },
    editRecurrenceHint: {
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
    metaText: {
      color: '#8E95B0',
      fontSize: 12,
    },
    errorText: {
      color: theme.danger,
      fontSize: 12,
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(2, 6, 23, 0.74)',
      justifyContent: 'center',
      padding: spacing.md,
    },
    modalCard: {
      borderRadius: 18,
      borderWidth: 1,
      borderColor: '#28314A',
      backgroundColor: '#0C1324',
      padding: spacing.md,
      maxHeight: '88%',
    },
    modalScrollContent: {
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
    modalTextArea: {
      minHeight: 72,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#0F1527',
      color: '#F0F2F8',
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    fieldLabel: {
      color: '#8E95B0',
      fontSize: 12,
      fontWeight: '700',
      marginTop: 2,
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
    editScheduleLockedHint: {
      color: '#93C5FD',
      fontSize: 11,
      lineHeight: 15,
      marginBottom: 4,
    },
    modalActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: spacing.sm,
      marginTop: spacing.xs,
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
    modalCancelText: {
      color: '#B7C3E0',
      fontWeight: '700',
      fontSize: 13,
    },
    modalAddBtn: {
      height: 38,
      paddingHorizontal: 14,
      borderRadius: 10,
      backgroundColor: '#FCD34D',
      justifyContent: 'center',
      alignItems: 'center',
    },
    modalAddText: {
      color: '#111827',
      fontWeight: '800',
      fontSize: 13,
    },
    calCard: {
      borderRadius: 16,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      padding: spacing.sm,
      marginBottom: spacing.sm,
    },
    calNav: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.sm,
    },
    calNavBtn: {
      padding: 4,
      minWidth: 36,
      alignItems: 'center',
    },
    calNavTitle: {
      flex: 1,
      textAlign: 'center',
      color: theme.textPrimary,
      fontSize: 17,
      fontWeight: '800',
    },
    calWeekRow: {
      flexDirection: 'row',
      marginBottom: 4,
    },
    calWeekLabel: {
      width: '14.28%',
      textAlign: 'center',
      color: '#6F7B9A',
      fontSize: 11,
      fontWeight: '700',
    },
    calGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
    },
    calDayCellEmpty: {
      width: '14.28%',
      paddingVertical: 8,
    },
    calDayCell: {
      width: '14.28%',
      aspectRatio: 1,
      maxHeight: 52,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 10,
      marginBottom: 4,
    },
    calDayCellToday: {
      borderWidth: 1,
      borderColor: '#FCD34D',
    },
    calDayCellSelected: {
      backgroundColor: 'rgba(252, 211, 77, 0.18)',
    },
    calDayNum: {
      color: theme.textPrimary,
      fontSize: 14,
      fontWeight: '700',
    },
    calDot: {
      width: 5,
      height: 5,
      borderRadius: 3,
      backgroundColor: '#8B5CF6',
      marginTop: 3,
    },
    calDotPlaceholder: {
      height: 8,
      marginTop: 3,
    },
    calDayList: {
      gap: spacing.xs,
    },
  });
