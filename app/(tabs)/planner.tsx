import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect, useRouter } from 'expo-router';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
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
import { AddCalendarModal } from '@/components/add-calendar-modal';
import { AssigneePicker } from '@/src/components/AssigneePicker';
import { CreateTaskFormModal, type CreateTaskFormSubmitPayload } from '@/src/components/CreateTaskFormModal';
import { ConnectionSearchFlatList } from '@/src/components/ConnectionSearchFlatList';
import { PerAppointmentReminderEditor } from '@/src/components/PerAppointmentReminderEditor';
import { RecurrenceIntervalEditor } from '@/src/components/RecurrenceIntervalEditor';
import { useAppTheme } from '@/src/design-system/theme';
import { spacing } from '@/src/design-system/tokens';
import { ApiError } from '@/src/services/api';
import { listCalendarSubscriptions, syncCalendarSubscription } from '@/src/services/calendar-subscriptions-api';
import {
  cancelAppointment,
  createAppointment,
  deleteAppointment,
  type AppointmentRecord,
} from '@/src/services/appointments-api';
import type { HouseholdConnectionRecord } from '@/src/services/connections-api';
import { listHouseholdMembers, type MemberOption } from '@/src/services/members-api';
import { listUserAppointments } from '@/src/services/user-appointments-api';
import {
  newReminderRowId,
  reminderRowsToSortedMinutesForAppointment,
  type ReminderIntervalRow,
} from '@/src/services/notification-reminder-utils';
import { completeTask, createQuickTask, listTasks, type TaskRecord } from '@/src/services/tasks-api';
import {
  formatRecurrenceDays,
  parseRecurrenceInterval,
  type RecurrenceIntervalUnit,
  type RecurrenceScope,
} from '@/src/utils/recurrence';
import { useSubscription } from '@/src/subscription/subscription-context';
import { useRequestGeneration } from '@/src/utils/request-generation';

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

/** When `endsAt` is missing, treat event as this long after start for “happening now”. */
const DEFAULT_ACTIVE_END_OFFSET_MS = 60 * 60 * 1000;

function appointmentEndDate(a: AppointmentRecord): Date {
  const start = new Date(a.startsAt);
  if (Number.isNaN(start.getTime())) return start;
  if (a.endsAt) {
    const end = new Date(a.endsAt);
    if (!Number.isNaN(end.getTime()) && end.getTime() > start.getTime()) return end;
  }
  return new Date(start.getTime() + DEFAULT_ACTIVE_END_OFFSET_MS);
}

function isAppointmentActiveNow(a: AppointmentRecord, now: Date): boolean {
  if (a.status === 'cancelled') return false;
  const start = new Date(a.startsAt);
  if (Number.isNaN(start.getTime())) return false;
  const end = appointmentEndDate(a);
  const t = now.getTime();
  return t >= start.getTime() && t <= end.getTime();
}

function labelForPlannerDay(date: Date): string {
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
  return label;
}

type TimelineDayItem =
  | { kind: 'appointment'; event: AppointmentRecord }
  | { kind: 'task'; task: TaskRecord };

