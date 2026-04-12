import { HeaderButton, useHeaderHeight } from '@react-navigation/elements';
import FontAwesome5 from '@expo/vector-icons/FontAwesome5';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  InteractionManager,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  type GestureResponderEvent,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

/** Approximate height of the horizontal tab chip row above tab panels (padding + chip). */
const APPOINTMENT_TAB_STRIP_HEIGHT = 56;

import { useAuth } from '@/src/auth/auth-context';
import { ConnectionSearchFlatList } from '@/src/components/ConnectionSearchFlatList';
import { MentionMessageComposer } from '@/src/components/MentionMessageComposer';
import { minutesListToReminderRows, PerAppointmentReminderEditor } from '@/src/components/PerAppointmentReminderEditor';
import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import {
  attachContactsToAppointment,
  detachContactsFromAppointment,
  markAppointmentContactReached,
  unmarkAppointmentContactReached,
} from '@/src/services/appointment-contacts-api';
import {
  inviteConnectionToAppointment,
  inviteNonUserToAppointment,
  inviteUserToAppointment,
  listInvitablePeople,
  type InvitablePersonRecord,
  listAppointmentMessages,
  listAppointmentParticipants,
  respondToAppointmentParticipation,
  sendAppointmentMessage,
  type AppointmentMessageRecord,
  type AppointmentParticipantRecord,
} from '@/src/services/appointment-collaboration-api';
import {
  getAppointmentReminderSettings,
  resetAppointmentReminderSettings,
  updateAppointmentReminderSettings,
  type AppointmentReminderSettings,
} from '@/src/services/appointment-reminder-settings-api';
import {
  cancelAppointment,
  deleteAppointment,
  getAppointment,
  type AppointmentRecord,
} from '@/src/services/appointments-api';
import { saveAppointmentIcsFile, shareAppointmentIcsFile } from '@/src/utils/appointment-ics-files';
import type { RecurrenceScope } from '@/src/utils/recurrence';
import { openWhatsAppChat } from '@/src/utils/whatsapp-open';
import { buildMentionCandidatesFromParticipants, extractMentionUserIds } from '@/src/utils/message-mentions';
import { listContacts, type ContactRecord } from '@/src/services/contacts-api';
import { listHouseholdMembersDetailed, type HouseholdMember } from '@/src/services/members-api';
import {
  createAppointmentMealPlan,
  formatMealPlanDateRange,
  listAppointmentMealPlans,
  suggestAppointmentMealsWithAi,
  type AiMealPlanSuggestion,
  type MealPlanRecord,
} from '@/src/services/meal-plans-api';
import { ApiError } from '@/src/services/api';
import type { HouseholdConnectionRecord } from '@/src/services/connections-api';
import {
  newReminderRowId,
  reminderRowsToSortedMinutesForAppointment,
  type ReminderIntervalRow,
} from '@/src/services/notification-reminder-utils';
import {
  attachTasksToAppointment,
  completeTask,
  createTaskForAppointment,
  detachTasksFromAppointment,
  listTasks,
  listTasksForAppointment,
  type TaskRecord,
} from '@/src/services/tasks-api';

type TabKey = 'overview' | 'chat' | 'tasks' | 'reminders' | 'participants' | 'meals';

