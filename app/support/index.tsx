import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import { useFocusEffect, useNavigation, useRouter } from 'expo-router';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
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
  MAX_SUPPORT_ATTACHMENTS,
  promptAddSupportScreenshot,
  type SupportScreenshotPick,
} from '@/src/services/support-screenshot-pick';
import {
  createSupportTicket,
  listSupportTickets,
  uploadSupportTicketAttachment,
  type SupportTicketPriority,
  type SupportTicketRecord,
  type SupportTicketStatus,
} from '@/src/services/support-tickets-api';
import { useRequestGeneration } from '@/src/utils/request-generation';

type PendingCreateAttachment = SupportScreenshotPick & { key: string };

const PRIORITIES: SupportTicketPriority[] = ['low', 'medium', 'high'];

function statusLabel(s: SupportTicketStatus): string {
  switch (s) {
    case 'awaiting_reply':
      return 'Awaiting reply';
    case 'resolved':
      return 'Resolved';
    case 'closed':
      return 'Closed';
    default:
      return 'Open';
  }
}

function formatWhen(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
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

export default function SupportTicketsScreen() {
  const theme = useAppTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const router = useRouter();
  const navigation = useNavigation();
  const { user } = useAuth();

  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [priority, setPriority] = useState<SupportTicketPriority>('medium');
  const [createAttachments, setCreateAttachments] = useState<PendingCreateAttachment[]>([]);

  const attachSlotsLeft = MAX_SUPPORT_ATTACHMENTS - createAttachments.length;

  const addCreateScreenshots = useCallback((items: SupportScreenshotPick[]) => {
    setCreateAttachments((prev) => {
      const room = MAX_SUPPORT_ATTACHMENTS - prev.length;
      const next = items.slice(0, room).map((p) => ({
        ...p,
        key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      }));
      return [...prev, ...next];
    });
  }, []);

  const listReq = useRequestGeneration();

  const load = useCallback(async () => {
    const gen = listReq.next();
    if (listReq.isCurrent(gen)) {
      setError(null);
    }
    try {
      const { tickets: list } = await listSupportTickets({ perPage: 100 });
      if (!listReq.isCurrent(gen)) return;
      setTickets(list);
    } catch (e) {
      if (listReq.isCurrent(gen)) {
        setError(e instanceof Error ? e.message : 'Could not load support requests.');
      }
    }
  }, [listReq]);

  const loadRef = useRef(load);
  loadRef.current = load;

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        setLoading(true);
        await loadRef.current();
        if (!cancelled) setLoading(false);
      })();
      return () => {
        cancelled = true;
      };
    }, [])
  );

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRightContainerStyle: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingRight: 4,
      },
      headerRight: () => (
        <Pressable
          onPress={() => {
            setSubject('');
            setBody('');
            setPriority('medium');
            setCreateAttachments([]);
            setCreateOpen(true);
          }}
          style={styles.headerAddCircle}
          accessibilityLabel="New support request">
          <MaterialIcons name="add" size={22} color={theme.brand} />
        </Pressable>
      ),
    });
  }, [navigation, styles]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  async function submitCreate() {
    const sub = subject.trim();
    const txt = body.trim();
    if (!sub) {
      Alert.alert('Subject required', 'Enter a short subject for your request.');
      return;
    }
    if (!txt && createAttachments.length === 0) {
      Alert.alert('Message or screenshot', 'Describe what you need help with or attach a screenshot.');
      return;
    }
    const uid = user?.id?.trim();
    if (!uid) {
      Alert.alert('Session', 'Sign in again to create a support request.');
      return;
    }
    try {
      setCreateBusy(true);
      const uploaded = [];
      for (const p of createAttachments) {
        uploaded.push(
          await uploadSupportTicketAttachment({
            userId: uid,
            fileUri: p.uri,
            filename: p.filename,
            mimeType: p.mimeType,
          })
        );
      }
      const created = await createSupportTicket({
        subject: sub,
        body: txt,
        priority,
        attachments: uploaded.length ? uploaded : undefined,
      });
      setCreateOpen(false);
      setSubject('');
      setBody('');
      setPriority('medium');
      setCreateAttachments([]);
      await load();
      router.push(`/support/${created.id}`);
    } catch (e) {
      Alert.alert('Could not send', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setCreateBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      {loading ? <ActivityIndicator color={theme.brand} style={styles.loader} /> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <ScrollView
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={theme.textSecondary} />
        }
        keyboardShouldPersistTaps="handled">
        <Text style={styles.lead}>
          Ask a question, report a problem, or send feedback. We&apos;ll reply in this thread.
        </Text>
        {!loading && tickets.length === 0 ? (
          <Text style={styles.empty}>No requests yet. Tap + to create one.</Text>
        ) : null}
        {tickets.map((t) => (
          <Pressable key={t.id} onPress={() => router.push(`/support/${t.id}`)} style={styles.row}>
            <View style={styles.rowTop}>
              <View style={styles.rowTextCol}>
                <Text style={styles.rowSubject} numberOfLines={2}>
                  {t.subject}
                </Text>
                <Text style={styles.rowMeta}>
                  {t.priority} priority · updated {formatWhen(t.updatedAt)}
                </Text>
              </View>
              <View style={styles.rowRight}>
                <Text style={[styles.pill, pillStyle(t.status, theme)]}>{statusLabel(t.status)}</Text>
                <MaterialIcons name="chevron-right" size={22} color={theme.textSecondary} />
              </View>
            </View>
          </Pressable>
        ))}
      </ScrollView>

      <Modal visible={createOpen} animationType="fade" transparent onRequestClose={() => !createBusy && setCreateOpen(false)}>
        <KeyboardAvoidingView
          style={styles.modalKav}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}>
          <View style={styles.modalBackdrop}>
            <Pressable
              style={styles.modalBackdropDismiss}
              onPress={() => !createBusy && setCreateOpen(false)}
              accessibilityLabel="Dismiss"
            />
            <ScrollView
              style={styles.modalScroll}
              contentContainerStyle={styles.modalScrollContent}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}
              bounces={false}>
              <View style={styles.modalCard}>
                <Text style={styles.modalTitle}>New support request</Text>
                <Text style={styles.fieldLabel}>Subject</Text>
                <TextInput
                  value={subject}
                  onChangeText={setSubject}
                  placeholder="What do you need help with?"
                  placeholderTextColor={theme.textSecondary}
                  style={styles.input}
                  maxLength={255}
                  editable={!createBusy}
                />
                <Text style={styles.fieldLabel}>Message</Text>
                <TextInput
                  value={body}
                  onChangeText={setBody}
                  placeholder="Details, steps to reproduce, device type…"
                  placeholderTextColor={theme.textSecondary}
                  style={styles.textArea}
                  multiline
                  textAlignVertical="top"
                  maxLength={10000}
                  editable={!createBusy}
                />
                <Text style={styles.fieldLabel}>Screenshots (optional)</Text>
                <View style={styles.createAttachRow}>
                  <Pressable
                    onPress={() =>
                      promptAddSupportScreenshot(attachSlotsLeft, (items) => addCreateScreenshots(items))
                    }
                    disabled={createBusy || attachSlotsLeft <= 0}
                    style={[styles.createAttachBtn, (createBusy || attachSlotsLeft <= 0) && styles.createAttachBtnOff]}>
                    <MaterialIcons name="add-photo-alternate" size={20} color={theme.brand} />
                    <Text style={styles.createAttachBtnText}>
                      Add {createAttachments.length > 0 ? `(${createAttachments.length}/${MAX_SUPPORT_ATTACHMENTS})` : 'image'}
                    </Text>
                  </Pressable>
                </View>
                {createAttachments.length > 0 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.createThumbScroll}
                    contentContainerStyle={styles.createThumbContent}>
                    {createAttachments.map((p) => (
                      <View key={p.key} style={styles.createThumbWrap}>
                        <Image source={{ uri: p.uri }} style={styles.createThumb} contentFit="cover" />
                        <Pressable
                          hitSlop={6}
                          style={styles.createThumbRemove}
                          disabled={createBusy}
                          onPress={() => setCreateAttachments((prev) => prev.filter((x) => x.key !== p.key))}
                          accessibilityLabel="Remove screenshot">
                          <MaterialIcons name="close" size={14} color="#fff" />
                        </Pressable>
                      </View>
                    ))}
                  </ScrollView>
                ) : null}
                <Text style={styles.fieldLabel}>Priority</Text>
                <View style={styles.prioRow}>
                  {PRIORITIES.map((p) => (
                    <Pressable
                      key={p}
                      onPress={() => setPriority(p)}
                      disabled={createBusy}
                      style={[styles.prioChip, priority === p && styles.prioChipActive]}>
                      <Text style={[styles.prioChipText, priority === p && styles.prioChipTextActive]}>{p}</Text>
                    </Pressable>
                  ))}
                </View>
                <View style={styles.modalActions}>
                  <Pressable onPress={() => !createBusy && setCreateOpen(false)} style={styles.modalCancel}>
                    <Text style={styles.modalCancelText}>Cancel</Text>
                  </Pressable>
                  <Pressable onPress={() => void submitCreate()} disabled={createBusy} style={styles.modalSave}>
                    <Text style={styles.modalSaveText}>{createBusy ? 'Sending…' : 'Submit'}</Text>
                  </Pressable>
                </View>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

