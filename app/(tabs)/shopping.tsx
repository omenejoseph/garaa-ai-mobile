import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import { createShop, listShops, type ShopRecord } from '@/src/services/shops-api';
import {
  createShoppingItem,
  listShoppingItems,
  updateShoppingItem,
  type ShoppingItem,
  type ShoppingItemCategory,
  type ShoppingItemStatus,
} from '@/src/services/shopping-items-api';
import { useRequestGeneration } from '@/src/utils/request-generation';

type StatusFilter = 'all' | ShoppingItemStatus;
type CategoryFilter = 'all' | ShoppingItemCategory;
/** `'all'` or a shop UUID */
type ShopFilter = 'all' | string;

const CATEGORY_OPTIONS: { key: CategoryFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'grocery', label: 'Groceries' },
  { key: 'bathroom_essential', label: 'Bathroom' },
  { key: 'household_item', label: 'Household' },
  { key: 'wish_list', label: 'Wish list' },
  { key: 'other', label: 'Other' },
];

const STATUS_FILTER_OPTIONS: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'bought', label: 'Bought' },
  { key: 'unavailable', label: 'Unavailable' },
];

const SHOP_SEARCH_DEBOUNCE_MS = 280;

function categoryLabel(c: ShoppingItemCategory): string {
  const row = CATEGORY_OPTIONS.find((o) => o.key === c);
  return row?.label ?? c;
}

