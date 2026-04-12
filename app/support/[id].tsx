import { useHeaderHeight } from '@react-navigation/elements';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import { useIsFocused } from '@react-navigation/native';
import { useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  InteractionManager,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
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
import { useSupportChatRtdb } from '@/src/hooks/use-support-chat-rtdb';
import {
  getSupportTicket,
  sendSupportTicketMessage,
  uploadSupportTicketAttachment,
  type SupportTicketMessageRecord,
  type SupportTicketRecord,
  type SupportTicketStatus,
} from '@/src/services/support-tickets-api';
import { useRequestGeneration } from '@/src/utils/request-generation';
import {
  MAX_SUPPORT_ATTACHMENTS,
  promptAddSupportScreenshot,
  type SupportScreenshotPick,
} from '@/src/services/support-screenshot-pick';

/** Presence indicator — distinct from theme.brand so it reads as “available”. */
const SUPPORT_ONLINE_ICON = '#22c55e';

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
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

type PendingAttachment = SupportScreenshotPick & { key: string };

function messageAuthorLine(
  m: SupportTicketMessageRecord,
  opts: { isMe: boolean; currentUserLabel: string }
): string {
  if (m.isAdminReply) {
    return m.userName?.trim() || 'Support';
  }
  if (opts.isMe) {
    return opts.currentUserLabel;
  }
  return m.userName?.trim() || opts.currentUserLabel;
}

export default function SupportTicketDetailScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const navigation = useNavigation();
  const headerHeight = useHeaderHeight();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, firebaseToken, saveRefreshedFirebaseToken } = useAuth();

  const [ticket, setTicket] = useState<SupportTicketRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingAttach, setPendingAttach] = useState<PendingAttachment[]>([]);

  const ticketId = typeof id === 'string' ? id : '';
  const ticketIdRef = useRef(ticketId);
  ticketIdRef.current = ticketId;
  const detailReq = useRequestGeneration();

  const load = useCallback(async () => {
    if (!ticketId) {
      setLoadError('Missing request.');
      setTicket(null);
      setLoading(false);
      return;
    }
    const targetId = ticketId;
    const gen = detailReq.next();
    if (detailReq.isCurrent(gen)) {
      setLoadError(null);
    }
    try {
      setLoading(true);
      const row = await getSupportTicket(targetId);
      if (!detailReq.isCurrent(gen) || ticketIdRef.current !== targetId) return;
      setTicket(row);
    } catch (e) {
      if (!detailReq.isCurrent(gen) || ticketIdRef.current !== targetId) return;
      setTicket(null);
      setLoadError(e instanceof Error ? e.message : 'Could not load this request.');
    } finally {
      if (detailReq.isCurrent(gen) && ticketIdRef.current === targetId) {
        setLoading(false);
      }
    }
  }, [ticketId, detailReq]);

  const loadRef = useRef(load);
  loadRef.current = load;

  useFocusEffect(
    useCallback(() => {
      void loadRef.current();
    }, [])
  );

  useLayoutEffect(() => {
    const title = ticket?.subject
      ? ticket.subject.length > 40
        ? `${ticket.subject.slice(0, 38)}…`
        : ticket.subject
      : 'Support';
    navigation.setOptions({ title });
  }, [navigation, ticket?.subject]);

  const canReply = useMemo(() => {
    if (!ticket) return false;
    return ticket.status === 'open' || ticket.status === 'awaiting_reply';
  }, [ticket]);

  const sortedMessages = useMemo(() => {
    if (!ticket?.messages?.length) return [];
    return [...ticket.messages].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
  }, [ticket?.messages]);

  const latestThreadMessageId = sortedMessages[sortedMessages.length - 1]?.id;
  const messagesScrollRef = useRef<ScrollView>(null);
  /** After `latestThreadMessageId` changes, scroll once layout/content height has updated. */
  const pendingScrollToBottomRef = useRef(false);

  useEffect(() => {
    if (!latestThreadMessageId) return;
    pendingScrollToBottomRef.current = true;
    const task = InteractionManager.runAfterInteractions(() => {
      if (!pendingScrollToBottomRef.current) return;
      messagesScrollRef.current?.scrollToEnd({ animated: true });
    });
    return () => task.cancel();
  }, [latestThreadMessageId]);

  const isFocused = useIsFocused();
  const onNewMessageSignal = useCallback(() => {
    void load();
  }, [load]);

  const { supportOnline, otherTyping } = useSupportChatRtdb({
    ticketId,
    userId: user?.id,
    active: isFocused && Boolean(ticketId && user?.id),
    canReply,
    replyText: reply,
    latestMessageIdInThread: latestThreadMessageId,
    onNewMessageSignal,
    firebaseToken,
    onFirebaseTokenRefreshed: saveRefreshedFirebaseToken,
  });

  const currentUserLabel = useMemo(() => {
    if (!user) return 'You';
    const name = user.name?.trim();
    if (name) return name;
    const un = user.username?.trim();
    if (un) return `@${un}`;
    const email = user.email?.trim();
    if (email) return email;
    return 'You';
  }, [user]);

  const attachSlotsLeft = MAX_SUPPORT_ATTACHMENTS - pendingAttach.length;

  const addPendingScreenshots = useCallback((items: SupportScreenshotPick[]) => {
    setPendingAttach((prev) => {
      const room = MAX_SUPPORT_ATTACHMENTS - prev.length;
      const next = items.slice(0, room).map((p) => ({
        ...p,
        key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      }));
      return [...prev, ...next];
    });
  }, []);

  async function onSendReply() {
    const text = reply.trim();
    if (!ticketId || sending || (!text && pendingAttach.length === 0)) return;
    const uid = user?.id?.trim();
    if (!uid) {
      Alert.alert('Session', 'Sign in again to send messages.');
      return;
    }
    try {
      setSending(true);
      const uploaded = [];
      for (const p of pendingAttach) {
        uploaded.push(
          await uploadSupportTicketAttachment({
            userId: uid,
            ticketId,
            fileUri: p.uri,
            filename: p.filename,
            mimeType: p.mimeType,
          })
        );
      }
      await sendSupportTicketMessage(ticketId, {
        body: text,
        attachments: uploaded.length ? uploaded : undefined,
      });
      setReply('');
      setPendingAttach([]);
      await load();
      Alert.alert('Message sent', "You'll get a notification when support replies.");
    } catch (e) {
      Alert.alert('Could not send', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setSending(false);
    }
  }

  if (loading && !ticket) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <ActivityIndicator color={theme.brand} style={styles.loader} />
      </SafeAreaView>
    );
  }

  if (loadError || !ticket) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <Text style={styles.error}>{loadError ?? 'Not found.'}</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={headerHeight + 12}>
        <ScrollView
          ref={messagesScrollRef}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => {
            if (!pendingScrollToBottomRef.current) return;
            messagesScrollRef.current?.scrollToEnd({ animated: false });
            pendingScrollToBottomRef.current = false;
          }}>
          <View style={styles.metaCard}>
            <Text style={styles.metaLine}>
              <Text style={styles.metaBold}>Status: </Text>
              {statusLabel(ticket.status)}
            </Text>
            <Text style={styles.metaLine}>
              <Text style={styles.metaBold}>Priority: </Text>
              {ticket.priority}
            </Text>
            {ticket.closedAt ? (
              <Text style={styles.metaLine}>Closed {formatWhen(ticket.closedAt)}</Text>
            ) : null}
          </View>

          {sortedMessages.map((m) => {
            const isMe = Boolean(user?.id && m.userId === user.id);
            const label = messageAuthorLine(m, { isMe, currentUserLabel });
            return (
              <View
                key={m.id}
                style={[
                  styles.bubbleWrap,
                  m.isAdminReply ? styles.bubbleWrapAdmin : styles.bubbleWrapUser,
                ]}>
                <Text style={styles.bubbleAuthor}>{label}</Text>
                {m.isAdminReply ? <Text style={styles.bubbleRole}>Support team</Text> : null}
                <View style={[styles.bubble, m.isAdminReply ? styles.bubbleAdmin : styles.bubbleUser]}>
                  <Text style={[styles.bubbleText, m.isAdminReply ? styles.bubbleTextAdmin : undefined]}>
                    {m.body}
                  </Text>
                </View>
                {m.attachments?.length ? (
                  <View style={styles.attachments}>
                    {m.attachments.map((a) => (
                      <Pressable
                        key={a.id}
                        onPress={() => void Linking.openURL(a.url)}
                        style={styles.attachmentBtn}>
                        <MaterialIcons name="attachment" size={16} color={theme.brand} />
                        <Text style={styles.attachmentText} numberOfLines={1}>
                          {a.originalFilename}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
                <Text style={styles.bubbleTime}>{formatWhen(m.createdAt)}</Text>
              </View>
            );
          })}
        </ScrollView>

        {canReply ? (
          <View style={styles.composer}>
            {otherTyping ? (
              <Text style={styles.rtdbHint}>Support is typing…</Text>
            ) : supportOnline ? (
              <View
                style={styles.rtdbOnlineRow}
                accessibilityRole="text"
                accessibilityLabel="Support is online">
                <MaterialIcons name="headset-mic" size={18} color={SUPPORT_ONLINE_ICON} />
                <Text style={styles.rtdbOnlineLabel}>Online</Text>
              </View>
            ) : null}
            {pendingAttach.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.attachPreviewStrip}
                contentContainerStyle={styles.attachPreviewContent}>
                {pendingAttach.map((p) => (
                  <View key={p.key} style={styles.attachThumbWrap}>
                    <Image source={{ uri: p.uri }} style={styles.attachThumb} contentFit="cover" />
                    <Pressable
                      hitSlop={8}
                      style={styles.attachThumbRemove}
                      disabled={sending}
                      onPress={() => setPendingAttach((prev) => prev.filter((x) => x.key !== p.key))}
                      accessibilityLabel="Remove attachment">
                      <MaterialIcons name="close" size={16} color="#fff" />
                    </Pressable>
                  </View>
                ))}
              </ScrollView>
            ) : null}
            <View style={styles.composerRow}>
              <Pressable
                onPress={() =>
                  promptAddSupportScreenshot(attachSlotsLeft, (items) => addPendingScreenshots(items))
                }
                disabled={sending || attachSlotsLeft <= 0}
                style={[styles.attachBtn, (sending || attachSlotsLeft <= 0) && styles.attachBtnDisabled]}
                accessibilityLabel="Attach screenshot">
                <MaterialIcons name="image" size={22} color={theme.brand} />
              </Pressable>
              <TextInput
                value={reply}
                onChangeText={setReply}
                placeholder="Write a reply…"
                placeholderTextColor={theme.textSecondary}
                style={styles.composerInput}
                multiline
                maxLength={10000}
                editable={!sending}
              />
              <Pressable
                onPress={() => void onSendReply()}
                disabled={sending || (!reply.trim() && pendingAttach.length === 0)}
                style={[
                  styles.sendBtn,
                  ((!reply.trim() && pendingAttach.length === 0) || sending) && styles.sendBtnDisabled,
                ]}>
                <MaterialIcons name="send" size={22} color="#111827" />
              </Pressable>
            </View>
          </View>
        ) : (
          <View>
            {otherTyping ? (
              <View style={styles.rtdbStripStandalone}>
                <Text style={styles.rtdbHintStandalone}>Support is typing…</Text>
              </View>
            ) : supportOnline ? (
              <View style={styles.rtdbStripStandalone}>
                <View
                  style={styles.rtdbOnlineRowStandalone}
                  accessibilityRole="text"
                  accessibilityLabel="Support is online">
                  <MaterialIcons name="headset-mic" size={18} color={SUPPORT_ONLINE_ICON} />
                  <Text style={styles.rtdbOnlineLabel}>Online</Text>
                </View>
              </View>
            ) : null}
            <Text style={styles.closedHint}>
              This conversation is closed. Start a new request from the support list if you need more help.
            </Text>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    flex: { flex: 1 },
    loader: { marginTop: spacing.xl },
    error: { color: theme.danger, padding: spacing.md },
    scroll: { flex: 1 },
    scrollContent: { padding: spacing.md, paddingBottom: spacing.lg, gap: spacing.md },
    metaCard: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      borderRadius: radius.md,
      padding: spacing.sm,
      gap: 4,
    },
    metaLine: { color: theme.textSecondary, fontSize: 13 },
    metaBold: { fontWeight: '800', color: theme.textPrimary },
    bubbleWrap: { maxWidth: '92%', gap: 4 },
    bubbleWrapUser: { alignSelf: 'flex-end', alignItems: 'flex-end' },
    bubbleWrapAdmin: { alignSelf: 'flex-start', alignItems: 'flex-start' },
    bubbleAuthor: { fontSize: 13, fontWeight: '800', color: theme.textPrimary },
    bubbleRole: { fontSize: 10, fontWeight: '700', color: theme.textSecondary, textTransform: 'uppercase' },
    bubble: {
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    bubbleUser: { backgroundColor: 'rgba(245, 200, 66, 0.22)', borderWidth: 1, borderColor: 'rgba(245, 200, 66, 0.45)' },
    bubbleAdmin: { backgroundColor: theme.surfaceAlt, borderWidth: 1, borderColor: theme.border },
    bubbleText: { color: theme.textPrimary, fontSize: 15, lineHeight: 22 },
    bubbleTextAdmin: { color: theme.textPrimary },
    bubbleTime: { fontSize: 11, color: theme.textSecondary },
    attachments: { gap: 6, marginTop: 4 },
    attachmentBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      alignSelf: 'flex-start',
    },
    attachmentText: { color: theme.brand, fontSize: 13, fontWeight: '600', flex: 1, maxWidth: 260 },
    composer: {
      paddingTop: spacing.sm,
      borderTopWidth: 1,
      borderTopColor: theme.border,
      backgroundColor: theme.surface,
    },
    rtdbHint: {
      fontSize: 12,
      fontWeight: '600',
      color: theme.textSecondary,
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.xs,
    },
    rtdbOnlineRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.xs,
    },
    rtdbOnlineLabel: {
      fontSize: 12,
      fontWeight: '600',
      color: theme.textSecondary,
    },
    rtdbStripStandalone: {
      borderTopWidth: 1,
      borderTopColor: theme.border,
      backgroundColor: theme.surface,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.sm,
      paddingBottom: spacing.xs,
    },
    rtdbHintStandalone: {
      fontSize: 12,
      fontWeight: '600',
      color: theme.textSecondary,
    },
    rtdbOnlineRowStandalone: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    attachPreviewStrip: { maxHeight: 72, marginBottom: spacing.sm, paddingHorizontal: spacing.md },
    attachPreviewContent: { gap: spacing.sm, alignItems: 'center', paddingVertical: 4 },
    attachThumbWrap: {
      width: 56,
      height: 56,
      borderRadius: radius.sm,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: theme.border,
    },
    attachThumb: { width: '100%', height: '100%' },
    attachThumbRemove: {
      position: 'absolute',
      top: 2,
      right: 2,
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: 'rgba(0,0,0,0.65)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    composerRow: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.md,
    },
    attachBtn: {
      width: 44,
      height: 44,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 2,
    },
    attachBtnDisabled: { opacity: 0.4 },
    composerInput: {
      flex: 1,
      minHeight: 44,
      maxHeight: 120,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: theme.textPrimary,
      fontSize: 15,
    },
    sendBtn: {
      backgroundColor: theme.brand,
      width: 48,
      height: 48,
      borderRadius: radius.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sendBtnDisabled: { opacity: 0.45 },
    closedHint: {
      color: theme.textSecondary,
      fontSize: 13,
      padding: spacing.md,
      textAlign: 'center',
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
  });
