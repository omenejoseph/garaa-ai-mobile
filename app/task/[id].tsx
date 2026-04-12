import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useHeaderHeight } from '@react-navigation/elements';
import { Image } from 'expo-image';
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/auth-context';
import { AssigneePicker } from '@/src/components/AssigneePicker';
import { MentionMessageComposer } from '@/src/components/MentionMessageComposer';
import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import { ApiError } from '@/src/services/api';
import {
  listAppointmentParticipants,
  type AppointmentParticipantRecord,
} from '@/src/services/appointment-collaboration-api';
import {
  listHouseholdMembers,
  listHouseholdMembersDetailed,
  type HouseholdMember,
  type MemberOption,
} from '@/src/services/members-api';
import {
  completeTask,
  deleteTask,
  getTask,
  listTaskMessages,
  startTask,
  storeTaskMessage,
  updateTask,
  type TaskMessageRecord,
  type TaskRecord,
} from '@/src/services/tasks-api';
import { navigateBackOrReplace } from '@/src/navigation/navigate-back-or-replace';
import { formatRecurrenceDays, type RecurrenceScope } from '@/src/utils/recurrence';
import { buildMentionCandidatesFromHouseholdMembers, extractMentionUserIds } from '@/src/utils/message-mentions';
import { useRequestGeneration } from '@/src/utils/request-generation';

function canWrite(members: HouseholdMember[], userId: string | undefined): boolean {
  if (!userId) return false;
  const m = members.find((x) => x.userId === userId);
  return m?.role === 'owner' || m?.role === 'partner';
}

function resolveAssigneeLabel(task: TaskRecord, members: MemberOption[]): string | null {
  const embedded = task.assigneeDisplayName?.trim();
  if (embedded) return embedded;
  const id = task.assignedToMembershipId;
  if (!id) return null;
  const row = members.find((m) => m.membershipId === id);
  return row?.label ?? 'Assigned';
}

