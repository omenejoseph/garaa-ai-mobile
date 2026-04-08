import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { HeaderBackButton } from '@react-navigation/elements';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import {
  createElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  type ComponentType,
} from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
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
  type HouseholdConnectionRecord,
} from '@/src/services/connections-api';
import { listHouseholdMembersDetailed, type HouseholdMember } from '@/src/services/members-api';

const HeaderBackComponent = HeaderBackButton as unknown as ComponentType<Record<string, unknown>>;

function canManageConnections(members: HouseholdMember[], userId: string | undefined): boolean {
  if (!userId) return false;
  const m = members.find((x) => x.userId === userId);
  return m?.role === 'owner' || m?.role === 'partner';
}

export default function ConnectionDetailScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const navigation = useNavigation();
  const { user, householdId } = useAuth();
  const { id } = useLocalSearchParams<{ id: string }>();
  const connectionId = typeof id === 'string' ? id : '';

  const [members, setMembers] = useState<HouseholdMember[]>([]);
  const [conn, setConn] = useState<HouseholdConnectionRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const writer = canManageConnections(members, user?.id);

  const leave = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/connections');
  }, [router]);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: 'Connection',
      headerLeft: (props: Record<string, unknown>) =>
        createElement(HeaderBackComponent, { ...props, onPress: leave }),
    });
  }, [navigation, leave]);

  const load = useCallback(async () => {
    if (!householdId || !connectionId) {
      setLoading(false);
      setConn(null);
      return;
    }
    setLoading(true);
    try {
      const mem = await listHouseholdMembersDetailed(householdId);
      setMembers(mem);
      const [accepted, pending] = await Promise.all([
        listConnections(householdId, { perPage: 200 }),
        listPendingConnectionRequests(householdId, { perPage: 200 }),
      ]);
      const found =
        accepted.connections.find((c) => c.id === connectionId) ??
        pending.requests.find((c) => c.id === connectionId) ??
        null;
      setConn(found);
    } catch (e) {
      Alert.alert('Connection', e instanceof Error ? e.message : 'Could not load.');
      setConn(null);
    } finally {
      setLoading(false);
    }
  }, [householdId, connectionId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onAccept() {
    if (!householdId || !conn || !writer) return;
    try {
      setBusy(true);
      await acceptConnectionRequest(householdId, conn.id);
      await load();
    } catch (e) {
      Alert.alert('Accept failed', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function onReject() {
    if (!householdId || !conn || !writer) return;
    Alert.alert('Reject request?', `Decline connection from ${conn.connectedHousehold.name}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reject',
        style: 'destructive',
        onPress: () =>
          void (async () => {
            try {
              setBusy(true);
              await rejectConnectionRequest(householdId, conn.id);
              leave();
            } catch (e) {
              Alert.alert('Reject failed', e instanceof Error ? e.message : 'Try again.');
            } finally {
              setBusy(false);
            }
          })(),
      },
    ]);
  }

  function onRemove() {
    if (!householdId || !conn || !writer) return;
    Alert.alert(
      'Remove connection?',
      `Stop sharing with ${conn.connectedHousehold.name}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () =>
            void (async () => {
              try {
                setBusy(true);
                await removeConnection(householdId, conn.id);
                leave();
              } catch (e) {
                Alert.alert('Remove failed', e instanceof Error ? e.message : 'Try again.');
              } finally {
                setBusy(false);
              }
            })(),
        },
      ]
    );
  }

  const isReceiver = conn && householdId && conn.receiverHouseholdId === householdId;
  const showPendingActions = conn?.status === 'pending' && isReceiver && writer;

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      {loading ? (
        <ActivityIndicator color={theme.brand} style={styles.loader} />
      ) : !conn ? (
        <Text style={styles.error}>Connection not found or no longer available.</Text>
      ) : (
        <View style={styles.card}>
          <Text style={styles.name}>{conn.connectedHousehold.name}</Text>
          <Text style={styles.sub}>
            {conn.connectedHousehold.username ? `@${conn.connectedHousehold.username}` : 'No username'}
          </Text>
          <Text style={styles.status}>Status: {conn.status}</Text>
          {conn.message ? (
            <Text style={styles.message}>&ldquo;{conn.message}&rdquo;</Text>
          ) : null}

          {showPendingActions ? (
            <View style={styles.actions}>
              <Pressable disabled={busy} onPress={() => void onAccept()} style={styles.acceptBtn}>
                <Text style={styles.acceptText}>{busy ? '…' : 'Accept'}</Text>
              </Pressable>
              <Pressable disabled={busy} onPress={() => void onReject()} style={styles.rejectBtn}>
                <Text style={styles.rejectText}>Reject</Text>
              </Pressable>
            </View>
          ) : null}

          {conn.status === 'accepted' && writer ? (
            <Pressable disabled={busy} onPress={onRemove} style={styles.removeRow}>
              <MaterialIcons name="link-off" size={20} color="#F87171" />
              <Text style={styles.removeText}>Remove connection</Text>
            </Pressable>
          ) : null}

          {!writer ? (
            <Text style={styles.note}>Only owners and partners can accept, reject, or remove connections.</Text>
          ) : null}
        </View>
      )}
    </SafeAreaView>
  );
}

function makeStyles(theme: ReturnType<typeof useAppTheme>) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: '#0B0F17' },
    loader: { marginTop: spacing.xl },
    error: { color: '#F87171', padding: spacing.lg },
    card: {
      margin: spacing.lg,
      padding: spacing.lg,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: '#111A31',
    },
    name: { color: theme.textPrimary, fontSize: 22, fontWeight: '700' },
    sub: { color: theme.textSecondary, fontSize: 15, marginTop: 4 },
    status: { color: theme.brand, fontSize: 14, fontWeight: '600', marginTop: spacing.md },
    message: { color: theme.textSecondary, fontSize: 15, fontStyle: 'italic', marginTop: spacing.md },
    actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
    acceptBtn: {
      flex: 1,
      backgroundColor: '#166534',
      paddingVertical: 12,
      borderRadius: radius.md,
      alignItems: 'center',
    },
    acceptText: { color: '#F0FDF4', fontWeight: '700' },
    rejectBtn: {
      flex: 1,
      borderWidth: 1,
      borderColor: theme.border,
      paddingVertical: 12,
      borderRadius: radius.md,
      alignItems: 'center',
    },
    rejectText: { color: '#F87171', fontWeight: '700' },
    removeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginTop: spacing.lg,
    },
    removeText: { color: '#F87171', fontWeight: '700' },
    note: { color: theme.textSecondary, fontSize: 13, marginTop: spacing.md },
  });
}
