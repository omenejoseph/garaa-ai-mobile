import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/auth-context';
import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import {
  acceptUserInvitation,
  listUserInvitations,
  rejectUserInvitation,
  type HouseholdInvitationRecord,
} from '@/src/services/invitations-api';
import { memberRoleDisplayLabel } from '@/src/types/membership';
import { useRequestGeneration } from '@/src/utils/request-generation';

export default function UserInvitationsScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const { isAuthenticated, isHydrating, setActiveHouseholdId } = useAuth();

  const [items, setItems] = useState<HouseholdInvitationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const listReq = useRequestGeneration();

  const load = useCallback(async () => {
    const gen = listReq.next();
    try {
      setLoading(true);
      const { invitations } = await listUserInvitations({ perPage: 100 });
      if (!listReq.isCurrent(gen)) return;
      setItems(invitations.filter((i) => i.status === 'pending'));
    } catch (e) {
      if (listReq.isCurrent(gen)) {
        Alert.alert('Invitations', e instanceof Error ? e.message : 'Could not load.');
      }
    } finally {
      if (listReq.isCurrent(gen)) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [listReq]);

  useEffect(() => {
    if (!isHydrating && !isAuthenticated) {
      router.replace('/login');
    }
  }, [isAuthenticated, isHydrating, router]);

  const loadRef = useRef(load);
  loadRef.current = load;

  useFocusEffect(
    useCallback(() => {
      if (isAuthenticated && !isHydrating) void loadRef.current();
    }, [isAuthenticated, isHydrating])
  );

  async function onAccept(inv: HouseholdInvitationRecord) {
    try {
      setBusyId(inv.id);
      const member = await acceptUserInvitation(inv.id);
      await setActiveHouseholdId(member.householdId);
      Alert.alert('Joined', `You’re now a member of ${inv.householdName ?? 'the household'}.`);
      router.replace('/(tabs)');
    } catch (e) {
      Alert.alert('Accept failed', e instanceof Error ? e.message : 'Request failed.');
    } finally {
      setBusyId(null);
    }
  }

  function onReject(inv: HouseholdInvitationRecord) {
    Alert.alert('Decline invitation?', `Decline invite to ${inv.householdName ?? 'household'}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Decline',
        style: 'destructive',
        onPress: async () => {
          try {
            setBusyId(inv.id);
            await rejectUserInvitation(inv.id);
            await load();
          } catch (e) {
            Alert.alert('Decline failed', e instanceof Error ? e.message : 'Request failed.');
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);
  }

  if (isHydrating || !isAuthenticated) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <ActivityIndicator color={theme.brand} style={{ marginTop: spacing.xl }} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} tintColor={theme.brand} />
        }>
        <Text style={styles.lead}>
          Pending invitations to your email or phone (or a shared link). Accept to join the household in this app.
        </Text>
        {loading ? (
          <ActivityIndicator color={theme.brand} style={{ marginTop: spacing.lg }} />
        ) : items.length === 0 ? (
          <Text style={styles.empty}>No pending invitations.</Text>
        ) : (
          items.map((inv) => {
            const busy = busyId === inv.id;
            return (
              <View key={inv.id} style={styles.card}>
                <Text style={styles.hhName}>{inv.householdName ?? 'Household'}</Text>
                <Text style={styles.meta}>
                  Role: {memberRoleDisplayLabel(inv.role)} ·{' '}
                  {inv.channel === 'sms' ? 'SMS' : inv.channel === 'link' ? 'Link' : 'Email'}{' '}
                  {inv.contact ?? ''}
                </Text>
                <Text style={styles.meta}>Expires {new Date(inv.expiresAt).toLocaleString()}</Text>
                <View style={styles.row}>
                  <Pressable
                    onPress={() => void onAccept(inv)}
                    disabled={busy}
                    style={[styles.acceptBtn, busy && styles.btnDisabled]}>
                    <Text style={styles.acceptBtnText}>{busy ? '…' : 'Accept'}</Text>
                  </Pressable>
                  <Pressable onPress={() => onReject(inv)} disabled={busy} style={styles.rejectBtn}>
                    <Text style={styles.rejectBtnText}>Decline</Text>
                  </Pressable>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
    lead: { color: theme.textSecondary, fontSize: 14, lineHeight: 20 },
    empty: { color: theme.textSecondary, marginTop: spacing.md },
    card: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      borderRadius: radius.md,
      padding: spacing.md,
      gap: 6,
    },
    hhName: { color: theme.textPrimary, fontSize: 17, fontWeight: '700' },
    meta: { color: theme.textSecondary, fontSize: 13 },
    row: { flexDirection: 'row', gap: 10, marginTop: spacing.sm },
    acceptBtn: {
      flex: 1,
      backgroundColor: theme.brand,
      borderRadius: radius.md,
      paddingVertical: 10,
      alignItems: 'center',
    },
    acceptBtnText: { color: '#111827', fontWeight: '800' },
    rejectBtn: {
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
    },
    rejectBtnText: { color: theme.danger, fontWeight: '700' },
    btnDisabled: { opacity: 0.6 },
  });
