import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Href, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import { listUserSummaries, type SummaryRecord, type SummaryType } from '@/src/services/summaries-api';
import { useRequestGeneration } from '@/src/utils/request-generation';

function formatSummaryWhen(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

const PER_PAGE = 20;

export default function UserSummariesScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();

  const [filter, setFilter] = useState<'all' | SummaryType>('all');
  const [rows, setRows] = useState<SummaryRecord[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filterRef = useRef(filter);
  filterRef.current = filter;
  const listReq = useRequestGeneration();

  const fetchPage = useCallback(
    async (nextPage: number, mode: 'replace' | 'append') => {
      const gen = listReq.next();
      const typeParam = filterRef.current === 'all' ? undefined : filterRef.current;
      try {
        const { summaries, meta } = await listUserSummaries({
          page: nextPage,
          perPage: PER_PAGE,
          type: typeParam,
        });
        if (!listReq.isCurrent(gen)) return;
        setTotal(meta.total);
        setPage(meta.current_page);
        setRows((prev) => (mode === 'append' ? [...prev, ...summaries] : summaries));
      } catch (e) {
        if (listReq.isCurrent(gen)) throw e;
      }
    },
    [listReq]
  );

  const loadInitial = useCallback(
    async (opts?: { withListLoading?: boolean }) => {
      const withListLoading = opts?.withListLoading ?? false;
      setError(null);
      if (withListLoading) setLoading(true);
      try {
        await fetchPage(1, 'replace');
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not load summaries.');
        setRows([]);
      } finally {
        if (withListLoading) setLoading(false);
      }
    },
    [fetchPage]
  );

  const loadInitialRef = useRef(loadInitial);
  loadInitialRef.current = loadInitial;

  useFocusEffect(
    useCallback(() => {
      void loadInitialRef.current({ withListLoading: true });
      return () => {
        listReq.next();
      };
    }, [listReq])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadInitial();
    } finally {
      setRefreshing(false);
    }
  }, [loadInitial]);

  async function loadMore() {
    if (loadingMore || loading) return;
    if (rows.length >= total) return;
    setLoadingMore(true);
    try {
      await fetchPage(page + 1, 'append');
    } catch {
      /* ignore */
    } finally {
      setLoadingMore(false);
    }
  }

  function openSummary(item: SummaryRecord) {
    const q = item.household_id ? `?household_id=${encodeURIComponent(item.household_id)}` : '';
    router.push(`/summaries/${item.id}${q}` as Href);
  }

  const filterPill = (label: string, value: 'all' | SummaryType) => (
    <Pressable
      key={value}
      onPress={() => {
        filterRef.current = value;
        setFilter(value);
        void loadInitialRef.current({ withListLoading: true });
      }}
      style={[styles.pill, filter === value && styles.pillActive]}>
      <Text style={[styles.pillText, filter === value && styles.pillTextActive]}>{label}</Text>
    </Pressable>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <View style={styles.header}>
        <Text style={styles.title}>Daily summaries</Text>
        <Text style={styles.subtitle}>Morning and evening briefings from the last 30 days</Text>
        <View style={styles.pillRow}>
          {filterPill('All', 'all')}
          {filterPill('Morning', 'morning')}
          {filterPill('Evening', 'evening')}
        </View>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {loading && rows.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator color={theme.brand} />
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item: SummaryRecord) => item.id}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void onRefresh()}
              tintColor={theme.textSecondary}
              colors={[theme.brand]}
            />
          }
          onEndReachedThreshold={0.35}
          onEndReached={() => void loadMore()}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            !loading ? <Text style={styles.empty}>No summaries yet.</Text> : null
          }
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.footer}>
                <ActivityIndicator color={theme.brand} />
              </View>
            ) : null
          }
          renderItem={({ item }: { item: SummaryRecord }) => (
            <Pressable onPress={() => openSummary(item)} style={styles.card} android_ripple={{ color: '#ffffff18' }}>
              <View style={styles.cardTop}>
                <MaterialIcons
                  name={item.type === 'morning' ? 'wb-sunny' : 'nights-stay'}
                  size={22}
                  color={theme.brand}
                />
                <Text style={styles.cardType}>{item.type === 'morning' ? 'Morning' : 'Evening'}</Text>
                <Text style={styles.cardWhen}>{formatSummaryWhen(item.created_at)}</Text>
              </View>
              <Text numberOfLines={3} style={styles.cardNarrative}>
                {item.narrative || '—'}
              </Text>
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  );
}

function makeStyles(theme: ReturnType<typeof useAppTheme>) {
  return StyleSheet.create({
    safe: {
      flex: 1,
      backgroundColor: '#0B0F17',
    },
    header: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      paddingBottom: spacing.md,
    },
    title: {
      color: theme.textPrimary,
      fontSize: 24,
      fontWeight: '700',
    },
    subtitle: {
      color: theme.textSecondary,
      fontSize: 14,
      marginTop: 4,
    },
    pillRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      marginTop: spacing.md,
    },
    pill: {
      paddingHorizontal: spacing.md,
      paddingVertical: 8,
      borderRadius: radius.full,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: '#111A31',
    },
    pillActive: {
      borderColor: theme.brand,
      backgroundColor: theme.brand + '22',
    },
    pillText: {
      color: theme.textSecondary,
      fontSize: 13,
      fontWeight: '600',
    },
    pillTextActive: {
      color: theme.textPrimary,
    },
    error: {
      color: '#F87171',
      paddingHorizontal: spacing.lg,
      marginBottom: spacing.sm,
    },
    center: {
      paddingTop: spacing.xl,
    },
    listContent: {
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.xl,
      gap: spacing.sm,
    },
    empty: {
      color: theme.textSecondary,
      textAlign: 'center',
      marginTop: spacing.xl,
    },
    footer: {
      paddingVertical: spacing.md,
    },
    card: {
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: '#111A31',
      padding: spacing.md,
      marginBottom: spacing.sm,
    },
    cardTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginBottom: spacing.sm,
    },
    cardType: {
      flex: 1,
      color: theme.textPrimary,
      fontWeight: '700',
      fontSize: 15,
      textTransform: 'capitalize',
    },
    cardWhen: {
      color: theme.textSecondary,
      fontSize: 12,
    },
    cardNarrative: {
      color: theme.textSecondary,
      fontSize: 14,
      lineHeight: 20,
    },
  });
}
