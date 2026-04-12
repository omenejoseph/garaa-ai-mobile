import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import * as Contacts from 'expo-contacts';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/auth-context';
import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import { createContact, listContacts, type ContactRecord } from '@/src/services/contacts-api';
import {
  loadDeviceContactsForImport,
  normalizeEmailKey,
  normalizePhoneKey,
  type DeviceContactPick,
} from '@/src/services/device-contacts';
import { formatReachOutLabel } from '@/src/utils/reach-out-frequency';
import { useRequestGeneration } from '@/src/utils/request-generation';

type ImportRow = DeviceContactPick & { alreadyInApp: boolean };

function buildExistingKeys(rows: ContactRecord[]): Set<string> {
  const s = new Set<string>();
  for (const r of rows) {
    const pk = normalizePhoneKey(r.phone);
    if (pk) s.add(`p:${pk}`);
    const ek = normalizeEmailKey(r.email);
    if (ek) s.add(`e:${ek}`);
  }
  return s;
}

function deviceRowAlreadyInApp(row: DeviceContactPick, keys: Set<string>): boolean {
  const pk = normalizePhoneKey(row.phone);
  if (pk && keys.has(`p:${pk}`)) return true;
  const ek = normalizeEmailKey(row.email);
  if (ek && keys.has(`e:${ek}`)) return true;
  return false;
}

