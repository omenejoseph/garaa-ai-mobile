import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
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
import { createShop, deleteShop, listShops, type ShopRecord } from '@/src/services/shops-api';
import { useRequestGeneration } from '@/src/utils/request-generation';

export default function StoresScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const [shops, setShops] = useState<ShopRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createAddress, setCreateAddress] = useState('');
  const [createNotes, setCreateNotes] = useState('');
  const [creatingStore, setCreatingStore] = useState(false);

  const listReq = useRequestGeneration();

  const reload = useCallback(async (opts?: { asRefresh?: boolean }) => {
    const asRefresh = opts?.asRefresh ?? false;
    const gen = listReq.next();
    try {
      if (asRefresh) setRefreshing(true);
      else setLoading(true);
      if (listReq.isCurrent(gen)) {
        setError(null);
      }
      const rows = await listShops();
      if (!listReq.isCurrent(gen)) return;
      setShops(rows);
    } catch (e) {
      if (listReq.isCurrent(gen)) {
        setError(e instanceof Error ? e.message : 'Could not load stores.');
      }
    } finally {
      if (listReq.isCurrent(gen)) {
        if (asRefresh) setRefreshing(false);
        else setLoading(false);
      }
    }
  }, [listReq]);

  const reloadRef = useRef(reload);
  reloadRef.current = reload;

  useFocusEffect(
    useCallback(() => {
      void reloadRef.current();
    }, [])
  );

  function openCreate() {
    setCreateName('');
    setCreateAddress('');
    setCreateNotes('');
    setShowCreate(true);
  }

  function closeCreate() {
    setShowCreate(false);
    setCreatingStore(false);
    setCreateName('');
    setCreateAddress('');
    setCreateNotes('');
  }

  async function saveCreate() {
    if (creatingStore) return;
    const name = createName.trim();
    if (!name) {
      Alert.alert('Name required', 'Enter a store name.');
      return;
    }
    const addressVal = createAddress.trim();
    const notesVal = createNotes.trim();
    try {
      setCreatingStore(true);
      await createShop({
        name,
        address: addressVal || null,
        notes: notesVal || null,
      });
      closeCreate();
      await reload();
    } catch (e) {
      Alert.alert('Create failed', e instanceof Error ? e.message : 'Request failed.');
    } finally {
      setCreatingStore(false);
    }
  }

  function confirmDelete(shop: ShopRecord) {
    if (deletingId) return;
    Alert.alert('Delete store?', `Remove “${shop.name}”? Items linked to it will lose this store.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            setDeletingId(shop.id);
            await deleteShop(shop.id);
            await reload();
          } catch (e) {
            Alert.alert('Delete failed', e instanceof Error ? e.message : 'Request failed.');
          } finally {
            setDeletingId(null);
          }
        },
      },
    ]);
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void reload({ asRefresh: true })}
            tintColor={theme.textSecondary}
          />
        }>
        <View style={styles.headerRow}>
          <View style={styles.headerTextCol}>
            <Text style={styles.title}>Stores</Text>
            <Text style={styles.subtitle}>
              Household places for assigning items. Search elsewhere still uses this list.
            </Text>
          </View>
          <Pressable
            onPress={openCreate}
            style={styles.newStoreBtn}
            accessibilityRole="button"
            accessibilityLabel="New store">
            <MaterialIcons name="add-business" size={18} color="#111827" />
            <Text style={styles.newStoreBtnText}>New store</Text>
          </Pressable>
        </View>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {loading && !refreshing ? (
          <View style={styles.loadWrap}>
            <ActivityIndicator color={theme.brand} />
          </View>
        ) : null}
        {!loading && shops.length === 0 ? (
          <Text style={styles.empty}>No stores yet. Tap New store above or add one from the Shopping tab.</Text>
        ) : null}
        <View style={styles.list}>
          {shops.map((shop) => (
            <View key={shop.id} style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{shop.name}</Text>
                {shop.address?.trim() ? <Text style={styles.rowMeta}>{shop.address.trim()}</Text> : null}
                {shop.notes?.trim() ? (
                  <Text style={styles.rowNotes} numberOfLines={2}>
                    {shop.notes.trim()}
                  </Text>
                ) : null}
              </View>
              <View style={styles.rowActions}>
                <Pressable
                  hitSlop={8}
                  onPress={() => confirmDelete(shop)}
                  disabled={deletingId === shop.id}
                  style={styles.iconBtn}
                  accessibilityLabel={`Delete ${shop.name}`}>
                  <MaterialIcons
                    name={deletingId === shop.id ? 'hourglass-empty' : 'delete-outline'}
                    size={20}
                    color={theme.danger}
                  />
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>

      <Modal visible={showCreate} transparent animationType="fade" onRequestClose={closeCreate}>
        <View style={styles.modalRoot}>
          <Pressable
            style={styles.modalBackdropFill}
            onPress={closeCreate}
            accessibilityRole="button"
            accessibilityLabel="Close"
          />
          <View style={styles.modalCardWrap} pointerEvents="box-none">
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.modalScroll}>
              <Text style={styles.modalTitle}>New store</Text>
              <Text style={styles.modalHint}>Optional address and notes help everyone recognize the place.</Text>
              <Text style={styles.fieldLabel}>Name</Text>
              <TextInput
                value={createName}
                onChangeText={setCreateName}
                placeholder="Store name"
                placeholderTextColor="#6F7B9A"
                style={styles.input}
                autoFocus
              />
              <Text style={styles.fieldLabel}>Address (optional)</Text>
              <TextInput
                value={createAddress}
                onChangeText={setCreateAddress}
                placeholder="Street, city…"
                placeholderTextColor="#6F7B9A"
                style={styles.input}
              />
              <Text style={styles.fieldLabel}>Notes (optional)</Text>
              <TextInput
                value={createNotes}
                onChangeText={setCreateNotes}
                placeholder="Parking, hours, membership…"
                placeholderTextColor="#6F7B9A"
                style={[styles.input, styles.inputMulti]}
                multiline
                textAlignVertical="top"
              />
              <View style={styles.modalActions}>
                <Pressable onPress={closeCreate} style={styles.btnGhost}>
                  <Text style={styles.btnGhostText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={() => void saveCreate()}
                  disabled={creatingStore}
                  style={[styles.btnPrimary, creatingStore && styles.btnDisabled]}>
                  <Text style={styles.btnPrimaryText}>{creatingStore ? 'Saving…' : 'Save store'}</Text>
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    content: {
      padding: spacing.md,
      paddingBottom: spacing.xl,
      gap: spacing.sm,
    },
    title: { color: theme.textPrimary, fontSize: 28, fontWeight: '800' },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    headerTextCol: { flex: 1, minWidth: 0 },
    subtitle: { color: theme.textSecondary, fontSize: 14, lineHeight: 20 },
    error: { color: theme.danger, fontSize: 13 },
    empty: { color: theme.textSecondary, fontSize: 14, marginTop: spacing.md },
    loadWrap: { paddingVertical: spacing.lg, alignItems: 'center' },
    list: { gap: spacing.sm, marginTop: spacing.sm },
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
    },
    rowText: { flex: 1, minWidth: 0 },
    rowTitle: { color: theme.textPrimary, fontSize: 17, fontWeight: '700' },
    rowMeta: { color: theme.textSecondary, fontSize: 13, marginTop: 4 },
    rowNotes: { color: theme.textSecondary, fontSize: 12, marginTop: 6, fontStyle: 'italic' },
    rowActions: { flexDirection: 'row', gap: 4 },
    iconBtn: { padding: 6 },
    newStoreBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 12,
      backgroundColor: theme.brand,
    },
    newStoreBtnText: { color: '#111827', fontSize: 13, fontWeight: '800' },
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
    modalCardWrap: {
      borderRadius: 18,
      borderWidth: 1,
      borderColor: '#28314A',
      backgroundColor: '#0C1324',
      maxHeight: '88%',
      overflow: 'hidden',
      zIndex: 1,
      elevation: 4,
    },
    modalScroll: {
      padding: spacing.md,
      gap: spacing.xs,
    },
    modalTitle: { color: theme.textPrimary, fontSize: 18, fontWeight: '800' },
    modalHint: { color: theme.textSecondary, fontSize: 13, lineHeight: 18, marginBottom: spacing.xs },
    fieldLabel: { color: '#9FB0D6', fontSize: 12, fontWeight: '700', marginTop: spacing.xs },
    input: {
      height: 42,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#0F1527',
      color: '#F0F2F8',
      paddingHorizontal: 12,
    },
    inputMulti: { minHeight: 72, height: undefined, paddingTop: 10 },
    modalActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: spacing.sm,
      marginTop: spacing.md,
    },
    btnGhost: {
      paddingVertical: 10,
      paddingHorizontal: 14,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
    },
    btnGhostText: { color: theme.textSecondary, fontWeight: '700' },
    btnPrimary: {
      paddingVertical: 10,
      paddingHorizontal: 16,
      borderRadius: 10,
      backgroundColor: theme.brand,
    },
    btnPrimaryText: { color: '#111827', fontWeight: '800' },
    btnDisabled: { opacity: 0.65 },
  });
