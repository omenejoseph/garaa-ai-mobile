import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/auth-context';
import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import { listLinkups, type LinkupRecord, type LinkupStatus } from '@/src/services/linkups-api';
import { useRequestGeneration } from '@/src/utils/request-generation';

const STATUS_FILTERS: { key: LinkupStatus | 'all'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'proposed', label: 'Proposed' },
  { key: 'date_selected', label: 'Dates picked' },
  { key: 'confirmed', label: 'Confirmed' },
  { key: 'cancelled', label: 'Cancelled' },
];

function statusLabel(s: LinkupStatus): string {
  switch (s) {
    case 'proposed':
      return 'Proposed';
    case 'date_selected':
      return 'Dates picked';
    case 'confirmed':
      return 'Confirmed';
    case 'cancelled':
      return 'Cancelled';
  }
}

function statusPillStyle(
  theme: ReturnType<typeof useAppTheme>,
  s: LinkupStatus
): { bg: string; fg: string } {
  switch (s) {
    case 'proposed':
      return { bg: 'rgba(139, 92, 246, 0.2)', fg: '#C4B5FD' };
    case 'date_selected':
      return { bg: 'rgba(59, 130, 246, 0.2)', fg: '#93C5FD' };
    case 'confirmed':
      return { bg: 'rgba(34, 197, 94, 0.2)', fg: '#86EFAC' };
    case 'cancelled':
      return { bg: 'rgba(148, 163, 184, 0.2)', fg: '#94A3B8' };
  }
}

export default function LinkupsListScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const { householdId } = useAuth();
  const [filter, setFilter] = useState<LinkupStatus | 'all'>('all');
  const [linkups, setLinkups] = useState<LinkupRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const filterRef = useRef(filter);
  filterRef.current = filter;
  const listReq = useRequestGeneration();

  const load = useCallback(async () => {
    if (!householdId) return;
    const gen = listReq.next();
    setLoading(true);
    try {
      const f = filterRef.current;
      const { linkups: rows } = await listLinkups({
        ...(f === 'all' ? {} : { status: f }),
        perPage: 100,
      });
      if (!listReq.isCurrent(gen)) return;
      setLinkups(rows);
    } catch (e) {
      if (listReq.isCurrent(gen)) {
        Alert.alert('Linkups', e instanceof Error ? e.message : 'Could not load linkups.');
        setLinkups([]);
      }
    } finally {
      if (listReq.isCurrent(gen)) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [householdId, listReq]);

  const loadRef = useRef(load);
  loadRef.current = load;

  useFocusEffect(
    useCallback(() => {
      void loadRef.current();
    }, [])
  );

  const otherHouseholdName = useMemo(
    () => (lu: LinkupRecord) =>
      householdId && lu.creatorHousehold.id === householdId
        ? lu.recipientHousehold.name
        : lu.creatorHousehold.name,
    [householdId]
  );

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      {/*
        Same structure as planner list view: one vertical ScrollView; filters are *inside* it.
        A sibling flex:1 body + nested list ScrollView can shrink the horizontal filter row on some layouts.
      */}
      <ScrollView
        style={styles.pageScroll}
        contentContainerStyle={styles.pageScrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load();
            }}
            tintColor={theme.textSecondary}
            colors={[theme.brand]}
          />
        }>
        <View style={styles.toolbar}>
          <Pressable onPress={() => router.push('/linkups/create')} style={styles.createBtn}>
            <Text style={styles.createBtnText}>+ New linkup</Text>
          </Pressable>
        </View>
        <ScrollView
          horizontal
          nestedScrollEnabled
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filtersRow}
          keyboardShouldPersistTaps="handled"
          style={styles.filtersScroll}>
          {STATUS_FILTERS.map((f) => (
            <Pressable
              key={f.key}
              onPress={() => {
                filterRef.current = f.key;
                setFilter(f.key);
                void load();
              }}
              style={[styles.filterChip, filter === f.key && styles.filterChipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: filter === f.key }}>
              <Text style={[styles.filterText, filter === f.key && styles.filterTextActive]}>{f.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
        {loading ? (
          <ActivityIndicator color={theme.brand} style={styles.loader} />
        ) : linkups.length === 0 ? (
          <View style={styles.emptyWrap}>
            <Text style={styles.empty}>
              No linkups yet. Propose times with a connected household.
            </Text>
          </View>
        ) : (
          <View style={styles.list}>
            {linkups.map((lu) => {
              const pill = statusPillStyle(theme, lu.status);
              const created = new Date(lu.createdAt);
              return (
                <Pressable
                  key={lu.id}
                  onPress={() => router.push(`/linkups/${lu.id}`)}
                  style={styles.card}>
                  <View style={styles.cardTop}>
                    <Text style={styles.cardTitle} numberOfLines={2}>
                      {lu.title}
                    </Text>
                    <View style={[styles.badge, { backgroundColor: pill.bg }]}>
                      <Text style={[styles.badgeText, { color: pill.fg }]}>{statusLabel(lu.status)}</Text>
                    </View>
                  </View>
                  <Text style={styles.cardMeta}>With {otherHouseholdName(lu)}</Text>
                  <Text style={styles.cardMeta}>Created {created.toLocaleDateString()}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    pageScroll: { flex: 1 },
    pageScrollContent: {
      flexGrow: 1,
      paddingBottom: spacing.xl,
    },
    /** Keeps the filter strip from being compressed by flex layout. */
    filtersScroll: {
      flexGrow: 0,
      flexShrink: 0,
    },
    toolbar: {
      paddingHorizontal: spacing.md,
      paddingTop: spacing.sm,
      marginBottom: spacing.md,
    },
    createBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: theme.brand,
      paddingVertical: 12,
      borderRadius: radius.md,
    },
    createBtnText: { color: '#111827', fontWeight: '800', fontSize: 16 },
    /** Match planner calendar list filter tabs (`app/(tabs)/planner.tsx`). */
    filtersRow: {
      flexDirection: 'row',
      gap: spacing.xs,
      marginBottom: spacing.xs,
      paddingHorizontal: spacing.md,
    },
    filterChip: {
      borderRadius: 999,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    filterChipActive: {
      borderColor: '#FCD34D',
      backgroundColor: '#2A2208',
    },
    filterText: {
      color: '#CBD5E1',
      fontSize: 12,
      fontWeight: '700',
    },
    filterTextActive: {
      color: '#FCD34D',
    },
    loader: { marginTop: spacing.lg },
    emptyWrap: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.xl * 2,
      paddingBottom: spacing.xl,
    },
    empty: {
      color: theme.textSecondary,
      fontSize: 15,
      lineHeight: 22,
      textAlign: 'center',
    },
    list: {
      paddingHorizontal: spacing.md,
      paddingTop: spacing.xs,
      gap: spacing.sm,
    },
    card: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      padding: spacing.md,
      gap: 4,
    },
    cardTop: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    cardTitle: {
      color: theme.textPrimary,
      fontSize: 17,
      fontWeight: '700',
      flex: 1,
    },
    badge: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 8,
    },
    badgeText: { fontSize: 11, fontWeight: '800' },
    cardMeta: { color: theme.textSecondary, fontSize: 13 },
  });