export default function PlannerScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const { householdId, user } = useAuth();
  const { isSubscribed, backendLoaded } = useSubscription();
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [dueFilter, setDueFilter] = useState<DueFilter>('week');
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showCreateChooser, setShowCreateChooser] = useState(false);
  const [syncAllCalendarsBusy, setSyncAllCalendarsBusy] = useState(false);
  const [showAddIcsModal, setShowAddIcsModal] = useState(false);
  const [showAddTaskModal, setShowAddTaskModal] = useState(false);
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [titleInput, setTitleInput] = useState('');
  const [locationInput, setLocationInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [startsAt, setStartsAt] = useState<Date>(getDefaultStartDate());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [deletingAppointmentId, setDeletingAppointmentId] = useState<string | null>(null);
  const [cancellingAppointmentId, setCancellingAppointmentId] = useState<string | null>(null);
  const [assigneeMembershipId, setAssigneeMembershipId] = useState<string | null>(null);
  const [shareWithHousehold, setShareWithHousehold] = useState(false);
  const [shareWithAllConnections, setShareWithAllConnections] = useState(false);
  const [shareConnectionIds, setShareConnectionIds] = useState<string[]>([]);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [isLoadingMembers, setIsLoadingMembers] = useState(false);
  const [appointmentRepeats, setAppointmentRepeats] = useState(false);
  const [appointmentRecurrenceCountInput, setAppointmentRecurrenceCountInput] = useState('1');
  const [appointmentRecurrenceUnit, setAppointmentRecurrenceUnit] = useState<RecurrenceIntervalUnit>('weeks');
  const [createReminderCustom, setCreateReminderCustom] = useState(false);
  const [createReminderRows, setCreateReminderRows] = useState<ReminderIntervalRow[]>(() => [
    { id: newReminderRowId(), amount: '15', unit: 'minutes' },
  ]);
  const [plannerView, setPlannerView] = useState<'list' | 'calendar'>('list');
  const [calendarMonth, setCalendarMonth] = useState<Date>(() => startOfMonth(startOfToday()));
  const [selectedDayKey, setSelectedDayKey] = useState<string>(() => localYmd(startOfToday()));
  const [calendarMonthAppointments, setCalendarMonthAppointments] = useState<AppointmentRecord[]>([]);
  /** Tasks with a due date in the visible calendar month (pending / in progress). */
  const [calendarMonthTasks, setCalendarMonthTasks] = useState<TaskRecord[]>([]);
  const [calendarLoading, setCalendarLoading] = useState(false);
  /** Pending / in-progress tasks for list + filters (loaded with appointments). */
  const [timelineTasks, setTimelineTasks] = useState<TaskRecord[]>([]);
  const [completingPlannerTaskId, setCompletingPlannerTaskId] = useState<string | null>(null);
  const [plannerNow, setPlannerNow] = useState(() => new Date());
  /** Drop stale month responses if the user switches months quickly. */
  const calendarMonthRequestGen = useRef(0);
  const calendarMonthInflightRef = useRef<{ key: string; promise: Promise<void> } | null>(null);
  const listReq = useRequestGeneration();
  const modalMembersReq = useRequestGeneration();
  const householdIdRef = useRef(householdId);
  householdIdRef.current = householdId ?? null;

  useEffect(() => {
    const t = setInterval(() => setPlannerNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  const loadAppointments = useCallback(async (opts?: { asRefresh?: boolean }) => {
    const asRefresh = opts?.asRefresh ?? false;
    const gen = listReq.next();
    try {
      if (asRefresh) setRefreshing(true);
      else setIsLoading(true);
      if (listReq.isCurrent(gen)) {
        setErrorMessage(null);
      }
      const [list, taskList] = await Promise.all([
        listUserAppointments({ perPage: 500 }),
        listTasks({ perPage: 500 }).catch(() => [] as TaskRecord[]),
      ]);
      if (!listReq.isCurrent(gen)) return;
      setAppointments(list);
      setTimelineTasks(taskList.filter((t) => t.status === 'pending' || t.status === 'in_progress'));
    } catch (error) {
      if (!listReq.isCurrent(gen)) return;
      const message = error instanceof Error ? error.message : 'Failed to load appointments.';
      setErrorMessage(message);
    } finally {
      if (listReq.isCurrent(gen)) {
        if (asRefresh) setRefreshing(false);
        setIsLoading(false);
      }
    }
  }, [listReq]);

  const loadCalendarMonth = useCallback(async (month: Date, opts?: { quiet?: boolean }) => {
    const y = month.getFullYear();
    const m = month.getMonth();
    const key = `${y}-${m}`;
    const existing = calendarMonthInflightRef.current;
    if (existing?.key === key) {
      return existing.promise;
    }

    const from = new Date(y, m, 1, 0, 0, 0, 0);
    const to = new Date(y, m + 1, 0, 23, 59, 59, 999);
    const quiet = opts?.quiet ?? false;
    const gen = ++calendarMonthRequestGen.current;

    const work = (async () => {
      try {
        if (!quiet) setCalendarLoading(true);
        if (gen === calendarMonthRequestGen.current) {
          setErrorMessage(null);
        }
        const fromIso = from.toISOString();
        const toIso = to.toISOString();
        const [list, taskList] = await Promise.all([
          listUserAppointments({
            from: fromIso,
            to: toIso,
            perPage: 500,
          }),
          listTasks({
            dueFrom: fromIso,
            dueTo: toIso,
            perPage: 500,
          }).catch(() => [] as TaskRecord[]),
        ]);
        if (gen !== calendarMonthRequestGen.current) return;
        setCalendarMonthAppointments(list);
        setCalendarMonthTasks(
          taskList.filter((t) => t.status === 'pending' || t.status === 'in_progress')
        );
      } catch (error) {
        if (gen !== calendarMonthRequestGen.current) return;
        const message = error instanceof Error ? error.message : 'Failed to load appointments for this month.';
        setErrorMessage(message);
        setCalendarMonthAppointments([]);
        setCalendarMonthTasks([]);
      } finally {
        if (gen === calendarMonthRequestGen.current && !quiet) {
          setCalendarLoading(false);
        }
      }
    })();

    calendarMonthInflightRef.current = { key, promise: work };
    void work.finally(() => {
      if (calendarMonthInflightRef.current?.promise === work) {
        calendarMonthInflightRef.current = null;
      }
    });
    return work;
  }, []);

  const loadAppointmentsRef = useRef(loadAppointments);
  loadAppointmentsRef.current = loadAppointments;
  const loadCalendarMonthRef = useRef(loadCalendarMonth);
  loadCalendarMonthRef.current = loadCalendarMonth;
  const plannerViewRef = useRef(plannerView);
  plannerViewRef.current = plannerView;
  const calendarMonthRef = useRef(calendarMonth);
  calendarMonthRef.current = calendarMonth;

  useFocusEffect(
    useCallback(() => {
      setPlannerNow(new Date());
      void loadAppointmentsRef.current({ asRefresh: true });
      if (plannerViewRef.current === 'calendar') {
        void loadCalendarMonthRef.current(calendarMonthRef.current, { quiet: true });
      }
    }, [])
  );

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
    const targetHid = householdId;
    const gen = modalMembersReq.next();
    try {
      setIsLoadingMembers(true);
      const mem = await listHouseholdMembers(targetHid);
      if (!modalMembersReq.isCurrent(gen) || householdIdRef.current !== targetHid) return;
      setMembers(mem);
    } catch (error) {
      if (modalMembersReq.isCurrent(gen) && householdIdRef.current === targetHid) {
        const message = error instanceof Error ? error.message : 'Failed to load members.';
        Alert.alert('Members', message);
      }
    } finally {
      if (modalMembersReq.isCurrent(gen) && householdIdRef.current === targetHid) {
        setIsLoadingMembers(false);
      }
    }
  }, [householdId, modalMembersReq]);

  function openPlannerAddIcsModal() {
    if (backendLoaded && !isSubscribed) {
      Alert.alert(
        'Garaa+',
        'Calendar settings are included with Garaa+. Subscribe to add calendars for your household.',
        [
          { text: 'Not now', style: 'cancel' },
          {
            text: 'View plans',
            onPress: () => router.push({ pathname: '/subscribe', params: { feature: 'calendar-settings' } }),
          },
        ]
      );
      return;
    }
    setShowAddIcsModal(true);
  }

  function confirmRefreshAllConnectedCalendars() {
    if (backendLoaded && !isSubscribed) {
      Alert.alert(
        'Garaa+',
        'Calendar settings are included with Garaa+. Subscribe to unlock it for your household.',
        [
          { text: 'Not now', style: 'cancel' },
          {
            text: 'View plans',
            onPress: () => router.push({ pathname: '/subscribe', params: { feature: 'calendar-settings' } }),
          },
        ]
      );
      return;
    }
    Alert.alert(
      'Refresh all calendars?',
      'This queues a fresh sync for every connected ICS feed (for example Google Calendar or other links you added). It does not open calendar settings.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Refresh', onPress: () => void performRefreshAllConnectedCalendars() },
      ]
    );
  }

  async function performRefreshAllConnectedCalendars() {
    if (syncAllCalendarsBusy) return;
    try {
      setSyncAllCalendarsBusy(true);
      const subs = await listCalendarSubscriptions();
      const active = subs.filter((s) => s.isActive);
      if (active.length === 0) {
        Alert.alert(
          'No connected calendars',
          'Add a calendar with the + button → Add calendar, or open Calendar settings from the menu.'
        );
        return;
      }
      const failed: string[] = [];
      for (const s of active) {
        try {
          await syncCalendarSubscription(s.id);
        } catch {
          failed.push(s.name);
        }
      }
      setPlannerNow(new Date());
      await loadAppointments({ asRefresh: true });
      if (plannerView === 'calendar') {
        await loadCalendarMonth(calendarMonth, { quiet: true });
      }
      if (failed.length > 0) {
        Alert.alert(
          'Partial refresh',
          `Some feeds could not be queued: ${failed.join(', ')}. Others were refreshed.`
        );
      } else {
        Alert.alert(
          'Refresh queued',
          `Sync jobs were queued for ${active.length} calendar${active.length === 1 ? '' : 's'}. Events update shortly.`
        );
      }
    } catch (e) {
      Alert.alert('Refresh', e instanceof Error ? e.message : 'Could not refresh calendars.');
    } finally {
      setSyncAllCalendarsBusy(false);
    }
  }

  function toggleShareConnectionId(id: string) {
    setShareConnectionIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  useEffect(() => {
    if ((!showAddModal && !showAddTaskModal) || !householdId) return;
    void loadMembersForModal();
  }, [showAddModal, showAddTaskModal, householdId, loadMembersForModal]);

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

  const filteredTasks = useMemo(() => {
    const today = startOfToday();
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);
    const dayAfterTomorrow = new Date(tomorrow);
    dayAfterTomorrow.setDate(tomorrow.getDate() + 1);
    const weekEnd = new Date(today);
    weekEnd.setDate(today.getDate() + 7);
    const monthEnd = new Date(today);
    monthEnd.setDate(today.getDate() + 30);

    return timelineTasks.filter((item) => {
      if (!item.dueAt?.trim()) return false;
      const date = new Date(item.dueAt);
      if (Number.isNaN(date.getTime())) return false;
      if (dueFilter === 'all') return true;
      if (dueFilter === 'today') return date >= today && date < tomorrow;
      if (dueFilter === 'tomorrow') return date >= tomorrow && date < dayAfterTomorrow;
      if (dueFilter === 'week') return date >= today && date < weekEnd;
      if (dueFilter === 'month') return date >= today && date < monthEnd;
      if (dueFilter === 'past') return date < today;
      return true;
    });
  }, [timelineTasks, dueFilter]);

  const groupedTimelineByDay = useMemo(() => {
    const groups = new Map<string, { label: string; sort: number; items: TimelineDayItem[] }>();

    const push = (date: Date, row: TimelineDayItem) => {
      if (Number.isNaN(date.getTime())) return;
      const key = localYmd(date);
      const label = labelForPlannerDay(date);
      const sort = parseLocalYmd(key).getTime();
      const existing = groups.get(key);
      if (existing) {
        existing.items.push(row);
      } else {
        groups.set(key, { label, sort, items: [row] });
      }
    };

    for (const item of filteredAppointments) {
      push(new Date(item.startsAt), { kind: 'appointment', event: item });
    }
    for (const task of filteredTasks) {
      push(new Date(task.dueAt!), { kind: 'task', task });
    }

    for (const g of groups.values()) {
      g.items.sort((a, b) => {
        const ta =
          a.kind === 'appointment' ? new Date(a.event.startsAt).getTime() : new Date(a.task.dueAt!).getTime();
        const tb =
          b.kind === 'appointment' ? new Date(b.event.startsAt).getTime() : new Date(b.task.dueAt!).getTime();
        return ta - tb;
      });
    }

    return Array.from(groups.values()).sort((a, b) => a.sort - b.sort);
  }, [filteredAppointments, filteredTasks]);

  const happeningNowAppointments = useMemo(() => {
    return appointments.filter((a) => isAppointmentActiveNow(a, plannerNow));
  }, [appointments, plannerNow]);

  const happeningNowIdSet = useMemo(
    () => new Set(happeningNowAppointments.map((a) => a.id)),
    [happeningNowAppointments]
  );

  const groupedByDayForList = useMemo(() => {
    return groupedTimelineByDay
      .map((g) => ({
        ...g,
        items: g.items.filter((row) => {
          if (row.kind === 'task') return true;
          return !happeningNowIdSet.has(row.event.id);
        }),
      }))
      .filter((g) => g.items.length > 0);
  }, [groupedTimelineByDay, happeningNowIdSet]);

  const calendarMonthDayKeys = useMemo(() => {
    const set = new Set<string>();
    for (const item of calendarMonthAppointments) {
      const date = new Date(item.startsAt);
      if (Number.isNaN(date.getTime())) continue;
      set.add(localYmd(date));
    }
    for (const t of calendarMonthTasks) {
      if (!t.dueAt?.trim()) continue;
      const date = new Date(t.dueAt);
      if (Number.isNaN(date.getTime())) continue;
      set.add(localYmd(date));
    }
    return set;
  }, [calendarMonthAppointments, calendarMonthTasks]);

  const appointmentsForSelectedCalendarDay = useMemo(() => {
    return calendarMonthAppointments
      .filter((item) => {
        const date = new Date(item.startsAt);
        if (Number.isNaN(date.getTime())) return false;
        return localYmd(date) === selectedDayKey;
      })
      .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  }, [calendarMonthAppointments, selectedDayKey]);

  const appointmentsForSelectedCalendarDayDisplay = useMemo(() => {
    return appointmentsForSelectedCalendarDay.filter((a) => !happeningNowIdSet.has(a.id));
  }, [appointmentsForSelectedCalendarDay, happeningNowIdSet]);

  const tasksForSelectedCalendarDay = useMemo(() => {
    return calendarMonthTasks
      .filter((t) => {
        if (!t.dueAt?.trim()) return false;
        const date = new Date(t.dueAt);
        if (Number.isNaN(date.getTime())) return false;
        return localYmd(date) === selectedDayKey;
      })
      .sort((a, b) => new Date(a.dueAt!).getTime() - new Date(b.dueAt!).getTime());
  }, [calendarMonthTasks, selectedDayKey]);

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

  async function handleCreateTaskFromPlanner(payload: CreateTaskFormSubmitPayload) {
    if (isCreatingTask) return;
    try {
      setIsCreatingTask(true);
      await createQuickTask({
        title: payload.title,
        dueAt: payload.dueAt,
        assignedToMembershipId: payload.assignedToMembershipId,
        recurrenceDays: payload.recurrenceDays,
        isPrivate: payload.isPrivate,
      });
      setShowAddTaskModal(false);
      await loadAppointments();
      void loadCalendarMonth(calendarMonth, { quiet: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to create task.';
      Alert.alert('Unable to create task', message);
    } finally {
      setIsCreatingTask(false);
    }
  }

  function handleCompletePlannerTask(task: TaskRecord) {
    if (task.status === 'completed' || completingPlannerTaskId) return;

    const completeMessage = task.isRecurring
      ? `Mark "${task.title}" as completed? The next occurrence will appear with an updated due date.`
      : `Mark "${task.title}" as completed?`;

    Alert.alert('Complete task?', completeMessage, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Complete',
        onPress: async () => {
          try {
            setCompletingPlannerTaskId(task.id);
            await completeTask(task.id);
            await loadAppointments();
            void loadCalendarMonth(calendarMonth, { quiet: true });
          } catch (error) {
            if (error instanceof ApiError && error.status === 409) {
              Alert.alert('Complete task', 'This task is already completed.');
            } else {
              const message = error instanceof Error ? error.message : 'Failed to complete task.';
              Alert.alert('Unable to complete task', message);
            }
          } finally {
            setCompletingPlannerTaskId(null);
          }
        },
      },
    ]);
  }

  function requestDeleteAppointment(item: AppointmentRecord) {
    if (deletingAppointmentId || cancellingAppointmentId) return;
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
      Alert.alert('Delete appointment?', `Permanently remove "${item.title}"? This cannot be undone.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void runDelete() },
      ]);
      return;
    }

    Alert.alert('Delete recurring appointment?', `Permanently remove occurrences of "${item.title}".`, [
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

  function requestCancelAppointment(item: AppointmentRecord) {
    if (deletingAppointmentId || cancellingAppointmentId) return;
    if (item.isFromConnection) {
      Alert.alert('Cannot cancel', 'This appointment belongs to a connected household.');
      return;
    }
    if (item.isExternal) {
      Alert.alert(
        'Cannot cancel',
        'Events synced from an external calendar must be cancelled in the source calendar.'
      );
      return;
    }
    if (item.status === 'cancelled') {
      Alert.alert('Already cancelled', 'This event is already marked as cancelled.');
      return;
    }

    const runCancel = async (scope?: RecurrenceScope) => {
      try {
        setCancellingAppointmentId(item.id);
        await cancelAppointment(item.id, scope, {
          householdId: item.sourceHouseholdId ?? undefined,
        });
        await loadAppointments();
        void loadCalendarMonth(calendarMonth, { quiet: true });
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          Alert.alert(
            'Cannot cancel',
            'This event may be synced from another calendar or already cancelled.'
          );
        } else {
          const message = error instanceof Error ? error.message : 'Failed to cancel appointment.';
          Alert.alert('Unable to cancel', message);
        }
      } finally {
        setCancellingAppointmentId(null);
      }
    };

    if (!item.isRecurring) {
      Alert.alert('Cancel this event?', `“${item.title}” will stay visible as cancelled.`, [
        { text: 'No', style: 'cancel' },
        { text: 'Cancel event', style: 'destructive', onPress: () => void runCancel() },
      ]);
      return;
    }

    Alert.alert('Cancel recurring event?', `Choose how to cancel occurrences of “${item.title}”.`, [
      { text: 'Back', style: 'cancel' },
      { text: 'This only', onPress: () => void runCancel('this') },
      {
        text: 'More…',
        onPress: () =>
          Alert.alert('Cancel more occurrences', undefined, [
            { text: 'Back', style: 'cancel' },
            { text: 'This & future', onPress: () => void runCancel('this_and_future') },
            { text: 'Entire series', style: 'destructive', onPress: () => void runCancel('all') },
          ]),
      },
    ]);
  }

  function promptAppointmentRemoval(item: AppointmentRecord) {
    if (deletingAppointmentId || cancellingAppointmentId) return;
    if (item.isFromConnection) {
      Alert.alert('Read-only', 'Appointments from connections cannot be changed here.');
      return;
    }
    if (item.status === 'cancelled') {
      requestDeleteAppointment(item);
      return;
    }
    Alert.alert(`“${item.title}”`, 'Cancel keeps it on your calendar as cancelled. Delete removes it permanently.', [
      { text: 'Close', style: 'cancel' },
      { text: 'Cancel event', onPress: () => requestCancelAppointment(item) },
      { text: 'Delete permanently', style: 'destructive', onPress: () => requestDeleteAppointment(item) },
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
    if (event.status === 'cancelled') {
      Alert.alert('Cancelled event', 'Open the appointment to view details. Editing is disabled for cancelled events.');
      return;
    }
    router.push(`/appointments/${event.id}/edit`);
  }

  function renderEventCard(event: AppointmentRecord, opts?: { live?: boolean }) {
    const live = opts?.live ?? false;
    const starts = new Date(event.startsAt);
    const timeText = starts.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    const periodText = starts.toLocaleTimeString(undefined, { hour: 'numeric' }).includes('PM') ? 'PM' : 'AM';
    const host = appointmentHostLabel(event);
    const recurrenceLabel = event.isRecurring ? formatRecurrenceDays(event.recurrenceDays) ?? 'Repeating' : null;
    const isCancelled = event.status === 'cancelled';
    const rowBusy = deletingAppointmentId === event.id || cancellingAppointmentId === event.id;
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
      <View style={[styles.eventCard, live && styles.eventCardLive, isCancelled && styles.eventCardCancelled]}>
        <View style={[styles.eventAccent, { backgroundColor: accentColor }]} />
        <Pressable
          onPress={() => openAppointmentDetail(event)}
          style={styles.eventBody}
          accessibilityRole="button"
          accessibilityLabel={`View details: ${event.title}`}>
          <View style={styles.eventTitleRow}>
            <Text
              numberOfLines={2}
              ellipsizeMode="tail"
              style={[styles.eventTitle, isCancelled && styles.eventTitleCancelled]}>
              {event.title}
            </Text>
            {isCancelled ? (
              <Text style={styles.eventCancelledBadge}>Cancelled</Text>
            ) : (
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
            )}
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
                <Pressable
                  hitSlop={8}
                  onPress={() => openEditAppointment(event)}
                  disabled={isCancelled}
                  style={[styles.iconAction, isCancelled && styles.iconActionDisabled]}>
                  <MaterialIcons name="edit" size={16} color="#9FB0D6" />
                </Pressable>
                <Pressable
                  hitSlop={8}
                  onPress={() => promptAppointmentRemoval(event)}
                  disabled={rowBusy}
                  style={styles.iconAction}>
                  <MaterialIcons
                    name={rowBusy ? 'hourglass-empty' : 'remove-circle-outline'}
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

  function renderPlannerTaskRow(task: TaskRecord, variant: 'timeline' | 'calendar') {
    const due = task.dueAt ? new Date(task.dueAt) : null;
    const dueLabel =
      due && !Number.isNaN(due.getTime())
        ? due.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
        : null;
    const busy = completingPlannerTaskId === task.id;
    const statusLine =
      variant === 'timeline'
        ? `Task · ${task.status === 'in_progress' ? 'In progress' : 'Pending'}${dueLabel ? ` · ${dueLabel}` : ''}`
        : `${task.status === 'in_progress' ? 'In progress' : 'Pending'}${dueLabel ? ` · ${dueLabel}` : ''}`;

    return (
      <View style={styles.taskCalRow}>
        <Pressable
          onPress={() => handleCompletePlannerTask(task)}
          style={styles.taskCalCheck}
          disabled={task.status === 'completed'}
          accessibilityRole="button"
          accessibilityLabel={
            task.status === 'completed'
              ? 'Task completed'
              : task.status === 'in_progress'
                ? 'Mark in-progress task complete'
                : 'Mark task complete'
          }>
          <MaterialIcons
            color={
              task.status === 'completed'
                ? theme.success
                : busy
                  ? theme.textSecondary
                  : task.status === 'in_progress'
                    ? '#34D399'
                    : theme.brand
            }
            name={
              task.status === 'completed'
                ? 'check-box'
                : busy
                  ? 'hourglass-empty'
                  : task.status === 'in_progress'
                    ? 'indeterminate-check-box'
                    : 'check-box-outline-blank'
            }
            size={20}
          />
        </Pressable>
        <Pressable
          onPress={() => router.push(`/task/${task.id}`)}
          style={styles.taskCalMain}
          accessibilityRole="button"
          accessibilityLabel={`View task: ${task.title}`}>
          <View style={styles.taskCalText}>
            <Text style={styles.taskCalTitle} numberOfLines={2}>
              {task.title}
            </Text>
            <Text style={styles.taskCalMeta}>{statusLine}</Text>
          </View>
          <MaterialIcons name="chevron-right" size={22} color="#64748B" />
        </Pressable>
      </View>
    );
  }

  function renderTimelineTaskRow(task: TaskRecord) {
    return renderPlannerTaskRow(task, 'timeline');
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing || (plannerView === 'calendar' && calendarLoading)}
            onRefresh={() => {
              setPlannerNow(new Date());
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
            </View>
            <Pressable
              onPress={confirmRefreshAllConnectedCalendars}
              disabled={syncAllCalendarsBusy}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Refresh all connected calendar feeds"
              style={styles.plannerSettingsBtn}>
              {syncAllCalendarsBusy ? (
                <ActivityIndicator color="#FCD34D" size="small" />
              ) : (
                <MaterialIcons name="sync" size={22} color="#FCD34D" />
              )}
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
              onPress={() => setShowCreateChooser(true)}
              accessibilityRole="button"
              accessibilityLabel="Add appointment or task">
              <MaterialIcons name="add" size={24} color="#151B2E" />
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
        {plannerView === 'list' && !isLoading && groupedByDayForList.length === 0 && happeningNowAppointments.length === 0 ? (
          <Text style={styles.metaText}>No appointments or tasks for this filter.</Text>
        ) : null}

        {plannerView === 'list' && happeningNowAppointments.length > 0 ? (
          <View style={styles.happeningNowSection}>
            <View style={styles.happeningNowHeadingRow}>
              <MaterialIcons name="fiber-manual-record" size={12} color="#34D399" />
              <Text style={styles.happeningNowHeading}>Happening now</Text>
            </View>
            {happeningNowAppointments.map((event) => (
              <Fragment key={event.id}>{renderEventCard(event, { live: true })}</Fragment>
            ))}
          </View>
        ) : null}

        {plannerView === 'list'
          ? groupedByDayForList.map((group) => (
              <View key={String(group.sort)} style={styles.groupWrap}>
                <Text style={styles.section}>{group.label}</Text>
                {group.items.map((row) =>
                  row.kind === 'appointment' ? (
                    <Fragment key={row.event.id}>{renderEventCard(row.event)}</Fragment>
                  ) : (
                    <Fragment key={`task-${row.task.id}`}>{renderTimelineTaskRow(row.task)}</Fragment>
                  )
                )}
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
                          ? 'Events or tasks due this day'
                          : 'Nothing scheduled this day'
                      }
                      accessibilityLabel={`Day ${cell.day}`}>
                      <Text style={styles.calDayNum}>{cell.day}</Text>
                      {calendarMonthDayKeys.has(cell.key) ? <View style={styles.calDot} /> : <View style={styles.calDotPlaceholder} />}
                    </Pressable>
                  )
                )}
              </View>
            </View>

            {happeningNowAppointments.length > 0 ? (
              <View style={styles.happeningNowSection}>
                <View style={styles.happeningNowHeadingRow}>
                  <MaterialIcons name="fiber-manual-record" size={12} color="#34D399" />
                  <Text style={styles.happeningNowHeading}>Happening now</Text>
                </View>
                {happeningNowAppointments.map((event) => (
                  <Fragment key={event.id}>{renderEventCard(event, { live: true })}</Fragment>
                ))}
              </View>
            ) : null}

            <Text style={styles.section}>
              {parseLocalYmd(selectedDayKey).toLocaleDateString(undefined, {
                weekday: 'long',
                month: 'long',
                day: 'numeric',
              })}
            </Text>
            {!calendarLoading &&
            appointmentsForSelectedCalendarDayDisplay.length === 0 &&
            tasksForSelectedCalendarDay.length === 0 &&
            !(
              appointmentsForSelectedCalendarDay.length > 0 &&
              appointmentsForSelectedCalendarDayDisplay.length === 0
            ) ? (
              <Text style={styles.metaText}>No appointments or tasks due on this day.</Text>
            ) : null}
            {!calendarLoading &&
            appointmentsForSelectedCalendarDay.length > 0 &&
            appointmentsForSelectedCalendarDayDisplay.length === 0 ? (
              <Text style={styles.metaText}>This day’s in-progress events are in Happening now above.</Text>
            ) : null}
            <View style={styles.calDayList}>
              {appointmentsForSelectedCalendarDayDisplay.map((event) => (
                <Fragment key={event.id}>{renderEventCard(event)}</Fragment>
              ))}
            </View>
            {tasksForSelectedCalendarDay.length > 0 ? (
              <>
                <Text style={[styles.section, styles.calTasksSectionTitle]}>Tasks due</Text>
                <View style={styles.calDayList}>
                  {tasksForSelectedCalendarDay.map((task) => (
                    <Fragment key={task.id}>{renderPlannerTaskRow(task, 'calendar')}</Fragment>
                  ))}
                </View>
              </>
            ) : null}
          </>
        ) : null}
      </ScrollView>

      <Modal animationType="fade" transparent visible={showCreateChooser} onRequestClose={() => setShowCreateChooser(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setShowCreateChooser(false)}>
          <View style={[styles.modalCard, styles.createChooserCard]} onStartShouldSetResponder={() => true}>
            <Text style={styles.modalTitle}>Create</Text>
            <Pressable
              style={styles.createChooserOption}
              onPress={() => {
                setShowCreateChooser(false);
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
              }}
              accessibilityRole="button"
              accessibilityLabel="New appointment">
              <MaterialIcons name="event" size={22} color="#FCD34D" />
              <Text style={styles.createChooserOptionText}>Appointment</Text>
              <MaterialIcons name="chevron-right" size={22} color="#64748B" />
            </Pressable>
            <Pressable
              style={styles.createChooserOption}
              onPress={() => {
                setShowCreateChooser(false);
                setShowAddTaskModal(true);
              }}
              accessibilityRole="button"
              accessibilityLabel="New task">
              <MaterialIcons name="check-circle-outline" size={22} color="#38BDF8" />
              <Text style={styles.createChooserOptionText}>Task</Text>
              <MaterialIcons name="chevron-right" size={22} color="#64748B" />
            </Pressable>
            <Pressable
              style={styles.createChooserOption}
              onPress={() => {
                setShowCreateChooser(false);
                openPlannerAddIcsModal();
              }}
              accessibilityRole="button"
              accessibilityLabel="Add calendar">
              <MaterialIcons name="calendar-month" size={22} color="#34D399" />
              <Text style={styles.createChooserOptionText}>Add calendar</Text>
              <MaterialIcons name="chevron-right" size={22} color="#64748B" />
            </Pressable>
            <Pressable onPress={() => setShowCreateChooser(false)} style={styles.createChooserCancel}>
              <Text style={styles.createChooserCancelText}>Cancel</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      <AddCalendarModal
        visible={showAddIcsModal}
        onRequestClose={() => setShowAddIcsModal(false)}
        onSuccess={async () => {
          await loadAppointments({ asRefresh: true });
          if (plannerView === 'calendar') {
            await loadCalendarMonth(calendarMonth, { quiet: true });
          }
        }}
        sheetTopInset={spacing.xl + spacing.md}
      />

      <CreateTaskFormModal
        visible={showAddTaskModal}
        onRequestClose={() => setShowAddTaskModal(false)}
        members={members}
        isLoadingMembers={isLoadingMembers}
        isSubmitting={isCreatingTask}
        onSubmit={handleCreateTaskFromPlanner}
      />

      <Modal animationType="fade" transparent visible={showAddModal} onRequestClose={() => setShowAddModal(false)}>
        <Pressable style={styles.modalBackdrop} onPress={Keyboard.dismiss}>
          <View style={styles.modalCard}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              nestedScrollEnabled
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

              {!shareWithAllConnections ? (
                <>
                  <Text style={styles.fieldLabel}>Share with specific connections</Text>
                  <Text style={styles.shareHint}>Search by name or username. Tap Load more for additional connections.</Text>
                  <ConnectionSearchFlatList
                    householdId={householdId ?? null}
                    enabled={showAddModal && Boolean(householdId)}
                    embeddedInParentScrollView
                    bootstrapConnectionIds={shareConnectionIds}
                    renderItem={({ item: c }: { item: HouseholdConnectionRecord }) => (
                      <Pressable
                        key={c.id}
                        onPress={() => toggleShareConnectionId(c.id)}
                        style={styles.connPickRow}>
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
          </View>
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
    addButton: {
      alignItems: 'center',
      justifyContent: 'center',
      width: 44,
      height: 44,
      borderRadius: 999,
      backgroundColor: '#FCD34D',
    },
    createChooserCard: {
      gap: spacing.sm,
    },
    createChooserOption: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: 12,
      paddingHorizontal: spacing.sm,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
    },
    createChooserOptionText: {
      flex: 1,
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '700',
    },
    createChooserCancel: {
      alignItems: 'center',
      paddingVertical: 10,
    },
    createChooserCancelText: {
      color: '#94A3B8',
      fontSize: 15,
      fontWeight: '600',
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
    eventCardLive: {
      borderWidth: 1,
      borderColor: 'rgba(52, 211, 153, 0.65)',
      backgroundColor: 'rgba(52, 211, 153, 0.07)',
    },
    eventCardCancelled: {
      opacity: 0.78,
    },
    happeningNowSection: {
      gap: spacing.sm,
      marginBottom: spacing.xs,
    },
    happeningNowHeadingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: spacing.xs,
    },
    happeningNowHeading: {
      color: '#34D399',
      fontSize: 12,
      fontWeight: '800',
      letterSpacing: 0.6,
      textTransform: 'uppercase',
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
    eventTitleCancelled: {
      textDecorationLine: 'line-through',
      color: theme.textSecondary,
    },
    eventCancelledBadge: {
      fontSize: 10,
      fontWeight: '800',
      textTransform: 'uppercase',
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
      color: '#FCA5A5',
      backgroundColor: 'rgba(248, 113, 113, 0.2)',
    },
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
    iconActionDisabled: {
      opacity: 0.35,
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
      flexShrink: 1,
      width: '100%',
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
    calTasksSectionTitle: {
      color: '#9FB0D6',
      fontSize: 13,
      fontWeight: '700',
      marginTop: spacing.sm,
      marginBottom: 2,
    },
    taskCalRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: '#1A233B',
      borderRadius: 12,
      padding: spacing.sm,
    },
    taskCalCheck: {
      paddingVertical: 4,
      paddingRight: 4,
      marginLeft: -2,
    },
    taskCalMain: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minWidth: 0,
    },
    taskCalText: { flex: 1, minWidth: 0, gap: 2 },
    taskCalTitle: { color: theme.textPrimary, fontSize: 15, fontWeight: '700' },
    taskCalMeta: { color: '#9FB0D6', fontSize: 12 },
  });
