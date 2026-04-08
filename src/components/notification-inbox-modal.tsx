import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Href, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  FlatList,
  InteractionManager,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import { resolvePathFromNotificationTrayItem } from '@/src/notifications/push-navigation';
import {
  deleteAllNotifications,
  deleteNotification,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  normalizeNotificationRowType,
  type InAppNotification,
} from '@/src/services/notifications-api';

function formatShortTime(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

type Props = {
  visible: boolean;
  onClose: () => void;
  onCountsChanged?: () => void;
};

export function NotificationInboxModal({ visible, onClose, onCountsChanged }: Props) {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [items, setItems] = useState<InAppNotification[]>([]);
  const [meta, setMeta] = useState<{ current_page: number; per_page: number; total: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPage = useCallback(async (page: number, mode: 'replace' | 'append') => {
    const res = await listNotifications({ page, perPage: 20 });
    setMeta(res.meta);
    setItems((prev) => (mode === 'append' ? [...prev, ...res.notifications] : res.notifications));
  }, []);

  const refresh = useCallback(async () => {
    setError(null);
    try {
      await loadPage(1, 'replace');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load notifications.');
    }
  }, [loadPage]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        await loadPage(1, 'replace');
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Failed to load notifications.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, loadPage]);

  async function onPullRefresh() {
    setRefreshing(true);
    try {
      await refresh();
      onCountsChanged?.();
    } finally {
      setRefreshing(false);
    }
  }

  async function loadMore() {
    if (!meta || loadingMore || loading) return;
    const hasMore = meta.current_page * meta.per_page < meta.total;
    if (!hasMore) return;
    setLoadingMore(true);
    try {
      await loadPage(meta.current_page + 1, 'append');
    } catch {
      /* ignore */
    } finally {
      setLoadingMore(false);
    }
  }

  async function onPressRow(item: InAppNotification) {
    const path = resolvePathFromNotificationTrayItem(item);
    try {
      if (!item.read_at) {
        const updated = await markNotificationRead(item.id);
        setItems((prev) => prev.map((n) => (n.id === item.id ? updated : n)));
        onCountsChanged?.();
      }
    } catch {
      /* still navigate */
    }
    onClose();
    InteractionManager.runAfterInteractions(() => {
      router.push(path as Href);
    });
  }

  async function onDeleteOne(id: string) {
    try {
      await deleteNotification(id);
      setItems((prev) => prev.filter((n) => n.id !== id));
      onCountsChanged?.();
    } catch (e) {
      Alert.alert('Could not delete', e instanceof Error ? e.message : 'Try again.');
    }
  }

  function confirmDeleteAll() {
    Alert.alert('Clear all notifications?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear all',
        style: 'destructive',
        onPress: () =>
          void (async () => {
            try {
              await deleteAllNotifications();
              setItems([]);
              setMeta(null);
              onCountsChanged?.();
            } catch (e) {
              Alert.alert('Could not clear', e instanceof Error ? e.message : 'Try again.');
            }
          })(),
      },
    ]);
  }

  function confirmReadAll() {
    Alert.alert('Mark all as read?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Mark read',
        onPress: () =>
          void (async () => {
            try {
              await markAllNotificationsRead();
              setItems((prev) => prev.map((n) => ({ ...n, read_at: new Date().toISOString() })));
              onCountsChanged?.();
            } catch (e) {
              Alert.alert('Could not update', e instanceof Error ? e.message : 'Try again.');
            }
          })(),
      },
    ]);
  }

  const listMaxHeight = Math.round((Dimensions.get('window').height || 600) * 0.72);

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.modalRoot}>
        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close notifications"
        />
        <View style={[styles.sheet, { paddingTop: Math.max(insets.top, spacing.md), maxHeight: listMaxHeight + 120 }]}>
        <View style={styles.sheetHeader}>
          <Text style={styles.sheetTitle}>Notifications</Text>
          <View style={styles.sheetHeaderActions}>
            <Pressable onPress={confirmReadAll} style={styles.headerBtn} hitSlop={8}>
              <Text style={styles.headerBtnText}>Read all</Text>
            </Pressable>
            <Pressable onPress={confirmDeleteAll} style={styles.headerBtn} hitSlop={8}>
              <Text style={styles.headerBtnTextDanger}>Clear</Text>
            </Pressable>
            <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={8} accessibilityLabel="Close">
              <MaterialIcons name="close" size={22} color={theme.textPrimary} />
            </Pressable>
          </View>
        </View>

        {error ? <Text style={styles.errorBanner}>{error}</Text> : null}

        {loading && items.length === 0 ? (
          <View style={styles.centered}>
            <ActivityIndicator color={theme.brand} />
          </View>
        ) : (
          <FlatList
            data={items}
            keyExtractor={(it: InAppNotification) => it.id}
            style={{ maxHeight: listMaxHeight }}
            refreshing={refreshing}
            onRefresh={() => void onPullRefresh()}
            onEndReachedThreshold={0.35}
            onEndReached={() => void loadMore()}
            ListEmptyComponent={
              !loading ? (
                <Text style={styles.emptyText}>You&apos;re all caught up.</Text>
              ) : null
            }
            ListFooterComponent={
              loadingMore ? (
                <View style={styles.footerLoad}>
                  <ActivityIndicator color={theme.brand} />
                </View>
              ) : null
            }
            renderItem={({ item }: { item: InAppNotification }) => {
              const title = item.data.title?.trim() || item.type.replace(/_/g, ' ') || 'Notification';
              const body = item.data.body?.trim() || '';
              const unread = !item.read_at;
              const typeNorm = normalizeNotificationRowType(item.type);
              const rowIcon =
                typeNorm === 'task_started' || typeNorm === 'task_message_posted'
                  ? ({ name: 'assignment' as const, color: '#FCD34D' })
                  : typeNorm.includes('appointment') || typeNorm.includes('summary')
                    ? ({ name: 'event' as const, color: theme.brand })
                    : ({ name: 'notifications' as const, color: theme.textSecondary });
              return (
                <View style={[styles.row, unread && styles.rowUnread]}>
                  <Pressable
                    onPress={() => void onPressRow(item)}
                    style={styles.rowMainHit}
                    android_ripple={{ color: '#ffffff22' }}>
                    <View style={styles.rowContent}>
                      <MaterialIcons name={rowIcon.name} size={22} color={rowIcon.color} style={styles.rowTypeIcon} />
                      {unread ? <View style={styles.unreadDot} /> : <View style={styles.readSpacer} />}
                      <View style={styles.rowTextWrap}>
                        <Text numberOfLines={2} style={styles.rowTitle}>
                          {title}
                        </Text>
                        {body ? (
                          <Text numberOfLines={2} style={styles.rowBody}>
                            {body}
                          </Text>
                        ) : null}
                        <Text style={styles.rowTime}>{formatShortTime(item.created_at)}</Text>
                      </View>
                    </View>
                  </Pressable>
                  <Pressable
                    onPress={() => void onDeleteOne(item.id)}
                    hitSlop={12}
                    style={styles.trashHit}
                    accessibilityLabel="Delete notification">
                    <MaterialIcons name="delete-outline" size={22} color={theme.textSecondary} />
                  </Pressable>
                </View>
              );
            }}
          />
        )}
        </View>
      </View>
    </Modal>
  );
}

