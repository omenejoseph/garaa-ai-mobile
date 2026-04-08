import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Alert, Keyboard, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { useAuth } from '@/src/auth/auth-context';
import { AssigneePicker } from '@/src/components/AssigneePicker';
import { RecurrenceIntervalEditor } from '@/src/components/RecurrenceIntervalEditor';
import { Card, Screen } from '@/src/design-system/components';
import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import { listHouseholdMembers, listHouseholdMembersDetailed, type HouseholdMember, type MemberOption } from '@/src/services/members-api';
import { ApiError } from '@/src/services/api';
import {
  completeTask,
  createQuickTask,
  deleteTask,
  getTask,
  listTasks,
  startTask,
  updateTask,
  type TaskRecord,
} from '@/src/services/tasks-api';
import {
  formatRecurrenceDays,
  parseRecurrenceInterval,
  type RecurrenceIntervalUnit,
  type RecurrenceScope,
} from '@/src/utils/recurrence';

type StatusFilter = 'active' | 'all' | 'pending' | 'in_progress' | 'completed';
type PriorityFilter = 'all' | 'high' | 'medium' | 'low';
type AssigneeFilter = 'all' | 'mine' | 'unassigned';
/**
 * Default `due` uses only `due_to` = end of today so the API applies
 * `due_at <= due_to` — overdue tasks, today, and nothing after today.
 */
type DueFilter = 'due' | 'today' | 'tomorrow' | 'week' | 'overdue' | 'no-date' | 'all';

function startOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

/** Last instant of the user's local calendar day (for `due_to` on the API). */
function endOfToday(): Date {
  const today = startOfToday();
  const end = new Date(today);
  end.setDate(today.getDate() + 1);
  end.setMilliseconds(end.getMilliseconds() - 1);
  return end;
}

function endOfYesterday(): Date {
  const t = startOfToday();
  return new Date(t.getTime() - 1);
}

function getDueRange(filter: DueFilter): { dueFrom?: string; dueTo?: string } {
  const today = startOfToday();

  if (filter === 'due') {
    return { dueTo: endOfToday().toISOString() };
  }

  if (filter === 'today') {
    return { dueFrom: today.toISOString(), dueTo: endOfToday().toISOString() };
  }

  if (filter === 'tomorrow') {
    const from = new Date(today);
    from.setDate(today.getDate() + 1);
    const to = new Date(from);
    to.setDate(from.getDate() + 1);
    to.setMilliseconds(to.getMilliseconds() - 1);
    return { dueFrom: from.toISOString(), dueTo: to.toISOString() };
  }

  if (filter === 'week') {
    const end = new Date(today);
    end.setDate(today.getDate() + 7);
    end.setMilliseconds(end.getMilliseconds() - 1);
    return { dueFrom: today.toISOString(), dueTo: end.toISOString() };
  }

  if (filter === 'overdue') {
    return { dueTo: endOfYesterday().toISOString() };
  }

  return {};
}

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

const DUE_OPTIONS: { key: DueFilter; label: string; hint?: string }[] = [
  { key: 'due', label: 'Due', hint: 'Today and earlier' },
  { key: 'today', label: 'Today' },
  { key: 'tomorrow', label: 'Tomorrow' },
  { key: 'week', label: 'This week' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'no-date', label: 'No date' },
  { key: 'all', label: 'All dates' },
];

