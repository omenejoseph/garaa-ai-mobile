import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useCallback, type ReactElement } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import { useAcceptedConnectionsPaginated } from '@/src/hooks/use-accepted-connections-paginated';
import type { HouseholdConnectionRecord } from '@/src/services/connections-api';

type Props = {
  householdId: string | null | undefined;
  enabled?: boolean;
  /** Optional max height so the list works inside a modal (not inside a parent ScrollView). */
  maxHeight?: number;
  /**
   * Use a plain mapped list instead of FlatList so this can live inside a parent ScrollView
   * without triggering VirtualizedList nesting warnings. Pagination uses an explicit “Load more” control.
   */
  embeddedInParentScrollView?: boolean;
  renderItem: (info: { item: HouseholdConnectionRecord }) => ReactElement | null;
  listHeader?: React.ReactNode;
  /** Pre-load pages until these ids appear (checked shares not on the first page). */
  bootstrapConnectionIds?: string[];
};

/**
 * Search + infinite scroll for accepted household connections (server-paginated).
 */
export function ConnectionSearchFlatList({
  householdId,
  enabled = true,
  maxHeight,
  embeddedInParentScrollView = false,
  renderItem,
  listHeader,
  bootstrapConnectionIds,
}: Props) {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const {
    items,
    searchInput,
    setSearchInput,
    loading,
    loadingMore,
    error,
    hasMore,
    total,
    loadMore,
  } = useAcceptedConnectionsPaginated(householdId, { enabled, bootstrapConnectionIds });

  const onEndReached = useCallback(() => {
    if (hasMore && !loadingMore) void loadMore();
  }, [hasMore, loadingMore, loadMore]);

  const empty =
    !loading && items.length === 0 ? (
      <View style={styles.emptyWrap}>
        <Text style={styles.muted}>
          {error ? error : searchInput.trim() ? 'No connections match your search.' : 'No connections yet.'}
        </Text>
      </View>
    ) : null;

  if (!householdId) return null;

  const footerEmbedded = (
    <>
      {loadingMore ? <ActivityIndicator color={theme.brand} style={styles.footerLoader} /> : null}
      {hasMore && !loadingMore && items.length > 0 ? (
        <Pressable
          onPress={() => void loadMore()}
          style={styles.loadMoreBtn}
          accessibilityRole="button"
          accessibilityLabel="Load more connections">
          <Text style={styles.loadMoreText}>Load more</Text>
        </Pressable>
      ) : null}
      {!hasMore && !loading && items.length > 0 && total > 0 ? (
        <Text style={styles.footerHint}>
          {total === 1 ? '1 connection' : `${total} connections`}
        </Text>
      ) : null}
    </>
  );

  return (
    <View style={maxHeight != null && !embeddedInParentScrollView ? { maxHeight } : embeddedInParentScrollView ? undefined : styles.flex}>
      {listHeader}
      <View style={styles.searchRow}>
        <MaterialIcons name="search" size={20} color={theme.textSecondary} />
        <TextInput
          value={searchInput}
          onChangeText={setSearchInput}
          placeholder="Search by name or username"
          placeholderTextColor={theme.textSecondary}
          style={styles.searchInput}
          autoCapitalize="none"
          autoCorrect={false}
          clearButtonMode="while-editing"
        />
      </View>
      {loading && items.length === 0 ? (
        <ActivityIndicator color={theme.brand} style={styles.loader} />
      ) : embeddedInParentScrollView ? (
        <View>
          {items.length === 0 ? (
            empty
          ) : (
            <>
              {items.map((item: HouseholdConnectionRecord) => (
                <View key={item.id}>{renderItem({ item })}</View>
              ))}
              {footerEmbedded}
            </>
          )}
        </View>
      ) : (
        <FlatList<HouseholdConnectionRecord>
          data={items}
          keyExtractor={(c: HouseholdConnectionRecord) => c.id}
          renderItem={(info: { item: HouseholdConnectionRecord }) => renderItem(info)}
          onEndReached={onEndReached}
          onEndReachedThreshold={0.4}
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={empty}
          ListFooterComponent={
            loadingMore ? (
              <ActivityIndicator color={theme.brand} style={styles.footerLoader} />
            ) : hasMore && items.length > 0 ? (
              <Text style={styles.footerHint}>Scroll for more…</Text>
            ) : !loading && items.length > 0 && total > 0 ? (
              <Text style={styles.footerHint}>
                {total === 1 ? '1 connection' : `${total} connections`}
              </Text>
            ) : null
          }
        />
      )}
    </View>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    flex: { flex: 1 },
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
      backgroundColor: theme.surface,
    },
    searchInput: {
      flex: 1,
      color: theme.textPrimary,
      fontSize: 15,
      paddingVertical: 0,
    },
    loader: { marginVertical: spacing.md },
    footerLoader: { marginVertical: spacing.sm },
    footerHint: {
      color: theme.textSecondary,
      fontSize: 12,
      textAlign: 'center',
      marginVertical: spacing.sm,
    },
    emptyWrap: { paddingVertical: spacing.md },
    muted: { color: theme.textSecondary, fontSize: 14, textAlign: 'center' },
    loadMoreBtn: {
      alignItems: 'center',
      paddingVertical: spacing.sm,
      marginTop: spacing.xs,
    },
    loadMoreText: {
      color: theme.brand,
      fontSize: 14,
      fontWeight: '700',
    },
  });
