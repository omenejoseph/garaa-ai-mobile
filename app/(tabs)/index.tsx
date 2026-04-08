import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import { type ComponentProps, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { APP_USER_FALLBACK } from '@/src/design-system/branding';
import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import { createAppointment } from '@/src/services/appointments-api';
import { getDashboard, type DashboardModel } from '@/src/services/dashboard-api';
import {
  createShoppingItem,
  listShoppingItems,
  type ShoppingItem,
  type ShoppingItemCategory,
} from '@/src/services/shopping-items-api';
import { listHouseholdMembers, type MemberOption } from '@/src/services/members-api';
import { AssigneePicker } from '@/src/components/AssigneePicker';
import { NotificationInboxModal } from '@/src/components/notification-inbox-modal';
import { PerAppointmentReminderEditor } from '@/src/components/PerAppointmentReminderEditor';
import { RecurrenceIntervalEditor } from '@/src/components/RecurrenceIntervalEditor';
import { getNotificationStats, type NotificationStats } from '@/src/services/notifications-api';
import { ApiError } from '@/src/services/api';
import { completeTask, createQuickTask, listTasks, startTask } from '@/src/services/tasks-api';
import { useNotificationCountRtdb } from '@/src/hooks/use-notification-count-rtdb';
import {
  newReminderRowId,
  reminderRowsToSortedMinutesForAppointment,
  type ReminderIntervalRow,
} from '@/src/services/notification-reminder-utils';
import { getAiCreditBalance } from '@/src/services/user-settings-api';
import { parseRecurrenceInterval, type RecurrenceIntervalUnit } from '@/src/utils/recurrence';
import { useSubscription } from '@/src/subscription/subscription-context';

function getDefaultDueDate(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 0, 0);
}

