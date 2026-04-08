import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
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
  acceptConnectionRequest,
  listConnections,
  listPendingConnectionRequests,
  rejectConnectionRequest,
  removeConnection,
  searchHouseholdsByUsername,
  sendConnectionRequest,
  type HouseholdConnectionRecord,
  type HouseholdSearchResult,
} from '@/src/services/connections-api';
import { listHouseholdMembersDetailed, type HouseholdMember } from '@/src/services/members-api';

function canManageConnections(members: HouseholdMember[], userId: string | undefined): boolean {
  if (!userId) return false;
  const m = members.find((x) => x.userId === userId);
  return m?.role === 'owner' || m?.role === 'partner';
}

export default function ConnectionsScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const { user, householdId } = useAuth();

  const [members, setMembers] = useState<HouseholdMember[]>([]);
  const [connections, setConnections] = useState<HouseholdConnectionRecord[]>([]);
  const [pending, setPending] = useState<HouseholdConnectionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<HouseholdSearchResult[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const writer = useMemo(() => canManageConnections(members, user?.id), [members, user?.id]);

  const load = useCallback(async () => {
    if (!householdId) return;
    setLoading(true);
    try {
      const [mem, conn, req] = await Promise.all([
        listHouseholdMembersDetailed(householdId),
        listConnections(householdId, { perPage: 100 }),
        listPendingConnectionRequests(householdId, { perPage: 100 }),
      ]);
      setMembers(mem);
      setConnections(conn.connections.filter((c) => c.status === 'accepted'));
      setPending(req.requests.filter((r) => r.status === 'pending'));
    } catch (e) {
      Alert.alert('Connections', e instanceof Error ? e.message : 'Could not load.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [householdId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  async function runSearch() {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    setSearching(true);
    try {
      setSearchResults(await searchHouseholdsByUsername(q));
    } catch (e) {
      Alert.alert('Search', e instanceof Error ? e.message : 'Search failed.');
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  }

  async function onSendRequest(target: HouseholdSearchResult) {
    if (!householdId || !writer) return;
    const uname = target.username?.trim();
    if (!uname) {
      Alert.alert('No username', 'That household does not have a username set yet.');
      return;
    }
    if (target.id === householdId) {
      Alert.alert('Cannot connect', 'You cannot connect to your own household.');
      return;
    }
    Alert.alert(
      'Send connection request?',
      `Request to connect with ${target.name} (@${uname})?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Send',
          onPress: () =>
            void (async () => {
              try {
                setBusyId(target.id);
                await sendConnectionRequest(householdId, { username: uname });
                Alert.alert('Sent', 'Connection request sent.');
                setSearchResults((prev) => prev.filter((r) => r.id !== target.id));
              } catch (e) {
                Alert.alert('Could not send', e instanceof Error ? e.message : 'Try again.');
              } finally {
                setBusyId(null);
              }
            })(),
        },
      ]
    );
  }

  async function onAccept(conn: HouseholdConnectionRecord) {
    if (!householdId || !writer) return;
    try {
      setBusyId(conn.id);
      await acceptConnectionRequest(householdId, conn.id);
      await load();
    } catch (e) {
      Alert.alert('Accept failed', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setBusyId(null);
    }
  }

  async function onReject(conn: HouseholdConnectionRecord) {
    if (!householdId || !writer) return;
    Alert.alert('Reject request?', `Decline connection from ${conn.connectedHousehold.name}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reject',
        style: 'destructive',
        onPress: () =>
          void (async () => {
            try {
              setBusyId(conn.id);
              await rejectConnectionRequest(householdId, conn.id);
              await load();
            } catch (e) {
              Alert.alert('Reject failed', e instanceof Error ? e.message : 'Try again.');
            } finally {
              setBusyId(null);
            }
          })(),
      },
    ]);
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
                await load();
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

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} tintColor={theme.textSecondary} />
        }>
        {!writer ? (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>Only owners and partners can manage household connections.</Text>
          </View>
        ) : null}

        <Text style={styles.section}>Find a household</Text>
        <Text style={styles.hint}>Search by @username (partial match). Send a request to connect.</Text>
        <View style={styles.searchRow}>
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Username"
            placeholderTextColor={theme.textSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.input}
          />
          <Pressable onPress={() => void runSearch()} style={styles.searchBtn} disabled={searching}>
            {searching ? <ActivityIndicator color="#111827" /> : <Text style={styles.searchBtnText}>Search</Text>}
          </Pressable>
        </View>
        {searchResults.length > 0 ? (
          <View style={styles.card}>
            {searchResults.map((r) => (
              <View key={r.id} style={styles.resultRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.resultName}>{r.name}</Text>
                  <Text style={styles.resultSub}>{r.username ? `@${r.username}` : 'No username'}</Text>
                </View>
                <Pressable
                  disabled={!writer || !r.username || busyId === r.id || r.id === householdId}
                  onPress={() => void onSendRequest(r)}
                  style={[styles.smallBtn, (!writer || !r.username || r.id === householdId) && styles.smallBtnDisabled]}>
                  <Text style={styles.smallBtnText}>{busyId === r.id ? '…' : 'Connect'}</Text>
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}

        <Text style={styles.section}>Incoming requests</Text>
        {loading ? (
          <ActivityIndicator color={theme.brand} style={{ marginVertical: spacing.md }} />
        ) : pending.length === 0 ? (
          <Text style={styles.muted}>No pending requests.</Text>
        ) : (
          <View style={styles.card}>
            {pending.map((p) => (
              <View key={p.id} style={styles.requestBlock}>
                <Pressable onPress={() => router.push(`/connections/${p.id}`)}>
                  <Text style={styles.resultName}>{p.connectedHousehold.name}</Text>
                  <Text style={styles.resultSub}>
                    {p.connectedHousehold.username ? `@${p.connectedHousehold.username}` : '—'}
                  </Text>
                  {p.message ? <Text style={styles.message}>&ldquo;{p.message}&rdquo;</Text> : null}
                </Pressable>
                {writer ? (
                  <View style={styles.requestActions}>
                    <Pressable
                      disabled={busyId === p.id}
                      onPress={() => void onAccept(p)}
                      style={styles.acceptBtn}>
                      <Text style={styles.acceptBtnText}>Accept</Text>
                    </Pressable>
                    <Pressable
                      disabled={busyId === p.id}
                      onPress={() => void onReject(p)}
                      style={styles.rejectBtn}>
                      <Text style={styles.rejectBtnText}>Reject</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        )}

        <Text style={styles.section}>Connected households</Text>
        {!loading && connections.length === 0 ? (
          <Text style={styles.muted}>No connections yet. Search above to invite another household.</Text>
        ) : null}
        <FlatList
          data={connections}
          keyExtractor={(c: HouseholdConnectionRecord) => c.id}
          scrollEnabled={false}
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
        />
      </ScrollView>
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
    searchRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md },
    input: {
      flex: 1,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: 10,
      color: theme.textPrimary,
      backgroundColor: '#111A31',
    },
    searchBtn: {
      backgroundColor: theme.brand,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      justifyContent: 'center',
      minWidth: 88,
      alignItems: 'center',
    },
    searchBtnText: { color: '#111827', fontWeight: '700' },
    card: {
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      backgroundColor: '#111A31',
      marginBottom: spacing.md,
    },
    resultRow: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      gap: spacing.sm,
    },
    resultName: { color: theme.textPrimary, fontWeight: '700', fontSize: 15 },
    resultSub: { color: theme.textSecondary, fontSize: 13, marginTop: 2 },
    smallBtn: {
      backgroundColor: theme.brand,
      paddingHorizontal: spacing.md,
      paddingVertical: 8,
      borderRadius: radius.full,
    },
    smallBtnDisabled: { opacity: 0.4 },
    smallBtnText: { color: '#111827', fontWeight: '700', fontSize: 13 },
    requestBlock: { padding: spacing.md, borderBottomWidth: 1, borderBottomColor: theme.border },
    message: { color: theme.textSecondary, fontSize: 14, fontStyle: 'italic', marginTop: spacing.sm },
    requestActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
    acceptBtn: {
      flex: 1,
      backgroundColor: '#166534',
      paddingVertical: 10,
      borderRadius: radius.md,
      alignItems: 'center',
    },
    acceptBtnText: { color: '#F0FDF4', fontWeight: '700' },
    rejectBtn: {
      flex: 1,
      borderWidth: 1,
      borderColor: theme.border,
      paddingVertical: 10,
      borderRadius: radius.md,
      alignItems: 'center',
    },
    rejectBtnText: { color: '#F87171', fontWeight: '700' },
    connRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      backgroundColor: '#111A31',
    },
  });
}