export default function ContactsScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const { householdId } = useAuth();

  const [search, setSearch] = useState('');
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [importModalVisible, setImportModalVisible] = useState(false);
  const [importLoading, setImportLoading] = useState(false);
  const [importRows, setImportRows] = useState<ImportRow[]>([]);
  const [importSearch, setImportSearch] = useState('');
  const [importSelected, setImportSelected] = useState<Record<string, boolean>>({});
  const [importSaving, setImportSaving] = useState(false);

  const searchRef = useRef(search);
  searchRef.current = search;
  const listReq = useRequestGeneration();

  const load = useCallback(async () => {
    const gen = listReq.next();
    if (listReq.isCurrent(gen)) {
      setError(null);
    }
    try {
      const { contacts: rows } = await listContacts({
        search: searchRef.current.trim() || undefined,
        perPage: 100,
        householdId: householdId ?? null,
      });
      if (!listReq.isCurrent(gen)) return;
      setContacts(rows);
    } catch (e) {
      if (!listReq.isCurrent(gen)) return;
      setError(e instanceof Error ? e.message : 'Could not load contacts.');
      setContacts([]);
    } finally {
      if (listReq.isCurrent(gen)) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [householdId, listReq]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load();
    }, [load])
  );

  const onRefresh = () => {
    setRefreshing(true);
    void load();
  };

  const openImport = useCallback(async () => {
    if (Platform.OS === 'web') {
      Alert.alert('Not available', 'Importing contacts works on the iOS and Android apps.');
      return;
    }
    setImportModalVisible(true);
    setImportLoading(true);
    setImportSearch('');
    setImportSelected({});
    setImportRows([]);
    try {
      const perm = await Contacts.requestPermissionsAsync();
      const access = (perm as { accessPrivileges?: 'all' | 'limited' | 'none' }).accessPrivileges;
      const ok =
        perm.granted ||
        perm.status === 'granted' ||
        access === 'all' ||
        access === 'limited';
      if (!ok) {
        Keyboard.dismiss();
        setImportModalVisible(false);
        Alert.alert('Contacts', 'Allow contact access in system settings to import people.');
        return;
      }
      const [{ contacts: existingList }, device] = await Promise.all([
        listContacts({ perPage: 500, householdId: householdId ?? null }),
        loadDeviceContactsForImport(),
      ]);
      const keys = buildExistingKeys(existingList);
      const rows: ImportRow[] = device.map((d) => ({
        ...d,
        alreadyInApp: deviceRowAlreadyInApp(d, keys),
      }));
      setImportRows(rows);
      const selected: Record<string, boolean> = {};
      for (const r of rows) {
        if (!r.alreadyInApp) selected[r.deviceId] = true;
      }
      setImportSelected(selected);
    } catch (e) {
      Keyboard.dismiss();
      setImportModalVisible(false);
      Alert.alert('Import', e instanceof Error ? e.message : 'Could not read device contacts.');
    } finally {
      setImportLoading(false);
    }
  }, [householdId]);

  const filteredImportRows = useMemo(() => {
    const q = importSearch.trim().toLowerCase();
    if (!q) return importRows;
    return importRows.filter((r) => {
      return (
        r.name.toLowerCase().includes(q) ||
        (r.phone?.toLowerCase().includes(q) ?? false) ||
        (r.email?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [importRows, importSearch]);

  const importSelectedCount = useMemo(
    () =>
      filteredImportRows.filter((r) => importSelected[r.deviceId] && !r.alreadyInApp).length,
    [filteredImportRows, importSelected]
  );

  const runImport = async () => {
    const picked = filteredImportRows.filter((r) => importSelected[r.deviceId] && !r.alreadyInApp);
    if (picked.length === 0) {
      Alert.alert('Import', 'Select at least one contact that is not already in the app.');
      return;
    }
    setImportSaving(true);
    let added = 0;
    for (const r of picked) {
      try {
        await createContact(
          {
            name: r.name,
            phone: r.phone,
            email: r.email,
            notes: null,
            keepInTouchFrequencyDays: null,
          },
          { householdId: householdId ?? null }
        );
        added += 1;
      } catch {
        /* continue with next */
      }
    }
    setImportSaving(false);
    Keyboard.dismiss();
    setImportModalVisible(false);
    Alert.alert('Import finished', `Added ${added} of ${picked.length} contacts.`);
    void load();
  };

  const closeImportModal = () => {
    if (importSaving) return;
    Keyboard.dismiss();
    setImportModalVisible(false);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <View style={styles.topBlock}>
        <View style={styles.toolbar}>
          <View style={styles.searchWrap}>
            <MaterialIcons name="search" size={20} color={theme.textSecondary} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search by name"
              placeholderTextColor={theme.textSecondary}
              style={styles.searchInput}
              returnKeyType="search"
              onSubmitEditing={() => void load()}
            />
          </View>
          <Pressable onPress={() => void load()} style={styles.iconBtn} accessibilityLabel="Search">
            <MaterialIcons name="refresh" size={22} color={theme.brand} />
          </Pressable>
        </View>

        <View style={styles.actionRow}>
          <Pressable
            onPress={() => void openImport()}
            style={[styles.actionBtn, styles.importBtn]}
            accessibilityRole="button"
            accessibilityLabel="Import from device">
            <MaterialIcons name="contacts" size={22} color={theme.brand} />
            <Text style={styles.importBtnText}>Import</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/contact/new')}
            style={[styles.actionBtn, styles.primaryBtn]}
            accessibilityRole="button"
            accessibilityLabel="Add contact">
            <MaterialIcons name="person-add" size={22} color={theme.background} />
            <Text style={styles.primaryBtnText}>Add</Text>
          </Pressable>
        </View>

        {error ? (
          <View style={styles.errorBanner}>
            <MaterialIcons name="error-outline" size={20} color={theme.danger} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
      </View>

      {loading ? (
        <View style={styles.listPlaceholder}>
          <ActivityIndicator color={theme.brand} style={styles.loader} />
        </View>
      ) : (
        <FlatList
          data={contacts}
          keyExtractor={(item: ContactRecord) => item.id}
          style={styles.listFlex}
          contentContainerStyle={[
            styles.listContent,
            contacts.length === 0 ? styles.listContentEmpty : undefined,
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.brand} />}
          ListEmptyComponent={
            <Text style={styles.empty}>No contacts yet. Add people you want to stay in touch with.</Text>
          }
          renderItem={({ item }: { item: ContactRecord }) => {
            const freqLabel = formatReachOutLabel(item.keepInTouchFrequencyDays);
            return (
              <Pressable
                onPress={() => router.push(`/contact/${item.id}`)}
                style={styles.row}
                android_ripple={{ color: 'rgba(255,255,255,0.08)' }}>
                <View style={styles.rowMain}>
                  <Text style={styles.rowTitle}>{item.name}</Text>
                  {item.phone ? <Text style={styles.rowMeta}>{item.phone}</Text> : null}
                  {item.email ? <Text style={styles.rowMeta}>{item.email}</Text> : null}
                  {freqLabel ? <Text style={styles.rowHint}>{freqLabel}</Text> : null}
                </View>
                <MaterialIcons name="chevron-right" size={22} color={theme.textSecondary} />
              </Pressable>
            );
          }}
        />
      )}

      <Modal
        visible={importModalVisible}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={closeImportModal}>
        <SafeAreaView style={styles.importSafe} edges={['top', 'bottom']}>
          <View style={styles.importChrome}>
            <View style={styles.importHeader}>
            <Pressable onPress={closeImportModal} disabled={importSaving} style={styles.importHeaderBtn}>
              <Text style={styles.importHeaderBtnText}>Close</Text>
            </Pressable>
            <Text style={styles.importTitle}>Import from device</Text>
            <Pressable
              onPress={() => void runImport()}
              disabled={importSaving || importSelectedCount === 0}
              style={[styles.importHeaderBtn, (importSaving || importSelectedCount === 0) && styles.btnMuted]}>
              <Text style={styles.importHeaderBtnPrimary}>
                {importSaving ? '…' : `Add (${importSelectedCount})`}
              </Text>
            </Pressable>
            </View>
            <View style={styles.importSearchWrap}>
              <MaterialIcons name="search" size={20} color={theme.textSecondary} />
              <TextInput
                value={importSearch}
                onChangeText={setImportSearch}
                placeholder="Filter by name, phone, or email"
                placeholderTextColor={theme.textSecondary}
                style={styles.importSearchInput}
                returnKeyType="search"
              />
            </View>
          </View>
          {importLoading ? (
            <View style={styles.importListFlex}>
              <ActivityIndicator color={theme.brand} style={styles.importLoader} />
            </View>
          ) : (
            <FlatList
              data={filteredImportRows}
              keyExtractor={(item: ImportRow) => item.deviceId}
              style={styles.importListFlex}
              contentContainerStyle={styles.importList}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              ListEmptyComponent={
                <Text style={styles.empty}>No contacts on this device, or nothing matches your search.</Text>
              }
              renderItem={({ item }: { item: ImportRow }) => {
                const checked = Boolean(importSelected[item.deviceId]);
                const disabled = item.alreadyInApp;
                return (
                  <Pressable
                    onPress={() => {
                      if (disabled) return;
                      setImportSelected((s) => ({ ...s, [item.deviceId]: !s[item.deviceId] }));
                    }}
                    style={[styles.importRow, disabled && styles.importRowDisabled]}>
                    <MaterialIcons
                      name={disabled ? 'check-circle' : checked ? 'check-box' : 'check-box-outline-blank'}
                      size={24}
                      color={disabled ? theme.textSecondary : checked ? theme.brand : theme.textSecondary}
                    />
                    <View style={styles.importRowText}>
                      <Text style={styles.importRowName}>{item.name}</Text>
                      {item.phone ? <Text style={styles.importRowMeta}>{item.phone}</Text> : null}
                      {item.email ? <Text style={styles.importRowMeta}>{item.email}</Text> : null}
                      {item.alreadyInApp ? (
                        <Text style={styles.importRowBadge}>Already in app</Text>
                      ) : null}
                    </View>
                  </Pressable>
                );
              }}
            />
          )}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    topBlock: { flexShrink: 0 },
    listFlex: { flex: 1, minHeight: 0 },
    listPlaceholder: { flex: 1, minHeight: 0, justifyContent: 'center' },
    toolbar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.sm,
    },
    searchWrap: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      backgroundColor: theme.surface,
    },
    searchInput: {
      flex: 1,
      color: theme.textPrimary,
      fontSize: 16,
      paddingVertical: spacing.sm,
    },
    iconBtn: { padding: spacing.sm },
    actionRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginHorizontal: spacing.md,
      marginTop: spacing.md,
    },
    actionBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      borderRadius: radius.md,
      paddingVertical: spacing.md,
      minHeight: 48,
    },
    importBtn: {
      borderWidth: 2,
      borderColor: theme.brand,
      backgroundColor: 'transparent',
    },
    importBtnText: { color: theme.brand, fontSize: 16, fontWeight: '800' },
    primaryBtn: {
      backgroundColor: theme.brand,
    },
    primaryBtnText: { color: theme.background, fontSize: 16, fontWeight: '800' },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      marginHorizontal: spacing.md,
      marginTop: spacing.md,
      padding: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.danger,
      backgroundColor: theme.surface,
    },
    errorText: { flex: 1, color: theme.danger, fontSize: 14 },
    loader: { marginTop: spacing.xl },
    listContent: {
      padding: spacing.md,
      paddingBottom: spacing.xl,
      gap: spacing.sm,
    },
    listContentEmpty: {
      flexGrow: 1,
    },
    empty: { color: theme.textSecondary, fontSize: 15, textAlign: 'center', marginTop: spacing.xl },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
    },
    rowMain: { flex: 1, gap: 2 },
    rowTitle: { color: theme.textPrimary, fontSize: 17, fontWeight: '700' },
    rowMeta: { color: theme.textSecondary, fontSize: 14 },
    rowHint: { color: theme.brand, fontSize: 12, fontWeight: '600', marginTop: 4 },
    importSafe: { flex: 1, backgroundColor: theme.background },
    importChrome: { flexShrink: 0 },
    importListFlex: { flex: 1, minHeight: 0 },
    importHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    importTitle: {
      flex: 1,
      textAlign: 'center',
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '800',
    },
    importHeaderBtn: { padding: spacing.sm, minWidth: 72 },
    importHeaderBtnText: { color: theme.textSecondary, fontSize: 16, fontWeight: '600' },
    importHeaderBtnPrimary: { color: theme.brand, fontSize: 16, fontWeight: '800' },
    importSearchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginHorizontal: spacing.md,
      marginVertical: spacing.sm,
      paddingHorizontal: spacing.md,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      backgroundColor: theme.surface,
    },
    importSearchInput: {
      flex: 1,
      color: theme.textPrimary,
      fontSize: 16,
      paddingVertical: spacing.sm,
    },
    importLoader: { marginTop: spacing.xl },
    importList: { padding: spacing.md, paddingBottom: spacing.xl },
    importRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      paddingVertical: spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    importRowDisabled: { opacity: 0.55 },
    importRowText: { flex: 1, gap: 2 },
    importRowName: { color: theme.textPrimary, fontSize: 16, fontWeight: '700' },
    importRowMeta: { color: theme.textSecondary, fontSize: 14 },
    importRowBadge: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '700',
      marginTop: 4,
    },
    btnMuted: { opacity: 0.45 },
  });
