import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Card, Screen, SectionTitle } from '@/src/design-system/components';
import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import { listShops, type ShopRecord } from '@/src/services/shops-api';
import {
  deleteShoppingItem,
  getShoppingItem,
  updateShoppingItem,
  type ShoppingItem,
  type ShoppingItemCategory,
} from '@/src/services/shopping-items-api';
import { navigateBackOrReplace } from '@/src/navigation/navigate-back-or-replace';
import { useRequestGeneration } from '@/src/utils/request-generation';

const CATEGORY_CHOICES: { key: ShoppingItemCategory; label: string }[] = [
  { key: 'grocery', label: 'Groceries' },
  { key: 'bathroom_essential', label: 'Bathroom' },
  { key: 'household_item', label: 'Household' },
  { key: 'wish_list', label: 'Wish list' },
  { key: 'other', label: 'Other' },
];

function categoryLabel(c: ShoppingItemCategory): string {
  return CATEGORY_CHOICES.find((x) => x.key === c)?.label ?? c;
}

function formatWhen(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString(undefined, {
      weekday: 'short',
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

export default function ShoppingItemDetailScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const navigation = useNavigation();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [item, setItem] = useState<ShoppingItem | null>(null);
  const [shopLabel, setShopLabel] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showShopPicker, setShowShopPicker] = useState(false);
  const [shopSearch, setShopSearch] = useState('');
  const [shopList, setShopList] = useState<ShopRecord[]>([]);
  const [shopsLoading, setShopsLoading] = useState(false);

  const itemIdRef = useRef(id);
  itemIdRef.current = typeof id === 'string' ? id : '';
  const detailReq = useRequestGeneration();

  const refresh = useCallback(async () => {
    if (!id || typeof id !== 'string') {
      setLoadError('Missing item.');
      setIsLoading(false);
      setItem(null);
      return;
    }
    const targetId = id;
    const gen = detailReq.next();
    setIsLoading(true);
    if (detailReq.isCurrent(gen)) {
      setLoadError(null);
    }
    try {
      const next = await getShoppingItem(targetId);
      if (!detailReq.isCurrent(gen) || itemIdRef.current !== targetId) return;
      setItem(next);
      let label: string | null = null;
      if (next.shopId) {
        const shops = await listShops();
        if (!detailReq.isCurrent(gen) || itemIdRef.current !== targetId) return;
        label = shops.find((s) => s.id === next.shopId)?.name ?? null;
      }
      setShopLabel(label);
    } catch (e) {
      if (!detailReq.isCurrent(gen) || itemIdRef.current !== targetId) return;
      setItem(null);
      setLoadError(e instanceof Error ? e.message : 'Could not load item.');
    } finally {
      if (detailReq.isCurrent(gen) && itemIdRef.current === targetId) {
        setIsLoading(false);
      }
    }
  }, [id, detailReq]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh])
  );

  useLayoutEffect(() => {
    const t = item?.name ? (item.name.length > 40 ? `${item.name.slice(0, 38)}…` : item.name) : 'Item';
    navigation.setOptions({ title: t });
  }, [navigation, item?.name]);

  async function openShopPickerModal() {
    setShowShopPicker(true);
    setShopSearch('');
    setShopsLoading(true);
    try {
      const rows = await listShops();
      setShopList(rows);
    } catch {
      setShopList([]);
    } finally {
      setShopsLoading(false);
    }
  }

  async function searchShops(q: string) {
    setShopSearch(q);
    setShopsLoading(true);
    try {
      const rows = await listShops(q.trim() || undefined);
      setShopList(rows);
    } catch {
      setShopList([]);
    } finally {
      setShopsLoading(false);
    }
  }

  function promptStatus() {
    if (!item || busy) return;
    Alert.alert('Status', item.name, [
      { text: 'Pending', onPress: () => void patch({ status: 'pending' }) },
      { text: 'Bought', onPress: () => void patch({ status: 'bought' }) },
      { text: 'Unavailable', onPress: () => void patch({ status: 'unavailable' }) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  function promptCategory() {
    if (!item || busy) return;
    Alert.alert(
      'Category',
      'Choose a category',
      [
        ...CATEGORY_CHOICES.map((c) => ({
          text: c.label,
          onPress: () => void patch({ category: c.key }),
        })),
        { text: 'Cancel', style: 'cancel' },
      ],
      { cancelable: true }
    );
  }

  async function patch(input: Parameters<typeof updateShoppingItem>[1]) {
    if (!item) return;
    try {
      setBusy(true);
      const updated = await updateShoppingItem(item.id, input);
      setItem(updated);
      if (input.shopId !== undefined) {
        if (updated.shopId) {
          const shops = await listShops();
          setShopLabel(shops.find((s) => s.id === updated.shopId)?.name ?? null);
        } else {
          setShopLabel(null);
        }
      }
    } catch (e) {
      Alert.alert('Update failed', e instanceof Error ? e.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  }

  async function chooseShop(shop: ShopRecord) {
    if (!item) return;
    setShowShopPicker(false);
    Keyboard.dismiss();
    await patch({ shopId: shop.id });
  }

  async function clearShop() {
    if (!item?.shopId) return;
    await patch({ shopId: null });
  }

  async function onDelete() {
    if (!item || busy) return;
    Alert.alert('Delete item?', `Remove “${item.name}” from your list?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            setBusy(true);
            await deleteShoppingItem(item.id);
            navigateBackOrReplace(router, { navigation, fallback: '/(tabs)/shopping' });
          } catch (e) {
            Alert.alert('Delete failed', e instanceof Error ? e.message : 'Request failed.');
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  }

  if (!id || typeof id !== 'string') {
    return (
      <Screen title="Item" subtitle="Invalid link.">
        <Text style={styles.error}>This link is invalid.</Text>
      </Screen>
    );
  }

  if (isLoading) {
    return (
      <Screen title="Item" subtitle="Loading…">
        <View style={styles.centered}>
          <ActivityIndicator color={theme.brand} size="large" />
        </View>
      </Screen>
    );
  }

  if (loadError || !item) {
    return (
      <Screen title="Item" subtitle="Could not open this item.">
        <Text style={styles.error}>{loadError ?? 'Not found.'}</Text>
        <Pressable onPress={() => void refresh()} style={styles.secondaryBtn}>
          <Text style={styles.secondaryBtnText}>Try again</Text>
        </Pressable>
      </Screen>
    );
  }

  return (
    <Screen title="Item" subtitle={categoryLabel(item.category)}>
      <Card>
        <Text style={styles.itemTitle}>{item.name}</Text>
        {item.quantity?.trim() ? (
          <>
            <SectionTitle label="Quantity" />
            <Text style={styles.body}>{item.quantity.trim()}</Text>
          </>
        ) : null}
        <SectionTitle label="Details" />
        <View style={styles.grid}>
          <Text style={styles.dt}>Status</Text>
          <Text style={styles.dd}>{item.status}</Text>
          <Text style={styles.dt}>Store</Text>
          <Text style={styles.dd}>{shopLabel ?? (item.shopId ? 'Unknown store' : 'None')}</Text>
          {item.mealPlanId ? (
            <>
              <Text style={styles.dt}>Meal plan</Text>
              <Text style={styles.dd} selectable>
                {item.mealPlanId}
              </Text>
            </>
          ) : null}
          {item.createdAt ? (
            <>
              <Text style={styles.dt}>Created</Text>
              <Text style={styles.dd}>{formatWhen(item.createdAt)}</Text>
            </>
          ) : null}
          {item.updatedAt ? (
            <>
              <Text style={styles.dt}>Updated</Text>
              <Text style={styles.dd}>{formatWhen(item.updatedAt)}</Text>
            </>
          ) : null}
        </View>
      </Card>

      <View style={styles.actions}>
        <Pressable onPress={promptStatus} disabled={busy} style={styles.secondaryBtn}>
          <MaterialIcons name="toggle-on" size={18} color={theme.textPrimary} />
          <Text style={styles.secondaryBtnText}>Change status</Text>
        </Pressable>
        <Pressable onPress={promptCategory} disabled={busy} style={styles.secondaryBtn}>
          <MaterialIcons name="category" size={18} color={theme.textPrimary} />
          <Text style={styles.secondaryBtnText}>Change category</Text>
        </Pressable>
        <Pressable onPress={() => void openShopPickerModal()} disabled={busy} style={styles.secondaryBtn}>
          <MaterialIcons name="storefront" size={18} color={theme.textPrimary} />
          <Text style={styles.secondaryBtnText}>{item.shopId ? 'Change store' : 'Assign store'}</Text>
        </Pressable>
        {item.shopId ? (
          <Pressable onPress={() => void clearShop()} disabled={busy} style={styles.secondaryBtn}>
            <MaterialIcons name="link-off" size={18} color={theme.textSecondary} />
            <Text style={styles.secondaryBtnTextMuted}>Clear store</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={onDelete} disabled={busy} style={styles.dangerBtn}>
          <MaterialIcons name="delete-outline" size={18} color={theme.danger} />
          <Text style={styles.dangerText}>Delete item</Text>
        </Pressable>
      </View>

      <Modal visible={showShopPicker} transparent animationType="fade" onRequestClose={() => setShowShopPicker(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setShowShopPicker(false)}>
          <Pressable style={styles.modalSheet} onPress={Keyboard.dismiss}>
            <Text style={styles.modalTitle}>Choose store</Text>
            <TextInput
              value={shopSearch}
              onChangeText={(t: string) => void searchShops(t)}
              placeholder="Search…"
              placeholderTextColor="#6F7B9A"
              style={styles.modalInput}
            />
            {shopsLoading ? (
              <ActivityIndicator style={{ marginVertical: spacing.md }} color={theme.brand} />
            ) : (
              <ScrollView style={styles.modalList} keyboardShouldPersistTaps="handled">
                {shopList.map((shop) => (
                  <Pressable key={shop.id} style={styles.modalRow} onPress={() => void chooseShop(shop)}>
                    <Text style={styles.modalRowTitle}>{shop.name}</Text>
                    {shop.address?.trim() ? (
                      <Text style={styles.modalRowSub} numberOfLines={1}>
                        {shop.address.trim()}
                      </Text>
                    ) : null}
                  </Pressable>
                ))}
              </ScrollView>
            )}
            <Pressable onPress={() => setShowShopPicker(false)} style={styles.modalClose}>
              <Text style={styles.modalCloseText}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    centered: { paddingVertical: spacing.xl, alignItems: 'center' },
    error: { color: theme.danger, fontSize: 15 },
    itemTitle: {
      color: theme.textPrimary,
      fontSize: 22,
      fontWeight: '700',
      marginBottom: spacing.sm,
    },
    body: { color: theme.textPrimary, fontSize: 16, marginBottom: spacing.md },
    grid: { gap: 4 },
    dt: {
      color: theme.textSecondary,
      fontSize: 11,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 0.4,
      marginTop: spacing.sm,
    },
    dd: { color: theme.textPrimary, fontSize: 16 },
    actions: { gap: spacing.sm, marginTop: spacing.md },
    secondaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      borderWidth: 1,
      borderColor: theme.border,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.md,
    },
    secondaryBtnText: { color: theme.textPrimary, fontSize: 15, fontWeight: '600' },
    secondaryBtnTextMuted: { color: theme.textSecondary, fontSize: 15, fontWeight: '600' },
    dangerBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.md,
    },
    dangerText: { color: theme.danger, fontSize: 15, fontWeight: '600' },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(2, 6, 23, 0.74)',
      justifyContent: 'flex-end',
    },
    modalSheet: {
      backgroundColor: '#0C1324',
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      borderWidth: 1,
      borderColor: '#28314A',
      padding: spacing.md,
      maxHeight: '72%',
    },
    modalTitle: { color: theme.textPrimary, fontSize: 18, fontWeight: '800', marginBottom: spacing.sm },
    modalInput: {
      borderWidth: 1,
      borderColor: '#25324A',
      borderRadius: 10,
      paddingHorizontal: 12,
      height: 42,
      color: '#F0F2F8',
      backgroundColor: '#0F1527',
      marginBottom: spacing.sm,
    },
    modalList: { maxHeight: 280 },
    modalRow: {
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: '#1A2440',
    },
    modalRowTitle: { color: theme.textPrimary, fontSize: 16, fontWeight: '600' },
    modalRowSub: { color: theme.textSecondary, fontSize: 12, marginTop: 2 },
    modalClose: { alignItems: 'center', paddingVertical: spacing.md },
    modalCloseText: { color: theme.textSecondary, fontWeight: '700' },
  });
