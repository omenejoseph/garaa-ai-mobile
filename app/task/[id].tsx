import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useHeaderHeight } from '@react-navigation/elements';
import { Image } from 'expo-image';
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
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
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/auth-context';
import { Card, SectionTitle } from '@/src/design-system/components';
import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import { ApiError } from '@/src/services/api';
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
  type TaskMessageRecord,
  type TaskRecord,
} from '@/src/services/tasks-api';
import { formatRecurrenceDays, type RecurrenceScope } from '@/src/utils/recurrence';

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

export default function TaskDetailScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const navigation = useNavigation();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const { id, tab: tabParam } = useLocalSearchParams<{ id: string; tab?: string }>();
  const { householdId, user } = useAuth();

  const [task, setTask] = useState<TaskRecord | null>(null);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [detailedMembers, setDetailedMembers] = useState<HouseholdMember[]>([]);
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

  const writer = useMemo(() => canWrite(detailedMembers, user?.id), [detailedMembers, user?.id]);

  const openCommentsFromNav = tabParam === 'messages';

  const refreshMessages = useCallback(async () => {
    if (!id || typeof id !== 'string') return;
    setLoadingMessages(true);
    try {
      const { messages: m } = await listTaskMessages(id, { perPage: 50 });
      setMessages(m);
    } catch {
      setMessages([]);
    } finally {
      setLoadingMessages(false);
    }
  }, [id]);

  const refresh = useCallback(
    async (opts?: { soft?: boolean }) => {
      if (!id || typeof id !== 'string') {
        setLoadError('Missing task.');
        setIsLoading(false);
        setTask(null);
        return;
      }
      const soft = opts?.soft ?? false;
      if (!soft) {
        setIsLoading(true);
      }
      setLoadError(null);
      try {
        const [nextTask, memberRows, detailRows] = await Promise.all([
          getTask(id),
          householdId ? listHouseholdMembers(householdId) : Promise.resolve([] as MemberOption[]),
          householdId ? listHouseholdMembersDetailed(householdId) : Promise.resolve([] as HouseholdMember[]),
        ]);
        setTask(nextTask);
        setMembers(memberRows);
        setDetailedMembers(detailRows);
        await refreshMessages();
      } catch (e) {
        setTask(null);
        setLoadError(e instanceof Error ? e.message : 'Could not load task.');
      } finally {
        if (!soft) {
          setIsLoading(false);
        }
      }
    },
    [id, householdId, refreshMessages]
  );

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh])
  );

  useLayoutEffect(() => {
    const title = task?.title ? (task.title.length > 42 ? `${task.title.slice(0, 40)}…` : task.title) : 'Task';
    navigation.setOptions({ title });
  }, [navigation, task?.title]);

  const assigneeLabel = task ? resolveAssigneeLabel(task, members) : null;
  const overdue =
    task &&
    (task.status === 'pending' || task.status === 'in_progress') &&
    (task.overdueDays ?? 0) > 0;

  async function onStart() {
    if (!task || task.status !== 'pending' || !writer || starting) return;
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
      await storeTaskMessage(id, body);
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

  function onEdit() {
    if (!task) return;
    router.replace({ pathname: '/(tabs)/tasks', params: { focusTaskId: task.id } });
  }

  function onDelete() {
    if (!task || isDeleting) return;

    const runDelete = async (scope?: RecurrenceScope) => {
      try {
        setIsDeleting(true);
        await deleteTask(task.id, scope);
        router.back();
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
  }

  const listHeader = useMemo(() => {
    if (!task) return null;
    return (
      <View style={styles.headerBlock}>
        <Text style={styles.screenKicker}>Task</Text>
        <Text style={styles.screenSubtitle}>
          {statusLabel(task.status)}
          {openCommentsFromNav ? ' · Updates' : ''}
        </Text>

        <Card>
          <View style={styles.titleBlock}>
            <View style={styles.statusRow}>
              <Text style={[styles.taskTitle, task.status === 'completed' && styles.taskTitleCompleted]}>
                {task.title}
              </Text>
              <View
                style={[
                  styles.statusBadge,
                  task.status === 'in_progress' && styles.statusBadgeProgress,
                  task.status === 'completed' && styles.statusBadgeDone,
                ]}>
                <Text
                  style={[
                    styles.statusBadgeText,
                    task.status === 'in_progress' && styles.statusBadgeTextProgress,
                    task.status === 'completed' && styles.statusBadgeTextDone,
                  ]}>
                  {statusLabel(task.status)}
                </Text>
              </View>
            </View>
            {overdue ? (
              <View style={styles.overdueBadge}>
                <Text style={styles.overdueBadgeText}>
                  {task!.overdueDays === 1 ? '1d overdue' : `${task!.overdueDays}d overdue`}
                </Text>
              </View>
            ) : null}
          </View>
          {task.description?.trim() ? (
            <>
              <SectionTitle label="Description" />
              <Text style={styles.bodyText}>{task.description.trim()}</Text>
            </>
          ) : null}
          <SectionTitle label="Details" />
          <View style={styles.detailGrid}>
            <Text style={styles.detailLabel}>Due</Text>
            <Text style={styles.detailValue}>
              {task.dueAt ? formatDetailDate(task.dueAt) : 'No due date'}
            </Text>
            <Text style={styles.detailLabel}>Priority</Text>
            <Text
              style={[
                styles.detailValue,
                task.priority === 'high' && styles.pHigh,
                task.priority === 'medium' && styles.pMed,
              ]}>
              {task.priority}
            </Text>
            <Text style={styles.detailLabel}>Assignee</Text>
            <Text style={styles.detailValue}>{assigneeLabel ?? 'Unassigned'}</Text>
            <Text style={styles.detailLabel}>Repeats</Text>
            <Text style={styles.detailValue}>
              {task.isRecurring ? formatRecurrenceDays(task.recurrenceDays) ?? 'Yes' : 'No'}
            </Text>
            {task.startedAt ? (
              <>
                <Text style={styles.detailLabel}>Started</Text>
                <Text style={styles.detailValue}>{formatDetailDate(task.startedAt)}</Text>
              </>
            ) : null}
            {task.completedAt ? (
              <>
                <Text style={styles.detailLabel}>Completed</Text>
                <Text style={styles.detailValue}>{formatDetailDate(task.completedAt)}</Text>
              </>
            ) : null}
            {task.createdAt ? (
              <>
                <Text style={styles.detailLabel}>Created</Text>
                <Text style={styles.detailValue}>{formatDetailDate(task.createdAt)}</Text>
              </>
            ) : null}
            {task.updatedAt ? (
              <>
                <Text style={styles.detailLabel}>Updated</Text>
                <Text style={styles.detailValue}>{formatDetailDate(task.updatedAt)}</Text>
              </>
            ) : null}
          </View>
        </Card>

        <View style={styles.actions}>
          {writer && task.status === 'pending' ? (
            <Pressable
              onPress={() => void onStart()}
              disabled={starting}
              style={[styles.primaryBtn, styles.startBtn, starting && styles.btnDisabled]}>
              <MaterialIcons name="play-arrow" size={20} color="#111827" />
              <Text style={styles.primaryBtnText}>{starting ? 'Starting…' : 'Start task'}</Text>
            </Pressable>
          ) : null}
          {writer && task.status !== 'completed' ? (
            <Pressable
              onPress={() => void onComplete()}
              disabled={isCompleting}
              style={[styles.primaryBtn, isCompleting && styles.btnDisabled]}>
              <MaterialIcons name="check-circle" size={20} color="#111827" />
              <Text style={styles.primaryBtnText}>{isCompleting ? 'Completing…' : 'Mark complete'}</Text>
            </Pressable>
          ) : null}
          {writer ? (
            <Pressable onPress={onEdit} style={styles.secondaryBtn}>
              <MaterialIcons name="edit" size={18} color={theme.textPrimary} />
              <Text style={styles.secondaryBtnText}>Edit task</Text>
            </Pressable>
          ) : null}
          {writer ? (
            <Pressable
              onPress={onDelete}
              disabled={isDeleting}
              style={[styles.dangerBtn, isDeleting && styles.btnDisabled]}>
              <MaterialIcons name="delete-outline" size={18} color={theme.danger} />
              <Text style={styles.dangerBtnText}>{isDeleting ? 'Deleting…' : 'Delete task'}</Text>
            </Pressable>
          ) : null}
        </View>

        <SectionTitle label="Updates" />
        <Text style={styles.threadHint}>
          Progress notes for your household. Messages from the assistant appear below in a different style.
        </Text>
      </View>
    );
  }, [
    task,
    assigneeLabel,
    overdue,
    writer,
    starting,
    isCompleting,
    isDeleting,
    openCommentsFromNav,
    styles,
    theme.textPrimary,
    theme.danger,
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
          <Pressable onPress={() => void refresh()} style={styles.secondaryBtn}>
            <Text style={styles.secondaryBtnText}>Try again</Text>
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
              <Text style={styles.emptyThread}>No updates yet. Add a note below.</Text>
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
            <TextInput
              value={commentDraft}
              onChangeText={setCommentDraft}
              placeholder="Add an update…"
              placeholderTextColor={theme.textSecondary}
              style={styles.composerInput}
              multiline
              maxLength={5000}
            />
            <Pressable
              onPress={() => void onSendComment()}
              disabled={!commentDraft.trim() || postingComment}
              style={[styles.composerSend, (!commentDraft.trim() || postingComment) && styles.btnDisabled]}>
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
    headerBlock: {
      gap: spacing.sm,
      marginBottom: spacing.sm,
    },
    screenKicker: {
      color: theme.textPrimary,
      fontSize: 28,
      fontWeight: '700',
      letterSpacing: -0.4,
    },
    screenSubtitle: {
      color: theme.textSecondary,
      fontSize: 14,
      marginBottom: spacing.sm,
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
    titleBlock: {
      gap: spacing.sm,
      marginBottom: spacing.md,
    },
    statusRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      flexWrap: 'wrap',
    },
    taskTitle: {
      color: theme.textPrimary,
      fontSize: 20,
      fontWeight: '600',
      lineHeight: 26,
      flex: 1,
      minWidth: 120,
    },
    taskTitleCompleted: {
      color: theme.textSecondary,
      textDecorationLine: 'line-through',
    },
    statusBadge: {
      alignSelf: 'flex-start',
      backgroundColor: theme.surfaceAlt,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: radius.sm,
    },
    statusBadgeProgress: {
      backgroundColor: 'rgba(52, 211, 153, 0.12)',
      borderColor: 'rgba(52, 211, 153, 0.45)',
    },
    statusBadgeDone: {
      backgroundColor: 'rgba(163, 230, 53, 0.12)',
      borderColor: 'rgba(163, 230, 53, 0.35)',
    },
    statusBadgeText: {
      fontSize: 11,
      fontWeight: '800',
      textTransform: 'uppercase',
      color: theme.textSecondary,
    },
    statusBadgeTextProgress: {
      color: '#34D399',
    },
    statusBadgeTextDone: {
      color: theme.success ?? '#84CC16',
    },
    overdueBadge: {
      alignSelf: 'flex-start',
      backgroundColor: 'rgba(255, 107, 107, 0.2)',
      paddingHorizontal: spacing.sm,
      paddingVertical: 4,
      borderRadius: radius.sm,
    },
    overdueBadgeText: {
      color: '#FF6B6B',
      fontSize: 12,
      fontWeight: '600',
    },
    bodyText: {
      color: theme.textPrimary,
      fontSize: 16,
      lineHeight: 22,
      marginBottom: spacing.md,
    },
    detailGrid: {
      gap: spacing.xs,
    },
    detailLabel: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '600',
      textTransform: 'uppercase',
      letterSpacing: 0.4,
      marginTop: spacing.sm,
    },
    detailValue: {
      color: theme.textPrimary,
      fontSize: 16,
    },
    pHigh: { color: '#FF6B6B', fontWeight: '600' },
    pMed: { color: '#FCD34D' },
    actions: {
      gap: spacing.sm,
      marginTop: spacing.md,
    },
    primaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      backgroundColor: theme.brand,
      paddingVertical: spacing.md,
      borderRadius: radius.md,
    },
    startBtn: {
      backgroundColor: '#34D399',
    },
    primaryBtnText: {
      color: '#111827',
      fontSize: 16,
      fontWeight: '700',
    },
    secondaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      borderWidth: 1,
      borderColor: theme.border,
      paddingVertical: spacing.md,
      borderRadius: radius.md,
    },
    secondaryBtnText: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '600',
    },
    dangerBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.md,
      borderRadius: radius.md,
    },
    dangerBtnText: {
      color: theme.danger,
      fontSize: 15,
      fontWeight: '600',
    },
    btnDisabled: {
      opacity: 0.6,
    },
    threadHint: {
      color: theme.textSecondary,
      fontSize: 13,
      lineHeight: 18,
      marginBottom: spacing.sm,
    },
    emptyThread: {
      color: theme.textSecondary,
      fontSize: 14,
      marginVertical: spacing.md,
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
    composerInput: {
      flex: 1,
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