export default function ShoppingScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [shopFilter, setShopFilter] = useState<ShopFilter>('all');
  const [shopsCatalog, setShopsCatalog] = useState<ShopRecord[]>([]);
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newQuantity, setNewQuantity] = useState('');
  const [newCategory, setNewCategory] = useState<ShoppingItemCategory>('grocery');
  const [selectedShop, setSelectedShop] = useState<{
    id: string;
    name: string;
    address?: string | null;
    notes?: string | null;
  } | null>(null);
  const [shopQuery, setShopQuery] = useState('');
  const [shopResults, setShopResults] = useState<ShopRecord[]>([]);
  const [shopsLoading, setShopsLoading] = useState(false);
  const [shopMenuOpen, setShopMenuOpen] = useState(false);
  const shopSearchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shopSearchSeqRef = useRef(0);
  const shopSearchInFlightRef = useRef(0);
  const [addModalStep, setAddModalStep] = useState<'item' | 'createShop'>('item');
  const [createShopName, setCreateShopName] = useState('');
  const [createShopAddress, setCreateShopAddress] = useState('');
  const [createShopNotes, setCreateShopNotes] = useState('');
  const [creatingShop, setCreatingShop] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [togglingItemId, setTogglingItemId] = useState<string | null>(null);
  const [filtersModalVisible, setFiltersModalVisible] = useState(false);

  const itemsReq = useRequestGeneration();

  const loadItems = useCallback(
    async (
      next: { status?: StatusFilter; category?: CategoryFilter; shop?: ShopFilter },
      opts?: { asRefresh?: boolean }
    ) => {
      const asRefresh = opts?.asRefresh ?? false;
      const gen = itemsReq.next();
      const status = next.status ?? statusFilter;
      const category = next.category ?? categoryFilter;
      const shop = next.shop ?? shopFilter;
      try {
        if (asRefresh) setRefreshing(true);
        else setIsLoading(true);
        if (itemsReq.isCurrent(gen)) {
          setErrorMessage(null);
        }
        const data = await listShoppingItems({
          status: status === 'all' ? undefined : status,
          category: category === 'all' ? undefined : category,
          shopId: shop === 'all' ? undefined : shop,
        });
        if (!itemsReq.isCurrent(gen)) return;
        setItems(data);
      } catch (error) {
        if (!itemsReq.isCurrent(gen)) return;
        const message = error instanceof Error ? error.message : 'Failed to load shopping items.';
        setErrorMessage(message);
      } finally {
        if (itemsReq.isCurrent(gen)) {
          if (asRefresh) setRefreshing(false);
          else setIsLoading(false);
        }
      }
    },
    [categoryFilter, shopFilter, statusFilter, itemsReq]
  );

  const loadItemsRef = useRef(loadItems);
  loadItemsRef.current = loadItems;

  const shopsReq = useRequestGeneration();

  const refreshShopsCatalog = useCallback(async () => {
    const gen = shopsReq.next();
    try {
      const rows = await listShops();
      if (!shopsReq.isCurrent(gen)) return;
      setShopsCatalog(rows);
    } catch {
      if (shopsReq.isCurrent(gen)) {
        setShopsCatalog([]);
      }
    }
  }, [shopsReq]);

  useFocusEffect(
    useCallback(() => {
      void loadItemsRef.current({});
      void refreshShopsCatalog();
    }, [refreshShopsCatalog])
  );

  const shopNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of shopsCatalog) m.set(s.id, s.name);
    return m;
  }, [shopsCatalog]);

  const shopFilterChips = useMemo(() => {
    const rows = [...shopsCatalog].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    return [{ key: 'all' as const, label: 'All stores' }, ...rows.map((s) => ({ key: s.id, label: s.name }))];
  }, [shopsCatalog]);

  const counts = useMemo(() => {
    const total = items.length;
    const bought = items.filter((item) => item.status === 'bought').length;
    const pending = items.filter((item) => item.status === 'pending').length;
    return { total, bought, pending };
  }, [items]);

  const filtersAreCustom = useMemo(
    () => statusFilter !== 'all' || categoryFilter !== 'all' || shopFilter !== 'all',
    [categoryFilter, shopFilter, statusFilter],
  );

  function resetListFilters() {
    setStatusFilter('all');
    setCategoryFilter('all');
    setShopFilter('all');
    void loadItems({ status: 'all', category: 'all', shop: 'all' });
  }

  const runShopSearch = useCallback(async (qRaw: string, seq: number) => {
    shopSearchInFlightRef.current += 1;
    setShopsLoading(true);
    try {
      const q = qRaw.trim();
      const rows = await listShops(q.length > 0 ? q : undefined);
      if (shopSearchSeqRef.current === seq) {
        setShopResults(rows);
      }
    } catch {
      if (shopSearchSeqRef.current === seq) {
        setShopResults([]);
      }
    } finally {
      shopSearchInFlightRef.current = Math.max(0, shopSearchInFlightRef.current - 1);
      if (shopSearchInFlightRef.current === 0) {
        setShopsLoading(false);
      }
    }
  }, []);

  function scheduleShopSearch(nextQuery: string) {
    if (shopSearchDebounceRef.current) {
      clearTimeout(shopSearchDebounceRef.current);
    }
    shopSearchDebounceRef.current = setTimeout(() => {
      shopSearchDebounceRef.current = null;
      shopSearchSeqRef.current += 1;
      const seq = shopSearchSeqRef.current;
      void runShopSearch(nextQuery, seq);
    }, SHOP_SEARCH_DEBOUNCE_MS);
  }

  function openShopPicker() {
    setShopMenuOpen(true);
    if (shopSearchDebounceRef.current) {
      clearTimeout(shopSearchDebounceRef.current);
      shopSearchDebounceRef.current = null;
    }
    shopSearchSeqRef.current += 1;
    const seq = shopSearchSeqRef.current;
    void runShopSearch(shopQuery, seq);
  }

  function onShopQueryChange(text: string) {
    setShopQuery(text);
    setShopMenuOpen(true);
    scheduleShopSearch(text);
  }

  function openAddModal() {
    setNewName('');
    setNewQuantity('');
    setNewCategory('grocery');
    setSelectedShop(null);
    setShopQuery('');
    setShopResults([]);
    setShopMenuOpen(false);
    setAddModalStep('item');
    setShowAddModal(true);
  }

  function closeAddModal() {
    if (shopSearchDebounceRef.current) {
      clearTimeout(shopSearchDebounceRef.current);
      shopSearchDebounceRef.current = null;
    }
    shopSearchSeqRef.current += 1;
    shopSearchInFlightRef.current = 0;
    setShopsLoading(false);
    setAddModalStep('item');
    setShowAddModal(false);
    setSelectedShop(null);
    setShopQuery('');
    setShopResults([]);
    setShopMenuOpen(false);
    Keyboard.dismiss();
  }

  function openCreateShopModal(prefillName: string) {
    if (shopSearchDebounceRef.current) {
      clearTimeout(shopSearchDebounceRef.current);
      shopSearchDebounceRef.current = null;
    }
    setCreateShopName(prefillName.trim());
    setCreateShopAddress('');
    setCreateShopNotes('');
    setShopMenuOpen(false);
    setAddModalStep('createShop');
  }

  function goBackFromCreateShop() {
    setAddModalStep('item');
    setCreatingShop(false);
    setCreateShopName('');
    setCreateShopAddress('');
    setCreateShopNotes('');
    setShopsLoading(false);
  }

  function handleAddModalHardwareBack() {
    if (addModalStep === 'createShop') goBackFromCreateShop();
    else closeAddModal();
  }

  function pickShop(shop: ShopRecord) {
    setSelectedShop({
      id: shop.id,
      name: shop.name,
      address: shop.address ?? null,
      notes: shop.notes ?? null,
    });
    setShopQuery('');
    setShopMenuOpen(false);
    setShopResults([]);
    Keyboard.dismiss();
  }

  function clearSelectedShop() {
    setSelectedShop(null);
    setShopQuery('');
  }

  async function submitCreateShop() {
    if (creatingShop) return;
    const name = createShopName.trim();
    if (!name) {
      Alert.alert('Name required', 'Please enter a store name.');
      return;
    }
    const addressVal = createShopAddress.trim();
    const notesVal = createShopNotes.trim();
    try {
      setCreatingShop(true);
      const created = await createShop({
        name,
        address: addressVal || null,
        notes: notesVal || null,
      });
      setSelectedShop({
        id: created.id,
        name: created.name,
        address: created.address ?? null,
        notes: created.notes ?? null,
      });
      goBackFromCreateShop();
      setShopMenuOpen(false);
      setShopQuery('');
      setShopResults([]);
      void refreshShopsCatalog();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not create store.';
      Alert.alert('Unable to create store', message);
    } finally {
      setCreatingShop(false);
    }
  }

  const progress = counts.total === 0 ? 0 : counts.bought / counts.total;

  async function handleAddItem() {
    if (isCreating) return;
    const name = newName.trim();
    if (!name) {
      Alert.alert('Name required', 'Please enter an item name.');
      return;
    }
    try {
      setIsCreating(true);
      await createShoppingItem({
        name,
        quantity: newQuantity.trim() || undefined,
        category: newCategory,
        shopId: selectedShop?.id,
      });
      closeAddModal();
      setNewName('');
      setNewQuantity('');
      setNewCategory('grocery');
      await loadItems({});
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to add item.';
      Alert.alert('Unable to add item', message);
    } finally {
      setIsCreating(false);
    }
  }

  function nextListToggleStatus(current: ShoppingItemStatus): ShoppingItemStatus {
    if (current === 'pending') return 'bought';
    if (current === 'bought') return 'pending';
    return 'pending';
  }

  async function toggleItemChecked(item: ShoppingItem) {
    if (togglingItemId) return;
    const nextStatus = nextListToggleStatus(item.status);
    try {
      setTogglingItemId(item.id);
      await updateShoppingItem(item.id, { status: nextStatus });
      Keyboard.dismiss();
      await loadItems({});
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not update item.';
      Alert.alert('Update failed', message);
    } finally {
      setTogglingItemId(null);
    }
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              void loadItems({}, { asRefresh: true });
              void refreshShopsCatalog();
            }}
            tintColor={theme.textSecondary}
            colors={[theme.brand]}
          />
        }>
        <View style={styles.headerBlock}>
          <View style={styles.headerTitles}>
            <Text style={styles.title}>Shopping</Text>
            <Text style={styles.subtitle}>
              {counts.total} items · {counts.bought} bought
            </Text>
          </View>
          <View style={styles.headerActions}>
            <Pressable
              style={[styles.storesBtn, filtersAreCustom && styles.filtersBtnActive]}
              onPress={() => setFiltersModalVisible(true)}
              accessibilityRole="button"
              accessibilityLabel="Open list filters">
              <MaterialIcons name="filter-list" size={18} color={theme.textPrimary} />
              <Text style={styles.storesBtnText}>Filters</Text>
              {filtersAreCustom ? <View style={styles.filtersActiveDot} /> : null}
            </Pressable>
            <Pressable style={styles.storesBtn} onPress={() => router.push('/stores')} accessibilityRole="button" accessibilityLabel="Manage stores">
              <MaterialIcons name="storefront" size={18} color={theme.textPrimary} />
              <Text style={styles.storesBtnText}>Stores</Text>
            </Pressable>
            <Pressable style={styles.addTopBtn} onPress={openAddModal}>
              <MaterialIcons name="add" size={14} color="#111827" />
              <Text style={styles.addTopBtnText}>Item</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${Math.max(8, Math.round(progress * 100))}%` }]} />
        </View>

        <Text style={styles.section}>Household list</Text>
        {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}
        {isLoading ? <Text style={styles.metaText}>Loading items…</Text> : null}
        {!isLoading && items.length === 0 ? <Text style={styles.metaText}>No items for this filter.</Text> : null}
        <View style={styles.listWrap}>
          {items.map((item) => (
            <View key={item.id} style={styles.row}>
              <Pressable
                onPress={() => void toggleItemChecked(item)}
                disabled={togglingItemId === item.id}
                style={styles.checkPressable}
                hitSlop={10}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: item.status === 'bought', disabled: togglingItemId === item.id }}>
                <View
                  style={[
                    styles.check,
                    item.status === 'bought' && styles.checkDone,
                    item.status === 'unavailable' && styles.checkUnavailable,
                    togglingItemId === item.id && styles.checkBusy,
                  ]}
                />
              </Pressable>
              <Pressable
                onPress={() => router.push(`/shopping-item/${item.id}`)}
                style={styles.rowMain}
                accessibilityRole="button"
                accessibilityLabel={`${item.name}, open details`}>
                <View style={styles.itemTextCol}>
                  <Text style={[styles.item, item.status !== 'pending' && styles.itemDone]}>{item.name}</Text>
                  <Text style={styles.categoryMeta}>{categoryLabel(item.category)}</Text>
                  {item.shopId ? (
                    <Text style={styles.shopMeta} numberOfLines={1}>
                      {shopNameById.get(item.shopId) ?? 'Store'}
                    </Text>
                  ) : null}
                </View>
                <Text style={styles.qty}>{item.quantity || '-'}</Text>
                <View
                  style={[
                    styles.ownerPill,
                    item.status === 'pending' && styles.pendingPill,
                    item.status === 'bought' && styles.boughtPill,
                    item.status === 'unavailable' && styles.unavailablePill,
                  ]}>
                  <Text style={styles.ownerText}>{item.status}</Text>
                </View>
              </Pressable>
            </View>
          ))}
        </View>
      </ScrollView>

      <Modal
        animationType="fade"
        transparent
        visible={showAddModal}
        onRequestClose={handleAddModalHardwareBack}
        presentationStyle={Platform.OS === 'ios' ? 'overFullScreen' : undefined}
        statusBarTranslucent={Platform.OS === 'android'}>
        <View style={styles.modalRoot}>
          <Pressable
            style={styles.modalBackdropFill}
            onPress={handleAddModalHardwareBack}
            accessibilityRole="button"
            accessibilityLabel="Close"
          />
          <View style={addModalStep === 'createShop' ? styles.createShopCard : styles.modalCardOuter} pointerEvents="box-none">
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={addModalStep === 'createShop' ? styles.createShopScroll : styles.modalScrollInner}
              nestedScrollEnabled>
              {addModalStep === 'item' ? (
                <>
                  <Text style={styles.modalTitle}>Add shopping item</Text>
                  <TextInput
                    autoFocus
                    value={newName}
                    onChangeText={setNewName}
                    placeholder="Item name"
                    placeholderTextColor="#6F7B9A"
                    style={styles.modalInput}
                  />
                  <TextInput
                    value={newQuantity}
                    onChangeText={setNewQuantity}
                    placeholder="Quantity (optional)"
                    placeholderTextColor="#6F7B9A"
                    style={styles.modalInput}
                  />
                  <Text style={styles.fieldLabel}>Category</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.modalChipRow}>
                    {CATEGORY_OPTIONS.filter((o) => o.key !== 'all').map((opt) => (
                      <Pressable
                        key={opt.key}
                        onPress={() => setNewCategory(opt.key as ShoppingItemCategory)}
                        style={[styles.filterChip, newCategory === opt.key && styles.filterChipActive]}>
                        <Text style={[styles.filterText, newCategory === opt.key && styles.filterTextActive]}>{opt.label}</Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                  <Text style={styles.fieldLabel}>Store (optional)</Text>
                  {selectedShop ? (
                    <View style={styles.selectedShopRow}>
                      <MaterialIcons name="storefront" size={18} color={theme.brand} />
                      <View style={styles.selectedShopTextCol}>
                        <Text style={styles.selectedShopText} numberOfLines={2}>
                          {selectedShop.name}
                        </Text>
                        {selectedShop.address?.trim() ? (
                          <Text style={styles.selectedShopSub} numberOfLines={2}>
                            {selectedShop.address.trim()}
                          </Text>
                        ) : null}
                      </View>
                      <Pressable
                        hitSlop={10}
                        onPress={clearSelectedShop}
                        style={styles.selectedShopClear}
                        accessibilityRole="button"
                        accessibilityLabel="Clear store">
                        <MaterialIcons name="close" size={18} color={theme.textSecondary} />
                      </Pressable>
                    </View>
                  ) : null}
                  <View style={styles.shopSearchWrap}>
                    <TextInput
                      value={shopQuery}
                      onChangeText={onShopQueryChange}
                      onFocus={openShopPicker}
                      placeholder={selectedShop ? 'Change store…' : 'Search stores…'}
                      placeholderTextColor="#6F7B9A"
                      style={styles.modalInput}
                      editable={!selectedShop}
                    />
                    {shopMenuOpen && !selectedShop ? (
                      <View style={styles.shopDropdown}>
                        {shopsLoading ? (
                          <View style={styles.shopDropdownLoading}>
                            <ActivityIndicator size="small" color={theme.brand} />
                          </View>
                        ) : null}
                        <ScrollView
                          keyboardShouldPersistTaps="handled"
                          style={styles.shopDropdownList}
                          nestedScrollEnabled
                          showsVerticalScrollIndicator={false}>
                          {shopResults.map((shop) => (
                            <Pressable
                              key={shop.id}
                              onPress={() => pickShop(shop)}
                              style={styles.shopDropdownRow}>
                              <Text style={styles.shopDropdownName} numberOfLines={1}>
                                {shop.name}
                              </Text>
                              {shop.address?.trim() ? (
                                <Text style={styles.shopDropdownMeta} numberOfLines={1}>
                                  {shop.address.trim()}
                                </Text>
                              ) : null}
                            </Pressable>
                          ))}
                        </ScrollView>
                        {!shopsLoading && shopQuery.trim().length > 0 && shopResults.length === 0 ? (
                          <Text style={styles.shopDropdownEmpty}>No stores match your search.</Text>
                        ) : null}
                        <Pressable
                          onPress={() => openCreateShopModal(shopQuery.trim())}
                          style={styles.createShopBtn}>
                          <MaterialIcons name="add-business" size={18} color="#111827" />
                          <Text style={styles.createShopBtnText}>
                            {shopQuery.trim()
                              ? `Create store “${shopQuery.trim()}”`
                              : 'Create new store…'}
                          </Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.modalActions}>
                    <Pressable onPress={closeAddModal} style={styles.modalCancelBtn}>
                      <Text style={styles.modalCancelText}>Cancel</Text>
                    </Pressable>
                    <Pressable onPress={() => void handleAddItem()} style={styles.modalAddBtn}>
                      <Text style={styles.modalAddText}>{isCreating ? 'Adding...' : 'Add item'}</Text>
                    </Pressable>
                  </View>
                </>
              ) : (
                <>
                  <Pressable
                    onPress={goBackFromCreateShop}
                    style={styles.modalBackRow}
                    accessibilityRole="button"
                    accessibilityLabel="Back to item">
                    <MaterialIcons name="arrow-back" size={22} color={theme.brand} />
                    <Text style={styles.modalBackText}>Back to item</Text>
                  </Pressable>
                  <Text style={styles.modalTitle}>New store</Text>
                  <Text style={styles.createShopHint}>Add details so everyone can recognize it later.</Text>
                  <Text style={styles.fieldLabel}>Name</Text>
                  <TextInput
                    value={createShopName}
                    onChangeText={setCreateShopName}
                    placeholder="Store name"
                    placeholderTextColor="#6F7B9A"
                    style={styles.modalInput}
                    autoFocus
                  />
                  <Text style={styles.fieldLabel}>Address (optional)</Text>
                  <TextInput
                    value={createShopAddress}
                    onChangeText={setCreateShopAddress}
                    placeholder="Street, city…"
                    placeholderTextColor="#6F7B9A"
                    style={styles.modalInput}
                  />
                  <Text style={styles.fieldLabel}>Notes (optional)</Text>
                  <TextInput
                    value={createShopNotes}
                    onChangeText={setCreateShopNotes}
                    placeholder="Parking, hours, membership…"
                    placeholderTextColor="#6F7B9A"
                    style={[styles.modalInput, styles.modalInputMultiline]}
                    multiline
                    textAlignVertical="top"
                  />
                  <View style={styles.modalActions}>
                    <Pressable onPress={goBackFromCreateShop} style={styles.modalCancelBtn}>
                      <Text style={styles.modalCancelText}>Cancel</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void submitCreateShop()}
                      disabled={creatingShop}
                      style={[styles.modalAddBtn, creatingShop && styles.modalBtnDisabled]}>
                      <Text style={styles.modalAddText}>{creatingShop ? 'Saving…' : 'Save store'}</Text>
                    </Pressable>
                  </View>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal
        animationType="fade"
        transparent
        visible={filtersModalVisible}
        onRequestClose={() => setFiltersModalVisible(false)}
        presentationStyle={Platform.OS === 'ios' ? 'overFullScreen' : undefined}
        statusBarTranslucent={Platform.OS === 'android'}>
        <View style={styles.modalRoot}>
          <Pressable
            style={styles.modalBackdropFill}
            onPress={() => setFiltersModalVisible(false)}
            accessibilityRole="button"
            accessibilityLabel="Close filters"
          />
          <View style={styles.filtersModalCard} pointerEvents="box-none">
            <View style={styles.filtersModalHeader}>
              <Text style={styles.filtersModalTitle}>Filters</Text>
              <Pressable
                hitSlop={12}
                onPress={() => setFiltersModalVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Close">
                <MaterialIcons name="close" size={22} color={theme.textSecondary} />
              </Pressable>
            </View>
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.filtersModalScroll}
              keyboardShouldPersistTaps="handled">
              <Text style={styles.filterHeading}>Status</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filtersRow}>
                {STATUS_FILTER_OPTIONS.map((option) => (
                  <Pressable
                    key={option.key}
                    onPress={() => {
                      setStatusFilter(option.key);
                      void loadItems({ status: option.key });
                    }}
                    style={[styles.filterChip, statusFilter === option.key && styles.filterChipActive]}>
                    <Text style={[styles.filterText, statusFilter === option.key && styles.filterTextActive]}>{option.label}</Text>
                  </Pressable>
                ))}
              </ScrollView>

              <Text style={styles.filterHeading}>Category</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filtersRow}>
                {CATEGORY_OPTIONS.map((option) => (
                  <Pressable
                    key={option.key}
                    onPress={() => {
                      setCategoryFilter(option.key);
                      void loadItems({ category: option.key });
                    }}
                    style={[styles.filterChip, categoryFilter === option.key && styles.filterChipActive]}>
                    <Text style={[styles.filterText, categoryFilter === option.key && styles.filterTextActive]}>{option.label}</Text>
                  </Pressable>
                ))}
              </ScrollView>

              <Text style={styles.filterHeading}>Store</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filtersRow}>
                {shopFilterChips.map((option) => (
                  <Pressable
                    key={option.key}
                    onPress={() => {
                      setShopFilter(option.key);
                      void loadItems({ shop: option.key });
                    }}
                    style={[styles.filterChip, shopFilter === option.key && styles.filterChipActive]}>
                    <Text
                      style={[styles.filterText, shopFilter === option.key && styles.filterTextActive]}
                      numberOfLines={1}>
                      {option.label}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            </ScrollView>
            <View style={styles.filtersModalFooter}>
              <Pressable
                onPress={() => {
                  resetListFilters();
                }}
                style={styles.filtersResetBtn}
                accessibilityRole="button"
                accessibilityLabel="Reset all filters">
                <Text style={styles.filtersResetText}>Reset</Text>
              </Pressable>
              <Pressable
                onPress={() => setFiltersModalVisible(false)}
                style={styles.filtersDoneBtn}
                accessibilityRole="button"
                accessibilityLabel="Done">
                <Text style={styles.filtersDoneText}>Done</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: '#060A13' },
    content: {
      padding: spacing.md,
      backgroundColor: '#0C1324',
      margin: spacing.sm,
      borderRadius: 30,
      borderWidth: 1,
      borderColor: '#1A2440',
      gap: spacing.sm,
    },
    headerBlock: {
      gap: spacing.sm,
    },
    headerTitles: { width: '100%' },
    headerActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: spacing.xs,
    },
    storesBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      borderRadius: radius.full,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    storesBtnText: {
      color: theme.textPrimary,
      fontSize: 12,
      fontWeight: '700',
    },
    title: { color: theme.textPrimary, fontSize: 39, fontWeight: '700' },
    subtitle: { color: '#6F7B9A', fontSize: 14, marginTop: 2 },
    addTopBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: '#FCD34D',
      borderRadius: radius.full,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    addTopBtnText: {
      color: '#111827',
      fontSize: 12,
      fontWeight: '700',
    },
    filtersBtnActive: {
      borderColor: '#FCD34D',
    },
    filtersActiveDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: '#FCD34D',
      marginLeft: 4,
    },
    filtersModalCard: {
      borderRadius: 18,
      borderWidth: 1,
      borderColor: '#28314A',
      backgroundColor: '#0C1324',
      maxHeight: '88%',
      zIndex: 1,
      elevation: 4,
      overflow: 'hidden',
    },
    filtersModalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
      paddingBottom: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: '#1A2440',
    },
    filtersModalTitle: {
      color: theme.textPrimary,
      fontSize: 17,
      fontWeight: '800',
    },
    filtersModalScroll: {
      padding: spacing.md,
      paddingBottom: spacing.sm,
      gap: spacing.xs,
    },
    filtersModalFooter: {
      flexDirection: 'row',
      gap: spacing.sm,
      padding: spacing.md,
      paddingTop: spacing.sm,
      borderTopWidth: 1,
      borderTopColor: '#1A2440',
    },
    filtersResetBtn: {
      flex: 1,
      height: 42,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#2A3552',
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: '#10182D',
    },
    filtersResetText: {
      color: '#B7C3E0',
      fontSize: 14,
      fontWeight: '700',
    },
    filtersDoneBtn: {
      flex: 1,
      height: 42,
      borderRadius: 10,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: '#FCD34D',
    },
    filtersDoneText: {
      color: '#111827',
      fontSize: 14,
      fontWeight: '800',
    },
    filterHeading: {
      color: '#9FB0D6',
      fontSize: 12,
      fontWeight: '700',
      marginTop: spacing.xs,
    },
    filtersRow: {
      flexDirection: 'row',
      gap: spacing.xs,
    },
    modalChipRow: {
      flexDirection: 'row',
      gap: spacing.xs,
      paddingVertical: 4,
    },
    filterChip: {
      borderRadius: radius.full,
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
    progressTrack: { height: 8, borderRadius: 6, backgroundColor: '#1A2440', marginTop: spacing.xs },
    progressFill: { height: '100%', backgroundColor: '#4ADE80', borderRadius: 6 },
    section: { color: '#9FB0D6', fontSize: 24, fontWeight: '700', marginTop: spacing.sm },
    metaText: { color: '#8E95B0', fontSize: 12 },
    errorText: { color: theme.danger, fontSize: 12 },
    listWrap: { marginTop: spacing.xs, gap: spacing.sm },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    checkPressable: {
      paddingVertical: 6,
      paddingRight: 2,
      justifyContent: 'center',
    },
    rowMain: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minWidth: 0,
    },
    check: { width: 16, height: 16, borderRadius: 4, backgroundColor: '#1A2440' },
    checkDone: { backgroundColor: '#4ADE80' },
    checkUnavailable: { backgroundColor: '#6B7280' },
    checkBusy: { opacity: 0.5 },
    itemTextCol: { flex: 1, minWidth: 0 },
    item: { color: theme.textPrimary, fontSize: 20, fontWeight: '600' },
    itemDone: { textDecorationLine: 'line-through', color: '#6F7B9A' },
    categoryMeta: { color: '#6F7B9A', fontSize: 11, fontWeight: '600', marginTop: 2 },
    shopMeta: { color: theme.brand, fontSize: 11, fontWeight: '700', marginTop: 3 },
    qty: { color: '#6F7B9A', fontSize: 12, fontWeight: '700' },
    ownerPill: { borderRadius: radius.full, paddingHorizontal: 8, paddingVertical: 3 },
    pendingPill: { backgroundColor: '#1E3A8A' },
    boughtPill: { backgroundColor: '#14532D' },
    unavailablePill: { backgroundColor: '#374151' },
    ownerText: { color: '#D1D5DB', fontSize: 11, fontWeight: '700' },
    fieldLabel: {
      color: '#9FB0D6',
      fontSize: 12,
      fontWeight: '700',
      marginTop: spacing.xs,
    },
    modalRoot: {
      flex: 1,
      backgroundColor: 'rgba(2, 6, 23, 0.74)',
      justifyContent: 'center',
      padding: spacing.md,
    },
    modalBackdropFill: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: 'transparent',
    },
    modalCardOuter: {
      borderRadius: 18,
      borderWidth: 1,
      borderColor: '#28314A',
      backgroundColor: '#0C1324',
      maxHeight: '90%',
      zIndex: 1,
      elevation: 4,
    },
    modalScrollInner: {
      padding: spacing.md,
      gap: spacing.sm,
    },
    createShopCard: {
      borderRadius: 18,
      borderWidth: 1,
      borderColor: '#28314A',
      backgroundColor: '#0C1324',
      maxHeight: '88%',
      overflow: 'hidden',
      zIndex: 1,
      elevation: 4,
    },
    createShopScroll: {
      padding: spacing.md,
      gap: spacing.sm,
    },
    createShopHint: {
      color: theme.textSecondary,
      fontSize: 13,
      lineHeight: 18,
    },
    modalTitle: {
      color: theme.textPrimary,
      fontSize: 17,
      fontWeight: '800',
    },
    modalInput: {
      height: 42,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#0F1527',
      color: '#F0F2F8',
      paddingHorizontal: 12,
    },
    modalInputMultiline: {
      minHeight: 72,
      paddingTop: 10,
      height: undefined,
    },
    modalBtnDisabled: { opacity: 0.65 },
    selectedShopRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      paddingVertical: spacing.xs,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#0F1527',
    },
    selectedShopTextCol: { flex: 1, minWidth: 0 },
    selectedShopText: { color: theme.textPrimary, fontWeight: '600', fontSize: 15 },
    selectedShopSub: { color: theme.textSecondary, fontSize: 12, marginTop: 4, lineHeight: 16 },
    selectedShopClear: { padding: 4, marginTop: 1 },
    modalBackRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginBottom: spacing.sm,
      alignSelf: 'flex-start',
      paddingVertical: 4,
    },
    modalBackText: { color: theme.brand, fontSize: 15, fontWeight: '700' },
    shopSearchWrap: { zIndex: 2 },
    shopDropdown: {
      marginTop: 6,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#0F1527',
      overflow: 'hidden',
    },
    shopDropdownLoading: { paddingVertical: spacing.sm, alignItems: 'center' },
    shopDropdownList: { maxHeight: 160 },
    shopDropdownRow: {
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: '#1A2440',
    },
    shopDropdownName: { color: theme.textPrimary, fontSize: 15, fontWeight: '600' },
    shopDropdownMeta: { color: theme.textSecondary, fontSize: 12, marginTop: 2 },
    shopDropdownEmpty: {
      color: theme.textSecondary,
      fontSize: 12,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    createShopBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: 12,
      paddingVertical: 12,
      backgroundColor: theme.brand,
    },
    createShopBtnText: {
      flex: 1,
      color: '#111827',
      fontSize: 14,
      fontWeight: '700',
    },
    modalActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: spacing.sm,
      marginTop: spacing.xs,
    },
    modalCancelBtn: {
      height: 38,
      paddingHorizontal: 14,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#2A3552',
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: '#10182D',
    },
    modalCancelText: {
      color: '#B7C3E0',
      fontWeight: '700',
      fontSize: 13,
    },
    modalAddBtn: {
      height: 38,
      paddingHorizontal: 14,
      borderRadius: 10,
      backgroundColor: '#FCD34D',
      justifyContent: 'center',
      alignItems: 'center',
    },
    modalAddText: {
      color: '#111827',
      fontWeight: '800',
      fontSize: 13,
    },
  });