function pillStyle(status: SupportTicketStatus, theme: ReturnType<typeof useAppTheme>) {
  switch (status) {
    case 'open':
      return { color: '#065F46', backgroundColor: 'rgba(16, 185, 129, 0.25)' };
    case 'awaiting_reply':
      return { color: '#92400E', backgroundColor: 'rgba(245, 158, 11, 0.28)' };
    case 'resolved':
      return { color: theme.textSecondary, backgroundColor: theme.surfaceAlt };
    case 'closed':
      return { color: '#9CA3AF', backgroundColor: 'rgba(148, 163, 184, 0.2)' };
    default:
      return { color: theme.textSecondary, backgroundColor: theme.surfaceAlt };
  }
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    headerAddCircle: {
      width: 36,
      height: 36,
      borderRadius: radius.full,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.surfaceAlt,
      borderWidth: 1,
      borderColor: theme.border,
    },
    loader: { marginVertical: spacing.lg },
    error: { color: theme.danger, padding: spacing.md, fontSize: 14 },
    listContent: { padding: spacing.md, paddingBottom: spacing.xl * 2, gap: spacing.sm },
    lead: { color: theme.textSecondary, fontSize: 14, lineHeight: 20, marginBottom: 6 },
    empty: { color: theme.textSecondary, fontSize: 15, marginTop: spacing.md },
    row: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      padding: spacing.md,
    },
    rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
    rowTextCol: { flex: 1, minWidth: 0, gap: 4 },
    rowSubject: { color: theme.textPrimary, fontSize: 16, fontWeight: '700' },
    rowMeta: { color: theme.textSecondary, fontSize: 12 },
    rowRight: { alignItems: 'flex-end', gap: 6 },
    pill: {
      fontSize: 10,
      fontWeight: '800',
      textTransform: 'uppercase',
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 6,
      overflow: 'hidden',
    },
    modalKav: { flex: 1 },
    modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
    modalBackdropDismiss: { ...StyleSheet.absoluteFillObject, zIndex: 0 },
    modalScroll: { flex: 1, zIndex: 1 },
    modalScrollContent: {
      flexGrow: 1,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.xl * 2,
      paddingBottom: spacing.xl * 3,
    },
    modalCard: {
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: theme.border,
    },
    modalTitle: { color: theme.textPrimary, fontSize: 18, fontWeight: '800', marginBottom: spacing.sm },
    fieldLabel: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '700',
      marginTop: spacing.sm,
    },
    input: {
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: theme.textPrimary,
      marginTop: 4,
    },
    textArea: {
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: theme.textPrimary,
      marginTop: 4,
      minHeight: 120,
    },
    prioRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
    prioChip: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceAlt,
    },
    prioChipActive: { borderColor: theme.brand, backgroundColor: 'rgba(245, 200, 66, 0.2)' },
    prioChipText: { color: theme.textSecondary, fontWeight: '700', fontSize: 12, textTransform: 'capitalize' },
    prioChipTextActive: { color: theme.brand },
    modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.lg },
    modalCancel: { paddingVertical: 10, paddingHorizontal: 16 },
    modalCancelText: { color: theme.textSecondary, fontWeight: '700' },
    modalSave: {
      backgroundColor: theme.brand,
      paddingVertical: 10,
      paddingHorizontal: 18,
      borderRadius: radius.md,
    },
    modalSaveText: { color: '#111827', fontWeight: '800' },
    createAttachRow: { marginTop: 8 },
    createAttachBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      alignSelf: 'flex-start',
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceAlt,
    },
    createAttachBtnOff: { opacity: 0.45 },
    createAttachBtnText: { color: theme.textSecondary, fontWeight: '700', fontSize: 13 },
    createThumbScroll: { marginTop: spacing.sm, maxHeight: 64 },
    createThumbContent: { gap: spacing.sm, paddingVertical: 4 },
    createThumbWrap: {
      width: 56,
      height: 56,
      borderRadius: radius.sm,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: theme.border,
    },
    createThumb: { width: '100%', height: '100%' },
    createThumbRemove: {
      position: 'absolute',
      top: 2,
      right: 2,
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: 'rgba(0,0,0,0.65)',
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