function formatDetailDate(iso: string | null | undefined): string {
  if (!iso) return '—';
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

function formatMessageTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function statusLabel(status: TaskRecord['status']): string {
  if (status === 'in_progress') return 'In progress';
  if (status === 'completed') return 'Completed';
  return 'Pending';
}

function priorityIconName(p: TaskRecord['priority']): 'priority-high' | 'drag-handle' | 'south' {
  if (p === 'high') return 'priority-high';
  if (p === 'low') return 'south';
  return 'drag-handle';
}

function participantMatchesHouseholdMember(p: AppointmentParticipantRecord, hm: HouseholdMember): boolean {
  if (p.status === 'declined') return false;
  const u = p.user;
  if (!u) return false;
  if (u.id && u.id === hm.userId) return true;
  const em = u.email?.trim().toLowerCase();
  const hmEm = hm.user.email?.trim().toLowerCase();
  if (em && hmEm && em === hmEm) return true;
  return false;
}

/** Puts appointment participants (who are household members) first; everyone else after. */
function orderAssigneesWithAppointmentParticipants(
  members: MemberOption[],
  detailedMembers: HouseholdMember[],
  participants: AppointmentParticipantRecord[]
): MemberOption[] {
  if (!participants.length) return members;

  const seen = new Set<string>();
  const ordered: MemberOption[] = [];

  for (const hm of detailedMembers) {
    const isParticipant = participants.some((p) => participantMatchesHouseholdMember(p, hm));
    if (!isParticipant) continue;
    const mo = members.find((m) => m.membershipId === hm.id);
    if (mo && !seen.has(mo.membershipId)) {
      ordered.push(mo);
      seen.add(mo.membershipId);
    }
  }
  for (const m of members) {
    if (!seen.has(m.membershipId)) {
      ordered.push(m);
      seen.add(m.membershipId);
    }
  }
  return ordered;
}

export default function TaskDetailScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const navigation = useNavigation();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const { id, tab: tabParam, appointmentId: appointmentIdParam } = useLocalSearchParams<{
    id: string;
    tab?: string;
    appointmentId?: string | string[];
  }>();
  const appointmentIdFromRoute = useMemo(() => {
    if (appointmentIdParam == null) return undefined;
    const raw = Array.isArray(appointmentIdParam) ? appointmentIdParam[0] : appointmentIdParam;
    const t = raw?.trim();
    return t || undefined;
  }, [appointmentIdParam]);

  const { householdId, user } = useAuth();

  const [task, setTask] = useState<TaskRecord | null>(null);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [detailedMembers, setDetailedMembers] = useState<HouseholdMember[]>([]);
  const [appointmentParticipants, setAppointmentParticipants] = useState<AppointmentParticipantRecord[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [messages, setMessages] = useState<TaskMessageRecord[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [starting, setStarting] = useState(false);
  const [isCompleting, setIsCompleting] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [savingAssignee, setSavingAssignee] = useState(false);

  const writer = useMemo(() => canWrite(detailedMembers, user?.id), [detailedMembers, user?.id]);

  const taskMentionCandidates = useMemo(
    () => buildMentionCandidatesFromHouseholdMembers(detailedMembers, user?.id),
    [detailedMembers, user?.id]
  );

  const openCommentsFromNav = tabParam === 'messages';

  const taskIdRef = useRef(id);
  taskIdRef.current = typeof id === 'string' ? id : '';
  const mainReq = useRequestGeneration();
  const msgReq = useRequestGeneration();

  const refreshMessages = useCallback(async () => {
    if (!id || typeof id !== 'string') return;
    const tid = id;
    const gen = msgReq.next();
    setLoadingMessages(true);
    try {
      const { messages: m } = await listTaskMessages(tid, { perPage: 50 });
      if (!msgReq.isCurrent(gen) || taskIdRef.current !== tid) return;
      setMessages(m);
    } catch {
      if (!msgReq.isCurrent(gen) || taskIdRef.current !== tid) return;
      setMessages([]);
    } finally {
      if (msgReq.isCurrent(gen) && taskIdRef.current === tid) {
        setLoadingMessages(false);
      }
    }
  }, [id, msgReq]);

  const refresh = useCallback(
    async (opts?: { soft?: boolean }) => {
      if (!id || typeof id !== 'string') {
        setLoadError('Missing task.');
        setIsLoading(false);
        setTask(null);
        return;
      }
      const targetId = id;
      const gen = mainReq.next();
      const soft = opts?.soft ?? false;
      if (!soft) {
        setIsLoading(true);
      }
      if (mainReq.isCurrent(gen)) {
        setLoadError(null);
      }
      try {
        const [nextTask, memberRows, detailRows] = await Promise.all([
          getTask(targetId),
          householdId ? listHouseholdMembers(householdId) : Promise.resolve([] as MemberOption[]),
          householdId ? listHouseholdMembersDetailed(householdId) : Promise.resolve([] as HouseholdMember[]),
        ]);
        if (!mainReq.isCurrent(gen) || taskIdRef.current !== targetId) return;
        setTask(nextTask);
        setMembers(memberRows);
        setDetailedMembers(detailRows);

        if (appointmentIdFromRoute) {
          try {
            const rows = await listAppointmentParticipants(appointmentIdFromRoute);
            if (!mainReq.isCurrent(gen) || taskIdRef.current !== targetId) return;
            setAppointmentParticipants(rows);
          } catch {
            if (!mainReq.isCurrent(gen) || taskIdRef.current !== targetId) return;
            setAppointmentParticipants([]);
          }
        } else {
          setAppointmentParticipants([]);
        }

        await refreshMessages();
      } catch (e) {
        if (!mainReq.isCurrent(gen) || taskIdRef.current !== targetId) return;
        setTask(null);
        setAppointmentParticipants([]);
        setLoadError(e instanceof Error ? e.message : 'Could not load task.');
      } finally {
        if (!soft && mainReq.isCurrent(gen) && taskIdRef.current === targetId) {
          setIsLoading(false);
        }
      }
    },
    [id, householdId, refreshMessages, appointmentIdFromRoute, mainReq]
  );

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh])
  );

  const assigneeLabel = task ? resolveAssigneeLabel(task, members) : null;
  const assigneePickerMembers = useMemo(
    () => orderAssigneesWithAppointmentParticipants(members, detailedMembers, appointmentParticipants),
    [members, detailedMembers, appointmentParticipants]
  );
  const overdue =
    task &&
    (task.status === 'pending' || task.status === 'in_progress') &&
    (task.overdueDays ?? 0) > 0;

  const onAssigneeChange = useCallback(
    async (membershipId: string | null) => {
      if (!task || !writer || savingAssignee || task.status === 'completed') return;
      const current = task.assignedToMembershipId ?? null;
      if (membershipId === current) return;
      try {
        setSavingAssignee(true);
        await updateTask(task.id, { assignedToMembershipId: membershipId });
        await refresh({ soft: true });
      } catch (e) {
        Alert.alert('Unable to update assignee', e instanceof Error ? e.message : 'Request failed.');
      } finally {
        setSavingAssignee(false);
      }
    },
    [task, writer, savingAssignee, refresh]
  );

  function onStart() {
    if (!task || task.status !== 'pending' || !writer || starting) return;

    const startMessage = `Start “${task.title}”? Use this when the task will take a bit of time so others can see it’s in progress.`;

    Alert.alert('Start task?', startMessage, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Start',
        onPress: async () => {
          try {
            setStarting(true);
            await startTask(task.id);
            await refresh();
          } catch (e) {
            if (e instanceof ApiError && e.status === 409) {
              Alert.alert('Start task', 'This task cannot be started.');
            } else if (e instanceof ApiError && e.status === 403) {
              Alert.alert('Start task', 'Only owners and partners can start tasks.');
            } else {
              Alert.alert('Unable to start task', e instanceof Error ? e.message : 'Request failed.');
            }
          } finally {
            setStarting(false);
          }
        },
      },
    ]);
  }

  async function onComplete() {
    if (!task || task.status === 'completed' || isCompleting) return;
    const completeMessage = task.isRecurring
      ? `Mark "${task.title}" as completed? The next occurrence will appear with an updated due date.`
      : `Mark "${task.title}" as completed?`;
    Alert.alert('Complete task?', completeMessage, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Complete',
        onPress: async () => {
          try {
            setIsCompleting(true);
            await completeTask(task.id);
            await refresh();
          } catch (e) {
            if (e instanceof ApiError && e.status === 409) {
              Alert.alert('Complete task', 'This task is already completed.');
            } else {
              Alert.alert('Unable to complete task', e instanceof Error ? e.message : 'Request failed.');
            }
          } finally {
            setIsCompleting(false);
          }
        },
      },
    ]);
  }

  async function onSendComment() {
    if (!id || typeof id !== 'string' || !commentDraft.trim() || postingComment || !writer) return;
    const body = commentDraft.trim();
    if (body.length > 5000) {
      Alert.alert('Comment too long', 'Maximum length is 5000 characters.');
      return;
    }
    try {
      setPostingComment(true);
      Keyboard.dismiss();
      const mentionIds = extractMentionUserIds(body, taskMentionCandidates).filter((uid) => uid !== user?.id);
      await storeTaskMessage(id, body, mentionIds.length ? mentionIds : undefined);
      setCommentDraft('');
      await refreshMessages();
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        Alert.alert('Comment', 'Only owners and partners can post updates.');
      } else {
        Alert.alert('Comment', e instanceof Error ? e.message : 'Could not post.');
      }
    } finally {
      setPostingComment(false);
    }
  }

  const onEdit = useCallback(() => {
    if (!task || task.status === 'completed') return;
    router.replace({ pathname: '/(tabs)/tasks', params: { focusTaskId: task.id } });
  }, [task, router]);

  const onDelete = useCallback(() => {
    if (!task || isDeleting || task.status === 'completed') return;

    const runDelete = async (scope?: RecurrenceScope) => {
      try {
        setIsDeleting(true);
        await deleteTask(task.id, scope);
        navigateBackOrReplace(router, { navigation, fallback: '/(tabs)/tasks' });
      } catch (e) {
        Alert.alert('Unable to delete task', e instanceof Error ? e.message : 'Request failed.');
      } finally {
        setIsDeleting(false);
      }
    };

    if (!task.isRecurring) {
      Alert.alert('Delete task?', `Delete "${task.title}"? This cannot be undone.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void runDelete() },
      ]);
      return;
    }

    Alert.alert('Delete recurring task?', `Remove occurrences of "${task.title}".`, [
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
  }, [task, isDeleting, router, navigation]);

  useLayoutEffect(() => {
    const title = task?.title ? (task.title.length > 42 ? `${task.title.slice(0, 40)}…` : task.title) : 'Task';
    const showHeaderActions = Boolean(task && writer && task.status !== 'completed');
    navigation.setOptions({
      title,
      headerRight: showHeaderActions
        ? () => (
            <View style={styles.headerActions}>
              <Pressable
                onPress={onEdit}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Edit task"
                style={styles.headerIconBtn}>
                <MaterialIcons name="edit" size={22} color={theme.textPrimary} />
              </Pressable>
              <Pressable
                onPress={onDelete}
                hitSlop={12}
                disabled={isDeleting}
                accessibilityRole="button"
                accessibilityLabel="Delete task"
                style={styles.headerIconBtn}>
                <MaterialIcons
                  name={isDeleting ? 'hourglass-empty' : 'delete-outline'}
                  size={22}
                  color={theme.danger}
                />
              </Pressable>
            </View>
          )
        : undefined,
    });
  }, [navigation, task, writer, isDeleting, onEdit, onDelete, theme.danger, theme.textPrimary, styles]);

  const listHeader = useMemo(() => {
    if (!task) return null;
    const priIconColor =
      task.priority === 'high' ? '#FF6B6B' : task.priority === 'low' ? theme.textSecondary : '#FCD34D';

    return (
      <View style={styles.headerBlock}>
        <View style={styles.hero}>
          <View style={styles.heroTitleRow}>
            {task.isPrivate ? (
              <MaterialIcons name="lock-outline" size={18} color={theme.textSecondary} style={styles.heroLock} />
            ) : null}
            <Text style={[styles.heroTitle, task.status === 'completed' && styles.heroTitleDone]}>{task.title}</Text>
          </View>
          <View style={styles.statusLine}>
            <View
              style={[
                styles.statusDot,
                task.status === 'in_progress' && styles.statusDotProgress,
                task.status === 'completed' && styles.statusDotDone,
              ]}
            />
            <Text style={styles.statusLineText}>
              {statusLabel(task.status)}
              {openCommentsFromNav ? ' · Updates' : ''}
            </Text>
            {overdue ? (
              <Text style={styles.statusOverdue}>
                {' '}
                · {task.overdueDays === 1 ? '1d overdue' : `${task.overdueDays}d overdue`}
              </Text>
            ) : null}
          </View>
        </View>

        {task.description?.trim() ? <Text style={styles.description}>{task.description.trim()}</Text> : null}

        <View style={styles.metaList}>
          <View style={styles.metaRow}>
            <MaterialIcons name="event" size={18} color={theme.textSecondary} style={styles.metaIcon} />
            <Text style={styles.metaValue}>{task.dueAt ? formatDetailDate(task.dueAt) : 'No due date'}</Text>
          </View>
          <View style={styles.metaRow}>
            <MaterialIcons
              name={priorityIconName(task.priority)}
              size={18}
              color={priIconColor}
              style={styles.metaIcon}
            />
            <Text
              style={[
                styles.metaValue,
                task.priority === 'high' && styles.pHigh,
                task.priority === 'medium' && styles.pMed,
              ]}>
              {task.priority}
            </Text>
          </View>
          <View style={styles.metaRow}>
            <MaterialIcons name="repeat" size={18} color={theme.textSecondary} style={styles.metaIcon} />
            <Text style={styles.metaValue}>
              {task.isRecurring ? formatRecurrenceDays(task.recurrenceDays) ?? 'Repeating' : 'Does not repeat'}
            </Text>
          </View>
          {task.isPrivate ? (
            <View style={styles.metaRow}>
              <MaterialIcons name="visibility-off" size={18} color={theme.textSecondary} style={styles.metaIcon} />
              <Text style={styles.metaValue}>Private to you</Text>
            </View>
          ) : null}
          {task.startedAt ? (
            <View style={styles.metaRow}>
              <MaterialIcons name="play-circle-outline" size={18} color={theme.textSecondary} style={styles.metaIcon} />
              <Text style={styles.metaValue}>Started {formatDetailDate(task.startedAt)}</Text>
            </View>
          ) : null}
          {task.completedAt ? (
            <View style={styles.metaRow}>
              <MaterialIcons name="check-circle-outline" size={18} color={theme.success} style={styles.metaIcon} />
              <Text style={styles.metaValue}>Completed {formatDetailDate(task.completedAt)}</Text>
            </View>
          ) : null}
          {task.createdAt ? (
            <View style={styles.metaRow}>
              <MaterialIcons name="add-circle-outline" size={18} color={theme.textSecondary} style={styles.metaIcon} />
              <Text style={styles.metaValueMuted}>Created {formatDetailDate(task.createdAt)}</Text>
            </View>
          ) : null}
          {task.updatedAt ? (
            <View style={styles.metaRow}>
              <MaterialIcons name="update" size={18} color={theme.textSecondary} style={styles.metaIcon} />
              <Text style={styles.metaValueMuted}>Updated {formatDetailDate(task.updatedAt)}</Text>
            </View>
          ) : null}
        </View>

        {writer && task.status !== 'completed' ? (
          <View style={styles.assigneeBlock}>
            <View style={styles.assigneeHeading}>
              <MaterialIcons name="person-outline" size={16} color={theme.textSecondary} />
              <Text style={styles.assigneeHeadingText}>Assignee</Text>
            </View>
            <AssigneePicker
              label=""
              members={assigneePickerMembers}
              selectedMembershipId={task.assignedToMembershipId ?? null}
              onSelect={(membershipId: string | null) => void onAssigneeChange(membershipId)}
              isLoading={savingAssignee}
            />
            {appointmentIdFromRoute && appointmentParticipants.length > 0 ? (
              <Text style={styles.assigneeAppointmentHint}>Appointment participants appear first in the list.</Text>
            ) : null}
          </View>
        ) : (
          <View style={styles.metaRow}>
            <MaterialIcons name="person-outline" size={18} color={theme.textSecondary} style={styles.metaIcon} />
            <Text style={styles.metaValue}>{assigneeLabel ?? 'Unassigned'}</Text>
          </View>
        )}

        {writer && task.status !== 'completed' ? (
          <View style={styles.iconToolbar}>
            {task.status === 'pending' ? (
              <Pressable
                onPress={onStart}
                disabled={starting}
                accessibilityRole="button"
                accessibilityLabel={starting ? 'Starting task' : 'Start task'}
                style={[styles.iconToolBtn, styles.iconToolStart, starting && styles.iconToolDisabled]}>
                <MaterialIcons name={starting ? 'hourglass-empty' : 'play-arrow'} size={22} color="#06281f" />
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => void onComplete()}
              disabled={isCompleting}
              accessibilityRole="button"
              accessibilityLabel={isCompleting ? 'Completing task' : 'Mark task complete'}
              style={[styles.iconToolBtn, styles.iconToolComplete, isCompleting && styles.iconToolDisabled]}>
              <MaterialIcons name={isCompleting ? 'hourglass-empty' : 'check'} size={24} color="#111827" />
            </Pressable>
          </View>
        ) : null}

        <View style={styles.updatesSectionHead}>
          <MaterialIcons name="chat-bubble-outline" size={18} color={theme.textSecondary} />
          <Text style={styles.updatesSectionTitle}>Updates</Text>
        </View>
      </View>
    );
  }, [
    task,
    assigneeLabel,
    assigneePickerMembers,
    appointmentIdFromRoute,
    appointmentParticipants.length,
    overdue,
    writer,
    starting,
    isCompleting,
    savingAssignee,
    onAssigneeChange,
    openCommentsFromNav,
    styles,
    theme.textSecondary,
    theme.success,
  ]);

  async function onPullRefresh() {
    setRefreshing(true);
    try {
      await refresh({ soft: true });
    } finally {
      setRefreshing(false);
    }
  }

  if (!id || typeof id !== 'string') {
    return (
      <SafeAreaView style={styles.screenSafe} edges={['bottom']}>
        <View style={styles.screenPad}>
          <Text style={styles.errorText}>This task link is invalid.</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (isLoading && !task) {
    return (
      <SafeAreaView style={styles.screenSafe} edges={['bottom']}>
        <View style={styles.centered}>
          <ActivityIndicator color={theme.brand} size="large" />
        </View>
      </SafeAreaView>
    );
  }

  if (loadError || !task) {
    return (
      <SafeAreaView style={styles.screenSafe} edges={['bottom']}>
        <View style={styles.screenPad}>
          <Text style={styles.errorText}>{loadError ?? 'Task not found.'}</Text>
          <Pressable
            onPress={() => void refresh()}
            style={styles.retryIconBtn}
            accessibilityRole="button"
            accessibilityLabel="Try again">
            <MaterialIcons name="refresh" size={26} color={theme.brand} />
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screenSafe} edges={['top']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={headerHeight + 12}>
        <FlatList<TaskMessageRecord>
          style={styles.flex}
          data={messages}
          keyExtractor={(m: TaskMessageRecord) => m.id}
          ListHeaderComponent={listHeader}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void onPullRefresh()}
              tintColor={theme.textSecondary}
              colors={[theme.brand]}
            />
          }
          ListEmptyComponent={
            loadingMessages ? (
              <ActivityIndicator color={theme.brand} style={{ marginVertical: spacing.md }} />
            ) : (
              <View style={styles.updatesEmptyIconWrap}>
                <MaterialIcons name="chat-bubble-outline" size={44} color={theme.textSecondary} style={styles.updatesEmptyIcon} />
                <Text style={styles.updatesEmptyLabel}>No updates</Text>
              </View>
            )
          }
          renderItem={({ item: m }: { item: TaskMessageRecord }) => {
            const isAgent = m.authorType === 'agent';
            const mine = m.user?.id === user?.id;
            return (
              <View style={[styles.msgRow, isAgent && styles.msgRowAgent]}>
                <View style={styles.msgAvatarCol}>
                  {isAgent ? (
                    <View style={[styles.msgAvatar, styles.msgAvatarAgent]}>
                      <MaterialIcons name="smart-toy" size={18} color="#A78BFA" />
                    </View>
                  ) : m.user?.profilePictureUrl ? (
                    <Image source={{ uri: m.user.profilePictureUrl }} style={styles.msgAvatar} />
                  ) : (
                    <View style={[styles.msgAvatar, styles.msgAvatarPlaceholder]}>
                      <MaterialIcons name="person" size={16} color={theme.textSecondary} />
                    </View>
                  )}
                </View>
                <View style={[styles.msgBubble, isAgent && styles.msgBubbleAgent, mine && !isAgent && styles.msgBubbleMine]}>
                  <Text style={styles.msgAuthor}>
                    {isAgent ? 'Assistant' : (m.user?.name?.trim() || 'Member')}
                  </Text>
                  <Text style={[styles.msgBody, isAgent && styles.msgBodyAgent]}>{m.body}</Text>
                  <Text style={styles.msgTime}>{formatMessageTime(m.createdAt)}</Text>
                </View>
              </View>
            );
          }}
        />

        {writer && task.status !== 'completed' ? (
          <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, spacing.sm) }]}>
            <MentionMessageComposer
              containerStyle={styles.composerMentionWrap}
              value={commentDraft}
              onChangeText={setCommentDraft}
              candidates={taskMentionCandidates}
              placeholder="Add an update…"
              placeholderTextColor={theme.textSecondary}
              inputStyle={styles.composerInput}
              multiline
              maxLength={5000}
            />
            <Pressable
              onPress={() => void onSendComment()}
              disabled={!commentDraft.trim() || postingComment}
              style={[styles.composerSend, (!commentDraft.trim() || postingComment) && styles.iconToolDisabled]}>
              <MaterialIcons name={postingComment ? 'hourglass-empty' : 'send'} size={22} color="#111827" />
            </Pressable>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    flex: { flex: 1 },
    screenSafe: {
      flex: 1,
      backgroundColor: theme.background,
    },
    screenPad: {
      padding: spacing.md,
      gap: spacing.md,
    },
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      marginRight: 4,
    },
    headerIconBtn: {
      padding: 6,
    },
    headerBlock: {
      gap: spacing.md,
      marginBottom: spacing.sm,
    },
    hero: {
      gap: spacing.xs,
    },
    heroTitleRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
    },
    heroLock: {
      marginTop: 3,
    },
    heroTitle: {
      color: theme.textPrimary,
      fontSize: 22,
      fontWeight: '600',
      lineHeight: 28,
      flex: 1,
      letterSpacing: -0.3,
    },
    heroTitleDone: {
      color: theme.textSecondary,
      textDecorationLine: 'line-through',
    },
    statusLine: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 6,
    },
    statusDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: theme.textSecondary,
    },
    statusDotProgress: {
      backgroundColor: '#34D399',
    },
    statusDotDone: {
      backgroundColor: theme.success,
    },
    statusLineText: {
      color: theme.textSecondary,
      fontSize: 13,
      fontWeight: '600',
    },
    statusOverdue: {
      color: '#FF6B6B',
      fontSize: 13,
      fontWeight: '600',
    },
    description: {
      color: theme.textPrimary,
      fontSize: 15,
      lineHeight: 22,
      opacity: 0.92,
    },
    metaList: {
      gap: 10,
      paddingTop: 4,
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    metaIcon: {
      width: 22,
    },
    metaValue: {
      color: theme.textPrimary,
      fontSize: 15,
      flex: 1,
    },
    metaValueMuted: {
      color: theme.textSecondary,
      fontSize: 13,
      flex: 1,
    },
    assigneeBlock: {
      gap: 6,
      marginTop: 4,
    },
    assigneeHeading: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    assigneeHeadingText: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 0.6,
    },
    iconToolbar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.md,
      marginTop: spacing.sm,
      marginBottom: spacing.xs,
    },
    iconToolBtn: {
      width: 48,
      height: 48,
      borderRadius: 24,
      alignItems: 'center',
      justifyContent: 'center',
    },
    iconToolStart: {
      backgroundColor: 'rgba(52, 211, 153, 0.35)',
    },
    iconToolComplete: {
      backgroundColor: theme.brand,
    },
    iconToolDisabled: {
      opacity: 0.55,
    },
    updatesSectionHead: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: spacing.md,
    },
    updatesSectionTitle: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '700',
    },
    retryIconBtn: {
      alignSelf: 'flex-start',
      padding: 10,
      marginTop: spacing.sm,
    },
    centered: {
      paddingVertical: spacing.xl,
      alignItems: 'center',
    },
    listContent: {
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
      paddingBottom: spacing.lg,
    },
    errorText: {
      color: theme.danger,
      fontSize: 15,
    },
    pHigh: { color: '#FF6B6B', fontWeight: '600' },
    pMed: { color: '#FCD34D' },
    assigneeAppointmentHint: {
      color: theme.textSecondary,
      fontSize: 12,
      lineHeight: 17,
      marginTop: 4,
    },
    updatesEmptyIconWrap: {
      alignItems: 'center',
      paddingVertical: spacing.lg,
      gap: spacing.sm,
    },
    updatesEmptyIcon: {
      opacity: 0.28,
    },
    updatesEmptyLabel: {
      color: theme.textSecondary,
      fontSize: 14,
      fontWeight: '600',
    },
    msgRow: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: spacing.sm,
      marginBottom: spacing.md,
    },
    msgRowAgent: {
      opacity: 1,
    },
    msgAvatarCol: {
      paddingBottom: 2,
    },
    msgAvatar: {
      width: 36,
      height: 36,
      borderRadius: 18,
    },
    msgAvatarPlaceholder: {
      backgroundColor: theme.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: theme.border,
    },
    msgAvatarAgent: {
      backgroundColor: 'rgba(167, 139, 250, 0.2)',
      borderWidth: 1,
      borderColor: 'rgba(167, 139, 250, 0.45)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    msgBubble: {
      flex: 1,
      borderRadius: radius.lg,
      paddingVertical: 10,
      paddingHorizontal: 14,
      backgroundColor: theme.surfaceAlt,
      borderWidth: 1,
      borderColor: theme.border,
      minWidth: 0,
    },
    msgBubbleAgent: {
      backgroundColor: 'rgba(167, 139, 250, 0.1)',
      borderColor: 'rgba(167, 139, 250, 0.35)',
    },
    msgBubbleMine: {
      backgroundColor: 'rgba(245, 200, 66, 0.12)',
      borderColor: 'rgba(245, 200, 66, 0.35)',
    },
    msgAuthor: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '700',
      marginBottom: 4,
    },
    msgBody: {
      color: theme.textPrimary,
      fontSize: 15,
      lineHeight: 20,
    },
    msgBodyAgent: {
      color: '#E9D5FF',
    },
    msgTime: {
      fontSize: 11,
      color: theme.textSecondary,
      marginTop: 6,
    },
    composer: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: 8,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.sm,
      borderTopWidth: 1,
      borderTopColor: theme.border,
      backgroundColor: theme.background,
    },
    composerMentionWrap: {
      flex: 1,
      minWidth: 0,
    },
    composerInput: {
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
    composerSend: {
      backgroundColor: theme.brand,
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
