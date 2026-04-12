import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import { type ComponentProps, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type PressableStateCallbackType,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/auth-context';
import { APP_USER_FALLBACK } from '@/src/design-system/branding';
import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import { getDashboard, type DashboardModel } from '@/src/services/dashboard-api';
import { listShoppingItems, type ShoppingItem, type ShoppingItemCategory } from '@/src/services/shopping-items-api';
import { NotificationInboxModal } from '@/src/components/notification-inbox-modal';
import { getNotificationStats, type NotificationStats } from '@/src/services/notifications-api';
import { ApiError } from '@/src/services/api';
import { completeTask, listTasks, startTask } from '@/src/services/tasks-api';
import { useNotificationCountRtdb } from '@/src/hooks/use-notification-count-rtdb';
import { getHousehold } from '@/src/services/household-api';
import { getAiCreditBalance } from '@/src/services/user-settings-api';
import { setHomeDashboardRefresh } from '@/src/quick-create/dashboard-refresh-registry';
import { ucfirst, ucwords } from '@/src/utils/string-format';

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
  /** From `listTasks` when task is overdue (`overdueDays` > 0). */
  overdueDays?: number;
};

const SHOPPING_CATEGORY_TAGS: Record<ShoppingItemCategory, string> = {
  grocery: 'Groceries',
  bathroom_essential: 'Bathroom',
  household_item: 'Household',
  wish_list: 'Wish list',
  other: 'Other',
};