function makeStyles(theme: ReturnType<typeof useAppTheme>) {
  return StyleSheet.create({
    modalRoot: {
      flex: 1,
    },
    backdrop: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: 'rgba(0,0,0,0.45)',
    },
    sheet: {
      position: 'absolute',
      left: spacing.md,
      right: spacing.md,
      top: '12%',
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.border,
      overflow: 'hidden',
    },
    sheetHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      gap: spacing.sm,
    },
    sheetTitle: {
      color: theme.textPrimary,
      fontSize: 18,
      fontWeight: '700',
      flex: 1,
    },
    sheetHeaderActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    headerBtn: {
      paddingVertical: 4,
      paddingHorizontal: 6,
    },
    headerBtnText: {
      color: theme.brand,
      fontSize: 13,
      fontWeight: '600',
    },
    headerBtnTextDanger: {
      color: '#F87171',
      fontSize: 13,
      fontWeight: '600',
    },
    closeBtn: {
      padding: 4,
    },
    errorBanner: {
      color: '#F87171',
      fontSize: 13,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    centered: {
      paddingVertical: spacing.xl,
      alignItems: 'center',
    },
    emptyText: {
      color: theme.textSecondary,
      textAlign: 'center',
      paddingVertical: spacing.xl,
      paddingHorizontal: spacing.lg,
    },
    footerLoad: {
      paddingVertical: spacing.md,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    rowUnread: {
      backgroundColor: theme.brand + '14',
    },
    rowMainHit: {
      flex: 1,
      minWidth: 0,
    },
    rowContent: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      paddingVertical: spacing.sm,
      paddingLeft: spacing.md,
      paddingRight: spacing.xs,
      gap: spacing.sm,
    },
    rowTypeIcon: {
      marginTop: 4,
    },
    unreadDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: theme.brand,
      marginTop: 6,
    },
    readSpacer: {
      width: 8,
      marginTop: 6,
    },
    rowTextWrap: {
      flex: 1,
      minWidth: 0,
    },
    rowTitle: {
      color: theme.textPrimary,
      fontSize: 14,
      fontWeight: '600',
    },
    rowBody: {
      color: theme.textSecondary,
      fontSize: 13,
      marginTop: 2,
    },
    rowTime: {
      color: theme.textSecondary,
      fontSize: 11,
      marginTop: 6,
    },
    trashHit: {
      padding: spacing.sm,
      marginTop: 2,
      marginRight: spacing.xs,
    },
  });
}
