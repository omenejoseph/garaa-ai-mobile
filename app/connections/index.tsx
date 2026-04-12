import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/auth-context';
import { APP_DISPLAY_NAME } from '@/src/design-system/branding';
import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import { useAcceptedConnectionsPaginated } from '@/src/hooks/use-accepted-connections-paginated';
import {
  generateConnectionInviteLink,
  listConnectionInviteLinks,
  regenerateConnectionInviteLink,
  removeConnection,
  revokeConnectionInviteLink,
  type ConnectionInviteLinkRecord,
  type HouseholdConnectionRecord,
} from '@/src/services/connections-api';
import { listHouseholdMembersDetailed, type HouseholdMember } from '@/src/services/members-api';
import { useRequestGeneration } from '@/src/utils/request-generation';

function canManageConnections(members: HouseholdMember[], userId: string | undefined): boolean {
  if (!userId) return false;
  const m = members.find((x) => x.userId === userId);
  return m?.role === 'owner' || m?.role === 'partner';
}

function formatInviteExpiry(iso: string): string {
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

export default function ConnectionsScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const { user, householdId } = useAuth();

  const [members, setMembers] = useState<HouseholdMember[]>([]);
  const [inviteLinks, setInviteLinks] = useState<ConnectionInviteLinkRecord[]>([]);
  const [loadingInvite, setLoadingInvite] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creatingLink, setCreatingLink] = useState(false);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [qrData, setQrData] = useState<{ url: string } | null>(null);

  const writer = canManageConnections(members, user?.id);

  const listReq = useRequestGeneration();

  const {
    items: connections,
    searchInput: connSearch,
    setSearchInput: setConnSearch,
    loading: connLoading,
    loadingMore: connLoadingMore,
    refreshing: connRefreshing,
    error: connError,
    hasMore: connHasMore,
    total: connTotal,
    loadMore: loadMoreConnections,
    refresh: refreshConnections,
  } = useAcceptedConnectionsPaginated(householdId ?? null, { enabled: Boolean(householdId) });

  const loadInvite = useCallback(async () => {
    if (!householdId) return;
    const gen = listReq.next();
    setLoadingInvite(true);
    try {
      const [mem, links] = await Promise.all([
        listHouseholdMembersDetailed(householdId),
        listConnectionInviteLinks(householdId),
      ]);
      if (!listReq.isCurrent(gen)) return;
      setMembers(mem);
      setInviteLinks(links);
    } catch (e) {
      if (listReq.isCurrent(gen)) {
        Alert.alert('Connections', e instanceof Error ? e.message : 'Could not load.');
      }
    } finally {
      if (listReq.isCurrent(gen)) {
        setLoadingInvite(false);
        setRefreshing(false);
      }
    }
  }, [householdId, listReq]);

  const loadRef = useRef(loadInvite);
  loadRef.current = loadInvite;

  useFocusEffect(
    useCallback(() => {
      void loadRef.current();
    }, [])
  );

  async function onRefreshAll() {
    setRefreshing(true);
    try {
      await loadInvite();
    } finally {
      refreshConnections();
    }
  }

  async function onCreateInviteLink() {
    if (!householdId || !writer || creatingLink) return;
    try {
      setCreatingLink(true);
      const link = await generateConnectionInviteLink(householdId);
      setInviteLinks((prev) => [link, ...prev.filter((x) => x.id !== link.id)]);
      setQrData({ url: link.shortUrl });
    } catch (e) {
      Alert.alert('Invite link', e instanceof Error ? e.message : 'Could not create link.');
    } finally {
      setCreatingLink(false);
    }
  }

  function confirmRegenerate(link: ConnectionInviteLinkRecord) {
    if (!householdId || !writer || link.usedAt) return;
    Alert.alert(
      'Regenerate invite link?',
      'The old link will stop working. A new link is created with a fresh 7-day expiry.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Regenerate',
          onPress: () =>
            void (async () => {
              try {
                setRegeneratingId(link.id);
                const next = await regenerateConnectionInviteLink(householdId, link.id);
                setInviteLinks((prev) => prev.map((x) => (x.id === link.id ? next : x)));
                if (!next.usedAt) setQrData({ url: next.shortUrl });
              } catch (e) {
                Alert.alert('Regenerate failed', e instanceof Error ? e.message : 'Try again.');
              } finally {
                setRegeneratingId(null);
              }
            })(),
        },
      ]
    );
  }

  function confirmRevoke(link: ConnectionInviteLinkRecord) {
    if (!householdId || !writer) return;
    Alert.alert('Revoke invite link?', 'Others will not be able to use this link anymore.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Revoke',
        style: 'destructive',
        onPress: () =>
          void (async () => {
            try {
              setBusyId(link.id);
              await revokeConnectionInviteLink(householdId, link.id);
              setInviteLinks((prev) => prev.filter((x) => x.id !== link.id));
            } catch (e) {
              Alert.alert('Revoke failed', e instanceof Error ? e.message : 'Try again.');
            } finally {
              setBusyId(null);
            }
          })(),
      },
    ]);
  }

  async function shareInviteUrl() {
    if (!qrData?.url) return;
    try {
      await Share.share({
        title: `Connect on ${APP_DISPLAY_NAME}`,
        message: `Connect our households on ${APP_DISPLAY_NAME}:\n\n${qrData.url}`,
      });
    } catch {
      // dismissed
    }
  }

  function onRemove(conn: HouseholdConnectionRecord) {
    if (!householdId || !writer) return;
    Alert.alert(
      'Remove connection?',
      `Stop sharing with ${conn.connectedHousehold.name}? Shared appointments for this link will be removed.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () =>
            void (async () => {
              try {
                setBusyId(conn.id);
                await removeConnection(householdId, conn.id);
                refreshConnections();
                void loadInvite();
              } catch (e) {
                Alert.alert('Remove failed', e instanceof Error ? e.message : 'Try again.');
              } finally {
                setBusyId(null);
              }
            })(),
        },
      ]
    );
  }

  if (!householdId) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <Text style={styles.muted}>No household selected.</Text>
      </SafeAreaView>
    );
  }

  const listHeader = (
    <>
      {!writer ? (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>Only owners and partners can manage household connections.</Text>
        </View>
      ) : null}

      <Text style={styles.section}>Invite another household</Text>
      <Text style={styles.hint}>
        Create a single-use link (expires in 7 days), same idea as a household member invite. Share it in Messages,
        WhatsApp, or email — the other household opens it while signed in to accept.
      </Text>
      {writer ? (
        <Pressable
          onPress={() => void onCreateInviteLink()}
          disabled={creatingLink}
          style={[styles.primaryBtn, creatingLink && styles.primaryBtnDisabled]}>
          <MaterialIcons name="add-link" size={20} color="#111827" />
          <Text style={styles.primaryBtnText}>{creatingLink ? 'Creating…' : 'Create invite link'}</Text>
        </Pressable>
      ) : null}

      <Text style={styles.section}>Your invite links</Text>
      {loadingInvite ? (
        <ActivityIndicator color={theme.brand} style={{ marginVertical: spacing.md }} />
      ) : inviteLinks.length === 0 ? (
        <Text style={styles.muted}>No links yet. Create one to invite another household.</Text>
      ) : (
        <View style={styles.card}>
          {inviteLinks.map((link) => {
            const used = Boolean(link.usedAt);
            const busy = busyId === link.id || regeneratingId === link.id;
            return (
              <View key={link.id} style={styles.linkBlock}>
                <Text style={styles.linkMeta}>
                  {used ? 'Used' : 'Active'} · expires {formatInviteExpiry(link.expiresAt)}
                </Text>
                <Text style={styles.linkUrl} numberOfLines={1}>
                  {link.shortUrl}
                </Text>
                {writer ? (
                  <View style={styles.linkActions}>
                    {!used ? (
                      <Pressable
                        disabled={busy}
                        onPress={() => setQrData({ url: link.shortUrl })}
                        style={styles.smallAction}>
                        <Text style={styles.smallActionText}>Show QR</Text>
                      </Pressable>
                    ) : null}
                    {!used ? (
                      <Pressable
                        disabled={busy}
                        onPress={() => confirmRegenerate(link)}
                        style={styles.smallAction}>
                        <Text style={styles.smallActionText}>
                          {regeneratingId === link.id ? '…' : 'Regenerate'}
                        </Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      disabled={busy}
                      onPress={() => confirmRevoke(link)}
                      style={[styles.smallAction, styles.smallActionDanger]}>
                      <Text style={styles.smallActionDangerText}>Revoke</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      )}

      <Text style={styles.section}>Connected households</Text>
      <View style={styles.searchRow}>
        <MaterialIcons name="search" size={20} color={theme.textSecondary} />
        <TextInput
          value={connSearch}
          onChangeText={setConnSearch}
          placeholder="Search by name or username"
          placeholderTextColor={theme.textSecondary}
          style={styles.searchInput}
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>
      {connError ? <Text style={styles.connError}>{connError}</Text> : null}
    </>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <FlatList
        data={connections}
        keyExtractor={(c: HouseholdConnectionRecord) => c.id}
        ListHeaderComponent={listHeader}
        renderItem={({ item: c }: { item: HouseholdConnectionRecord }) => (
          <Pressable style={styles.connRow} onPress={() => router.push(`/connections/${c.id}`)}>
            <MaterialIcons name="groups" size={22} color={theme.brand} />
            <View style={{ flex: 1 }}>
              <Text style={styles.resultName}>{c.connectedHousehold.name}</Text>
              <Text style={styles.resultSub}>
                {c.connectedHousehold.username ? `@${c.connectedHousehold.username}` : '—'}
              </Text>
            </View>
            {writer ? (
              <Pressable hitSlop={12} onPress={() => onRemove(c)} disabled={busyId === c.id}>
                <MaterialIcons name="link-off" size={22} color="#F87171" />
              </Pressable>
            ) : null}
          </Pressable>
        )}
        onEndReached={() => {
          if (connHasMore && !connLoadingMore) void loadMoreConnections();
        }}
        onEndReachedThreshold={0.35}
        ListEmptyComponent={
          connLoading && connections.length === 0 ? (
            <ActivityIndicator color={theme.brand} style={{ marginVertical: spacing.lg }} />
          ) : !connLoading ? (
            <Text style={styles.muted}>
              {connSearch.trim() ? 'No connections match your search.' : 'No connections yet. Share an invite link.'}
            </Text>
          ) : null
        }
        ListFooterComponent={
          connLoadingMore ? (
            <ActivityIndicator color={theme.brand} style={{ marginVertical: spacing.md }} />
          ) : connections.length > 0 && !connHasMore && connTotal > 0 ? (
            <Text style={styles.endHint}>
              {connTotal === 1 ? '1 connection' : `${connTotal} connections`}
            </Text>
          ) : null
        }
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing || connRefreshing}
            onRefresh={() => void onRefreshAll()}
            tintColor={theme.textSecondary}
          />
        }
      />

      <Modal visible={qrData !== null} transparent animationType="fade" onRequestClose={() => setQrData(null)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setQrData(null)}>
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <Text style={styles.modalTitle}>Share this link</Text>
            <Text style={styles.modalHint}>Scan or tap Share to send the invite.</Text>
            {qrData?.url ? (
              <View style={styles.qrWrap}>
                <QRCode value={qrData.url} size={200} backgroundColor="#FFFFFF" color="#111827" />
              </View>
            ) : null}
            <Text style={styles.urlPreview} numberOfLines={2}>
              {qrData?.url ?? ''}
            </Text>
            <View style={styles.modalActions}>
              <Pressable style={styles.secondaryBtn} onPress={() => setQrData(null)}>
                <Text style={styles.secondaryBtnText}>Close</Text>
              </Pressable>
              <Pressable style={styles.primaryBtnModal} onPress={() => void shareInviteUrl()}>
                <Text style={styles.primaryBtnModalText}>Share</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

function makeStyles(theme: ReturnType<typeof useAppTheme>) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: '#0B0F17' },
    scroll: { padding: spacing.lg, paddingBottom: spacing.xl },
    banner: {
      backgroundColor: '#422006',
      borderRadius: radius.md,
      padding: spacing.md,
      marginBottom: spacing.md,
    },
    bannerText: { color: '#FCD34D', fontSize: 14 },
    section: {
      color: theme.textPrimary,
      fontSize: 18,
      fontWeight: '700',
      marginTop: spacing.md,
      marginBottom: spacing.xs,
    },
    hint: { color: theme.textSecondary, fontSize: 13, marginBottom: spacing.sm },
    muted: { color: theme.textSecondary, fontSize: 14 },
    connError: { color: '#F87171', fontSize: 13, marginBottom: spacing.sm },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: 10,
      marginBottom: spacing.sm,
      backgroundColor: '#111A31',
    },
    searchInput: {
      flex: 1,
      color: theme.textPrimary,
      fontSize: 15,
      paddingVertical: 0,
    },
    endHint: {
      color: theme.textSecondary,
      fontSize: 12,
      textAlign: 'center',
      marginBottom: spacing.md,
    },
    primaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: theme.brand,
      borderRadius: radius.md,
      paddingVertical: 12,
      marginBottom: spacing.md,
    },
    primaryBtnDisabled: { opacity: 0.6 },
    primaryBtnText: { color: '#111827', fontWeight: '800', fontSize: 15 },
    card: {
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      backgroundColor: '#111A31',
      marginBottom: spacing.md,
    },
    linkBlock: {
      padding: spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    linkMeta: { color: theme.textSecondary, fontSize: 12, marginBottom: 4 },
    linkUrl: { color: theme.textPrimary, fontSize: 13 },
    linkActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: spacing.sm },
    smallAction: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
    },
    smallActionText: { color: theme.textPrimary, fontWeight: '700', fontSize: 12 },
    smallActionDanger: { borderColor: 'rgba(248,113,113,0.4)' },
    smallActionDangerText: { color: '#F87171', fontWeight: '700', fontSize: 12 },
    resultName: { color: theme.textPrimary, fontWeight: '700', fontSize: 15 },
    resultSub: { color: theme.textSecondary, fontSize: 13, marginTop: 2 },
    connRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      backgroundColor: '#111A31',
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.65)',
      justifyContent: 'center',
      padding: spacing.lg,
    },
    modalCard: {
      backgroundColor: '#111A31',
      borderRadius: radius.lg,
      padding: spacing.lg,
      borderWidth: 1,
      borderColor: theme.border,
    },
    modalTitle: { color: theme.textPrimary, fontSize: 18, fontWeight: '800' },
    modalHint: { color: theme.textSecondary, fontSize: 13, marginTop: spacing.xs, marginBottom: spacing.md },
    qrWrap: {
      alignSelf: 'center',
      padding: spacing.sm,
      backgroundColor: '#fff',
      borderRadius: radius.md,
      marginBottom: spacing.md,
    },
    urlPreview: { color: theme.textSecondary, fontSize: 11, marginBottom: spacing.md },
    modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
    secondaryBtn: {
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
    },
    secondaryBtnText: { color: theme.textPrimary, fontWeight: '700' },
    primaryBtnModal: {
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: radius.md,
      backgroundColor: theme.brand,
    },
    primaryBtnModalText: { color: '#111827', fontWeight: '800' },
  });
}