/** Placeholders: `{name}` (first name), `{household}` (household name). Picked at random when the timeline is empty. */
const DASHBOARD_EMPTY_PHRASES: readonly string[] = [
  '{name}, {household} is all caught up — for the moment.',
  'Nothing queued, {name}. {household} can take a breather.',
  '{household} looks calm today, {name}.',
  'All clear, {name}. Enjoy the quiet at {household}.',
  'No fires to put out, {name}. {household} is in good shape.',
  '{name}, the runway is clear at {household}.',
  '{household} has nothing pressing right now, {name}.',
  'Smooth sailing, {name} — {household} is up to date.',
  '{name}, take a breath: {household} has an empty list.',
  'Zip, zero, zilch on the dashboard for {household}, {name}.',
  '{name}, {household} earned a moment of peace.',
  'The inbox is quiet at {household}, {name}.',
];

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
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>({});
  const [activeFilter, setActiveFilter] = useState<'all' | 'task' | 'appointment' | 'shopping'>('all');
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [dashboard, setDashboard] = useState<DashboardModel | null>(null);
  /** Filled from `listTasks` when timeline rows omit `taskStatus`. */
  const [dashboardTaskStatusById, setDashboardTaskStatusById] = useState<
    Record<string, 'pending' | 'in_progress' | 'completed'>
  >({});
  /** From `listTasks` — days overdue for active tasks. */
  const [dashboardOverdueDaysByTaskId, setDashboardOverdueDaysByTaskId] = useState<Record<string, number>>({});
  const [pendingShoppingItems, setPendingShoppingItems] = useState<ShoppingItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [completingTaskId, setCompletingTaskId] = useState<string | null>(null);
  const [startingTaskId, setStartingTaskId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [aiCredits, setAiCredits] = useState<number | null>(null);
  const [householdDisplayName, setHouseholdDisplayName] = useState<string | null>(null);
  const [emptyTimelinePhrase, setEmptyTimelinePhrase] = useState('');
  const { signOut, user, householdId, refreshUserFromProfile } = useAuth();
  const isHomeFocused = useIsFocused();
  const householdIdRef = useRef(householdId);
  householdIdRef.current = householdId;
  const dashboardFirstFocusRef = useRef(true);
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

  const loadDashboard = useCallback(async (opts?: { asRefresh?: boolean }) => {
    const asRefresh = opts?.asRefresh ?? false;
    const householdAtStart = householdId;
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

        if (householdIdRef.current !== householdAtStart) return;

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
          const overdueMap: Record<string, number> = {};
          for (const t of tasksListResult.value) {
            map[t.id] = t.status;
            const od = t.overdueDays ?? 0;
            if (od > 0 && t.status !== 'completed') {
              overdueMap[t.id] = od;
            }
          }
          setDashboardTaskStatusById(map);
          setDashboardOverdueDaysByTaskId(overdueMap);
        } else {
          setDashboardTaskStatusById({});
          setDashboardOverdueDaysByTaskId({});
        }

        setDashboard(dashboardResult.value);
        setPendingShoppingItems(shoppingResult.value);
      } catch (error) {
        if (householdIdRef.current !== householdAtStart) return;
        const message = error instanceof Error ? error.message : 'Failed to load dashboard.';
        setErrorMessage(message);
      } finally {
        if (householdIdRef.current !== householdAtStart) return;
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
  }, [householdId]);

  const loadDashboardRef = useRef(loadDashboard);
  loadDashboardRef.current = loadDashboard;

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const hid = householdId?.trim();
    if (!hid) {
      setHouseholdDisplayName(null);
      return;
    }
    let cancelled = false;
    void getHousehold(hid)
      .then((h) => {
        if (!cancelled) setHouseholdDisplayName(h.name?.trim() || null);
      })
      .catch(() => {
        if (!cancelled) setHouseholdDisplayName(null);
      });
    return () => {
      cancelled = true;
    };
  }, [householdId]);

  useFocusEffect(
    useCallback(() => {
      void refreshNotificationStats();
      const email = user?.email?.trim();
      if (email && email.includes('@') && user?.emailVerifiedAt === null) {
        void refreshUserFromProfile().catch(() => {
          /* stay on stale session; banner remains */
        });
      }
      if (dashboardFirstFocusRef.current) {
        dashboardFirstFocusRef.current = false;
      } else {
        void loadDashboardRef.current({ asRefresh: true });
      }
    }, [refreshNotificationStats, refreshUserFromProfile, user?.email, user?.emailVerifiedAt])
  );

  useEffect(() => {
    setHomeDashboardRefresh(loadDashboard);
    return () => setHomeDashboardRefresh(null);
  }, [loadDashboard]);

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
      overdueDays: row.type === 'task' ? dashboardOverdueDaysByTaskId[row.id] : undefined,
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
  }, [activeFilter, dashboard?.timeline, dashboardTaskStatusById, dashboardOverdueDaysByTaskId, pendingShoppingItems]);

  useEffect(() => {
    if (isLoading || timelineItems.length > 0) {
      return;
    }
    const rawName = user?.name?.trim();
    const firstName = ucfirst(
      rawName ? rawName.split(/\s+/)[0]! : APP_USER_FALLBACK.split(/\s+/)[0] ?? 'there'
    );
    const home = householdDisplayName?.trim()
      ? ucwords(householdDisplayName.trim())
      : ucwords('your home');
    const phrase =
      DASHBOARD_EMPTY_PHRASES[Math.floor(Math.random() * DASHBOARD_EMPTY_PHRASES.length)] ?? '';
    setEmptyTimelinePhrase(phrase.replace(/\{name\}/g, firstName).replace(/\{household\}/g, home));
  }, [isLoading, timelineItems.length, user?.name, householdDisplayName, activeFilter]);

  const displayDate = new Date().toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
  });

  const badgeLabel =
    unreadNotificationCount > 99 ? '99+' : unreadNotificationCount > 0 ? String(unreadNotificationCount) : '';

  const activeFilterLabel =
    activeFilter === 'all'
      ? 'All'
      : activeFilter === 'task'
        ? 'Tasks'
        : activeFilter === 'appointment'
          ? 'Appointment'
          : 'Shopping';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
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
            <Text style={styles.welcome}>
              Welcome, {user?.name?.trim() ? ucwords(user.name) : APP_USER_FALLBACK}
            </Text>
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
          <Pressable
            onPress={() => router.push('/(tabs)/tasks')}
            style={(s: PressableStateCallbackType) => [
              styles.metricCard,
              styles.tasksCard,
              s.pressed && styles.metricCardPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Open tasks">
            <Text style={styles.metricNumber}>{isLoading ? '--' : String(dashboard?.counts.tasks ?? 0)}</Text>
            <Text style={styles.metricLabel}>Tasks</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/(tabs)/planner')}
            style={(s: PressableStateCallbackType) => [
              styles.metricCard,
              styles.apptCard,
              s.pressed && styles.metricCardPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Open calendar">
            <Text style={styles.metricNumber}>{isLoading ? '--' : String(dashboard?.counts.appointments ?? 0)}</Text>
            <Text style={styles.metricLabel}>Appointment</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/(tabs)/shopping')}
            style={(s: PressableStateCallbackType) => [
              styles.metricCard,
              styles.groceryCard,
              s.pressed && styles.metricCardPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Open shopping list">
            <Text style={styles.metricNumber}>{isLoading ? '--' : String(dashboard?.counts.shoppingItems ?? 0)}</Text>
            <Text style={styles.metricLabel}>Shopping</Text>
          </Pressable>
        </View>

        <Pressable
          onPress={() => setFiltersExpanded((v) => !v)}
          style={({ pressed }: { pressed: boolean }) => [styles.filterToggleRow, pressed && styles.filterToggleRowPressed]}
          accessibilityRole="button"
          accessibilityLabel={filtersExpanded ? 'Hide filters' : 'Show filters'}
          accessibilityState={{ expanded: filtersExpanded }}>
          <MaterialIcons name="filter-list" size={20} color={theme.textSecondary} />
          <Text style={styles.filterToggleText}>
            Filters · <Text style={styles.filterToggleValue}>{activeFilterLabel}</Text>
          </Text>
          <MaterialIcons
            name={filtersExpanded ? 'expand-less' : 'expand-more'}
            size={22}
            color={theme.textSecondary}
          />
        </Pressable>
        {filtersExpanded ? (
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
        ) : null}

        {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

        <View style={styles.listWrap}>
          {isLoading ? <Text style={styles.loadingText}>Loading dashboard...</Text> : null}
          {!isLoading && timelineItems.length === 0 ? (
            <View style={styles.emptyState}>
              <MaterialIcons name="event-available" size={40} color={theme.brand} />
              <Text style={styles.emptyStateBody}>
                {emptyTimelinePhrase.trim() || 'Nothing on your list right now.'}
              </Text>
              {activeFilter !== 'all' ? (
                <Text style={styles.emptyStateHint}>
                  Nothing matches this filter — try &quot;All&quot; to see everything.
                </Text>
              ) : null}
            </View>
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
                  {item.type === 'task' &&
                  item.overdueDays != null &&
                  item.overdueDays > 0 &&
                  item.taskStatus !== 'completed' ? (
                    <Text style={styles.itemOverdue}>
                      {item.overdueDays === 1 ? '1 day overdue' : `${item.overdueDays} days overdue`}
                    </Text>
                  ) : null}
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
    metricCardPressed: {
      opacity: 0.88,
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
    filterToggleRow: {
      marginTop: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
    },
    filterToggleRowPressed: {
      opacity: 0.92,
    },
    filterToggleText: {
      flex: 1,
      color: '#6F7B9A',
      fontSize: 14,
      fontWeight: '600',
    },
    filterToggleValue: {
      color: theme.textPrimary,
      fontWeight: '700',
    },
    filterRow: {
      marginTop: spacing.sm,
      flexDirection: 'row',
      flexWrap: 'wrap',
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
    emptyState: {
      alignItems: 'center',
      paddingVertical: spacing.xl,
      paddingHorizontal: spacing.md,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      gap: spacing.md,
    },
    emptyStateBody: {
      color: theme.textPrimary,
      fontSize: 16,
      lineHeight: 24,
      textAlign: 'center',
      fontWeight: '600',
    },
    emptyStateHint: {
      color: '#6F7B9A',
      fontSize: 13,
      lineHeight: 20,
      textAlign: 'center',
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
    itemOverdue: {
      alignSelf: 'flex-start',
      marginTop: 4,
      color: '#FF6B6B',
      fontSize: 12,
      fontWeight: '700',
    },
  });
