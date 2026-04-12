import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { HeaderBackButton } from '@react-navigation/elements';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import {
  createElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
} from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/auth-context';
import { useAppTheme } from '@/src/design-system/theme';
import { navigateBackOrReplace } from '@/src/navigation/navigate-back-or-replace';
import { radius, spacing } from '@/src/design-system/tokens';
import {
  fetchAcceptedConnectionById,
  removeConnection,
  type HouseholdConnectionRecord,
} from '@/src/services/connections-api';
import { listHouseholdMembersDetailed, type HouseholdMember } from '@/src/services/members-api';
import { useRequestGeneration } from '@/src/utils/request-generation';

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

  const connectionIdRef = useRef(connectionId);
  connectionIdRef.current = connectionId;
  const detailReq = useRequestGeneration();

  const leave = useCallback(() => {
    navigateBackOrReplace(router, { navigation, fallback: '/connections' });
  }, [router, navigation]);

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
    const targetConn = connectionId;
    const gen = detailReq.next();
    setLoading(true);
    try {
      const mem = await listHouseholdMembersDetailed(householdId);
      if (!detailReq.isCurrent(gen) || connectionIdRef.current !== targetConn) return;
      setMembers(mem);
      const found = await fetchAcceptedConnectionById(householdId, targetConn);
      if (!detailReq.isCurrent(gen) || connectionIdRef.current !== targetConn) return;
      setConn(found);
    } catch (e) {
      if (detailReq.isCurrent(gen) && connectionIdRef.current === targetConn) {
        Alert.alert('Connection', e instanceof Error ? e.message : 'Could not load.');
        setConn(null);
      }
    } finally {
      if (detailReq.isCurrent(gen) && connectionIdRef.current === targetConn) {
        setLoading(false);
      }
    }
  }, [householdId, connectionId, detailReq]);

  useEffect(() => {
    void load();
  }, [load]);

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

          {conn.status === 'accepted' && writer ? (
            <Pressable disabled={busy} onPress={onRemove} style={styles.removeRow}>
              <MaterialIcons name="link-off" size={20} color="#F87171" />
              <Text style={styles.removeText}>Remove connection</Text>
            </Pressable>
          ) : null}

          {!writer ? (
            <Text style={styles.note}>Only owners and partners can remove connections.</Text>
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