export default function TasksScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const { focusTaskId } = useLocalSearchParams<{ focusTaskId?: string }>();
  const openedEditForFocusRef = useRef<string | null>(null);
  const { householdId, user } = useAuth();
  const [dueFilter, setDueFilter] = useState<DueFilter>('due');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<AssigneeFilter>('all');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isCompletingTaskId, setIsCompletingTaskId] = useState<string | null>(null);
  const [isStartingTaskId, setIsStartingTaskId] = useState<string | null>(null);
  const [detailedMembers, setDetailedMembers] = useState<HouseholdMember[]>([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [taskTitleInput, setTaskTitleInput] = useState('');
  const [taskDueDate, setTaskDueDate] = useState<Date>(getDefaultDueDate());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [taskPriority, setTaskPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  const [addTaskRepeats, setAddTaskRepeats] = useState(false);
  const [addRecurrenceCountInput, setAddRecurrenceCountInput] = useState('1');
  const [addRecurrenceUnit, setAddRecurrenceUnit] = useState<RecurrenceIntervalUnit>('weeks');
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [assigneeMembershipId, setAssigneeMembershipId] = useState<string | null>(null);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [isLoadingMembers, setIsLoadingMembers] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTitleInput, setEditTitleInput] = useState('');
  const [editDescriptionInput, setEditDescriptionInput] = useState('');
  const [editDueDate, setEditDueDate] = useState<Date>(getDefaultDueDate());
  const [editShowDatePicker, setEditShowDatePicker] = useState(false);
  const [editShowTimePicker, setEditShowTimePicker] = useState(false);
  const [editPriority, setEditPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [editAssigneeMembershipId, setEditAssigneeMembershipId] = useState<string | null>(null);
  const [isSavingTask, setIsSavingTask] = useState(false);
  const [editUpdateScope, setEditUpdateScope] = useState<RecurrenceScope>('this');
  /** Set when opening edit so scope/recurrence UI works even if the task is not in the current list. */
  const [editingTaskIsRecurring, setEditingTaskIsRecurring] = useState(false);
  const [editingTaskRecurrenceDays, setEditingTaskRecurrenceDays] = useState<number | null>(null);

  const writer = useMemo(() => {
    if (!user?.id) return false;
    const m = detailedMembers.find((x) => x.userId === user.id);
    return m?.role === 'owner' || m?.role === 'partner';
  }, [detailedMembers, user?.id]);

  const advancedFiltersActive =
    statusFilter !== 'active' || priorityFilter !== 'all' || assigneeFilter !== 'all';

  useEffect(() => {
    if (!householdId) {
      setMembers([]);
      setDetailedMembers([]);
      return;
    }
    let cancelled = false;
    setIsLoadingMembers(true);
    void Promise.all([listHouseholdMembers(householdId), listHouseholdMembersDetailed(householdId)])
      .then(([pickerRows, detailed]) => {
        if (!cancelled) {
          setMembers(pickerRows);
          setDetailedMembers(detailed);
        }
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : 'Failed to load members.';
        if (!cancelled) {
          Alert.alert('Members', message);
          setDetailedMembers([]);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingMembers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [householdId]);

  const loadTasks = useCallback(
    async (opts?: { asRefresh?: boolean }) => {
      const asRefresh = opts?.asRefresh ?? false;
      try {
        if (asRefresh) setRefreshing(true);
        else setIsLoading(true);
        setErrorMessage(null);

        const skipDueParams = dueFilter === 'all' || dueFilter === 'no-date';
        const dueRange = skipDueParams ? {} : getDueRange(dueFilter);

        const listOpts = {
          priority: priorityFilter === 'all' ? undefined : priorityFilter,
          dueFrom: dueRange.dueFrom,
          dueTo: dueRange.dueTo,
          mine: assigneeFilter === 'mine',
          unassigned: assigneeFilter === 'unassigned',
          perPage: 100,
        };

        let nextTasks: TaskRecord[];
        if (statusFilter === 'active') {
          const [pendingRows, progressRows] = await Promise.all([
            listTasks({ ...listOpts, status: 'pending' }),
            listTasks({ ...listOpts, status: 'in_progress' }),
          ]);
          const byId = new Map<string, TaskRecord>();
          for (const t of pendingRows) byId.set(t.id, t);
          for (const t of progressRows) byId.set(t.id, t);
          nextTasks = Array.from(byId.values());
        } else {
          nextTasks = await listTasks({
            ...listOpts,
            status: statusFilter === 'all' ? undefined : statusFilter,
          });
        }

        if (dueFilter === 'no-date') {
          nextTasks = nextTasks.filter((task) => !task.dueAt);
        }

        if (assigneeFilter === 'unassigned') {
          nextTasks = nextTasks.filter((task) => !task.assignedToMembershipId);
        }

        setTasks(nextTasks);
        if (asRefresh && householdId) {
          void listHouseholdMembers(householdId).then(setMembers).catch(() => {});
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to load tasks.';
        setErrorMessage(message);
      } finally {
        if (asRefresh) setRefreshing(false);
        else setIsLoading(false);
      }
    },
    [assigneeFilter, dueFilter, householdId, priorityFilter, statusFilter]
  );

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  async function handleStartTask(task: TaskRecord) {
    if (task.status !== 'pending' || !writer || isStartingTaskId) return;
    try {
      setIsStartingTaskId(task.id);
      await startTask(task.id);
      await loadTasks();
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
      setIsStartingTaskId(null);
    }
  }

  async function handleCompleteTask(task: TaskRecord) {
    if (task.status === 'completed' || isCompletingTaskId) return;

    const completeMessage = task.isRecurring
      ? `Mark "${task.title}" as completed? The next occurrence will appear with an updated due date.`
      : `Mark "${task.title}" as completed?`;

    Alert.alert('Complete task?', completeMessage, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Complete',
        onPress: async () => {
          try {
            setIsCompletingTaskId(task.id);
            await completeTask(task.id);
            await loadTasks();
          } catch (error) {
            if (error instanceof ApiError && error.status === 409) {
              Alert.alert('Complete task', 'This task is already completed.');
            } else {
              const message = error instanceof Error ? error.message : 'Failed to complete task.';
              Alert.alert('Unable to complete task', message);
            }
          } finally {
            setIsCompletingTaskId(null);
          }
        },
      },
    ]);
  }

  async function handleCreateTask() {
    if (isCreatingTask) return;

    const title = taskTitleInput.trim();
    if (!title) {
      Alert.alert('Title required', 'Please enter a task title.');
      return;
    }

    let recurrenceDays: number | undefined;
    if (addTaskRepeats) {
      const parsed = parseRecurrenceInterval(addRecurrenceCountInput, addRecurrenceUnit);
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
      await createQuickTask({
        title,
        dueAt: taskDueDate.toISOString(),
        priority: taskPriority,
        assignedToMembershipId: assigneeMembershipId ?? undefined,
        recurrenceDays: addTaskRepeats ? recurrenceDays : undefined,
      });
      setShowAddModal(false);
      setTaskTitleInput('');
      setTaskDueDate(getDefaultDueDate());
      setTaskPriority('medium');
      setAssigneeMembershipId(null);
      setAddTaskRepeats(false);
      setAddRecurrenceCountInput('1');
      setAddRecurrenceUnit('weeks');
      await loadTasks();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to create task.';
      Alert.alert('Unable to create task', message);
    } finally {
      setIsCreatingTask(false);
    }
  }

  const openEditTask = useCallback((task: TaskRecord) => {
    setEditingTaskId(task.id);
    setEditTitleInput(task.title);
    setEditDescriptionInput(task.description?.trim() ?? '');
    setEditDueDate(task.dueAt ? new Date(task.dueAt) : getDefaultDueDate());
    setEditPriority(task.priority);
    setEditAssigneeMembershipId(task.assignedToMembershipId ?? null);
    setEditShowDatePicker(false);
    setEditShowTimePicker(false);
    setEditUpdateScope('this');
    setEditingTaskIsRecurring(task.isRecurring);
    setEditingTaskRecurrenceDays(task.recurrenceDays ?? null);
    setShowEditModal(true);
  }, []);

  useEffect(() => {
    if (!focusTaskId || typeof focusTaskId !== 'string') {
      openedEditForFocusRef.current = null;
      return;
    }
    if (openedEditForFocusRef.current === focusTaskId) return;
    let cancelled = false;
    void (async () => {
      try {
        const t = await getTask(focusTaskId);
        if (cancelled) return;
        openedEditForFocusRef.current = focusTaskId;
        openEditTask(t);
        router.setParams({ focusTaskId: undefined });
      } catch {
        if (!cancelled) {
          Alert.alert('Task not found', 'Could not open this task for editing.');
          router.setParams({ focusTaskId: undefined });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [focusTaskId, openEditTask, router]);

  async function handleSaveEditedTask() {
    if (!editingTaskId || isSavingTask) return;
    const title = editTitleInput.trim();
    if (!title) {
      Alert.alert('Title required', 'Please enter a task title.');
      return;
    }

    try {
      setIsSavingTask(true);
      const desc = editDescriptionInput.trim();
      await updateTask(editingTaskId, {
        title,
        description: desc.length ? desc : null,
        dueAt: editDueDate.toISOString(),
        priority: editPriority,
        assignedToMembershipId: editAssigneeMembershipId,
        ...(editingTaskIsRecurring ? { scope: editUpdateScope } : {}),
      });
      setShowEditModal(false);
      setEditingTaskId(null);
      setEditingTaskIsRecurring(false);
      setEditingTaskRecurrenceDays(null);
      await loadTasks();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update task.';
      Alert.alert('Unable to save task', message);
    } finally {
      setIsSavingTask(false);
    }
  }

  function requestDeleteTask(task: TaskRecord) {
    if (deletingTaskId) return;

    const runDelete = async (scope?: RecurrenceScope) => {
      try {
        setDeletingTaskId(task.id);
        await deleteTask(task.id, scope);
        await loadTasks();
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to delete task.';
        Alert.alert('Unable to delete task', message);
      } finally {
        setDeletingTaskId(null);
      }
    };

    if (!task.isRecurring) {
             Alert.alert('Delete task?', `Delete "${task.title}"? This cannot be undone.`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => void runDelete(),
        },
      ]);
      return;
    }

    Alert.alert('Delete recurring task?', `Remove occurrences of "${task.title}".`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'This occurrence only',
        style: 'destructive',
        onPress: () => void runDelete('this'),
      },
      {
        text: 'More…',
        onPress: () =>
          Alert.alert('Delete more occurrences', undefined, [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'This and future',
              style: 'destructive',
              onPress: () => void runDelete('this_and_future'),
            },
            {
              text: 'Entire series',
              style: 'destructive',
              onPress: () => void runDelete('all'),
            },
          ]),
      },
    ]);
  }

  const sortedTasks = useMemo(() => {
    const rank = (p: TaskRecord['priority']) => (p === 'high' ? 0 : p === 'medium' ? 1 : 2);
    const dueMs = (t: TaskRecord) => {
      if (!t.dueAt) return Number.POSITIVE_INFINITY;
      const ms = new Date(t.dueAt).getTime();
      return Number.isNaN(ms) ? Number.POSITIVE_INFINITY : ms;
    };

    return [...tasks].sort((a, b) => {
      const byP = rank(a.priority) - rank(b.priority);
      if (byP !== 0) return byP;
      const byDue = dueMs(a) - dueMs(b);
      if (byDue !== 0) return byDue;
      return a.title.localeCompare(b.title);
    });
  }, [tasks]);

  const dueSummary = DUE_OPTIONS.find((o) => o.key === dueFilter)?.hint ?? null;

  const assigneeLabelByMembershipId = useMemo(() => {
    const map: Record<string, string> = {};
    for (const m of members) {
      map[m.membershipId] = m.label;
    }
    return map;
  }, [members]);

  function resolveTaskAssigneeLabel(task: TaskRecord): string | null {
    const embedded = task.assigneeDisplayName?.trim();
    if (embedded) return embedded;
    const id = task.assignedToMembershipId;
    if (!id) return null;
    return assigneeLabelByMembershipId[id] ?? 'Assigned';
  }

  return (
    <Screen
      title="Tasks"
      subtitle="Pick a due window, expand Filters when you need them, or edit a task."
      onRefresh={() => void loadTasks({ asRefresh: true })}
      refreshing={refreshing}>
      <View style={styles.topBar}>
        <Pressable
          onPress={() => void loadTasks({ asRefresh: true })}
          style={styles.iconBtn}
          accessibilityRole="button"
          accessibilityLabel="Refresh tasks">
          <MaterialIcons name="refresh" size={20} color={theme.textSecondary} />
        </Pressable>
        <Pressable
          onPress={() => {
            setTaskTitleInput('');
            setTaskDueDate(getDefaultDueDate());
            setTaskPriority('medium');
            setAssigneeMembershipId(null);
            setAddTaskRepeats(false);
            setAddRecurrenceCountInput('1');
            setAddRecurrenceUnit('weeks');
            setShowDatePicker(false);
            setShowTimePicker(false);
            setShowAddModal(true);
          }}
          style={styles.addTaskBtn}>
          <MaterialIcons name="add" size={18} color="#111827" />
          <Text style={styles.addTaskBtnText}>New task</Text>
        </Pressable>
      </View>

      <View style={styles.whenBlock}>
        <Text style={styles.whenHeading}>{"When it's due"}</Text>
        {dueSummary ? <Text style={styles.whenHint}>{dueSummary}</Text> : null}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.dueChipRow}
        style={styles.dueChipScroll}>
        {DUE_OPTIONS.map((opt) => (
          <Pressable
            key={opt.key}
            onPress={() => setDueFilter(opt.key)}
            style={[styles.dueChip, dueFilter === opt.key && styles.dueChipActive]}>
            <Text style={[styles.dueChipText, dueFilter === opt.key && styles.dueChipTextActive]}>{opt.label}</Text>
          </Pressable>
        ))}
      </ScrollView>

      <Pressable
        onPress={() => setShowAdvancedFilters((v) => !v)}
        style={styles.filterToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: showAdvancedFilters }}>
        <View style={styles.filterToggleLeft}>
          <MaterialIcons name="tune" size={18} color={theme.textSecondary} />
          <Text style={styles.filterToggleLabel}>Filters</Text>
          {advancedFiltersActive ? <View style={styles.filterDot} /> : null}
        </View>
        <MaterialIcons
          name={showAdvancedFilters ? 'expand-less' : 'expand-more'}
          size={22}
          color={theme.textSecondary}
        />
      </Pressable>

      {showAdvancedFilters ? (
        <View style={styles.advancedPanel}>
          <Text style={styles.advancedLabel}>Status</Text>
          <View style={styles.chipRow}>
            {(
              [
                ['active', 'Active'],
                ['all', 'All'],
                ['pending', 'Pending'],
                ['in_progress', 'In progress'],
                ['completed', 'Done'],
              ] as const
            ).map(([key, label]) => (
              <Pressable
                key={key}
                onPress={() => setStatusFilter(key)}
                style={[styles.smallChip, statusFilter === key && styles.smallChipActive]}>
                <Text style={[styles.smallChipText, statusFilter === key && styles.smallChipTextActive]}>{label}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.advancedLabel}>Priority</Text>
          <View style={styles.chipRow}>
            {(['all', 'high', 'medium', 'low'] as const).map((p) => (
              <Pressable
                key={p}
                onPress={() => setPriorityFilter(p)}
                style={[styles.smallChip, priorityFilter === p && styles.smallChipActive]}>
                <Text style={[styles.smallChipText, priorityFilter === p && styles.smallChipTextActive]}>
                  {p === 'all' ? 'All' : p}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.advancedLabel}>Assignee</Text>
          <View style={styles.chipRow}>
            {(
              [
                ['all', 'Everyone'],
                ['mine', 'Mine'],
                ['unassigned', 'Unassigned'],
              ] as const
            ).map(([key, label]) => (
              <Pressable
                key={key}
                onPress={() => setAssigneeFilter(key)}
                style={[styles.smallChip, assigneeFilter === key && styles.smallChipActive]}>
                <Text style={[styles.smallChipText, assigneeFilter === key && styles.smallChipTextActive]}>{label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}
      {isLoading ? <Text style={styles.meta}>Loading tasks…</Text> : null}
      {!isLoading && sortedTasks.length === 0 ? (
        <Text style={styles.meta}>No tasks match this view. Try another date range or filters.</Text>
      ) : null}

      {!isLoading && sortedTasks.length > 0 ? (
        <Text style={styles.countLine}>
          {sortedTasks.length} {sortedTasks.length === 1 ? 'task' : 'tasks'}
        </Text>
      ) : null}

      <View style={styles.taskList}>
        {sortedTasks.map((task) => {
          const overdue =
            (task.status === 'pending' || task.status === 'in_progress') && (task.overdueDays ?? 0) > 0;
          const assigneeLabel = resolveTaskAssigneeLabel(task);
          const recurrenceLabel = task.isRecurring ? formatRecurrenceDays(task.recurrenceDays) ?? 'Repeating' : null;
          const showStartChip = writer && task.status === 'pending';

          return (
            <Card key={task.id}>
              <View style={styles.row}>
                <Pressable
                  onPress={() => void handleCompleteTask(task)}
                  style={styles.rowCheck}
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
                        : isCompletingTaskId === task.id
                          ? theme.textSecondary
                          : task.status === 'in_progress'
                            ? '#34D399'
                            : theme.brand
                    }
                    name={
                      task.status === 'completed'
                        ? 'check-box'
                        : isCompletingTaskId === task.id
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
                  style={styles.rowMain}
                  accessibilityRole="button"
                  accessibilityLabel={`View task: ${task.title}`}>
                  <View style={styles.textWrap}>
                    <View style={styles.titleRow}>
                      <Text numberOfLines={2} style={[styles.title, task.status === 'completed' && styles.completedTitle]}>
                        {task.title}
                      </Text>
                      <View
                        style={[
                          styles.statusPill,
                          task.status === 'in_progress' && styles.statusPillProgress,
                          task.status === 'completed' && styles.statusPillDone,
                        ]}>
                        <Text
                          style={[
                            styles.statusPillText,
                            task.status === 'in_progress' && styles.statusPillTextProgress,
                            task.status === 'completed' && styles.statusPillTextDone,
                          ]}>
                          {task.status === 'in_progress'
                            ? 'In progress'
                            : task.status === 'completed'
                              ? 'Done'
                              : 'Pending'}
                        </Text>
                      </View>
                      {overdue ? (
                        <View style={styles.overdueBadge}>
                          <Text style={styles.overdueBadgeText}>
                            {task.overdueDays === 1 ? '1d overdue' : `${task.overdueDays}d overdue`}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.meta}>
                      {task.dueAt
                        ? new Date(task.dueAt).toLocaleString(undefined, {
                            weekday: 'short',
                            month: 'short',
                            day: 'numeric',
                            hour: 'numeric',
                            minute: '2-digit',
                          })
                        : 'No due date'}
                    </Text>
                    {recurrenceLabel ? (
                      <View style={styles.assigneeRow}>
                        <MaterialIcons name="repeat" size={14} color={theme.textSecondary} />
                        <Text style={styles.assigneeMeta}>{recurrenceLabel}</Text>
                      </View>
                    ) : null}
                    {assigneeLabel ? (
                      <View style={styles.assigneeRow}>
                        <MaterialIcons name="person-outline" size={14} color={theme.textSecondary} />
                        <Text style={styles.assigneeMeta}>{assigneeLabel}</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text
                    style={[
                      styles.priority,
                      task.priority === 'high' && styles.high,
                      task.priority === 'medium' && styles.medium,
                    ]}>
                    {task.priority}
                  </Text>
                </Pressable>
                {showStartChip ? (
                  <Pressable
                    hitSlop={8}
                    onPress={() => void handleStartTask(task)}
                    disabled={isStartingTaskId === task.id}
                    style={styles.rowIconBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Start task">
                    <MaterialIcons
                      name={isStartingTaskId === task.id ? 'hourglass-empty' : 'play-arrow'}
                      size={20}
                      color="#34D399"
                    />
                  </Pressable>
                ) : null}
                <Pressable
                  hitSlop={8}
                  onPress={() => openEditTask(task)}
                  style={styles.rowIconBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Edit task">
                  <MaterialIcons name="edit" size={18} color={theme.textSecondary} />
                </Pressable>
                <Pressable
                  hitSlop={8}
                  onPress={() => requestDeleteTask(task)}
                  style={styles.rowIconBtn}
                  disabled={deletingTaskId === task.id}
                  accessibilityRole="button"
                  accessibilityLabel="Delete task">
                  <MaterialIcons
                    name={deletingTaskId === task.id ? 'hourglass-empty' : 'delete-outline'}
                    size={18}
                    color={theme.danger}
                  />
                </Pressable>
              </View>
            </Card>
          );
        })}
      </View>

      <Modal animationType="fade" transparent visible={showAddModal} onRequestClose={() => setShowAddModal(false)}>
        <Pressable style={styles.modalBackdrop} onPress={Keyboard.dismiss}>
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
                    setShowDatePicker(false);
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
                    setShowTimePicker(false);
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
                    <Text style={[styles.pillText, taskPriority === level && styles.pillTextActive]}>{level}</Text>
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
                  value={addTaskRepeats}
                  onValueChange={setAddTaskRepeats}
                  trackColor={{ false: '#374151', true: '#854d0e' }}
                  thumbColor={addTaskRepeats ? '#FCD34D' : '#9CA3AF'}
                />
              </View>
              {addTaskRepeats ? (
                <RecurrenceIntervalEditor
                  countInput={addRecurrenceCountInput}
                  onChangeCount={setAddRecurrenceCountInput}
                  unit={addRecurrenceUnit}
                  onChangeUnit={setAddRecurrenceUnit}
                />
              ) : null}
              <View style={styles.modalActions}>
                <Pressable onPress={() => setShowAddModal(false)} style={styles.modalCancelBtn}>
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </Pressable>
                <Pressable onPress={() => void handleCreateTask()} style={styles.modalAddBtn}>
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
        visible={showEditModal}
        onRequestClose={() => {
          setShowEditModal(false);
          setEditingTaskId(null);
          setEditingTaskIsRecurring(false);
          setEditingTaskRecurrenceDays(null);
        }}>
        <Pressable style={styles.modalBackdrop} onPress={Keyboard.dismiss}>
          <Pressable style={styles.modalCard} onPress={Keyboard.dismiss}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.modalScrollContent}>
              <Text style={styles.modalTitle}>Edit task</Text>
              <Text style={styles.fieldLabel}>Title</Text>
              <TextInput
                multiline
                onChangeText={setEditTitleInput}
                placeholder="Task title"
                placeholderTextColor="#6F7B9A"
                style={styles.modalTextArea}
                textAlignVertical="top"
                value={editTitleInput}
              />
              <Text style={styles.fieldLabel}>Description (optional)</Text>
              <TextInput
                multiline
                onChangeText={setEditDescriptionInput}
                placeholder="Add details"
                placeholderTextColor="#6F7B9A"
                style={[styles.modalTextArea, styles.modalTextAreaShort]}
                textAlignVertical="top"
                value={editDescriptionInput}
              />
              <Text style={styles.fieldLabel}>Due</Text>
              <View style={styles.dueRow}>
                <Pressable onPress={() => setEditShowDatePicker(true)} style={styles.dueBtn}>
                  <MaterialIcons name="calendar-today" size={14} color="#CBD5E1" />
                  <Text style={styles.dueBtnText}>{formatDueDateLabel(editDueDate)}</Text>
                </Pressable>
                <Pressable onPress={() => setEditShowTimePicker(true)} style={styles.dueBtn}>
                  <MaterialIcons name="schedule" size={14} color="#CBD5E1" />
                  <Text style={styles.dueBtnText}>{formatDueTimeLabel(editDueDate)}</Text>
                </Pressable>
              </View>
              {editShowDatePicker ? (
                <DateTimePicker
                  value={editDueDate}
                  mode="date"
                  display="default"
                  onChange={(_event: DateTimePickerEvent, selectedDate?: Date) => {
                    setEditShowDatePicker(false);
                    if (!selectedDate) return;
                    const updated = new Date(editDueDate);
                    updated.setFullYear(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate());
                    setEditDueDate(updated);
                  }}
                />
              ) : null}
              {editShowTimePicker ? (
                <DateTimePicker
                  value={editDueDate}
                  mode="time"
                  display="default"
                  onChange={(_event: DateTimePickerEvent, selectedTime?: Date) => {
                    setEditShowTimePicker(false);
                    if (!selectedTime) return;
                    const updated = new Date(editDueDate);
                    updated.setHours(selectedTime.getHours(), selectedTime.getMinutes(), 0, 0);
                    setEditDueDate(updated);
                  }}
                />
              ) : null}
              <Text style={styles.fieldLabel}>Priority</Text>
              <View style={styles.pillRow}>
                {(['low', 'medium', 'high'] as const).map((level) => (
                  <Pressable
                    key={level}
                    onPress={() => setEditPriority(level)}
                    style={[styles.pill, editPriority === level && styles.pillActive]}>
                    <Text style={[styles.pillText, editPriority === level && styles.pillTextActive]}>{level}</Text>
                  </Pressable>
                ))}
              </View>
              <AssigneePicker
                label="Assign to"
                members={members}
                selectedMembershipId={editAssigneeMembershipId}
                onSelect={setEditAssigneeMembershipId}
                isLoading={isLoadingMembers}
              />
              {editingTaskIsRecurring ? (
                <>
                  <Text style={styles.fieldLabel}>Recurrence</Text>
                  <Text style={styles.editRecurrenceHint}>
                    {formatRecurrenceDays(editingTaskRecurrenceDays) ?? 'Repeating'} — interval can’t be changed here;
                    delete and recreate if needed.
                  </Text>
                  <Text style={styles.fieldLabel}>Apply changes to</Text>
                  <View style={styles.pillRow}>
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
                        style={[styles.pill, editUpdateScope === key && styles.pillActive]}>
                        <Text style={[styles.pillText, editUpdateScope === key && styles.pillTextActive]}>{label}</Text>
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : null}
              <View style={styles.modalActions}>
                <Pressable
                  onPress={() => {
                    setShowEditModal(false);
                    setEditingTaskId(null);
                    setEditingTaskIsRecurring(false);
                    setEditingTaskRecurrenceDays(null);
                  }}
                  style={styles.modalCancelBtn}>
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={() => void handleSaveEditedTask()}
                  style={styles.modalAddBtn}
                  disabled={isSavingTask}>
                  <Text style={styles.modalAddText}>{isSavingTask ? 'Saving…' : 'Save'}</Text>
                </Pressable>
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: spacing.sm,
      marginBottom: spacing.sm,
    },
    iconBtn: {
      width: 40,
      height: 40,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    addTaskBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderRadius: 999,
      backgroundColor: theme.brand,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    addTaskBtnText: {
      color: '#111827',
      fontSize: 14,
      fontWeight: '800',
    },
    whenBlock: {
      marginBottom: spacing.xs,
      gap: 2,
    },
    whenHeading: {
      color: theme.textPrimary,
      fontSize: 13,
      fontWeight: '700',
      letterSpacing: 0.2,
      textTransform: 'uppercase',
    },
    whenHint: {
      color: theme.textSecondary,
      fontSize: 12,
    },
    dueChipScroll: {
      marginBottom: spacing.sm,
      marginHorizontal: -spacing.md,
    },
    dueChipRow: {
      flexDirection: 'row',
      gap: 8,
      paddingHorizontal: spacing.md,
      paddingVertical: 4,
    },
    dueChip: {
      borderRadius: 999,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      paddingHorizontal: 14,
      paddingVertical: 9,
    },
    dueChipActive: {
      borderColor: theme.brand,
      backgroundColor: '#2A2208',
    },
    dueChipText: {
      color: theme.textSecondary,
      fontSize: 13,
      fontWeight: '700',
    },
    dueChipTextActive: {
      color: theme.brand,
    },
    filterToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 12,
      paddingHorizontal: 12,
      marginBottom: spacing.xs,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
    },
    filterToggleLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    filterToggleLabel: {
      color: theme.textPrimary,
      fontSize: 14,
      fontWeight: '600',
    },
    filterDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: theme.accent,
    },
    advancedPanel: {
      gap: spacing.xs,
      marginBottom: spacing.sm,
      paddingBottom: spacing.xs,
    },
    advancedLabel: {
      color: theme.textSecondary,
      fontSize: 11,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 0.4,
      marginTop: spacing.xs,
    },
    chipRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    smallChip: {
      borderRadius: 999,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceAlt,
      paddingHorizontal: 12,
      paddingVertical: 7,
    },
    smallChipActive: {
      borderColor: theme.brand,
      backgroundColor: '#2A2208',
    },
    smallChipText: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '700',
      textTransform: 'capitalize',
    },
    smallChipTextActive: {
      color: theme.brand,
    },
    countLine: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '600',
      marginBottom: spacing.sm,
    },
    taskList: {
      gap: spacing.xs,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    rowCheck: {
      paddingVertical: 6,
      paddingHorizontal: 2,
      justifyContent: 'center',
    },
    rowMain: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minWidth: 0,
    },
    rowIconBtn: {
      width: 28,
      height: 28,
      alignItems: 'center',
      justifyContent: 'center',
    },
    textWrap: {
      flex: 1,
      minWidth: 0,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      flexWrap: 'wrap',
    },
    title: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '700',
      flex: 1,
      minWidth: 120,
    },
    completedTitle: {
      textDecorationLine: 'line-through',
      color: theme.textSecondary,
    },
    statusPill: {
      alignSelf: 'flex-start',
      backgroundColor: theme.surfaceAlt,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
    },
    statusPillProgress: {
      backgroundColor: 'rgba(52, 211, 153, 0.12)',
      borderColor: 'rgba(52, 211, 153, 0.45)',
    },
    statusPillDone: {
      backgroundColor: 'rgba(163, 230, 53, 0.12)',
      borderColor: 'rgba(163, 230, 53, 0.35)',
    },
    statusPillText: {
      fontSize: 10,
      fontWeight: '800',
      textTransform: 'uppercase',
      color: theme.textSecondary,
    },
    statusPillTextProgress: {
      color: '#34D399',
    },
    statusPillTextDone: {
      color: theme.success ?? '#A3E635',
    },
    overdueBadge: {
      backgroundColor: 'rgba(216, 74, 74, 0.18)',
      borderRadius: 6,
      paddingHorizontal: 8,
      paddingVertical: 3,
      alignSelf: 'flex-start',
    },
    overdueBadgeText: {
      color: theme.danger,
      fontSize: 10,
      fontWeight: '800',
    },
    meta: {
      color: theme.textSecondary,
      fontSize: 12,
      marginTop: 2,
    },
    assigneeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      marginTop: 4,
    },
    assigneeMeta: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '600',
    },
    priority: {
      textTransform: 'capitalize',
      color: theme.textSecondary,
      fontWeight: '700',
      fontSize: 11,
    },
    high: {
      color: theme.danger,
    },
    medium: {
      color: theme.brand,
    },
    errorText: {
      color: theme.danger,
      fontSize: 12,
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
    modalInput: {
      height: 42,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#0F1527',
      color: '#F0F2F8',
      paddingHorizontal: 12,
    },
    fieldLabel: {
      color: '#8E95B0',
      fontSize: 12,
      fontWeight: '700',
      marginTop: 2,
    },
    shareRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      marginTop: spacing.xs,
    },
    shareRowText: {
      flex: 1,
      minWidth: 0,
    },
    shareHint: {
      color: theme.textSecondary,
      fontSize: 11,
      marginTop: 2,
      lineHeight: 15,
    },
    editRecurrenceHint: {
      color: theme.textSecondary,
      fontSize: 12,
      lineHeight: 17,
    },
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
    modalTextAreaShort: {
      minHeight: 72,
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
      borderRadius: 999,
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
    modalActions: {
      marginTop: spacing.xs,
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: spacing.sm,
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
  });