function formatWhen(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function canWrite(members: HouseholdMember[], userId: string | undefined): boolean {
  if (!userId) return false;
  const m = members.find((x) => x.userId === userId);
  return m?.role === 'owner' || m?.role === 'partner';
}

function tabFromParam(t: string | undefined): TabKey {
  if (t === 'chat' || t === 'messages') return 'chat';
  if (t === 'tasks') return 'tasks';
  if (t === 'reminders') return 'reminders';
  if (t === 'people' || t === 'participants') return 'participants';
  if (t === 'meals') return 'meals';
  return 'overview';
}

/** One-line summary on the Reminders tab; full editing UX is there (expandable). */
function formatReminderScheduleSummaryShort(rs: AppointmentReminderSettings): string {
  if (rs.isCustom && rs.reminderIntervals.length === 0) {
    return 'Muted — no notifications for this event.';
  }
  if (rs.reminderIntervals.length === 0) {
    return 'Notification when the event starts only.';
  }
  const n = rs.reminderIntervals.length;
  return `${n} lead-time reminder${n === 1 ? '' : 's'} + start time.`;
}

function formatAppointmentRangeCompact(
  startsAt: string,
  endsAt: string | null | undefined
): { dateLine: string; timeLine: string } {
  try {
    const s = new Date(startsAt);
    if (Number.isNaN(s.getTime())) return { dateLine: startsAt, timeLine: '' };
    const dateLine = s.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    const optsTime = { hour: 'numeric', minute: '2-digit' } as const;
    const startT = s.toLocaleTimeString(undefined, optsTime);
    const e = endsAt?.trim() ? new Date(endsAt) : null;
    if (!e || Number.isNaN(e.getTime())) {
      return { dateLine, timeLine: startT };
    }
    const endT = e.toLocaleTimeString(undefined, optsTime);
    if (endsAt && sameLocalCalendarDay(startsAt, endsAt)) {
      return { dateLine, timeLine: `${startT} – ${endT}` };
    }
    return {
      dateLine,
      timeLine: `${startT} → ${e.toLocaleString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })}`,
    };
  } catch {
    return { dateLine: startsAt, timeLine: '' };
  }
}

function sameLocalCalendarDay(isoA: string, isoB: string): boolean {
  const a = new Date(isoA);
  const b = new Date(isoB);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return false;
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function digitsOnlyPhone(phone: string): string {
  return phone.replace(/\D/g, '');
}

function kitPhoneDialable(phone: string | undefined | null): boolean {
  return digitsOnlyPhone(phone ?? '').length >= 7;
}

function openKitCall(phone: string) {
  const n = phone.replace(/\s/g, '');
  if (!n) return;
  void Linking.openURL(`tel:${n}`);
}

function openKitSms(phone: string) {
  const d = digitsOnlyPhone(phone);
  if (!d) return;
  void Linking.openURL(`sms:${d}`);
}

function openKitWhatsApp(phone: string) {
  void (async () => {
    const ok = await openWhatsAppChat(phone);
    if (!ok) {
      Alert.alert(
        'WhatsApp',
        'Could not open WhatsApp for this number. Add country code (+…) or a valid local number for your region.'
      );
    }
  })();
}

/** Pending tasks not already linked: no due date, or due on the same local day as the appointment start. */
function filterTasksAttachableToAppointment(
  tasks: TaskRecord[],
  appointmentStartsAt: string,
  alreadyLinkedIds: Set<string>
): TaskRecord[] {
  return tasks.filter((t) => {
    if (alreadyLinkedIds.has(t.id)) return false;
    if (t.status !== 'pending') return false;
    const due = t.dueAt?.trim();
    if (!due) return true;
    return sameLocalCalendarDay(due, appointmentStartsAt);
  });
}

export default function AppointmentDetailScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const navigation = useNavigation();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const chatKeyboardVerticalOffset = headerHeight + APPOINTMENT_TAB_STRIP_HEIGHT;
  const { id, tab: tabParam } = useLocalSearchParams<{
    id: string;
    tab?: string;
  }>();
  const { user, householdId: authHouseholdId } = useAuth();

  /** Always the viewer's household — required for `X-Household-Id` on shared appointments. */
  const viewerHouseholdId = (authHouseholdId && String(authHouseholdId).trim()) || '';

  const [tab, setTab] = useState<TabKey>(() => tabFromParam(typeof tabParam === 'string' ? tabParam : undefined));
  const [appointment, setAppointment] = useState<AppointmentRecord | null>(null);
  const [members, setMembers] = useState<HouseholdMember[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingMain, setLoadingMain] = useState(true);
  const [messages, setMessages] = useState<AppointmentMessageRecord[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [messageDraft, setMessageDraft] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);
  const [participants, setParticipants] = useState<AppointmentParticipantRecord[]>([]);
  const [loadingParticipants, setLoadingParticipants] = useState(false);
  const [mealPlans, setMealPlans] = useState<MealPlanRecord[]>([]);
  const [loadingMeals, setLoadingMeals] = useState(false);
  const [appointmentTasks, setAppointmentTasks] = useState<TaskRecord[]>([]);
  const [loadingTasks, setLoadingTasks] = useState(false);

  const [modalUser, setModalUser] = useState(false);
  const [modalGuest, setModalGuest] = useState(false);
  const [modalConn, setModalConn] = useState(false);
  const [modalAi, setModalAi] = useState(false);
  const [modalMealCreate, setModalMealCreate] = useState(false);
  const [inviteSearchQuery, setInviteSearchQuery] = useState('');
  const [inviteSuggestions, setInviteSuggestions] = useState<InvitablePersonRecord[]>([]);
  const [inviteSuggestLoading, setInviteSuggestLoading] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiPreview, setAiPreview] = useState<AiMealPlanSuggestion | null>(null);
  const [mealName, setMealName] = useState('');
  const [mealStart, setMealStart] = useState('');
  const [mealEnd, setMealEnd] = useState('');
  const [mealBusy, setMealBusy] = useState(false);
  const [modalAddTask, setModalAddTask] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskIsPrivate, setNewTaskIsPrivate] = useState(false);
  const [creatingTask, setCreatingTask] = useState(false);
  const [modalAttachTasks, setModalAttachTasks] = useState(false);
  const [attachTaskCandidates, setAttachTaskCandidates] = useState<TaskRecord[]>([]);
  const [loadingAttachCandidates, setLoadingAttachCandidates] = useState(false);
  const [attachTaskSelected, setAttachTaskSelected] = useState<Record<string, boolean>>({});
  const [attachingTasks, setAttachingTasks] = useState(false);
  const [modalKitAttach, setModalKitAttach] = useState(false);
  const [kitPickLoading, setKitPickLoading] = useState(false);
  const [kitPickList, setKitPickList] = useState<ContactRecord[]>([]);
  const [kitPickSelected, setKitPickSelected] = useState<Record<string, boolean>>({});
  const [kitAttachBusy, setKitAttachBusy] = useState(false);
  const [kitRowBusy, setKitRowBusy] = useState<string | null>(null);
  const [icsFileBusy, setIcsFileBusy] = useState<null | 'share' | 'save'>(null);
  const [isDeletingAppointment, setIsDeletingAppointment] = useState(false);
  const [reminderSettings, setReminderSettings] = useState<AppointmentReminderSettings | null>(null);
  const [reminderSettingsFailed, setReminderSettingsFailed] = useState(false);
  const [remindersEditorOpen, setRemindersEditorOpen] = useState(false);
  const [reminderEditRows, setReminderEditRows] = useState<ReminderIntervalRow[]>([]);
  const [reminderMuteAll, setReminderMuteAll] = useState(false);
  const [reminderSeriesScope, setReminderSeriesScope] = useState<RecurrenceScope>('this');
  const [reminderSaving, setReminderSaving] = useState(false);
  const [detailsMoreOpen, setDetailsMoreOpen] = useState(false);
  const [kitSectionOpen, setKitSectionOpen] = useState(false);
  const [kitListExpanded, setKitListExpanded] = useState(false);

  const writer = useMemo(() => canWrite(members, user?.id), [members, user?.id]);

  const myParticipant = useMemo(
    () => participants.find((p) => p.user?.id === user?.id),
    [participants, user?.id]
  );

  const appointmentMentionCandidates = useMemo(
    () => buildMentionCandidatesFromParticipants(participants, user?.id),
    [participants, user?.id]
  );

  const appointmentHasReminderSeries = useMemo(
    () => Boolean(appointment?.seriesId || appointment?.isRecurring),
    [appointment?.isRecurring, appointment?.seriesId]
  );

  const appointmentCancelled = appointment?.status === 'cancelled';
  const canMutateAppointment = writer && !appointmentCancelled;

  const openTaskCount = useMemo(
    () => appointmentTasks.filter((t) => t.status === 'pending').length,
    [appointmentTasks]
  );
  const pendingPeopleCount = useMemo(
    () => participants.filter((p) => p.status === 'pending').length,
    [participants]
  );

  const tabDefs = useMemo(
    (): { key: TabKey; label: string; badge?: number }[] => [
      { key: 'overview', label: 'Details' },
      { key: 'chat', label: 'Chat' },
      { key: 'tasks', label: 'Tasks', badge: openTaskCount > 0 ? openTaskCount : undefined },
      { key: 'reminders', label: 'Reminders' },
      { key: 'participants', label: 'Participants', badge: pendingPeopleCount > 0 ? pendingPeopleCount : undefined },
      { key: 'meals', label: 'Meals', badge: mealPlans.length > 0 ? mealPlans.length : undefined },
    ],
    [openTaskCount, pendingPeopleCount, mealPlans.length]
  );

  /** Ignore stale responses when `id` changes mid-request or after unmount. */
  const activeAppointmentIdRef = useRef(id);
  activeAppointmentIdRef.current = id;

  /** Tracks which secondary resources were loaded so silent `refreshAppointment` can re-sync them. */
  const participantsLoadedRef = useRef(false);
  const reminderSettingsLoadedRef = useRef(false);
  const isFirstAppointmentFocusRef = useRef(true);
  /** Last `{ id, tab }` for skipping duplicate loads vs `useFocusEffect` on first paint. */
  const prevTabRouteRef = useRef<{ id: string; tab: TabKey } | null>(null);

  useEffect(() => {
    setTab(tabFromParam(typeof tabParam === 'string' ? tabParam : undefined));
  }, [tabParam]);

  useEffect(() => {
    setDetailsMoreOpen(false);
    setKitSectionOpen(false);
    setKitListExpanded(false);
    setRemindersEditorOpen(false);
  }, [id]);

  useEffect(() => {
    if (!modalUser) {
      setInviteSuggestions([]);
      setInviteSuggestLoading(false);
      return;
    }
    let alive = true;
    const t = setTimeout(() => {
      void (async () => {
        setInviteSuggestLoading(true);
        try {
          const { people } = await listInvitablePeople({
            search: inviteSearchQuery.trim() || undefined,
            perPage: 50,
          });
          if (alive) setInviteSuggestions(people);
        } catch {
          if (alive) setInviteSuggestions([]);
        } finally {
          if (alive) setInviteSuggestLoading(false);
        }
      })();
    }, 280);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [modalUser, inviteSearchQuery]);

  const refreshReminderSettings = useCallback(async () => {
    if (!id || typeof id !== 'string') return;
    const apptId = id;
    try {
      const rs = await getAppointmentReminderSettings(apptId, { householdId: viewerHouseholdId || null });
      if (activeAppointmentIdRef.current !== apptId) return;
      setReminderSettings(rs);
      setReminderSettingsFailed(false);
    } catch {
      if (activeAppointmentIdRef.current !== apptId) return;
      setReminderSettings((prev) => {
        const keep = prev != null && prev.appointmentId === apptId ? prev : null;
        queueMicrotask(() => setReminderSettingsFailed(keep == null));
        return keep;
      });
    }
  }, [id, viewerHouseholdId]);

  const refreshParticipants = useCallback(async () => {
    if (!id || typeof id !== 'string') return;
    const apptId = id;
    setLoadingParticipants(true);
    try {
      const next = await listAppointmentParticipants(apptId);
      if (activeAppointmentIdRef.current !== apptId) return;
      setParticipants(next);
    } catch {
      if (activeAppointmentIdRef.current !== apptId) return;
      setParticipants([]);
    } finally {
      if (activeAppointmentIdRef.current === apptId) {
        setLoadingParticipants(false);
      }
    }
  }, [id]);

  const refreshAppointment = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = opts?.silent === true;
    if (!id || typeof id !== 'string') {
      if (!silent) {
        setLoadError('Missing appointment.');
        setAppointment(null);
        setLoadingMain(false);
      }
      return;
    }
    const apptId = id;
    if (!silent) {
      setLoadingMain(true);
      setLoadError(null);
    }
    try {
      const row = await getAppointment(apptId, { householdId: viewerHouseholdId || null });
      if (activeAppointmentIdRef.current !== apptId) return;
      setAppointment(row);
      if (viewerHouseholdId) {
        const mem = await listHouseholdMembersDetailed(viewerHouseholdId);
        if (activeAppointmentIdRef.current !== apptId) return;
        setMembers(mem);
      } else {
        setMembers([]);
      }
      if (silent) {
        if (participantsLoadedRef.current) void refreshParticipants();
        if (reminderSettingsLoadedRef.current) void refreshReminderSettings();
      }
    } catch (e) {
      if (activeAppointmentIdRef.current !== apptId) return;
      if (silent) {
        Alert.alert('Could not refresh', e instanceof Error ? e.message : 'Try again.');
        return;
      }
      setAppointment(null);
      setReminderSettings(null);
      setReminderSettingsFailed(false);
      setLoadError(e instanceof Error ? e.message : 'Could not load appointment.');
    } finally {
      if (activeAppointmentIdRef.current === apptId && !silent) {
        setLoadingMain(false);
      }
    }
  }, [id, viewerHouseholdId, refreshReminderSettings, refreshParticipants]);

  const refreshMessages = useCallback(async () => {
    if (!id || typeof id !== 'string') return;
    const apptId = id;
    setLoadingMessages(true);
    try {
      const { messages: m } = await listAppointmentMessages(apptId, { perPage: 100 });
      if (activeAppointmentIdRef.current !== apptId) return;
      setMessages(m);
    } catch {
      if (activeAppointmentIdRef.current !== apptId) return;
      setMessages([]);
    } finally {
      if (activeAppointmentIdRef.current === apptId) {
        setLoadingMessages(false);
      }
    }
  }, [id]);

  const refreshMeals = useCallback(async () => {
    if (!id || typeof id !== 'string') return;
    const apptId = id;
    setLoadingMeals(true);
    try {
      const plans = await listAppointmentMealPlans(apptId);
      if (activeAppointmentIdRef.current !== apptId) return;
      setMealPlans(plans);
    } catch {
      if (activeAppointmentIdRef.current !== apptId) return;
      setMealPlans([]);
    } finally {
      if (activeAppointmentIdRef.current === apptId) {
        setLoadingMeals(false);
      }
    }
  }, [id]);

  const refreshTasks = useCallback(async () => {
    if (!id || typeof id !== 'string') return;
    const apptId = id;
    setLoadingTasks(true);
    try {
      const rows = await listTasksForAppointment(apptId);
      if (activeAppointmentIdRef.current !== apptId) return;
      setAppointmentTasks(rows);
    } catch {
      if (activeAppointmentIdRef.current !== apptId) return;
      setAppointmentTasks([]);
    } finally {
      if (activeAppointmentIdRef.current === apptId) {
        setLoadingTasks(false);
      }
    }
  }, [id]);

  const loadTabData = useCallback(
    (t: TabKey) => {
      switch (t) {
        case 'overview': {
          /** Details tab only needs people for the invite banner; reminder copy lives on Reminders tab. */
          const apptId = id;
          if (typeof apptId !== 'string') return;
          void InteractionManager.runAfterInteractions(() => {
            if (activeAppointmentIdRef.current !== apptId) return;
            participantsLoadedRef.current = true;
            void refreshParticipants();
          });
          break;
        }
        case 'chat':
          participantsLoadedRef.current = true;
          void refreshParticipants();
          void refreshMessages();
          break;
        case 'tasks':
          void refreshTasks();
          break;
        case 'reminders':
          reminderSettingsLoadedRef.current = true;
          void refreshReminderSettings();
          break;
        case 'participants':
          participantsLoadedRef.current = true;
          void refreshParticipants();
          break;
        case 'meals':
          void refreshMeals();
          break;
      }
    },
    [id, refreshParticipants, refreshReminderSettings, refreshMessages, refreshTasks, refreshMeals]
  );

  useEffect(() => {
    participantsLoadedRef.current = false;
    reminderSettingsLoadedRef.current = false;
    isFirstAppointmentFocusRef.current = true;
    prevTabRouteRef.current = null;
  }, [id]);

  const openAttachTasksPicker = useCallback(async () => {
    if (!id || typeof id !== 'string' || !canMutateAppointment || !appointment) return;
    setModalAttachTasks(true);
    setAttachTaskSelected({});
    setAttachTaskCandidates([]);
    setLoadingAttachCandidates(true);
    try {
      const all = await listTasks({ status: 'pending', perPage: 100 });
      const linked = new Set(appointmentTasks.map((t) => t.id));
      setAttachTaskCandidates(filterTasksAttachableToAppointment(all, appointment.startsAt, linked));
    } catch (e) {
      Alert.alert('Tasks', e instanceof Error ? e.message : 'Could not load tasks.');
    } finally {
      setLoadingAttachCandidates(false);
    }
  }, [id, canMutateAppointment, appointment, appointmentTasks]);

  const openKitAttachPicker = useCallback(async () => {
    if (!id || typeof id !== 'string' || !canMutateAppointment || !appointment) return;
    setModalKitAttach(true);
    setKitPickSelected({});
    setKitPickLoading(true);
    try {
      const { contacts: all } = await listContacts({
        perPage: 200,
        householdId: viewerHouseholdId || null,
      });
      const attached = new Set(appointment.contacts?.map((c) => c.id) ?? []);
      setKitPickList(all.filter((c) => !attached.has(c.id)));
    } catch {
      setKitPickList([]);
    } finally {
      setKitPickLoading(false);
    }
  }, [id, canMutateAppointment, appointment, viewerHouseholdId]);

  const requestCancelAppointmentFromDetail = useCallback(() => {
    if (!id || typeof id !== 'string' || !appointment) return;
    if (!writer || appointment.isFromConnection) {
      Alert.alert('Not allowed', 'You cannot cancel this appointment.');
      return;
    }
    if (appointment.isExternal) {
      Alert.alert('Cannot cancel', 'Imported events must be cancelled in the source calendar.');
      return;
    }
    if (appointment.status === 'cancelled') {
      return;
    }

    const run = async (scope?: RecurrenceScope) => {
      try {
        await cancelAppointment(id, scope, { householdId: viewerHouseholdId || null });
        await refreshAppointment();
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          Alert.alert(
            'Cannot cancel',
            'This event may be synced from another calendar or already cancelled.'
          );
        } else {
          Alert.alert('Unable to cancel', e instanceof Error ? e.message : 'Request failed.');
        }
      }
    };

    if (!appointment.isRecurring) {
      Alert.alert('Cancel this event?', 'It will stay on your calendar as cancelled.', [
        { text: 'No', style: 'cancel' },
        { text: 'Cancel event', style: 'destructive', onPress: () => void run() },
      ]);
      return;
    }

    Alert.alert('Cancel recurring event?', `Choose how to cancel “${appointment.title}”.`, [
      { text: 'Back', style: 'cancel' },
      { text: 'This only', onPress: () => void run('this') },
      {
        text: 'More…',
        onPress: () =>
          Alert.alert('Cancel scope', undefined, [
            { text: 'Back', style: 'cancel' },
            { text: 'This & future', onPress: () => void run('this_and_future') },
            { text: 'Entire series', style: 'destructive', onPress: () => void run('all') },
          ]),
      },
    ]);
  }, [id, appointment, writer, viewerHouseholdId, refreshAppointment]);

  const requestDeleteAppointmentFromDetail = useCallback(() => {
    if (!id || typeof id !== 'string' || !appointment || isDeletingAppointment) return;
    if (!writer || appointment.isFromConnection) {
      Alert.alert('Not allowed', 'You cannot delete this appointment.');
      return;
    }
    if (appointment.isExternal) {
      Alert.alert('Cannot delete', 'Imported events must be removed in the source calendar.');
      return;
    }

    const run = async (scope?: RecurrenceScope) => {
      try {
        setIsDeletingAppointment(true);
        await deleteAppointment(id, scope, { householdId: viewerHouseholdId || null });
        router.replace('/(tabs)/planner');
      } catch (e) {
        if (e instanceof ApiError && e.status === 403) {
          Alert.alert('Delete', 'You do not have permission to delete this appointment.');
        } else {
          Alert.alert('Unable to delete', e instanceof Error ? e.message : 'Request failed.');
        }
      } finally {
        setIsDeletingAppointment(false);
      }
    };

    if (!appointment.isRecurring) {
      Alert.alert('Delete this event?', 'This permanently removes it from your calendar.', [
        { text: 'No', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void run() },
      ]);
      return;
    }

    Alert.alert('Delete recurring event?', `Choose how to delete “${appointment.title}”.`, [
      { text: 'Back', style: 'cancel' },
      { text: 'This only', style: 'destructive', onPress: () => void run('this') },
      {
        text: 'More…',
        onPress: () =>
          Alert.alert('Delete scope', undefined, [
            { text: 'Back', style: 'cancel' },
            { text: 'This & future', style: 'destructive', onPress: () => void run('this_and_future') },
            { text: 'Entire series', style: 'destructive', onPress: () => void run('all') },
          ]),
      },
    ]);
  }, [id, appointment, writer, isDeletingAppointment, viewerHouseholdId, router]);

  const onSetContactReached = useCallback(
    async (contactId: string, reachedNext: boolean) => {
      if (!id || typeof id !== 'string' || !canMutateAppointment) return;
      setKitRowBusy(contactId);
      try {
        if (reachedNext) {
          await markAppointmentContactReached(id, contactId, {
            householdId: viewerHouseholdId || null,
          });
        } else {
          await unmarkAppointmentContactReached(id, contactId, {
            householdId: viewerHouseholdId || null,
          });
        }
        await refreshAppointment({ silent: true });
      } catch (e) {
        Alert.alert('Keep in touch', e instanceof Error ? e.message : 'Could not update.');
      } finally {
        setKitRowBusy(null);
      }
    },
    [id, canMutateAppointment, viewerHouseholdId, refreshAppointment]
  );

  const chatData = useMemo(() => [...messages].reverse(), [messages]);

  const refreshAppointmentRef = useRef(refreshAppointment);
  refreshAppointmentRef.current = refreshAppointment;
  const loadTabDataRef = useRef(loadTabData);
  loadTabDataRef.current = loadTabData;
  const tabRef = useRef(tab);
  tabRef.current = tab;

  useFocusEffect(
    useCallback(() => {
      const firstFocus = isFirstAppointmentFocusRef.current;
      isFirstAppointmentFocusRef.current = false;
      void refreshAppointmentRef.current({ silent: !firstFocus });
      loadTabDataRef.current(tabRef.current);
    }, [])
  );

  /**
   * Load panel data when switching tabs or opening a different appointment in-place. The first run
   * is skipped so work isn’t duplicated with `useFocusEffect` on initial mount.
   */
  useEffect(() => {
    if (!id || typeof id !== 'string') return;
    const prev = prevTabRouteRef.current;
    const next = { id, tab };
    prevTabRouteRef.current = next;
    if (!prev) return;
    const idChanged = prev.id !== id;
    const tabChanged = prev.tab !== tab;
    if (!idChanged && !tabChanged) return;
    void loadTabData(tab);
  }, [id, tab, loadTabData]);

  async function onSendMessage() {
    if (!id || typeof id !== 'string' || !messageDraft.trim() || sendingMessage) return;
    const body = messageDraft.trim();
    try {
      setSendingMessage(true);
      const mentionIds = extractMentionUserIds(body, appointmentMentionCandidates).filter((uid) => uid !== user?.id);
      await sendAppointmentMessage(id, body, mentionIds.length ? mentionIds : undefined);
      setMessageDraft('');
      await refreshMessages();
    } catch (e) {
      Alert.alert('Message', e instanceof Error ? e.message : 'Could not send.');
    } finally {
      setSendingMessage(false);
    }
  }

  async function onDetachTaskFromAppointment(taskId: string) {
    if (!id || typeof id !== 'string') return;
    try {
      await detachTasksFromAppointment(id, [taskId]);
      await refreshTasks();
    } catch (e) {
      Alert.alert('Task', e instanceof Error ? e.message : 'Could not remove task from appointment.');
    }
  }

  async function onAttachTasksConfirm() {
    if (!id || typeof id !== 'string') return;
    const ids = Object.entries(attachTaskSelected)
      .filter(([, v]) => v)
      .map(([k]) => k);
    if (ids.length === 0) {
      Alert.alert('Select tasks', 'Pick at least one task to attach.');
      return;
    }
    try {
      setAttachingTasks(true);
      await attachTasksToAppointment(id, ids);
      setModalAttachTasks(false);
      setAttachTaskSelected({});
      await refreshTasks();
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) {
        Alert.alert(
          'Could not attach',
          'Link tasks with POST /appointments/{id}/tasks/attach (task_ids). Check API validation errors.'
        );
      } else {
        Alert.alert('Tasks', e instanceof Error ? e.message : 'Could not attach tasks.');
      }
    } finally {
      setAttachingTasks(false);
    }
  }

  async function onCreateAppointmentTask() {
    if (!id || typeof id !== 'string' || !newTaskTitle.trim() || creatingTask) return;
    try {
      setCreatingTask(true);
      await createTaskForAppointment(id, {
        title: newTaskTitle.trim(),
        isPrivate: newTaskIsPrivate || undefined,
      });
      setModalAddTask(false);
      setNewTaskTitle('');
      setNewTaskIsPrivate(false);
      await refreshTasks();
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) {
        Alert.alert(
          'Could not link task',
          'Create task via POST /tasks and link with POST /appointments/{id}/tasks/attach (task_ids). Check API access and validation errors.'
        );
      } else {
        Alert.alert('Task', e instanceof Error ? e.message : 'Could not create task.');
      }
    } finally {
      setCreatingTask(false);
    }
  }

  async function onRespondParticipation(status: 'accepted' | 'declined') {
    if (!id || typeof id !== 'string') return;
    try {
      await respondToAppointmentParticipation(id, status);
      await refreshParticipants();
      Alert.alert(status === 'accepted' ? 'Accepted' : 'Declined', 'Your response was saved.');
    } catch (e) {
      Alert.alert('Response', e instanceof Error ? e.message : 'Could not update.');
    }
  }

  function openReminderEditor() {
    if (!id || typeof id !== 'string') return;
    if (reminderSettings) {
      const muted = reminderSettings.isCustom && reminderSettings.reminderIntervals.length === 0;
      setReminderMuteAll(muted);
      setReminderEditRows(
        !muted && reminderSettings.reminderIntervals.length > 0
          ? minutesListToReminderRows(reminderSettings.reminderIntervals)
          : [{ id: newReminderRowId(), amount: '15', unit: 'minutes' }]
      );
    } else {
      setReminderMuteAll(false);
      setReminderEditRows([{ id: newReminderRowId(), amount: '15', unit: 'minutes' }]);
    }
    setReminderSeriesScope('this');
    setRemindersEditorOpen(true);
  }

  function closeReminderEditor() {
    if (!reminderSaving) setRemindersEditorOpen(false);
  }

  async function saveReminderSettings() {
    if (!id || typeof id !== 'string') return;
    const household = viewerHouseholdId || null;
    if (reminderMuteAll) {
      try {
        setReminderSaving(true);
        const updated = await updateAppointmentReminderSettings(
          id,
          {
            reminderIntervals: [],
            ...(appointmentHasReminderSeries ? { scope: reminderSeriesScope } : {}),
          },
          { householdId: household }
        );
        setReminderSettings(updated);
        setReminderSettingsFailed(false);
        setRemindersEditorOpen(false);
      } catch (e) {
        if (e instanceof ApiError && e.status === 403) {
          Alert.alert('Reminders', 'Only owners and partners can change reminder settings.');
        } else {
          Alert.alert('Reminders', e instanceof Error ? e.message : 'Could not save.');
        }
      } finally {
        setReminderSaving(false);
      }
      return;
    }
    const built = reminderRowsToSortedMinutesForAppointment(reminderEditRows);
    if (!built.ok) {
      Alert.alert('Reminders', built.message);
      return;
    }
    try {
      setReminderSaving(true);
      const updated = await updateAppointmentReminderSettings(
        id,
        {
          reminderIntervals: built.minutes,
          ...(appointmentHasReminderSeries ? { scope: reminderSeriesScope } : {}),
        },
        { householdId: household }
      );
      setReminderSettings(updated);
      setReminderSettingsFailed(false);
      setRemindersEditorOpen(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        Alert.alert('Reminders', 'Only owners and partners can change reminder settings.');
      } else {
        Alert.alert('Reminders', e instanceof Error ? e.message : 'Could not save.');
      }
    } finally {
      setReminderSaving(false);
    }
  }

  function confirmResetReminderToDefault() {
    if (!id || typeof id !== 'string') return;
    Alert.alert(
      'Reset reminders?',
      'You will use your global default schedule for this appointment. This removes your custom override.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          onPress: () =>
            void (async () => {
              try {
                setReminderSaving(true);
                await resetAppointmentReminderSettings(id, {
                  householdId: viewerHouseholdId || null,
                  ...(appointmentHasReminderSeries ? { scope: reminderSeriesScope } : {}),
                });
                setRemindersEditorOpen(false);
                await refreshReminderSettings();
              } catch (e) {
                if (e instanceof ApiError && e.status === 403) {
                  Alert.alert('Reminders', 'Only owners and partners can reset reminder settings.');
                } else {
                  Alert.alert('Reminders', e instanceof Error ? e.message : 'Could not reset.');
                }
              } finally {
                setReminderSaving(false);
              }
            })(),
        },
      ]
    );
  }

  function prefillMealDates() {
    if (!appointment) return;
    const d = appointment.startsAt.slice(0, 10);
    setMealStart(d);
    setMealEnd(appointment.endsAt?.slice(0, 10) ?? d);
    setMealName(`${appointment.title} meals`);
  }

  const presentAddToCalendarMenu = useCallback(() => {
    if (!id || typeof id !== 'string' || !appointment || icsFileBusy) return;
    Alert.alert(
      'Add to calendar',
      'Export this event as an .ics file for another app.',
      [
        {
          text: 'Share…',
          onPress: () =>
            void (async () => {
              try {
                setIcsFileBusy('share');
                await shareAppointmentIcsFile({
                  appointmentId: id,
                  title: appointment.title,
                  householdId: viewerHouseholdId || null,
                });
              } catch (e) {
                Alert.alert('Share', e instanceof Error ? e.message : 'Could not share calendar file.');
              } finally {
                setIcsFileBusy(null);
              }
            })(),
        },
        {
          text: 'Save file',
          onPress: () =>
            void (async () => {
              try {
                setIcsFileBusy('save');
                await saveAppointmentIcsFile({
                  appointmentId: id,
                  title: appointment.title,
                  householdId: viewerHouseholdId || null,
                });
              } catch (e) {
                Alert.alert('Save', e instanceof Error ? e.message : 'Could not save calendar file.');
              } finally {
                setIcsFileBusy(null);
              }
            })(),
        },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  }, [id, appointment, viewerHouseholdId, icsFileBusy]);

  useLayoutEffect(() => {
    const title = appointment?.title
      ? appointment.title.length > 42
        ? `${appointment.title.slice(0, 40)}…`
        : appointment.title
      : 'Appointment';
    const canEditAppointment = Boolean(
      writer &&
        appointment &&
        !appointment.isFromConnection &&
        appointment.status !== 'cancelled' &&
        id &&
        typeof id === 'string'
    );
    navigation.setOptions({
      title,
      headerRight: canEditAppointment
        ? () => (
            <HeaderButton
              onPress={() => router.push(`/appointments/${id}/edit`)}
              accessibilityLabel="Edit appointment"
              pressColor="transparent"
              pressOpacity={0.65}
              style={{ borderRadius: 0, backgroundColor: 'transparent' }}>
              <Text style={{ color: theme.brand, fontWeight: '700', fontSize: 16 }}>Edit</Text>
            </HeaderButton>
          )
        : undefined,
    });
  }, [navigation, appointment, appointment?.title, writer, id, router, theme.brand]);

  if (loadingMain) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <ActivityIndicator color={theme.brand} style={styles.loader} />
      </SafeAreaView>
    );
  }

  if (loadError || !appointment) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <Text style={styles.error}>{loadError ?? 'Not found.'}</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <View style={styles.screenInner}>
        <ScrollView
          horizontal
          nestedScrollEnabled
          showsHorizontalScrollIndicator={false}
          style={styles.tabStripScroll}
          contentContainerStyle={styles.tabRow}
          keyboardShouldPersistTaps="handled">
          {tabDefs.map((t) => (
            <Pressable
              key={t.key}
              onPress={() => setTab(t.key)}
              style={[styles.tabChip, tab === t.key && styles.tabChipActive]}>
              <Text style={[styles.tabChipText, tab === t.key && styles.tabChipTextActive]}>{t.label}</Text>
              {t.badge != null && t.badge > 0 ? (
                <View style={styles.tabChipBadge}>
                  <Text style={styles.tabChipBadgeText}>{t.badge > 99 ? '99+' : t.badge}</Text>
                </View>
              ) : null}
            </Pressable>
          ))}
        </ScrollView>

        <View style={styles.tabBody}>
      {tab === 'overview' ? (
        <ScrollView
          style={styles.tabPanel}
          contentContainerStyle={styles.bodyScroll}
          keyboardShouldPersistTaps="handled">
          {loadingParticipants && participants.length === 0 ? (
            <View style={styles.overviewLazyRow} accessibilityLabel="Loading people and invites">
              <ActivityIndicator color={theme.brand} size="small" />
              <Text style={styles.meta}>Loading people & invites…</Text>
            </View>
          ) : null}
          {myParticipant?.status === 'pending' ? (
            <View style={styles.banner}>
              <Text style={styles.bannerTitle}>You&apos;re invited</Text>
              <Text style={styles.bannerSub}>Accept or decline this appointment.</Text>
              <View style={styles.bannerActions}>
                <Pressable onPress={() => void onRespondParticipation('accepted')} style={styles.bannerAccept}>
                  <Text style={styles.bannerAcceptText}>Accept</Text>
                </Pressable>
                <Pressable onPress={() => void onRespondParticipation('declined')} style={styles.bannerDecline}>
                  <Text style={styles.bannerDeclineText}>Decline</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
          {appointmentCancelled ? (
            <View style={styles.cancelledBanner}>
              <Text style={styles.cancelledBannerTitle}>Cancelled</Text>
              <Text style={styles.cancelledBannerSub}>
                This event is cancelled but kept here so you can still read chat, tasks, and history.
              </Text>
            </View>
          ) : null}
          <View style={styles.card}>
            <View style={styles.detailsCardTopRow}>
              <View style={styles.detailsCardTitleBlock}>
                <Text style={[styles.cardTitle, appointmentCancelled && styles.cardTitleCancelled]}>
                  {appointment.title}
                </Text>
                {appointmentCancelled ? (
                  <Text style={[styles.cancelledPill, styles.cancelledPillBelowTitle]}>Cancelled</Text>
                ) : null}
              </View>
              <Pressable
                onPress={presentAddToCalendarMenu}
                disabled={icsFileBusy !== null}
                style={[styles.detailsCardShareBtn, icsFileBusy !== null && styles.icsActionBtnDisabled]}
                accessibilityRole="button"
                accessibilityLabel="Add to calendar, share or save">
                <MaterialIcons name="share" size={22} color={theme.brand} />
              </Pressable>
            </View>
            {appointment.type === 'holiday' || appointment.isExternal ? (
              <View style={styles.sourcePillRow}>
                {appointment.type === 'holiday' ? (
                  <Text style={styles.holidayPill}>Public holiday</Text>
                ) : null}
                {appointment.isExternal ? (
                  <Text style={styles.importedPill}>Imported calendar</Text>
                ) : null}
              </View>
            ) : null}
            {(() => {
              const range = formatAppointmentRangeCompact(appointment.startsAt, appointment.endsAt);
              return (
                <View style={styles.heroWhenBlock}>
                  <Text style={styles.heroDateLine}>{range.dateLine}</Text>
                  {range.timeLine ? <Text style={styles.heroTimeLine}>{range.timeLine}</Text> : null}
                </View>
              );
            })()}
            {appointment.location ? (
              <View style={styles.heroLocationRow}>
                <MaterialIcons name="place" size={18} color={theme.textSecondary} style={styles.heroLocationIcon} />
                <Text style={styles.meta}>{appointment.location}</Text>
              </View>
            ) : null}
            {writer &&
            !appointment.isFromConnection &&
            !appointment.isExternal &&
            appointment.status === 'scheduled' ? (
              <View style={styles.cancelEventRow}>
                <Pressable
                  onPress={() => requestCancelAppointmentFromDetail()}
                  style={[styles.cancelEventBtn, styles.cancelEventBtnGrow]}
                  disabled={isDeletingAppointment}>
                  <MaterialIcons name="event-busy" size={18} color="#B91C1C" />
                  <Text style={styles.cancelEventBtnText}>Cancel event</Text>
                </Pressable>
                <Pressable
                  onPress={requestDeleteAppointmentFromDetail}
                  disabled={isDeletingAppointment}
                  style={[styles.deleteEventIconBtn, isDeletingAppointment && styles.deleteEventIconBtnDisabled]}
                  accessibilityRole="button"
                  accessibilityLabel="Delete appointment">
                  <MaterialIcons name="delete-outline" size={24} color="#F87171" />
                </Pressable>
              </View>
            ) : null}
            {appointment.notes?.trim() || appointment.owner ? (
              <>
                <Pressable
                  onPress={() => setDetailsMoreOpen((o) => !o)}
                  style={styles.moreAboutToggle}
                  accessibilityRole="button"
                  accessibilityLabel={detailsMoreOpen ? 'Hide event details' : 'Show event details'}>
                  <MaterialIcons
                    name={detailsMoreOpen ? 'expand-less' : 'expand-more'}
                    size={22}
                    color={theme.textSecondary}
                  />
                  <Text style={styles.moreAboutToggleText}>Notes & organizer</Text>
                </Pressable>
                {detailsMoreOpen ? (
                  <View style={styles.moreAboutBody}>
                    {appointment.notes?.trim() ? <Text style={styles.notes}>{appointment.notes}</Text> : null}
                    {appointment.owner ? (
                      <Text style={styles.meta}>
                        Organizer · {appointment.owner.name}
                        {appointment.owner.email ? ` · ${appointment.owner.email}` : ''}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </>
            ) : null}
          </View>
          {appointment.type === 'keep_in_touch' ||
          (appointment.contacts && appointment.contacts.length > 0) ? (
            <View style={styles.card}>
              <Pressable
                onPress={() => setKitSectionOpen((o) => !o)}
                style={styles.moreAboutToggle}
                accessibilityRole="button"
                accessibilityLabel={
                  kitSectionOpen
                    ? 'Hide contacts scheduled for today'
                    : 'Show contacts scheduled for today'
                }>
                <MaterialIcons
                  name={kitSectionOpen ? 'expand-less' : 'expand-more'}
                  size={22}
                  color={theme.textSecondary}
                />
                <Text style={styles.moreAboutToggleText}>Contacts scheduled for today</Text>
              </Pressable>
              {kitSectionOpen ? (
                <>
                  <Text style={styles.meta}>Mark Contacted when you&apos;ve reached out to someone.</Text>
                  {canMutateAppointment ? (
                    <Pressable
                      onPress={() => void openKitAttachPicker()}
                      style={[styles.secondaryBtn, styles.kitAddBtn]}>
                      <Text style={styles.secondaryBtnText}>Add contacts</Text>
                    </Pressable>
                  ) : null}
                  {appointment.contacts && appointment.contacts.length > 0 ? (
                (() => {
                  const kitContacts = appointment.contacts ?? [];
                  const showCompact = kitContacts.length > 3 && !kitListExpanded;
                  const rows = showCompact ? kitContacts.slice(0, 2) : kitContacts;
                  return (
                    <>
                      {rows.map((c) => (
                        <View key={c.id} style={styles.kitContactRow}>
                          <View style={styles.kitContactMain}>
                            <Text style={styles.personName}>{c.name}</Text>
                            {(() => {
                              const phoneDigits = digitsOnlyPhone(c.phone ?? '');
                              const showMessagingIcons = kitPhoneDialable(c.phone);
                              const showCallOnly = phoneDigits.length > 0 && !showMessagingIcons;
                              const hasEmail = Boolean(c.email?.trim());
                              if (!showMessagingIcons && !showCallOnly && !hasEmail) return null;
                              return (
                                <View style={styles.kitContactActions}>
                                  {showCallOnly ? (
                                    <Pressable
                                      onPress={() => openKitCall(c.phone!)}
                                      style={styles.kitContactActionBtn}
                                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                      accessibilityRole="button"
                                      accessibilityLabel={`Call ${c.name}`}>
                                      <MaterialIcons name="call" size={22} color={theme.brand} />
                                    </Pressable>
                                  ) : null}
                                  {showMessagingIcons ? (
                                    <>
                                      <Pressable
                                        onPress={() => openKitCall(c.phone!)}
                                        style={styles.kitContactActionBtn}
                                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                        accessibilityRole="button"
                                        accessibilityLabel={`Call ${c.name}`}>
                                        <MaterialIcons name="call" size={22} color={theme.brand} />
                                      </Pressable>
                                      <Pressable
                                        onPress={() => openKitSms(c.phone!)}
                                        style={styles.kitContactActionBtn}
                                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                        accessibilityRole="button"
                                        accessibilityLabel={`Text ${c.name}`}>
                                        <MaterialIcons name="chat" size={22} color={theme.brand} />
                                      </Pressable>
                                      <Pressable
                                        onPress={() => openKitWhatsApp(c.phone!)}
                                        style={styles.kitContactActionBtn}
                                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                        accessibilityRole="button"
                                        accessibilityLabel={`WhatsApp ${c.name}`}>
                                        <FontAwesome5 name="whatsapp" size={20} color="#25D366" />
                                      </Pressable>
                                    </>
                                  ) : null}
                                  {hasEmail ? (
                                    <Pressable
                                      onPress={() =>
                                        void Linking.openURL(`mailto:${encodeURIComponent(c.email!.trim())}`)
                                      }
                                      style={styles.kitContactActionBtn}
                                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                      accessibilityRole="button"
                                      accessibilityLabel={`Email ${c.name}`}>
                                      <MaterialIcons name="mail-outline" size={22} color={theme.brand} />
                                    </Pressable>
                                  ) : null}
                                </View>
                              );
                            })()}
                            {c.pivotNotes ? <Text style={styles.meta}>{c.pivotNotes}</Text> : null}
                            <View style={styles.kitReachRow}>
                              <Text style={styles.kitReachLabel}>Contacted</Text>
                              {kitRowBusy === c.id ? (
                                <ActivityIndicator color={theme.brand} size="small" />
                              ) : (
                                <Switch
                                  value={Boolean(c.contactedAt)}
                                  disabled={!canMutateAppointment}
                                  onValueChange={(v: boolean) => void onSetContactReached(c.id, v)}
                                  trackColor={{ false: theme.border, true: 'rgba(245, 200, 66, 0.35)' }}
                                  thumbColor={c.contactedAt ? theme.brand : theme.surfaceAlt}
                                  accessibilityLabel="Contacted"
                                />
                              )}
                            </View>
                          </View>
                          {canMutateAppointment ? (
                            <Pressable
                              onPress={() => {
                                Alert.alert(
                                  'Remove from this week?',
                                  `${c.name} stays in your contacts — only removed from this appointment.`,
                                  [
                                    { text: 'Cancel', style: 'cancel' },
                                    {
                                      text: 'Remove',
                                      style: 'destructive',
                                      onPress: () =>
                                        void (async () => {
                                          try {
                                            await detachContactsFromAppointment(id, [c.id], {
                                              householdId: viewerHouseholdId || null,
                                            });
                                            await refreshAppointment({ silent: true });
                                          } catch (e) {
                                            Alert.alert(
                                              'Keep in touch',
                                              e instanceof Error ? e.message : 'Could not remove.'
                                            );
                                          }
                                        })(),
                                    },
                                  ]
                                );
                              }}
                              style={styles.kitRemoveBtn}>
                              <MaterialIcons name="close" size={20} color={theme.textSecondary} />
                            </Pressable>
                          ) : null}
                        </View>
                      ))}
                      {showCompact ? (
                        <Pressable onPress={() => setKitListExpanded(true)} style={styles.kitShowMoreBtn}>
                          <Text style={styles.kitShowMoreText}>Show all {kitContacts.length} contacts</Text>
                        </Pressable>
                      ) : null}
                      {kitListExpanded && kitContacts.length > 3 ? (
                        <Pressable onPress={() => setKitListExpanded(false)} style={styles.kitShowMoreBtn}>
                          <Text style={styles.kitShowLessText}>Show less</Text>
                        </Pressable>
                      ) : null}
                    </>
                  );
                })()
              ) : (
                <Text style={styles.empty}>No contacts on this list yet.</Text>
              )}
                </>
              ) : null}
            </View>
          ) : null}
        </ScrollView>
      ) : null}

      {tab === 'chat' ? (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={chatKeyboardVerticalOffset}>
          {loadingMessages ? (
            <ActivityIndicator color={theme.brand} style={styles.loader} />
          ) : (
            <FlatList
              inverted
              data={chatData}
              keyExtractor={(m: AppointmentMessageRecord) => m.id}
              style={styles.chatList}
              contentContainerStyle={styles.msgList}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              ListEmptyComponent={
                <Text style={styles.empty}>No messages yet. Say hi below—you can type @ to ping participants.</Text>
              }
              renderItem={({ item: m }: { item: AppointmentMessageRecord }) => {
                const mine = m.user?.id === user?.id;
                const senderLabel = mine
                  ? (m.user?.name?.trim() || user?.name?.trim() || 'You')
                  : (m.user?.name?.trim() || 'Member');
                return (
                  <View style={[styles.msgRow, mine ? styles.msgRowMine : styles.msgRowTheirs]}>
                    {!mine ? (
                      m.user?.profile_picture_url ? (
                        <Image source={{ uri: m.user.profile_picture_url }} style={styles.msgAvatar} />
                      ) : (
                        <View style={[styles.msgAvatar, styles.msgAvatarPlaceholder]}>
                          <MaterialIcons name="person" size={18} color={theme.textSecondary} />
                        </View>
                      )
                    ) : (
                      <View style={styles.msgAvatarSpacer} />
                    )}
                    <View
                      style={[
                        styles.msgBubble,
                        mine ? styles.msgBubbleMine : styles.msgBubbleTheirs,
                        !mine && styles.msgBubbleTheirsGrow,
                      ]}>
                      <Text style={mine ? styles.msgAuthorMine : styles.msgAuthorTheirs}>{senderLabel}</Text>
                      <Text style={[styles.msgBody, mine && styles.msgBodyMine]}>{m.body}</Text>
                      <Text style={[styles.msgTime, mine ? styles.msgTimeMine : styles.msgTimeTheirs]}>
                        {new Date(m.createdAt).toLocaleString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </Text>
                    </View>
                  </View>
                );
              }}
            />
          )}
          <View style={[styles.msgComposer, { paddingBottom: Math.max(insets.bottom, spacing.sm) }]}>
            <MentionMessageComposer
              containerStyle={styles.msgComposerMentionWrap}
              value={messageDraft}
              onChangeText={setMessageDraft}
              candidates={appointmentMentionCandidates}
              mentionHint="Type @ to mention someone on this appointment—they’ll get a direct notification."
              placeholder="Write a message…"
              placeholderTextColor={theme.textSecondary}
              inputStyle={styles.msgInput}
              multiline
              maxLength={5000}
            />
            <Pressable
              onPress={() => void onSendMessage()}
              disabled={!messageDraft.trim() || sendingMessage}
              style={[styles.msgSend, (!messageDraft.trim() || sendingMessage) && styles.msgSendDisabled]}>
              <MaterialIcons name="send" size={22} color="#111827" />
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      ) : null}

      {tab === 'tasks' ? (
        <ScrollView style={styles.tabPanel} contentContainerStyle={styles.bodyScroll}>
          {canMutateAppointment ? (
            <View style={styles.taskActionRow}>
              <Pressable
                onPress={() => {
                  setNewTaskTitle('');
                  setNewTaskIsPrivate(false);
                  setModalAddTask(true);
                }}
                style={styles.addTaskBtnHalf}>
                <MaterialIcons name="add" size={20} color="#111827" />
                <Text style={styles.addTaskBtnText}>New task</Text>
              </Pressable>
              <Pressable onPress={() => void openAttachTasksPicker()} style={styles.addTaskBtnHalf}>
                <MaterialIcons name="playlist-add" size={20} color="#111827" />
                <Text style={styles.addTaskBtnText}>Attach existing</Text>
              </Pressable>
            </View>
          ) : null}
          <Text style={styles.hint}>
            Link prep and follow-ups here—create new tasks or attach pending household tasks due this day or with no due
            date.
          </Text>
          {loadingTasks ? (
            <ActivityIndicator color={theme.brand} style={styles.loader} />
          ) : appointmentTasks.length === 0 ? (
            <Text style={styles.empty}>No tasks for this appointment yet.</Text>
          ) : (
            appointmentTasks.map((task) => (
              <View key={task.id} style={styles.taskRow}>
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: '/task/[id]',
                      params: { id: task.id, appointmentId: typeof id === 'string' ? id : String(id) },
                    })
                  }
                  style={styles.taskRowMain}
                  android_ripple={{ color: 'rgba(0,0,0,0.08)' }}>
                  <View style={styles.taskRowText}>
                    <View style={styles.taskTitleRow}>
                      {task.isPrivate ? (
                        <MaterialIcons
                          name="lock-outline"
                          size={16}
                          color={theme.textSecondary}
                          style={styles.taskPrivateIcon}
                        />
                      ) : null}
                      <Text style={styles.taskTitle} numberOfLines={2}>
                        {task.title}
                      </Text>
                      <View
                        style={[
                          styles.taskStatusPill,
                          task.status === 'completed' && styles.taskStatusDone,
                        ]}>
                        <Text style={styles.taskStatusText}>
                          {task.status === 'in_progress' ? 'in progress' : task.status}
                        </Text>
                      </View>
                    </View>
                    {task.dueAt ? (
                      <Text style={styles.meta}>
                        Due{' '}
                        {new Date(task.dueAt).toLocaleString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </Text>
                    ) : null}
                    {task.assigneeDisplayName ? (
                      <Text style={styles.meta}>{task.assigneeDisplayName}</Text>
                    ) : null}
                  </View>
                  <MaterialIcons name="chevron-right" size={22} color={theme.textSecondary} />
                </Pressable>
                {canMutateAppointment ? (
                  <View style={styles.taskRowActions}>
                    {task.status === 'pending' || task.status === 'in_progress' ? (
                      <Pressable
                        onPress={async () => {
                          try {
                            await completeTask(task.id);
                            await refreshTasks();
                          } catch (e) {
                            Alert.alert('Task', e instanceof Error ? e.message : 'Could not complete.');
                          }
                        }}
                        style={styles.taskDoneBtn}>
                        <Text style={styles.taskDoneBtnText}>Done</Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      onPress={() => {
                        Alert.alert(
                          'Remove from appointment?',
                          `“${task.title}” stays in your household tasks but won’t be linked to this event.`,
                          [
                            { text: 'Cancel', style: 'cancel' },
                            {
                              text: 'Unlink',
                              style: 'destructive',
                              onPress: () => void onDetachTaskFromAppointment(task.id),
                            },
                          ]
                        );
                      }}
                      style={styles.taskDetachBtn}>
                      <Text style={styles.taskDetachBtnText}>Unlink</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ))
          )}
          <Pressable onPress={() => router.push('/(tabs)/tasks')} style={styles.linkBtn}>
            <Text style={styles.linkBtnText}>Open household tasks</Text>
          </Pressable>
        </ScrollView>
      ) : null}

      {tab === 'reminders' ? (
        <ScrollView
          style={styles.tabPanel}
          contentContainerStyle={styles.bodyScroll}
          keyboardShouldPersistTaps="handled">
          {!reminderSettingsFailed && reminderSettings ? (
            <View style={styles.card}>
              <View style={styles.reminderTitleRow}>
                <Text style={styles.cardTitle}>Reminders</Text>
                {reminderSettings.isCustom ? (
                  <Text style={styles.reminderCustomBadge}>Customized</Text>
                ) : (
                  <Text style={styles.reminderDefaultBadge}>Default</Text>
                )}
              </View>
              <Text style={styles.meta}>{formatReminderScheduleSummaryShort(reminderSettings)}</Text>
              {canMutateAppointment ? (
                <Pressable
                  onPress={() => (remindersEditorOpen ? closeReminderEditor() : openReminderEditor())}
                  style={styles.reminderEditorToggle}
                  accessibilityRole="button"
                  accessibilityLabel={
                    remindersEditorOpen ? 'Hide reminder schedule editor' : 'Show reminder schedule editor'
                  }>
                  <MaterialIcons
                    name={remindersEditorOpen ? 'expand-less' : 'expand-more'}
                    size={22}
                    color={theme.textSecondary}
                  />
                  <Text style={styles.reminderEditorToggleText}>
                    {remindersEditorOpen ? 'Hide schedule editor' : 'Customize notification schedule'}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
          {reminderSettingsFailed ? (
            <View style={styles.card}>
              <View style={styles.reminderTitleRow}>
                <Text style={styles.cardTitle}>Reminders</Text>
              </View>
              <Text style={styles.meta}>
                Couldn&apos;t load saved reminders for this event (common for imported calendar items). You can still set
                them for Garaa — they won&apos;t change the source calendar.
              </Text>
              {canMutateAppointment ? (
                <Pressable
                  onPress={() => (remindersEditorOpen ? closeReminderEditor() : openReminderEditor())}
                  style={styles.reminderEditorToggle}
                  accessibilityRole="button"
                  accessibilityLabel={
                    remindersEditorOpen ? 'Hide reminder schedule editor' : 'Show reminder schedule editor'
                  }>
                  <MaterialIcons
                    name={remindersEditorOpen ? 'expand-less' : 'expand-more'}
                    size={22}
                    color={theme.textSecondary}
                  />
                  <Text style={styles.reminderEditorToggleText}>
                    {remindersEditorOpen ? 'Hide schedule editor' : 'Customize notification schedule'}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {canMutateAppointment && remindersEditorOpen ? (
            <View style={styles.card}>
              <Text style={styles.modalTitle}>Reminder schedule</Text>
              <Text style={styles.hint}>
                Lead times before start (not including the automatic &quot;event starting&quot; notification unless you mute
                all). Read-only members can view but not edit.
              </Text>
              {appointmentHasReminderSeries ? (
                <>
                  <Text style={styles.fieldLabel}>Apply to series</Text>
                  <Text style={styles.meta}>
                    This event repeats. Choose whether reminder changes affect only this occurrence or more.
                  </Text>
                  <View style={styles.reminderScopeRow}>
                    {(
                      [
                        ['this', 'This only'],
                        ['this_and_future', 'This & future'],
                        ['all', 'All'],
                      ] as const
                    ).map(([key, lbl]) => (
                      <Pressable
                        key={key}
                        onPress={() => !reminderSaving && setReminderSeriesScope(key)}
                        style={[
                          styles.reminderScopeChip,
                          reminderSeriesScope === key && styles.reminderScopeChipActive,
                        ]}>
                        <Text
                          style={[
                            styles.reminderScopeChipText,
                            reminderSeriesScope === key && styles.reminderScopeChipTextActive,
                          ]}>
                          {lbl}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : null}
              <View style={styles.reminderModalMuteRow}>
                <View style={styles.reminderModalMuteText}>
                  <Text style={styles.reminderModalMuteLabel}>Mute all for this appointment</Text>
                  <Text style={styles.meta}>No reminders, including at start time.</Text>
                </View>
                <Switch
                  value={reminderMuteAll}
                  onValueChange={setReminderMuteAll}
                  disabled={reminderSaving}
                  trackColor={{ false: theme.border, true: 'rgba(245, 200, 66, 0.35)' }}
                  thumbColor={reminderMuteAll ? theme.brand : theme.surfaceAlt}
                />
              </View>
              {reminderMuteAll ? (
                <Text style={styles.meta}>Turn off mute to set specific reminder times again.</Text>
              ) : (
                <PerAppointmentReminderEditor
                  showEnableSwitch={false}
                  customEnabled
                  onCustomEnabledChange={() => {}}
                  rows={reminderEditRows}
                  onRowsChange={setReminderEditRows}
                />
              )}
              {reminderSettings?.isCustom ? (
                <Pressable
                  onPress={() => !reminderSaving && confirmResetReminderToDefault()}
                  disabled={reminderSaving}
                  style={styles.linkBtn}>
                  <Text style={[styles.linkBtnText, reminderSaving && { opacity: 0.5 }]}>Reset to default</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => void saveReminderSettings()}
                disabled={reminderSaving}
                style={styles.primaryBtn}>
                <Text style={styles.primaryBtnText}>{reminderSaving ? 'Saving…' : 'Save'}</Text>
              </Pressable>
              <Pressable onPress={() => closeReminderEditor()} style={styles.linkBtn} disabled={reminderSaving}>
                <Text style={[styles.linkBtnText, reminderSaving && { opacity: 0.5 }]}>Cancel</Text>
              </Pressable>
            </View>
          ) : null}
        </ScrollView>
      ) : null}

      {tab === 'participants' ? (
        <ScrollView style={styles.tabPanel} contentContainerStyle={styles.bodyScroll}>
          {canMutateAppointment ? (
            <View style={styles.inviteBtnRow}>
              <Pressable
                onPress={() => {
                  setInviteSearchQuery('');
                  setInviteSuggestions([]);
                  setModalUser(true);
                }}
                style={styles.secondaryBtn}>
                <Text style={styles.secondaryBtnText}>Invite user</Text>
              </Pressable>
              <Pressable onPress={() => setModalGuest(true)} style={styles.secondaryBtn}>
                <Text style={styles.secondaryBtnText}>Email / phone</Text>
              </Pressable>
              <Pressable onPress={() => setModalConn(true)} style={styles.secondaryBtn}>
                <Text style={styles.secondaryBtnText}>Household</Text>
              </Pressable>
            </View>
          ) : !writer ? (
            <Text style={styles.hint}>Only owners and partners can invite participants.</Text>
          ) : (
            <Text style={styles.hint}>This event was cancelled — participants can&apos;t be added or changed.</Text>
          )}
          {loadingParticipants ? (
            <ActivityIndicator color={theme.brand} style={styles.loader} />
          ) : (
            participants.map((p) => {
              const u = p.user;
              const displayName =
                u?.name?.trim() || u?.username?.trim() || u?.email?.trim() || 'Guest';
              const detailParts: string[] = [];
              if (u?.username?.trim()) detailParts.push(`@${u.username.trim()}`);
              if (u?.email?.trim()) detailParts.push(u.email.trim());
              if (u?.phone?.trim()) detailParts.push(u.phone.trim());
              const detailLine = detailParts.length > 0 ? detailParts.join(' · ') : '—';
              return (
              <View key={p.id} style={styles.personRow}>
                {u?.profile_picture_url ? (
                  <Image source={{ uri: u.profile_picture_url }} style={styles.msgAvatar} />
                ) : (
                  <View style={[styles.msgAvatar, styles.msgAvatarPlaceholder]}>
                    <MaterialIcons name="person" size={18} color={theme.textSecondary} />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.personName}>{displayName}</Text>
                  <Text style={styles.personEmail}>{detailLine}</Text>
                </View>
                <View
                  style={[
                    styles.statusPill,
                    p.status === 'pending' && styles.pillPending,
                    p.status === 'accepted' && styles.pillAccepted,
                    p.status === 'declined' && styles.pillDeclined,
                  ]}>
                  <Text style={styles.statusPillText}>{p.status}</Text>
                </View>
              </View>
              );
            })
          )}
        </ScrollView>
      ) : null}

      {tab === 'meals' ? (
        <ScrollView style={styles.tabPanel} contentContainerStyle={styles.bodyScroll}>
          {canMutateAppointment ? (
            <View style={styles.inviteBtnRow}>
              <Pressable
                onPress={() => {
                  prefillMealDates();
                  setModalMealCreate(true);
                }}
                style={styles.secondaryBtn}>
                <Text style={styles.secondaryBtnText}>Create meal plan</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setAiPrompt('');
                  setAiPreview(null);
                  setModalAi(true);
                }}
                style={styles.secondaryBtn}>
                <Text style={styles.secondaryBtnText}>AI suggest</Text>
              </Pressable>
            </View>
          ) : writer && appointmentCancelled ? (
            <Text style={styles.hint}>This event was cancelled — meal plans can&apos;t be changed here.</Text>
          ) : null}
          {loadingMeals ? (
            <ActivityIndicator color={theme.brand} style={styles.loader} />
          ) : mealPlans.length === 0 ? (
            <Text style={styles.empty}>No meal plans for this appointment yet.</Text>
          ) : (
            mealPlans.map((mp) => (
              <Pressable key={mp.id} onPress={() => router.push(`/meal-plan/${mp.id}`)} style={styles.mealCard}>
                <Text style={styles.mealCardTitle}>{mp.name || 'Meal plan'}</Text>
                <Text style={styles.meta}>
                  {formatMealPlanDateRange(mp.startsAt, mp.endsAt)} · {mp.meals.length} meal
                  {mp.meals.length === 1 ? '' : 's'}
                </Text>
                <MaterialIcons name="chevron-right" size={20} color={theme.textSecondary} />
              </Pressable>
            ))
          )}
        </ScrollView>
      ) : null}
        </View>
      </View>

      <Modal visible={modalAddTask} transparent animationType="fade" onRequestClose={() => setModalAddTask(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => !creatingTask && setModalAddTask(false)}>
          <Pressable style={styles.modalCard} onPress={(e: GestureResponderEvent) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>New task</Text>
            <Text style={styles.hint}>Creates a household task and links it to this appointment.</Text>
            <TextInput
              value={newTaskTitle}
              onChangeText={setNewTaskTitle}
              placeholder="What needs to be done?"
              placeholderTextColor={theme.textSecondary}
              style={styles.input}
              autoFocus
            />
            <View style={styles.newTaskPrivateRow}>
              <View style={styles.newTaskPrivateText}>
                <Text style={styles.fieldLabel}>Private</Text>
                <Text style={styles.meta}>Only you will see this task in the household.</Text>
              </View>
              <Switch
                value={newTaskIsPrivate}
                onValueChange={setNewTaskIsPrivate}
                disabled={creatingTask}
                trackColor={{ false: theme.border, true: 'rgba(245, 200, 66, 0.35)' }}
                thumbColor={newTaskIsPrivate ? theme.brand : theme.surfaceAlt}
              />
            </View>
            <Pressable
              onPress={() => void onCreateAppointmentTask()}
              style={styles.primaryBtn}
              disabled={!newTaskTitle.trim() || creatingTask}>
              <Text style={styles.primaryBtnText}>{creatingTask ? 'Saving…' : 'Save'}</Text>
            </Pressable>
            <Pressable onPress={() => !creatingTask && setModalAddTask(false)} style={styles.linkBtn}>
              <Text style={styles.linkBtnText}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={modalAttachTasks}
        transparent
        animationType="fade"
        onRequestClose={() => !attachingTasks && setModalAttachTasks(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => !attachingTasks && setModalAttachTasks(false)}>
          <Pressable
            style={[styles.modalCard, { maxHeight: '85%' }]}
            onPress={(e: GestureResponderEvent) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>Attach household tasks</Text>
            <Text style={styles.hint}>
              Pending tasks only. Shown if they have{' '}
              <Text style={{ fontWeight: '800' }}>no due date</Text> or are due on{' '}
              <Text style={{ fontWeight: '800' }}>
                {appointment
                  ? new Date(appointment.startsAt).toLocaleDateString(undefined, {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                    })
                  : 'this event'}
              </Text>{' '}
              (same calendar day as this appointment). Tasks already linked are hidden.
            </Text>
            {loadingAttachCandidates ? (
              <ActivityIndicator color={theme.brand} style={styles.loader} />
            ) : attachTaskCandidates.length === 0 ? (
              <Text style={styles.meta}>
                No eligible tasks. Add or reschedule tasks on the Tasks tab, or create a new task above.
              </Text>
            ) : (
              <ScrollView style={{ maxHeight: 360 }} keyboardShouldPersistTaps="handled">
                {attachTaskCandidates.map((t) => (
                  <Pressable
                    key={t.id}
                    onPress={() =>
                      setAttachTaskSelected((s) => ({
                        ...s,
                        [t.id]: !s[t.id],
                      }))
                    }
                    style={styles.kitPickRow}>
                    <MaterialIcons
                      name={attachTaskSelected[t.id] ? 'check-box' : 'check-box-outline-blank'}
                      size={22}
                      color={attachTaskSelected[t.id] ? theme.brand : theme.textSecondary}
                    />
                    <View style={styles.kitPickText}>
                      <Text style={styles.personName} numberOfLines={2}>
                        {t.title}
                      </Text>
                      <Text style={styles.meta}>
                        {t.dueAt
                          ? `Due ${new Date(t.dueAt).toLocaleString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              hour: 'numeric',
                              minute: '2-digit',
                            })}`
                          : 'No due date'}
                        {t.assigneeDisplayName ? ` · ${t.assigneeDisplayName}` : ''}
                      </Text>
                    </View>
                  </Pressable>
                ))}
              </ScrollView>
            )}
            <Pressable
              onPress={() => void onAttachTasksConfirm()}
              disabled={
                attachingTasks ||
                loadingAttachCandidates ||
                attachTaskCandidates.length === 0 ||
                !Object.values(attachTaskSelected).some(Boolean)
              }
              style={[
                styles.primaryBtn,
                (attachingTasks ||
                  loadingAttachCandidates ||
                  attachTaskCandidates.length === 0 ||
                  !Object.values(attachTaskSelected).some(Boolean)) &&
                  styles.kitModalBtnMuted,
              ]}>
              <Text style={styles.primaryBtnText}>{attachingTasks ? 'Attaching…' : 'Attach selected'}</Text>
            </Pressable>
            <Pressable onPress={() => !attachingTasks && setModalAttachTasks(false)} style={styles.linkBtn}>
              <Text style={styles.linkBtnText}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={modalUser} transparent animationType="fade" onRequestClose={() => setModalUser(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setModalUser(false)}>
          <Pressable style={[styles.modalCard, styles.inviteModalCard]} onPress={(e: GestureResponderEvent) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>Invite app user</Text>
            <Text style={styles.hint}>
              Search by name or username. Tap someone to send them an invite (connections and past guests
              appear first).
            </Text>
            <View style={styles.inviteSearchWrap}>
              <MaterialIcons name="search" size={22} color={theme.textSecondary} />
              <TextInput
                value={inviteSearchQuery}
                onChangeText={setInviteSearchQuery}
                placeholder="Search…"
                placeholderTextColor={theme.textSecondary}
                style={styles.inviteSearchInput}
                autoCapitalize="none"
                autoCorrect={false}
                autoFocus
              />
            </View>
            {inviteSuggestLoading ? (
              <ActivityIndicator color={theme.brand} style={styles.inviteSuggestLoader} />
            ) : null}
            <ScrollView
              style={styles.inviteSuggestList}
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled>
              {!inviteSuggestLoading &&
              inviteSuggestions.length === 0 &&
              inviteSearchQuery.trim().length > 0 ? (
                <Text style={styles.inviteEmpty}>No one matches that search.</Text>
              ) : null}
              {!inviteSuggestLoading &&
              inviteSuggestions.length === 0 &&
              inviteSearchQuery.trim().length === 0 ? (
                <Text style={styles.inviteEmpty}>
                  No suggested people yet. Type a name or @username to search.
                </Text>
              ) : null}
              {inviteSuggestions.map((p) => (
                <Pressable
                  key={p.id}
                  onPress={async () => {
                    if (!id) return;
                    try {
                      await inviteUserToAppointment(id, { userId: p.id });
                      setModalUser(false);
                      setInviteSearchQuery('');
                      setInviteSuggestions([]);
                      await refreshParticipants();
                    } catch (e) {
                      Alert.alert('Invite', e instanceof Error ? e.message : 'Failed.');
                    }
                  }}
                  style={styles.inviteSuggestRow}>
                  <Text style={styles.inviteSuggestName}>{p.name}</Text>
                  <Text style={styles.inviteSuggestMeta}>
                    @{p.username} · {p.source === 'connection' ? 'Connection' : 'Past invite'}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            <Pressable onPress={() => setModalUser(false)} style={styles.linkBtn}>
              <Text style={styles.linkBtnText}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={modalGuest} transparent animationType="fade">
        <Pressable style={styles.modalBackdrop} onPress={() => setModalGuest(false)}>
          <Pressable style={styles.modalCard} onPress={(e: GestureResponderEvent) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>Invite by email or phone</Text>
            <TextInput
              value={guestName}
              onChangeText={setGuestName}
              placeholder="Name (optional)"
              placeholderTextColor={theme.textSecondary}
              style={styles.input}
            />
            <TextInput
              value={guestEmail}
              onChangeText={setGuestEmail}
              placeholder="Email"
              placeholderTextColor={theme.textSecondary}
              style={styles.input}
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <TextInput
              value={guestPhone}
              onChangeText={setGuestPhone}
              placeholder="Phone"
              placeholderTextColor={theme.textSecondary}
              style={styles.input}
              keyboardType="phone-pad"
            />
            <Pressable
              onPress={async () => {
                if (!id) return;
                if (!guestEmail.trim() && !guestPhone.trim()) {
                  Alert.alert('Contact', 'Enter an email or phone number.');
                  return;
                }
                try {
                  await inviteNonUserToAppointment(id, {
                    name: guestName.trim() || null,
                    email: guestEmail.trim() || null,
                    phone: guestPhone.trim() || null,
                  });
                  setModalGuest(false);
                  setGuestName('');
                  setGuestEmail('');
                  setGuestPhone('');
                  Alert.alert('Sent', 'They will receive a link to join.');
                } catch (e) {
                  Alert.alert('Invite', e instanceof Error ? e.message : 'Failed.');
                }
              }}
              style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>Send</Text>
            </Pressable>
            <Pressable onPress={() => setModalGuest(false)} style={styles.linkBtn}>
              <Text style={styles.linkBtnText}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={modalConn} transparent animationType="fade" onRequestClose={() => setModalConn(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setModalConn(false)}>
          <Pressable style={[styles.modalCard, { maxHeight: '85%' }]} onPress={(e: GestureResponderEvent) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>Invite connected household</Text>
            <Text style={styles.meta}>Search and scroll — large lists load in pages.</Text>
            <ConnectionSearchFlatList
              householdId={viewerHouseholdId || null}
              enabled={modalConn}
              maxHeight={380}
              renderItem={({ item: c }: { item: HouseholdConnectionRecord }) => (
                <Pressable
                  key={c.id}
                  onPress={async () => {
                    if (!id) return;
                    try {
                      await inviteConnectionToAppointment(id, c.id);
                      setModalConn(false);
                      Alert.alert('Shared', `${c.connectedHousehold.name} has been notified.`);
                    } catch (e) {
                      Alert.alert('Invite', e instanceof Error ? e.message : 'Failed.');
                    }
                  }}
                  style={styles.connPick}>
                  <Text style={styles.personName}>{c.connectedHousehold.name}</Text>
                  {c.connectedHousehold.username ? (
                    <Text style={styles.meta}>@{c.connectedHousehold.username}</Text>
                  ) : null}
                </Pressable>
              )}
            />
            <Pressable onPress={() => setModalConn(false)} style={styles.linkBtn}>
              <Text style={styles.linkBtnText}>Close</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={modalMealCreate} transparent animationType="fade">
        <Pressable style={styles.modalBackdrop} onPress={() => setModalMealCreate(false)}>
          <Pressable style={styles.modalCard} onPress={(e: GestureResponderEvent) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>New meal plan</Text>
            <TextInput
              value={mealName}
              onChangeText={setMealName}
              placeholder="Name"
              placeholderTextColor={theme.textSecondary}
              style={styles.input}
            />
            <Text style={styles.fieldLabel}>Start date (YYYY-MM-DD)</Text>
            <TextInput
              value={mealStart}
              onChangeText={setMealStart}
              placeholder="2026-03-30"
              placeholderTextColor={theme.textSecondary}
              style={styles.input}
              autoCapitalize="none"
            />
            <Text style={styles.fieldLabel}>End date (YYYY-MM-DD)</Text>
            <TextInput
              value={mealEnd}
              onChangeText={setMealEnd}
              placeholder="2026-03-30"
              placeholderTextColor={theme.textSecondary}
              style={styles.input}
              autoCapitalize="none"
            />
            <Pressable
              onPress={async () => {
                if (!id || mealBusy) return;
                if (!mealStart.trim() || !mealEnd.trim()) {
                  Alert.alert('Dates', 'Enter start and end dates.');
                  return;
                }
                try {
                  setMealBusy(true);
                  await createAppointmentMealPlan(id, {
                    name: mealName.trim() || null,
                    startsAt: mealStart.trim(),
                    endsAt: mealEnd.trim(),
                  });
                  setModalMealCreate(false);
                  await refreshMeals();
                } catch (e) {
                  Alert.alert('Meal plan', e instanceof Error ? e.message : 'Failed.');
                } finally {
                  setMealBusy(false);
                }
              }}
              style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>{mealBusy ? 'Saving…' : 'Create'}</Text>
            </Pressable>
            <Pressable onPress={() => setModalMealCreate(false)} style={styles.linkBtn}>
              <Text style={styles.linkBtnText}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={modalAi} transparent animationType="fade">
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => {
            Keyboard.dismiss();
            if (!aiBusy) setModalAi(false);
          }}>
          <Pressable
            style={[styles.modalCard, styles.aiMealModalCard]}
            onPress={(e: GestureResponderEvent) => {
              Keyboard.dismiss();
              e.stopPropagation();
            }}>
            <Text style={styles.modalTitle}>AI meal suggestions</Text>
            <TextInput
              value={aiPrompt}
              onChangeText={setAiPrompt}
              placeholder="Describe the meals you want…"
              placeholderTextColor={theme.textSecondary}
              style={[styles.input, { minHeight: 88, textAlignVertical: 'top' }]}
              multiline
              blurOnSubmit={false}
              onSubmitEditing={() => Keyboard.dismiss()}
            />
            <Pressable
              onPress={async () => {
                if (!id || !aiPrompt.trim() || aiBusy) return;
                try {
                  setAiBusy(true);
                  Keyboard.dismiss();
                  const sug = await suggestAppointmentMealsWithAi(id, aiPrompt.trim());
                  setAiPreview(sug);
                  Keyboard.dismiss();
                } catch (e) {
                  Alert.alert('AI', e instanceof Error ? e.message : 'Failed.');
                } finally {
                  setAiBusy(false);
                }
              }}
              style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>{aiBusy ? 'Thinking…' : 'Get suggestions'}</Text>
            </Pressable>
            {aiPreview ? (
              <ScrollView
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                nestedScrollEnabled
                showsVerticalScrollIndicator={false}
                style={styles.aiMealPreviewScroll}>
                <Text style={styles.previewTitle}>{aiPreview.name}</Text>
                {aiPreview.meals.slice(0, 6).map((m, i) => (
                  <Text key={`${m.date}-${i}`} style={styles.meta}>
                    {m.date} · {m.type} · {m.title}
                  </Text>
                ))}
                {aiPreview.meals.length > 6 ? <Text style={styles.meta}>…and more</Text> : null}
                <Pressable
                  onPress={async () => {
                    if (!id || !aiPreview || mealBusy) return;
                    try {
                      setMealBusy(true);
                      Keyboard.dismiss();
                      await createAppointmentMealPlan(id, {
                        name: aiPreview.name,
                        startsAt: aiPreview.meals[0]?.date ?? mealStart,
                        endsAt: aiPreview.meals[aiPreview.meals.length - 1]?.date ?? mealEnd,
                        notes: aiPreview.notes ?? undefined,
                        meals: aiPreview.meals.map((m) => ({
                          date: m.date,
                          type: m.type,
                          title: m.title,
                          recipe: m.recipe ?? undefined,
                          notes: m.notes ?? undefined,
                        })),
                      });
                      setModalAi(false);
                      setAiPreview(null);
                      await refreshMeals();
                      prefillMealDates();
                    } catch (e) {
                      Alert.alert('Save plan', e instanceof Error ? e.message : 'Failed.');
                    } finally {
                      setMealBusy(false);
                    }
                  }}
                  style={styles.primaryBtn}>
                  <Text style={styles.primaryBtnText}>{mealBusy ? 'Saving…' : 'Save as meal plan'}</Text>
                </Pressable>
              </ScrollView>
            ) : null}
            <Pressable
              onPress={() => {
                Keyboard.dismiss();
                if (!aiBusy) setModalAi(false);
              }}
              style={styles.linkBtn}>
              <Text style={styles.linkBtnText}>Close</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={modalKitAttach} transparent animationType="fade">
        <Pressable style={styles.modalBackdrop} onPress={() => !kitAttachBusy && setModalKitAttach(false)}>
          <Pressable style={[styles.modalCard, { maxHeight: '85%' }]} onPress={(e: GestureResponderEvent) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>Add contacts</Text>
            {kitPickLoading ? (
              <ActivityIndicator color={theme.brand} style={styles.loader} />
            ) : kitPickList.length === 0 ? (
              <Text style={styles.meta}>
                Everyone is already on this list, or you have no contacts yet. Add people under Menu → Contacts.
              </Text>
            ) : (
              <ScrollView style={{ maxHeight: 360 }} keyboardShouldPersistTaps="handled">
                {kitPickList.map((p) => (
                  <Pressable
                    key={p.id}
                    onPress={() =>
                      setKitPickSelected((s) => ({
                        ...s,
                        [p.id]: !s[p.id],
                      }))
                    }
                    style={styles.kitPickRow}>
                    <MaterialIcons
                      name={kitPickSelected[p.id] ? 'check-box' : 'check-box-outline-blank'}
                      size={22}
                      color={kitPickSelected[p.id] ? theme.brand : theme.textSecondary}
                    />
                    <View style={styles.kitPickText}>
                      <Text style={styles.personName}>{p.name}</Text>
                      {p.phone ? <Text style={styles.meta}>{p.phone}</Text> : null}
                    </View>
                  </Pressable>
                ))}
              </ScrollView>
            )}
            <Pressable
              onPress={() =>
                void (async () => {
                  if (!id || typeof id !== 'string') return;
                  const ids = Object.entries(kitPickSelected)
                    .filter(([, v]) => v)
                    .map(([k]) => k);
                  if (ids.length === 0) {
                    Alert.alert('Select contacts', 'Pick at least one person.');
                    return;
                  }
                  setKitAttachBusy(true);
                  try {
                    await attachContactsToAppointment(id, ids, {
                      householdId: viewerHouseholdId || null,
                    });
                    setModalKitAttach(false);
                    await refreshAppointment({ silent: true });
                  } catch (e) {
                    Alert.alert('Keep in touch', e instanceof Error ? e.message : 'Could not attach.');
                  } finally {
                    setKitAttachBusy(false);
                  }
                })()
              }
              disabled={kitAttachBusy || kitPickList.length === 0}
              style={[
                styles.primaryBtn,
                (kitAttachBusy || kitPickList.length === 0) && styles.kitModalBtnMuted,
              ]}>
              <Text style={styles.primaryBtnText}>{kitAttachBusy ? 'Saving…' : 'Add to list'}</Text>
            </Pressable>
            <Pressable
              onPress={() => !kitAttachBusy && setModalKitAttach(false)}
              style={styles.linkBtn}>
              <Text style={styles.linkBtnText}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    screenInner: { flex: 1 },
    /** Prevents the tab chip strip from shrinking when the chat panel uses flex:1 + FlatList. */
    tabStripScroll: {
      flexGrow: 0,
      flexShrink: 0,
    },
    tabBody: {
      flex: 1,
      minHeight: 0,
    },
    tabPanel: { flex: 1 },
    flex: { flex: 1 },
    loader: { marginTop: spacing.lg },
    error: { color: theme.danger, fontSize: 15, padding: spacing.md },
    tabRow: {
      flexDirection: 'row',
      gap: 8,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    tabChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: 2,
      borderColor: 'rgba(199, 210, 235, 0.42)',
      backgroundColor: theme.surfaceAlt,
    },
    tabChipBadge: {
      minWidth: 18,
      paddingHorizontal: 5,
      paddingVertical: 2,
      borderRadius: 9,
      backgroundColor: 'rgba(185, 28, 28, 0.85)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    tabChipBadgeText: {
      color: '#FEF2F2',
      fontSize: 10,
      fontWeight: '800',
    },
    tabChipActive: {
      borderColor: theme.brand,
      borderWidth: 2,
      backgroundColor: theme.brand,
    },
    tabChipText: { color: '#D8E2F5', fontWeight: '700', fontSize: 13 },
    tabChipTextActive: { color: '#111827', fontWeight: '800' },
    bodyScroll: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.sm },
    overviewLazyRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.xs,
      marginBottom: spacing.xs,
    },
    banner: {
      backgroundColor: 'rgba(59, 130, 246, 0.15)',
      borderRadius: radius.lg,
      padding: spacing.md,
      gap: spacing.sm,
      borderWidth: 1,
      borderColor: '#3B82F6',
    },
    bannerTitle: { color: theme.textPrimary, fontWeight: '800', fontSize: 16 },
    bannerSub: { color: theme.textSecondary, fontSize: 14 },
    bannerActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
    bannerAccept: {
      flex: 1,
      backgroundColor: theme.brand,
      paddingVertical: 10,
      borderRadius: radius.md,
      alignItems: 'center',
    },
    bannerAcceptText: { color: '#111827', fontWeight: '800' },
    bannerDecline: {
      flex: 1,
      borderWidth: 1,
      borderColor: theme.border,
      paddingVertical: 10,
      borderRadius: radius.md,
      alignItems: 'center',
    },
    bannerDeclineText: { color: theme.textPrimary, fontWeight: '700' },
    cancelledBanner: {
      backgroundColor: 'rgba(148, 163, 184, 0.15)',
      borderRadius: radius.lg,
      padding: spacing.md,
      gap: spacing.xs,
      borderWidth: 1,
      borderColor: 'rgba(148, 163, 184, 0.45)',
      marginBottom: spacing.sm,
    },
    cancelledBannerTitle: { color: theme.textPrimary, fontWeight: '800', fontSize: 16 },
    cancelledBannerSub: { color: theme.textSecondary, fontSize: 14, lineHeight: 20 },
    cardTitleCancelled: {
      textDecorationLine: 'line-through',
      opacity: 0.75,
    },
    cancelledPill: {
      alignSelf: 'flex-start',
      fontSize: 11,
      fontWeight: '800',
      textTransform: 'uppercase',
      color: '#FECACA',
      backgroundColor: 'rgba(127, 29, 29, 0.5)',
      borderWidth: 1,
      borderColor: 'rgba(248, 113, 113, 0.45)',
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 8,
      overflow: 'hidden',
    },
    cancelEventRow: {
      marginTop: spacing.sm,
      flexDirection: 'row',
      alignItems: 'stretch',
      gap: spacing.sm,
    },
    cancelEventBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      borderWidth: 2,
      borderColor: 'rgba(185, 28, 28, 0.55)',
      backgroundColor: 'rgba(254, 226, 226, 0.12)',
      paddingVertical: 12,
      borderRadius: radius.md,
    },
    cancelEventBtnGrow: {
      flex: 1,
      minWidth: 0,
    },
    deleteEventIconBtn: {
      width: 48,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: 'rgba(248, 113, 113, 0.35)',
      backgroundColor: 'rgba(127, 29, 29, 0.25)',
    },
    deleteEventIconBtnDisabled: {
      opacity: 0.45,
    },
    cancelEventBtnText: { color: '#FECACA', fontWeight: '800', fontSize: 15 },
    card: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      padding: spacing.md,
      gap: spacing.sm,
    },
    cardTitle: {
      color: theme.textPrimary,
      fontSize: 20,
      fontWeight: '800',
    },
    detailsCardTopRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    detailsCardTitleBlock: {
      flex: 1,
      minWidth: 0,
    },
    detailsCardShareBtn: {
      padding: 6,
      marginTop: -2,
      marginRight: -2,
    },
    cancelledPillBelowTitle: {
      marginTop: spacing.xs,
    },
    sourcePillRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    holidayPill: {
      alignSelf: 'flex-start',
      fontSize: 11,
      fontWeight: '800',
      textTransform: 'uppercase',
      color: '#FFE4E9',
      backgroundColor: 'rgba(190, 18, 60, 0.45)',
      borderWidth: 1,
      borderColor: 'rgba(253, 164, 175, 0.55)',
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 8,
      overflow: 'hidden',
    },
    importedPill: {
      alignSelf: 'flex-start',
      fontSize: 11,
      fontWeight: '800',
      textTransform: 'uppercase',
      color: '#E0F2FE',
      backgroundColor: 'rgba(12, 74, 110, 0.65)',
      borderWidth: 1,
      borderColor: 'rgba(125, 211, 252, 0.5)',
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 8,
      overflow: 'hidden',
    },
    meta: {
      color: theme.textSecondary,
      fontSize: 14,
      lineHeight: 20,
    },
    heroWhenBlock: {
      marginTop: spacing.xs,
      gap: 2,
    },
    heroDateLine: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '700',
    },
    heroTimeLine: {
      color: theme.textSecondary,
      fontSize: 15,
      fontWeight: '600',
    },
    heroLocationRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 6,
      marginTop: spacing.xs,
    },
    heroLocationIcon: { marginTop: 2 },
    moreAboutToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      marginTop: spacing.sm,
      paddingVertical: spacing.xs,
    },
    moreAboutToggleText: {
      color: theme.textSecondary,
      fontSize: 14,
      fontWeight: '700',
    },
    moreAboutBody: {
      gap: spacing.sm,
      paddingTop: spacing.xs,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    notes: {
      color: theme.textPrimary,
      fontSize: 15,
      lineHeight: 22,
    },
    icsActionBtnDisabled: {
      opacity: 0.45,
    },
    kitShowMoreBtn: {
      alignSelf: 'flex-start',
      marginTop: spacing.sm,
      paddingVertical: spacing.xs,
    },
    kitShowMoreText: {
      color: theme.brand,
      fontSize: 14,
      fontWeight: '700',
    },
    kitShowLessText: {
      color: theme.textSecondary,
      fontSize: 14,
      fontWeight: '600',
    },
    chatList: { flex: 1, minHeight: 0 },
    msgList: { flexGrow: 1, padding: spacing.md, paddingTop: spacing.sm, gap: spacing.md },
    empty: { color: theme.textSecondary, textAlign: 'center', marginTop: spacing.lg },
    msgRow: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: spacing.sm,
      maxWidth: '92%',
    },
    msgRowMine: { alignSelf: 'flex-end' },
    msgRowTheirs: { alignSelf: 'flex-start' },
    msgAvatar: { width: 36, height: 36, borderRadius: 18 },
    msgAvatarSpacer: { width: 36 },
    msgAvatarPlaceholder: {
      backgroundColor: theme.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    msgBubble: {
      maxWidth: '100%',
      borderRadius: radius.lg,
      paddingVertical: 10,
      paddingHorizontal: 14,
    },
    msgBubbleMine: {
      backgroundColor: theme.brand,
    },
    msgBubbleTheirs: {
      backgroundColor: theme.surfaceAlt,
      borderWidth: 1,
      borderColor: theme.border,
    },
    msgBubbleTheirsGrow: { flex: 1, minWidth: 0 },
    msgAuthorTheirs: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '700',
      marginBottom: 4,
      textAlign: 'left',
    },
    msgAuthorMine: {
      color: 'rgba(17,24,39,0.62)',
      fontSize: 12,
      fontWeight: '700',
      marginBottom: 4,
      textAlign: 'right',
    },
    msgBody: { color: theme.textPrimary, fontSize: 15, lineHeight: 20 },
    msgBodyMine: { color: '#111827' },
    msgTime: { fontSize: 11, marginTop: 6 },
    msgTimeMine: { color: 'rgba(17,24,39,0.55)', textAlign: 'right' },
    msgTimeTheirs: { color: theme.textSecondary },
    msgComposer: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: 8,
      padding: spacing.sm,
      borderTopWidth: 1,
      borderTopColor: theme.border,
      backgroundColor: theme.background,
    },
    msgComposerMentionWrap: {
      flex: 1,
      minWidth: 0,
    },
    msgInput: {
      alignSelf: 'stretch',
      minHeight: 48,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: theme.textPrimary,
      maxHeight: 120,
    },
    msgSend: {
      backgroundColor: theme.brand,
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
    },
    msgSendDisabled: { opacity: 0.4 },
    inviteBtnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    secondaryBtn: {
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
    },
    secondaryBtnText: { color: theme.brand, fontWeight: '700', fontSize: 13 },
    reminderTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: spacing.xs,
    },
    reminderCustomBadge: {
      fontSize: 11,
      fontWeight: '800',
      textTransform: 'uppercase',
      color: '#FDE68A',
      backgroundColor: 'rgba(133, 77, 14, 0.55)',
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
      overflow: 'hidden',
    },
    reminderDefaultBadge: {
      fontSize: 11,
      fontWeight: '800',
      textTransform: 'uppercase',
      color: theme.textSecondary,
      backgroundColor: theme.surfaceAlt,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: theme.border,
      overflow: 'hidden',
    },
    reminderHintMuted: {
      color: theme.textSecondary,
      fontSize: 12,
      lineHeight: 17,
      marginTop: spacing.sm,
      marginBottom: spacing.xs,
    },
    reminderEditorToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: spacing.sm,
      paddingVertical: spacing.xs,
      alignSelf: 'flex-start',
    },
    reminderEditorToggleText: {
      color: theme.brand,
      fontSize: 14,
      fontWeight: '700',
    },
    reminderScopeRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: spacing.xs,
      marginBottom: spacing.sm,
    },
    reminderScopeChip: {
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceAlt,
    },
    reminderScopeChipActive: {
      borderColor: theme.brand,
      backgroundColor: 'rgba(245, 200, 66, 0.15)',
    },
    reminderScopeChipText: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.textSecondary,
    },
    reminderScopeChipTextActive: {
      color: theme.textPrimary,
    },
    newTaskPrivateRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      marginTop: spacing.sm,
    },
    newTaskPrivateText: { flex: 1, minWidth: 0 },
    reminderModalMuteRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      marginBottom: spacing.md,
      paddingVertical: spacing.sm,
    },
    reminderModalMuteText: { flex: 1 },
    reminderModalMuteLabel: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '700',
      marginBottom: 4,
    },
    kitAddBtn: { alignSelf: 'flex-start', marginTop: spacing.xs },
    kitContactRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      marginTop: spacing.md,
      paddingTop: spacing.md,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    kitContactMain: { flex: 1, gap: 6 },
    kitContactActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 4,
      marginTop: 4,
    },
    kitContactActionBtn: {
      padding: 8,
      borderRadius: radius.sm,
    },
    kitReachRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: spacing.sm,
    },
    kitReachLabel: { color: theme.textPrimary, fontSize: 14, fontWeight: '600' },
    kitRemoveBtn: { padding: spacing.xs },
    kitPickRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    kitPickText: { flex: 1 },
    kitModalBtnMuted: { opacity: 0.45 },
    hint: { color: theme.textSecondary, fontSize: 13, marginBottom: spacing.sm },
    personRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    personName: { color: theme.textPrimary, fontWeight: '700', fontSize: 15 },
    personEmail: { color: theme.textSecondary, fontSize: 13 },
    statusPill: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 8,
    },
    statusPillText: { fontSize: 11, fontWeight: '800', textTransform: 'capitalize' },
    pillPending: { backgroundColor: 'rgba(245, 200, 66, 0.2)' },
    pillAccepted: { backgroundColor: 'rgba(34, 197, 94, 0.2)' },
    pillDeclined: { backgroundColor: 'rgba(248, 113, 113, 0.2)' },
    mealCard: {
      flexDirection: 'row',
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      borderRadius: radius.md,
      padding: spacing.md,
      alignItems: 'center',
      gap: spacing.sm,
    },
    mealCardTitle: { color: theme.textPrimary, fontWeight: '700', flex: 1 },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.55)',
      justifyContent: 'center',
      padding: spacing.md,
    },
    modalCard: {
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      padding: spacing.md,
      gap: spacing.sm,
    },
    inviteModalCard: {
      maxHeight: '92%',
    },
    aiMealModalCard: {
      maxHeight: '88%',
    },
    aiMealPreviewScroll: {
      maxHeight: 280,
      marginTop: spacing.xs,
    },
    inviteSuggestLoader: { marginVertical: spacing.xs },
    inviteSuggestList: {
      maxHeight: 200,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
    },
    inviteSuggestRow: {
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    inviteSuggestName: { color: theme.textPrimary, fontWeight: '700', fontSize: 15 },
    inviteSuggestMeta: { color: theme.textSecondary, fontSize: 12, marginTop: 2 },
    inviteSearchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      paddingHorizontal: 10,
      gap: 4,
    },
    inviteSearchInput: {
      flex: 1,
      paddingVertical: 10,
      color: theme.textPrimary,
      fontSize: 15,
    },
    inviteEmpty: {
      padding: spacing.md,
      color: theme.textSecondary,
      fontSize: 14,
      textAlign: 'center',
    },
    modalTitle: { color: theme.textPrimary, fontWeight: '800', fontSize: 17 },
    input: {
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: theme.textPrimary,
      fontSize: 15,
    },
    fieldLabel: { color: theme.textSecondary, fontSize: 12, fontWeight: '700' },
    primaryBtn: {
      backgroundColor: theme.brand,
      paddingVertical: 12,
      borderRadius: radius.md,
      alignItems: 'center',
    },
    primaryBtnText: { color: '#111827', fontWeight: '800' },
    linkBtn: { paddingVertical: 8, alignItems: 'center' },
    linkBtnText: { color: theme.brand, fontWeight: '600' },
    connPick: {
      paddingVertical: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    previewTitle: { color: theme.textPrimary, fontWeight: '800', marginTop: spacing.sm },
    taskRow: {
      flexDirection: 'row',
      alignItems: 'stretch',
      gap: spacing.sm,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      borderRadius: radius.md,
      overflow: 'hidden',
    },
    taskRowMain: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.sm,
      gap: spacing.xs,
    },
    taskRowText: { flex: 1, gap: 2 },
    taskTitleRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
    },
    taskPrivateIcon: { marginTop: 2 },
    taskTitle: { color: theme.textPrimary, fontWeight: '700', fontSize: 15, flex: 1 },
    taskStatusPill: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
      backgroundColor: 'rgba(245, 200, 66, 0.25)',
    },
    taskStatusDone: {
      backgroundColor: 'rgba(34, 197, 94, 0.2)',
    },
    taskStatusText: {
      fontSize: 10,
      fontWeight: '800',
      textTransform: 'capitalize',
      color: theme.textSecondary,
    },
    taskRowActions: {
      flexDirection: 'row',
      alignItems: 'stretch',
      borderLeftWidth: 1,
      borderLeftColor: theme.border,
      backgroundColor: theme.surfaceAlt,
    },
    taskDoneBtn: {
      justifyContent: 'center',
      paddingHorizontal: spacing.sm,
      borderRightWidth: 1,
      borderRightColor: theme.border,
    },
    taskDoneBtnText: { color: theme.brand, fontWeight: '800', fontSize: 13 },
    taskDetachBtn: {
      justifyContent: 'center',
      paddingHorizontal: spacing.sm,
      minWidth: 72,
      alignItems: 'center',
    },
    taskDetachBtnText: { color: theme.danger, fontWeight: '800', fontSize: 13 },
    addTaskBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: theme.brand,
      paddingVertical: 12,
      borderRadius: radius.md,
      marginBottom: spacing.sm,
    },
    taskActionRow: {
      flexDirection: 'row',
      gap: 8,
      marginBottom: spacing.sm,
    },
    addTaskBtnHalf: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: theme.brand,
      paddingVertical: 12,
      borderRadius: radius.md,
    },
    addTaskBtnText: { color: '#111827', fontWeight: '800', fontSize: 15 },
  });