function formatDueDateLabel(date: Date): string {
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatDueTimeLabel(date: Date): string {
  return date.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getDefaultAppointmentStartDate(): Date {
  const now = new Date();
  const next = new Date(now);
  next.setMinutes(0, 0, 0);
  next.setHours(now.getHours() + 1);
  return next;
}

function formatAppointmentDateLabel(date: Date): string {
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatAppointmentTimeLabel(date: Date): string {
  return date.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
}

type DashboardListItem = {
  id: string;
  title: string;
  type: 'task' | 'appointment' | 'shopping_item';
  subtitle: string;
  tag: string;
  isUrgent: boolean;
  ownerName?: string | null;
  ownerEmail?: string | null;
  /** Dashboard task rows when API returns `status`. */
  taskStatus?: 'pending' | 'in_progress' | 'completed';
};

const SHOPPING_CATEGORY_TAGS: Record<ShoppingItemCategory, string> = {
  grocery: 'Groceries',
  bathroom_essential: 'Bathroom',
  household_item: 'Household',
  wish_list: 'Wish list',
  other: 'Other',
};

/** Survives dev Strict Mode remounts so concurrent/overlapping fetches share one network round-trip. */
const dashboardBundleInflight = new Map<string, Promise<void>>();
function dashboardBundleKey(householdId: string | null | undefined): string {
  return householdId ?? '__no_household__';
}
let notificationStatsInflight: Promise<NotificationStats> | null = null;

function getNotificationStatsCoalesced(): Promise<NotificationStats> {
  if (notificationStatsInflight) return notificationStatsInflight;
  const p = getNotificationStats();
  notificationStatsInflight = p;
  void p.finally(() => {
    if (notificationStatsInflight === p) notificationStatsInflight = null;
  });
  return p;
}

export default function DashboardScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const [showNotificationInbox, setShowNotificationInbox] = useState(false);
  /** Fallback when RTDB is unavailable or user id missing; refreshed on focus / inbox changes. */
  const [apiUnreadNotificationCount, setApiUnreadNotificationCount] = useState(0);
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [showAppointmentModal, setShowAppointmentModal] = useState(false);
  const [showShoppingModal, setShowShoppingModal] = useState(false);
  const [taskTitleInput, setTaskTitleInput] = useState('');
  const [taskDueDate, setTaskDueDate] = useState<Date>(getDefaultDueDate());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [taskPriority, setTaskPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [taskRepeats, setTaskRepeats] = useState(false);
  const [taskRecurrenceCountInput, setTaskRecurrenceCountInput] = useState('1');
  const [taskRecurrenceUnit, setTaskRecurrenceUnit] = useState<RecurrenceIntervalUnit>('weeks');
  const [appointmentTitleInput, setAppointmentTitleInput] = useState('');
  const [appointmentLocationInput, setAppointmentLocationInput] = useState('');
  const [appointmentNotesInput, setAppointmentNotesInput] = useState('');
  const [appointmentStartDate, setAppointmentStartDate] = useState<Date>(getDefaultAppointmentStartDate());
  const [showAppointmentDatePicker, setShowAppointmentDatePicker] = useState(false);
  const [showAppointmentTimePicker, setShowAppointmentTimePicker] = useState(false);
  const [shoppingNameInput, setShoppingNameInput] = useState('');
  const [shoppingQuantityInput, setShoppingQuantityInput] = useState('');
  const [shoppingCategory, setShoppingCategory] = useState<ShoppingItemCategory>('grocery');
  const [assigneeMembershipId, setAssigneeMembershipId] = useState<string | null>(null);
  const [appointmentAssigneeMembershipId, setAppointmentAssigneeMembershipId] = useState<string | null>(null);
  const [appointmentShareWithHousehold, setAppointmentShareWithHousehold] = useState(false);
  const [appointmentRepeats, setAppointmentRepeats] = useState(false);
  const [appointmentRecurrenceCountInput, setAppointmentRecurrenceCountInput] = useState('1');
  const [appointmentRecurrenceUnit, setAppointmentRecurrenceUnit] = useState<RecurrenceIntervalUnit>('weeks');
  const [appointmentCreateReminderCustom, setAppointmentCreateReminderCustom] = useState(false);
  const [appointmentCreateReminderRows, setAppointmentCreateReminderRows] = useState<ReminderIntervalRow[]>(() => [
    { id: newReminderRowId(), amount: '15', unit: 'minutes' },
  ]);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>({});
  const [isLoadingMembers, setIsLoadingMembers] = useState(false);
  const [activeFilter, setActiveFilter] = useState<'all' | 'task' | 'appointment' | 'shopping'>('all');
  const [dashboard, setDashboard] = useState<DashboardModel | null>(null);
  /** Filled from `listTasks` when timeline rows omit `taskStatus`. */
  const [dashboardTaskStatusById, setDashboardTaskStatusById] = useState<
    Record<string, 'pending' | 'in_progress' | 'completed'>
  >({});
  const [pendingShoppingItems, setPendingShoppingItems] = useState<ShoppingItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  const [isCreatingAppointment, setIsCreatingAppointment] = useState(false);
  const [isCreatingShoppingItem, setIsCreatingShoppingItem] = useState(false);
  const [completingTaskId, setCompletingTaskId] = useState<string | null>(null);
  const [startingTaskId, setStartingTaskId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [aiCredits, setAiCredits] = useState<number | null>(null);
  const { signOut, user, householdId, refreshUserFromProfile } = useAuth();
  const { isSubscribed } = useSubscription();
  const isHomeFocused = useIsFocused();
  const { unread: rtdbUnreadCount, isLive: rtdbNotificationCountLive } = useNotificationCountRtdb(user?.id, {
    active: isHomeFocused,
  });

  const refreshNotificationStats = useCallback(async () => {
    try {
      const stats = await getNotificationStatsCoalesced();
      setApiUnreadNotificationCount(stats.unread);
    } catch {
      setApiUnreadNotificationCount(0);
    }
  }, []);

  const unreadNotificationCount = useMemo(
    () => (rtdbNotificationCountLive ? rtdbUnreadCount : apiUnreadNotificationCount),
    [apiUnreadNotificationCount, rtdbNotificationCountLive, rtdbUnreadCount]
  );

  useEffect(() => {
    void loadDashboard();
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshNotificationStats();
      const email = user?.email?.trim();
      if (email && email.includes('@') && user?.emailVerifiedAt === null) {
        void refreshUserFromProfile().catch(() => {
          /* stay on stale session; banner remains */
        });
      }
    }, [refreshNotificationStats, refreshUserFromProfile, user?.email, user?.emailVerifiedAt])
  );

  useEffect(() => {
    if ((!showTaskModal && !showAppointmentModal) || !householdId) return;
    void loadMembers(householdId);
  }, [showTaskModal, showAppointmentModal, householdId]);

  async function loadDashboard(opts?: { asRefresh?: boolean }) {
    const asRefresh = opts?.asRefresh ?? false;
    const key = dashboardBundleKey(householdId);

    if (!asRefresh) {
      const inflight = dashboardBundleInflight.get(key);
      if (inflight) return inflight;
    }

    const work = (async () => {
      try {
        if (asRefresh) setRefreshing(true);
        else setIsLoading(true);
        setErrorMessage(null);
        const [dashboardResult, shoppingResult, creditResult, tasksListResult] = await Promise.allSettled([
          getDashboard(),
          listShoppingItems({
            status: 'pending',
          }),
          getAiCreditBalance(),
          listTasks({ perPage: 150 }),
        ]);

        if (creditResult.status === 'fulfilled') {
          setAiCredits(creditResult.value);
        } else {
          setAiCredits(null);
        }

        if (dashboardResult.status === 'rejected') {
          throw dashboardResult.reason;
        }
        if (shoppingResult.status === 'rejected') {
          throw shoppingResult.reason;
        }

        if (tasksListResult.status === 'fulfilled') {
          const map: Record<string, 'pending' | 'in_progress' | 'completed'> = {};
          for (const t of tasksListResult.value) {
            map[t.id] = t.status;
          }
          setDashboardTaskStatusById(map);
        } else {
          setDashboardTaskStatusById({});
        }

        setDashboard(dashboardResult.value);
        setPendingShoppingItems(shoppingResult.value);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to load dashboard.';
        setErrorMessage(message);
      } finally {
        if (asRefresh) setRefreshing(false);
        else setIsLoading(false);
      }
    })();

    if (!asRefresh) {
      dashboardBundleInflight.set(key, work);
      void work.finally(() => {
        if (dashboardBundleInflight.get(key) === work) {
          dashboardBundleInflight.delete(key);
        }
      });
    }
    return work;
  }

  async function handleQuickAddTask() {
    if (isCreatingTask) return;

    let recurrenceDays: number | undefined;
    if (taskRepeats) {
      const parsed = parseRecurrenceInterval(taskRecurrenceCountInput, taskRecurrenceUnit);
      if (parsed == null) {
        Alert.alert(
          'Repeat interval',
          'Enter a valid amount: days 1–365, weeks 1–52, or months 1–12 (each month counts as 30 days).'
        );
        return;
      }
      recurrenceDays = parsed;
    }

    try {
      setIsCreatingTask(true);
      const rawTitle = taskTitleInput.trim();
      const title =
        rawTitle || `Quick task · ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
      await createQuickTask({
        title,
        dueAt: taskDueDate.toISOString(),
        assignedToMembershipId: assigneeMembershipId ?? undefined,
        priority: taskPriority,
        recurrenceDays: taskRepeats ? recurrenceDays : undefined,
      });
      await loadDashboard();
      setTaskTitleInput('');
      setTaskDueDate(getDefaultDueDate());
      setTaskPriority('medium');
      setAssigneeMembershipId(null);
      setTaskRepeats(false);
      setTaskRecurrenceCountInput('1');
      setTaskRecurrenceUnit('weeks');
      setShowTaskModal(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to create task.';
      Alert.alert('Unable to create task', message);
    } finally {
      setIsCreatingTask(false);
    }
  }

  async function handleQuickAddAppointment() {
    if (isCreatingAppointment) return;

    const title = appointmentTitleInput.trim();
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
    if (appointmentCreateReminderCustom) {
      const built = reminderRowsToSortedMinutesForAppointment(appointmentCreateReminderRows);
      if (!built.ok) {
        Alert.alert('Reminders', built.message);
        return;
      }
      reminderIntervals = built.minutes;
    }

    try {
      setIsCreatingAppointment(true);
      await createAppointment({
        title,
        startsAt: appointmentStartDate.toISOString(),
        location: appointmentLocationInput.trim() || undefined,
        notes: appointmentNotesInput.trim() || undefined,
        assignedToMembershipId: appointmentAssigneeMembershipId ?? undefined,
        sharedWithHousehold: appointmentShareWithHousehold,
        recurrenceDays: appointmentRepeats ? recurrenceDays : undefined,
        ...(reminderIntervals ? { reminderIntervals } : {}),
      });
      await loadDashboard();
      setAppointmentTitleInput('');
      setAppointmentLocationInput('');
      setAppointmentNotesInput('');
      setAppointmentStartDate(getDefaultAppointmentStartDate());
      setAppointmentAssigneeMembershipId(null);
      setAppointmentShareWithHousehold(false);
      setAppointmentRepeats(false);
      setAppointmentRecurrenceCountInput('1');
      setAppointmentRecurrenceUnit('weeks');
      setAppointmentCreateReminderCustom(false);
      setAppointmentCreateReminderRows([{ id: newReminderRowId(), amount: '15', unit: 'minutes' }]);
      setShowAppointmentModal(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to create appointment.';
      Alert.alert('Unable to create appointment', message);
    } finally {
      setIsCreatingAppointment(false);
    }
  }

  async function handleQuickAddShoppingItem() {
    if (isCreatingShoppingItem) return;
    const name = shoppingNameInput.trim();
    if (!name) {
      Alert.alert('Name required', 'Please enter an item name.');
      return;
    }

    try {
      setIsCreatingShoppingItem(true);
      await createShoppingItem({
        name,
        quantity: shoppingQuantityInput.trim() || undefined,
        category: shoppingCategory,
      });
      await loadDashboard();
      setShoppingNameInput('');
      setShoppingQuantityInput('');
      setShoppingCategory('grocery');
      setShowShoppingModal(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to create shopping item.';
      Alert.alert('Unable to create item', message);
    } finally {
      setIsCreatingShoppingItem(false);
    }
  }

  async function handleCompleteTask(taskId: string) {
    if (completingTaskId) return;

    try {
      setCompletingTaskId(taskId);
      await completeTask(taskId);
      await loadDashboard();
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        Alert.alert('Complete task', 'This task is already completed.');
      } else {
        const message = error instanceof Error ? error.message : 'Failed to complete task.';
        Alert.alert('Unable to complete task', message);
      }
    } finally {
      setCompletingTaskId(null);
    }
  }

  async function handleStartTaskFromDashboard(taskId: string) {
    if (startingTaskId || completingTaskId) return;
    try {
      setStartingTaskId(taskId);
      await startTask(taskId);
      await loadDashboard();
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        Alert.alert('Start task', 'This task cannot be started (it may already be completed).');
      } else if (error instanceof ApiError && error.status === 403) {
        Alert.alert('Start task', 'Only owners and partners can start tasks.');
      } else {
        const message = error instanceof Error ? error.message : 'Failed to start task.';
        Alert.alert('Unable to start task', message);
      }
    } finally {
      setStartingTaskId(null);
    }
  }

  function promptCompleteTaskFromDashboard(item: DashboardListItem) {
    Alert.alert('Complete task?', `Mark "${item.title}" as completed?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Complete', onPress: () => void handleCompleteTask(item.id) },
    ]);
  }

  function promptTaskRowAction(item: DashboardListItem) {
    if (startingTaskId !== null || completingTaskId !== null) return;
    if (item.taskStatus === 'completed') return;

    if (item.taskStatus === 'in_progress') {
      promptCompleteTaskFromDashboard(item);
      return;
    }

    Alert.alert(item.title, 'Start work on this task, mark it complete, or cancel.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Start',
        onPress: () => {
          void handleStartTaskFromDashboard(item.id);
        },
      },
      {
        text: 'Mark complete',
        onPress: () => {
          promptCompleteTaskFromDashboard(item);
        },
      },
    ]);
  }

  async function loadMembers(targetHouseholdId: string) {
    try {
      setIsLoadingMembers(true);
      const result = await listHouseholdMembers(targetHouseholdId);
      setMembers(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load members.';
      Alert.alert('Member load failed', message);
    } finally {
      setIsLoadingMembers(false);
    }
  }

  function openTaskModal() {
    setTaskTitleInput('');
    setTaskDueDate(getDefaultDueDate());
    setTaskPriority('medium');
    setAssigneeMembershipId(null);
    setTaskRepeats(false);
    setTaskRecurrenceCountInput('1');
    setTaskRecurrenceUnit('weeks');
    setShowDatePicker(false);
    setShowTimePicker(false);
    setShowTaskModal(true);
  }

  function openAppointmentModal() {
    setAppointmentTitleInput('');
    setAppointmentLocationInput('');
    setAppointmentNotesInput('');
    setAppointmentStartDate(getDefaultAppointmentStartDate());
    setAppointmentAssigneeMembershipId(null);
    setAppointmentShareWithHousehold(false);
    setAppointmentRepeats(false);
    setAppointmentRecurrenceCountInput('1');
    setAppointmentRecurrenceUnit('weeks');
    setAppointmentCreateReminderCustom(false);
    setAppointmentCreateReminderRows([{ id: newReminderRowId(), amount: '15', unit: 'minutes' }]);
    setShowAppointmentDatePicker(false);
    setShowAppointmentTimePicker(false);
    setShowAppointmentModal(true);
  }

  function openShoppingModal() {
    setShoppingNameInput('');
    setShoppingQuantityInput('');
    setShoppingCategory('grocery');
    setShowShoppingModal(true);
  }

  const openAssistantWithAuto = useCallback(
    (auto: 'record' | 'camera') => {
      if (!isSubscribed) {
        Alert.alert(
          'Garaa+',
          'The AI assistant is included with Garaa+. Subscribe to unlock it for your household.',
          [
            { text: 'Not now', style: 'cancel' },
            { text: 'View plans', onPress: () => router.push('/subscribe') },
          ],
        );
        return;
      }
      router.push({ pathname: '/(tabs)/assistant', params: { auto } });
    },
    [isSubscribed, router],
  );

  const timelineItems = useMemo<DashboardListItem[]>(() => {
    const raw = dashboard?.timeline ?? [];
    const items: DashboardListItem[] = raw.map((row) => ({
      id: row.id,
      title: row.title,
      type: row.type,
      subtitle: row.subtitle,
      tag: row.tag,
      isUrgent: row.isUrgent,
      ownerName: row.ownerName,
      ownerEmail: row.ownerEmail,
      taskStatus:
        row.type === 'task' ? dashboardTaskStatusById[row.id] ?? row.taskStatus : undefined,
    }));
    const shoppingListItems: DashboardListItem[] = pendingShoppingItems.map((item) => ({
      id: `shopping-${item.id}`,
      title: item.name,
      type: 'shopping_item',
      subtitle: item.quantity ? `Qty: ${item.quantity}` : 'No quantity',
      tag: SHOPPING_CATEGORY_TAGS[item.category] ?? 'Shopping',
      isUrgent: false,
    }));

    if (activeFilter === 'all') return items;
    if (activeFilter === 'task') return items.filter((item) => item.type === 'task');
    if (activeFilter === 'appointment') return items.filter((item) => item.type === 'appointment');
    return shoppingListItems;
  }, [activeFilter, dashboard?.timeline, dashboardTaskStatusById, pendingShoppingItems]);

  const displayDate = new Date().toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
  });

  const badgeLabel =
    unreadNotificationCount > 99 ? '99+' : unreadNotificationCount > 0 ? String(unreadNotificationCount) : '';

  return (
    <SafeAreaView style={styles.safeArea}>
      <NotificationInboxModal
        visible={showNotificationInbox}
        onClose={() => setShowNotificationInbox(false)}
        onCountsChanged={() => void refreshNotificationStats()}
      />
      <ScrollView
        style={styles.mainScroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadDashboard({ asRefresh: true })}
            tintColor={theme.textSecondary}
            colors={[theme.brand]}
          />
        }>
        <View style={styles.headerRow}>
          <View style={styles.headerTitle}>
            <Text style={styles.welcome}>Welcome, {user?.name || APP_USER_FALLBACK}</Text>
            <Text style={styles.heading}>Today</Text>
            <Text style={styles.subheading}>{displayDate}</Text>
            <View style={styles.creditPill}>
              <MaterialIcons name="bolt" size={14} color={theme.brand} />
              <Text style={styles.creditLabel}>AI credits</Text>
              <Text style={styles.creditValue}>{aiCredits ?? '--'}</Text>
            </View>
          </View>
          <View style={styles.headerActions}>
            <Pressable
              style={styles.bellButton}
              onPress={() => setShowNotificationInbox(true)}
              accessibilityLabel="Open notifications">
              <MaterialIcons
                name={unreadNotificationCount > 0 ? 'notifications-active' : 'notifications-none'}
                size={20}
                color={theme.textPrimary}
              />
              {unreadNotificationCount > 0 ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{badgeLabel}</Text>
                </View>
              ) : null}
            </Pressable>
            <Pressable style={styles.refreshButton} onPress={() => router.push('/household')} accessibilityLabel="Household settings">
              <MaterialIcons name="group" size={16} color="#F0F2F8" />
            </Pressable>
            <Pressable style={styles.logoutButton} onPress={() => void signOut()}>
              <MaterialIcons name="logout" size={16} color="#F0F2F8" />
              <Text style={styles.logoutText}>Logout</Text>
            </Pressable>
            <Pressable style={styles.refreshButton} onPress={() => void loadDashboard({ asRefresh: true })}>
              <MaterialIcons name="refresh" size={16} color="#F0F2F8" />
            </Pressable>
          </View>
        </View>

        <View style={styles.metricRow}>
          <View style={[styles.metricCard, styles.tasksCard]}>
            <Text style={styles.metricNumber}>{isLoading ? '--' : String(dashboard?.counts.tasks ?? 0)}</Text>
            <Text style={styles.metricLabel}>Tasks</Text>
          </View>
          <View style={[styles.metricCard, styles.apptCard]}>
            <Text style={styles.metricNumber}>{isLoading ? '--' : String(dashboard?.counts.appointments ?? 0)}</Text>
            <Text style={styles.metricLabel}>Appointment</Text>
          </View>
          <View style={[styles.metricCard, styles.groceryCard]}>
            <Text style={styles.metricNumber}>{isLoading ? '--' : String(dashboard?.counts.shoppingItems ?? 0)}</Text>
            <Text style={styles.metricLabel}>Shopping</Text>
          </View>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.quickActionsScroller}
          contentContainerStyle={styles.quickActionsRow}>
          <Pressable onPress={openTaskModal} style={styles.quickTaskButton}>
            <MaterialIcons name="add" size={18} color="#111827" />
            <Text style={styles.quickTaskText}>Task</Text>
          </Pressable>
          <Pressable onPress={openAppointmentModal} style={styles.quickAppointmentButton}>
            <MaterialIcons name="add" size={18} color="#111827" />
            <Text style={styles.quickAppointmentText}>Appointment</Text>
          </Pressable>
          <Pressable
            onPress={() => openAssistantWithAuto('record')}
            style={styles.quickRecordButton}>
            <MaterialIcons name="graphic-eq" size={18} color="#111827" />
            <Text style={styles.quickRecordText}>Record</Text>
          </Pressable>
          <Pressable
            onPress={() => openAssistantWithAuto('camera')}
            style={styles.quickPhotoButton}>
            <MaterialIcons name="photo-camera" size={18} color="#111827" />
            <Text style={styles.quickPhotoText}>Picture</Text>
          </Pressable>
          <Pressable onPress={openShoppingModal} style={styles.quickGroceryButton}>
            <MaterialIcons name="shopping-basket" size={18} color="#111827" />
            <Text style={styles.quickGroceryText}>Shopping</Text>
          </Pressable>
        </ScrollView>

        <View style={styles.filterRow}>
          <Pressable
            onPress={() => setActiveFilter('all')}
            style={[styles.filterPill, activeFilter === 'all' && styles.filterPillActive]}>
            <Text style={[styles.filterText, activeFilter === 'all' && styles.filterTextActive]}>All</Text>
          </Pressable>
          <Pressable
            onPress={() => setActiveFilter('task')}
            style={[styles.filterPill, activeFilter === 'task' && styles.filterPillActive]}>
            <Text style={[styles.filterText, activeFilter === 'task' && styles.filterTextActive]}>Tasks</Text>
          </Pressable>
          <Pressable
            onPress={() => setActiveFilter('appointment')}
            style={[styles.filterPill, activeFilter === 'appointment' && styles.filterPillActive]}>
            <Text style={[styles.filterText, activeFilter === 'appointment' && styles.filterTextActive]}>Appointment</Text>
          </Pressable>
          <Pressable
            onPress={() => setActiveFilter('shopping')}
            style={[styles.filterPill, activeFilter === 'shopping' && styles.filterPillActive]}>
            <Text style={[styles.filterText, activeFilter === 'shopping' && styles.filterTextActive]}>Shopping</Text>
          </Pressable>
        </View>

        {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

        <View style={styles.listWrap}>
          {isLoading ? <Text style={styles.loadingText}>Loading dashboard...</Text> : null}
          {!isLoading && timelineItems.length === 0 ? (
            <Text style={styles.loadingText}>No items for this filter.</Text>
          ) : null}
          {timelineItems.map((item) => {
            const isTask = item.type === 'task';
            const isShoppingItem = item.type === 'shopping_item';
            const isAppointment = item.type === 'appointment';
            const taskCheckboxBusy = isTask && (completingTaskId === item.id || startingTaskId === item.id);
            let iconColor: string;
            let iconName: ComponentProps<typeof MaterialIcons>['name'];
            if (isShoppingItem) {
              iconColor = '#22C55E';
              iconName = 'shopping-basket';
            } else if (isTask) {
              if (taskCheckboxBusy) {
                iconColor = theme.textSecondary;
                iconName = 'hourglass-empty';
              } else if (item.taskStatus === 'in_progress') {
                iconColor = '#34D399';
                iconName = 'indeterminate-check-box';
              } else if (item.taskStatus === 'completed') {
                iconColor = theme.success;
                iconName = 'check-box';
              } else {
                iconColor = item.isUrgent ? '#FF6B6B' : '#FCD34D';
                iconName = 'check-box-outline-blank';
              }
            } else {
              iconColor = '#8B5CF6';
              iconName = 'event-note';
            }
            const isExpanded = Boolean(expandedItems[item.id]);
            const canExpand = item.title.length > 64;

            return (
              <View key={item.id} style={styles.listRow}>
                <Pressable
                  hitSlop={8}
                  disabled={isTask && item.taskStatus === 'completed'}
                  onPress={() => (isTask ? promptTaskRowAction(item) : undefined)}
                  style={styles.checkboxButton}
                  accessibilityRole={isTask ? 'button' : undefined}
                  accessibilityLabel={
                    isTask
                      ? item.taskStatus === 'completed'
                        ? 'Task completed'
                        : item.taskStatus === 'in_progress'
                          ? 'Mark in-progress task complete'
                          : 'Task actions: start or complete'
                      : undefined
                  }>
                  <MaterialIcons color={iconColor} name={iconName} size={20} />
                </Pressable>
                <Pressable
                  disabled={!isTask && !isShoppingItem && !isAppointment}
                  onPress={() => {
                    if (isTask) router.push(`/task/${item.id}`);
                    else if (isShoppingItem) {
                      const rawId = item.id.startsWith('shopping-') ? item.id.slice('shopping-'.length) : item.id;
                      router.push(`/shopping-item/${rawId}`);
                    } else if (isAppointment) {
                      router.push(`/appointments/${item.id}`);
                    }
                  }}
                  style={styles.listTextWrap}
                  accessibilityRole={isTask || isShoppingItem || isAppointment ? 'button' : undefined}
                  accessibilityLabel={
                    isTask
                      ? `View task ${item.title}`
                      : isShoppingItem
                        ? `View shopping item ${item.title}`
                        : isAppointment
                          ? `View appointment ${item.title}`
                          : undefined
                  }>
                  <Text ellipsizeMode="tail" numberOfLines={isExpanded ? undefined : 2} style={styles.itemTitle}>
                    {item.title}
                  </Text>
                  {canExpand ? (
                    <Pressable
                      onPress={() =>
                        setExpandedItems((prev) => ({
                          ...prev,
                          [item.id]: !prev[item.id],
                        }))
                      }>
                      <Text style={styles.viewMoreText}>{isExpanded ? 'View less' : 'View more'}</Text>
                    </Pressable>
                  ) : null}
                  <Text style={[styles.itemTag, item.isUrgent && styles.urgentTag]}>{item.tag}</Text>
                  {item.type === 'appointment' && (item.ownerName || item.ownerEmail) ? (
                    <Text style={styles.itemOwner}>
                      Owner:{' '}
                      {item.ownerEmail && user?.email?.toLowerCase() === item.ownerEmail.toLowerCase()
                        ? 'You'
                        : item.ownerName ?? item.ownerEmail}
                    </Text>
                  ) : null}
                  <Text style={styles.itemMeta}>{item.subtitle}</Text>
                </Pressable>
              </View>
            );
          })}
        </View>

      </ScrollView>

      <Modal animationType="fade" transparent visible={showTaskModal} onRequestClose={() => setShowTaskModal(false)}>
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => {
            Keyboard.dismiss();
          }}>
          <Pressable style={styles.modalCard} onPress={Keyboard.dismiss}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.modalScrollContent}>
              <Text style={styles.modalTitle}>Add Task</Text>
              <TextInput
                autoFocus
                multiline
                onChangeText={setTaskTitleInput}
                placeholder="Enter task title"
                placeholderTextColor="#6F7B9A"
                style={styles.modalTextArea}
                textAlignVertical="top"
                value={taskTitleInput}
              />
              <Text style={styles.fieldLabel}>Due Date</Text>
              <View style={styles.dueRow}>
                <Pressable onPress={() => setShowDatePicker(true)} style={styles.dueBtn}>
                  <MaterialIcons name="calendar-today" size={14} color="#CBD5E1" />
                  <Text style={styles.dueBtnText}>{formatDueDateLabel(taskDueDate)}</Text>
                </Pressable>
                <Pressable onPress={() => setShowTimePicker(true)} style={styles.dueBtn}>
                  <MaterialIcons name="schedule" size={14} color="#CBD5E1" />
                  <Text style={styles.dueBtnText}>{formatDueTimeLabel(taskDueDate)}</Text>
                </Pressable>
              </View>
              {showDatePicker ? (
                <DateTimePicker
                  value={taskDueDate}
                  mode="date"
                  display="default"
                  onChange={(_event: DateTimePickerEvent, selectedDate?: Date) => {
                    if (Platform.OS === 'android') {
                      setShowDatePicker(false);
                    }
                    if (!selectedDate) return;
                    const updated = new Date(taskDueDate);
                    updated.setFullYear(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate());
                    setTaskDueDate(updated);
                  }}
                />
              ) : null}
              {showTimePicker ? (
                <DateTimePicker
                  value={taskDueDate}
                  mode="time"
                  display="default"
                  onChange={(_event: DateTimePickerEvent, selectedTime?: Date) => {
                    if (Platform.OS === 'android') {
                      setShowTimePicker(false);
                    }
                    if (!selectedTime) return;
                    const updated = new Date(taskDueDate);
                    updated.setHours(selectedTime.getHours(), selectedTime.getMinutes(), 0, 0);
                    setTaskDueDate(updated);
                  }}
                />
              ) : null}
              <Text style={styles.fieldLabel}>Priority</Text>
              <View style={styles.pillRow}>
                {(['low', 'medium', 'high'] as const).map((level) => (
                  <Pressable
                    key={level}
                    onPress={() => setTaskPriority(level)}
                    style={[styles.pill, taskPriority === level && styles.pillActive]}>
                    <Text style={[styles.pillText, taskPriority === level && styles.pillTextActive]}>
                      {level}
                    </Text>
                  </Pressable>
                ))}
              </View>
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
                  <Text style={styles.shareHint}>Choose how often this task comes back.</Text>
                </View>
                <Switch
                  value={taskRepeats}
                  onValueChange={setTaskRepeats}
                  trackColor={{ false: '#374151', true: '#854d0e' }}
                  thumbColor={taskRepeats ? '#FCD34D' : '#9CA3AF'}
                />
              </View>
              {taskRepeats ? (
                <RecurrenceIntervalEditor
                  countInput={taskRecurrenceCountInput}
                  onChangeCount={setTaskRecurrenceCountInput}
                  unit={taskRecurrenceUnit}
                  onChangeUnit={setTaskRecurrenceUnit}
                />
              ) : null}
              <View style={styles.modalActions}>
                <Pressable onPress={() => setShowTaskModal(false)} style={styles.modalCancelBtn}>
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </Pressable>
                <Pressable onPress={() => void handleQuickAddTask()} style={styles.modalAddBtn}>
                  <Text style={styles.modalAddText}>{isCreatingTask ? 'Adding...' : 'Add Task'}</Text>
                </Pressable>
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        animationType="fade"
        transparent
        visible={showAppointmentModal}
        onRequestClose={() => setShowAppointmentModal(false)}>
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => {
            Keyboard.dismiss();
          }}>
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.modalScrollContent}>
              <Text style={styles.modalTitle}>Add Appointment</Text>
              <TextInput
                autoFocus
                onChangeText={setAppointmentTitleInput}
                placeholder="Appointment title"
                placeholderTextColor="#6F7B9A"
                style={styles.modalInput}
                value={appointmentTitleInput}
              />
              <TextInput
                onChangeText={setAppointmentLocationInput}
                placeholder="Location"
                placeholderTextColor="#6F7B9A"
                style={styles.modalInput}
                value={appointmentLocationInput}
              />
              <TextInput
                multiline
                onChangeText={setAppointmentNotesInput}
                placeholder="Notes (optional)"
                placeholderTextColor="#6F7B9A"
                style={styles.modalTextArea}
                textAlignVertical="top"
                value={appointmentNotesInput}
              />
              <Text style={styles.fieldLabel}>Start Date</Text>
              <View style={styles.dueRow}>
                <Pressable
                  onPress={() => {
                    Keyboard.dismiss();
                    setShowAppointmentTimePicker(false);
                    setShowAppointmentDatePicker((prev) => !prev);
                  }}
                  style={styles.dueBtn}>
                  <MaterialIcons name="calendar-today" size={14} color="#CBD5E1" />
                  <Text style={styles.dueBtnText}>{formatAppointmentDateLabel(appointmentStartDate)}</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    Keyboard.dismiss();
                    setShowAppointmentDatePicker(false);
                    setShowAppointmentTimePicker((prev) => !prev);
                  }}
                  style={styles.dueBtn}>
                  <MaterialIcons name="schedule" size={14} color="#CBD5E1" />
                  <Text style={styles.dueBtnText}>{formatAppointmentTimeLabel(appointmentStartDate)}</Text>
                </Pressable>
              </View>
              {showAppointmentDatePicker ? (
                <View style={styles.pickerWrap}>
                  <DateTimePicker
                    value={appointmentStartDate}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    themeVariant="dark"
                    textColor="#F0F2F8"
                    style={styles.iosPicker}
                    onChange={(event: DateTimePickerEvent, selectedDate?: Date) => {
                      if (Platform.OS === 'android' || event.type === 'dismissed') {
                        setShowAppointmentDatePicker(false);
                      }
                      if (!selectedDate) return;
                      const updated = new Date(appointmentStartDate);
                      updated.setFullYear(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate());
                      setAppointmentStartDate(updated);
                    }}
                  />
                </View>
              ) : null}
              {showAppointmentTimePicker ? (
                <View style={styles.pickerWrap}>
                  <DateTimePicker
                    value={appointmentStartDate}
                    mode="time"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    themeVariant="dark"
                    textColor="#F0F2F8"
                    style={styles.iosPicker}
                    onChange={(event: DateTimePickerEvent, selectedTime?: Date) => {
                      if (Platform.OS === 'android' || event.type === 'dismissed') {
                        setShowAppointmentTimePicker(false);
                      }
                      if (!selectedTime) return;
                      const updated = new Date(appointmentStartDate);
                      updated.setHours(selectedTime.getHours(), selectedTime.getMinutes(), 0, 0);
                      setAppointmentStartDate(updated);
                    }}
                  />
                </View>
              ) : null}
              {Platform.OS === 'ios' && (showAppointmentDatePicker || showAppointmentTimePicker) ? (
                <View style={styles.pickerActions}>
                  <Pressable
                    onPress={() => {
                      setShowAppointmentDatePicker(false);
                      setShowAppointmentTimePicker(false);
                    }}
                    style={styles.modalCancelBtn}>
                    <Text style={styles.modalCancelText}>Done</Text>
                  </Pressable>
                </View>
              ) : null}
              <View style={styles.shareRow}>
                <View style={styles.shareRowText}>
                  <Text style={styles.fieldLabel}>Share with household</Text>
                  <Text style={styles.shareHint}>When off, only you see this appointment.</Text>
                </View>
                <Switch
                  value={appointmentShareWithHousehold}
                  onValueChange={setAppointmentShareWithHousehold}
                  trackColor={{ false: '#374151', true: '#854d0e' }}
                  thumbColor={appointmentShareWithHousehold ? '#FCD34D' : '#9CA3AF'}
                />
              </View>
              <View style={styles.shareRow}>
                <View style={styles.shareRowText}>
                  <Text style={styles.fieldLabel}>Repeat</Text>
                  <Text style={styles.shareHint}>Choose how often this appointment repeats.</Text>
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
                customEnabled={appointmentCreateReminderCustom}
                onCustomEnabledChange={setAppointmentCreateReminderCustom}
                rows={appointmentCreateReminderRows}
                onRowsChange={setAppointmentCreateReminderRows}
              />
              <AssigneePicker
                label="Assign to"
                members={members}
                selectedMembershipId={appointmentAssigneeMembershipId}
                onSelect={setAppointmentAssigneeMembershipId}
                isLoading={isLoadingMembers}
              />
              <View style={styles.modalActions}>
                <Pressable onPress={() => setShowAppointmentModal(false)} style={styles.modalCancelBtn}>
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </Pressable>
                <Pressable onPress={() => void handleQuickAddAppointment()} style={styles.modalAddBtn}>
                  <Text style={styles.modalAddText}>{isCreatingAppointment ? 'Adding...' : 'Add Appointment'}</Text>
                </Pressable>
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal animationType="fade" transparent visible={showShoppingModal} onRequestClose={() => setShowShoppingModal(false)}>
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => {
            Keyboard.dismiss();
          }}>
          <Pressable style={styles.modalCard} onPress={Keyboard.dismiss}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.modalScrollContent}>
              <Text style={styles.modalTitle}>Add shopping item</Text>
              <TextInput
                autoFocus
                onChangeText={setShoppingNameInput}
                placeholder="Item name"
                placeholderTextColor="#6F7B9A"
                style={styles.modalInput}
                value={shoppingNameInput}
              />
              <TextInput
                onChangeText={setShoppingQuantityInput}
                placeholder="Quantity (optional)"
                placeholderTextColor="#6F7B9A"
                style={styles.modalInput}
                value={shoppingQuantityInput}
              />
              <Text style={styles.fieldLabel}>Category</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryChipRow}>
                {(
                  [
                    { key: 'grocery' as const, label: 'Groceries' },
                    { key: 'bathroom_essential' as const, label: 'Bathroom' },
                    { key: 'household_item' as const, label: 'Household' },
                    { key: 'wish_list' as const, label: 'Wish list' },
                    { key: 'other' as const, label: 'Other' },
                  ] as const
                ).map((opt) => (
                  <Pressable
                    key={opt.key}
                    onPress={() => setShoppingCategory(opt.key)}
                    style={[styles.categoryChip, shoppingCategory === opt.key && styles.categoryChipActive]}>
                    <Text
                      style={[styles.categoryChipText, shoppingCategory === opt.key && styles.categoryChipTextActive]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
              <View style={styles.modalActions}>
                <Pressable onPress={() => setShowShoppingModal(false)} style={styles.modalCancelBtn}>
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </Pressable>
                <Pressable onPress={() => void handleQuickAddShoppingItem()} style={styles.modalAddBtn}>
                  <Text style={styles.modalAddText}>{isCreatingShoppingItem ? 'Adding...' : 'Add item'}</Text>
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
    safeArea: {
      flex: 1,
      backgroundColor: theme.background,
    },
    mainScroll: {
      flex: 1,
    },
    scrollContent: {
      paddingHorizontal: spacing.md,
      paddingTop: spacing.sm,
      paddingBottom: spacing.lg,
      backgroundColor: theme.background,
      flexGrow: 1,
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      gap: spacing.sm,
    },
    headerTitle: {
      flex: 1,
      minWidth: 0,
      paddingRight: spacing.xs,
    },
    headerActions: {
      flexDirection: 'row',
      flexWrap: 'nowrap',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 6,
      flexShrink: 0,
    },
    welcome: {
      color: '#6F7B9A',
      fontSize: 13,
      marginBottom: 2,
    },
    heading: {
      color: theme.textPrimary,
      fontSize: 36,
      fontWeight: '700',
    },
    subheading: {
      color: theme.textSecondary,
      fontSize: 14,
      marginTop: 2,
      marginBottom: spacing.md,
    },
    creditPill: {
      alignSelf: 'flex-start',
      marginTop: -4,
      marginBottom: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderWidth: 1,
      borderColor: '#1A2440',
      backgroundColor: '#141C33',
      borderRadius: radius.full,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    creditLabel: {
      color: '#9FB0D6',
      fontSize: 10,
      fontWeight: '800',
      textTransform: 'uppercase',
    },
    creditValue: {
      color: theme.brand,
      fontSize: 12,
      fontWeight: '900',
    },
    bellButton: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: '#141C33',
      borderWidth: 1,
      borderColor: '#1A2440',
      alignItems: 'center',
      justifyContent: 'center',
    },
    logoutButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderRadius: radius.full,
      borderWidth: 1,
      borderColor: '#1A2440',
      backgroundColor: '#141C33',
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    refreshButton: {
      width: 32,
      height: 32,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: '#1A2440',
      backgroundColor: '#141C33',
      alignItems: 'center',
      justifyContent: 'center',
    },
    logoutText: {
      color: '#F0F2F8',
      fontSize: 11,
      fontWeight: '700',
    },
    badge: {
      position: 'absolute',
      top: -5,
      right: -4,
      minWidth: 16,
      height: 16,
      borderRadius: 8,
      backgroundColor: '#FCD34D',
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 3,
    },
    badgeText: {
      color: '#111827',
      fontSize: 10,
      fontWeight: '700',
    },
    metricRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      flexWrap: 'wrap',
    },
    metricCard: {
      flex: 1,
      borderRadius: radius.md,
      borderWidth: 1,
      paddingVertical: spacing.sm,
      alignItems: 'center',
      backgroundColor: '#111A31',
    },
    tasksCard: {
      borderColor: '#3B82F6',
    },
    apptCard: {
      borderColor: '#8B5CF6',
    },
    groceryCard: {
      borderColor: '#22C55E',
    },
    metricNumber: {
      color: theme.textPrimary,
      fontSize: 30,
      fontWeight: '700',
      lineHeight: 34,
    },
    metricLabel: {
      color: theme.textSecondary,
      fontSize: 12,
    },
    quickActionsScroller: {
      marginTop: spacing.md,
      flexGrow: 0,
    },
    quickActionsRow: {
      flexDirection: 'row',
      gap: 6,
      paddingRight: spacing.md,
      alignItems: 'center',
    },
    quickTaskButton: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: '#BFDBFE',
      borderRadius: radius.full,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    quickTaskText: {
      color: '#111827',
      fontSize: 12,
      fontWeight: '700',
    },
    quickAppointmentButton: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: '#DDD6FE',
      borderRadius: radius.full,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    quickAppointmentText: {
      color: '#111827',
      fontSize: 12,
      fontWeight: '700',
    },
    quickRecordButton: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: '#FCD34D',
      borderRadius: radius.full,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    quickRecordText: {
      color: '#111827',
      fontSize: 12,
      fontWeight: '700',
    },
    quickPhotoButton: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: '#E2E8F0',
      borderRadius: radius.full,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    quickPhotoText: {
      color: '#111827',
      fontSize: 12,
      fontWeight: '700',
    },
    quickGroceryButton: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: '#BBF7D0',
      borderRadius: radius.full,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    quickGroceryText: {
      color: '#111827',
      fontSize: 12,
      fontWeight: '700',
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(5, 8, 15, 0.65)',
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
    },
    modalCard: {
      backgroundColor: '#121A2D',
      borderWidth: 1,
      borderColor: '#25324A',
      borderRadius: 16,
      padding: spacing.md,
      maxHeight: '88%',
    },
    modalScrollContent: {
      gap: spacing.sm,
    },
    modalTitle: {
      color: '#F0F2F8',
      fontSize: 18,
      fontWeight: '700',
    },
    fieldLabel: {
      color: '#8E95B0',
      fontSize: 12,
      fontWeight: '700',
      marginTop: 2,
    },
    categoryChipRow: {
      flexDirection: 'row',
      gap: 6,
      paddingVertical: 4,
    },
    categoryChip: {
      borderRadius: radius.full,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    categoryChipActive: {
      borderColor: '#FCD34D',
      backgroundColor: '#2A2208',
    },
    categoryChipText: {
      color: '#CBD5E1',
      fontSize: 11,
      fontWeight: '700',
    },
    categoryChipTextActive: {
      color: '#FCD34D',
    },
    shareRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginTop: 4,
    },
    shareRowText: { flex: 1 },
    shareHint: { color: '#6F7B9A', fontSize: 11, marginTop: 2 },
    modalTextArea: {
      minHeight: 88,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#0F1527',
      color: '#F0F2F8',
      paddingHorizontal: 12,
      paddingVertical: 10,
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
    dueRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    dueBtn: {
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
    dueBtnText: {
      color: '#CBD5E1',
      fontSize: 12,
      fontWeight: '700',
    },
    pillRow: {
      flexDirection: 'row',
      gap: 8,
    },
    pill: {
      borderRadius: radius.full,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    pillActive: {
      borderColor: '#FCD34D',
      backgroundColor: '#2A2208',
    },
    pillText: {
      color: '#CBD5E1',
      fontSize: 12,
      textTransform: 'capitalize',
      fontWeight: '700',
    },
    pillTextActive: {
      color: '#FCD34D',
    },
    helperText: {
      color: '#8E95B0',
      fontSize: 11,
    },
    modalActions: {
      marginTop: spacing.xs,
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: spacing.sm,
    },
    pickerActions: {
      marginTop: spacing.xs,
      flexDirection: 'row',
      justifyContent: 'flex-end',
    },
    pickerWrap: {
      borderWidth: 1,
      borderColor: '#25324A',
      borderRadius: 10,
      backgroundColor: '#0F1527',
      paddingVertical: 6,
      paddingHorizontal: 2,
      minHeight: 180,
      justifyContent: 'center',
    },
    iosPicker: {
      width: '100%',
      height: 170,
    },
    modalCancelBtn: {
      height: 38,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      paddingHorizontal: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    modalCancelText: {
      color: '#CBD5E1',
      fontSize: 13,
      fontWeight: '700',
    },
    modalAddBtn: {
      height: 38,
      borderRadius: 10,
      backgroundColor: '#FCD34D',
      paddingHorizontal: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    modalAddText: {
      color: '#111827',
      fontSize: 13,
      fontWeight: '700',
    },
    filterRow: {
      marginTop: spacing.md,
      flexDirection: 'row',
      gap: spacing.sm,
    },
    filterPill: {
      backgroundColor: '#141C33',
      borderRadius: radius.full,
      paddingVertical: 6,
      paddingHorizontal: 14,
    },
    filterPillActive: {
      backgroundColor: '#232C46',
    },
    filterText: {
      color: '#6F7B9A',
      fontSize: 12,
    },
    filterTextActive: {
      color: theme.textPrimary,
      fontWeight: '700',
    },
    errorText: {
      color: '#FF6B6B',
      fontSize: 12,
      marginTop: spacing.sm,
    },
    listWrap: {
      marginTop: spacing.md,
      gap: spacing.sm,
    },
    loadingText: {
      color: '#8E95B0',
      fontSize: 13,
    },
    listRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    checkboxButton: {
      width: 26,
      height: 26,
      alignItems: 'center',
      justifyContent: 'center',
    },
    listTextWrap: {
      flex: 1,
      borderBottomWidth: 1,
      borderBottomColor: '#1A2440',
      paddingBottom: spacing.xs,
    },
    itemTitle: {
      color: theme.textPrimary,
      fontSize: 17,
      fontWeight: '600',
    },
    itemDone: {
      textDecorationLine: 'line-through',
      color: '#65708E',
    },
    itemOwner: {
      color: '#C4B5FD',
      fontSize: 11,
      fontWeight: '600',
      marginTop: 4,
    },
    itemMeta: {
      color: '#8E95B0',
      fontSize: 11,
      marginTop: 3,
    },
    viewMoreText: {
      color: '#A78BFA',
      fontSize: 11,
      fontWeight: '700',
      marginTop: 2,
      alignSelf: 'flex-start',
    },
    itemTag: {
      alignSelf: 'flex-start',
      marginTop: 4,
      color: '#8BB2FF',
      backgroundColor: '#1A2440',
      borderRadius: 6,
      paddingHorizontal: 8,
      paddingVertical: 2,
      fontSize: 11,
    },
    urgentTag: {
      color: '#FFB4B4',
      backgroundColor: '#451A1A',
    },
  });
