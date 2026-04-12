import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AddCalendarModal } from '@/components/add-calendar-modal';
import { useAuth } from '@/src/auth/auth-context';
import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import {
  deleteCalendarSubscription,
  listCalendarSubscriptions,
  syncCalendarSubscription,
  updateCalendarSubscription,
  type CalendarSubscriptionRecord,
} from '@/src/services/calendar-subscriptions-api';
import {
  getCalendarFeedUrl,
  regenerateCalendarFeedToken,
} from '@/src/services/calendar-export-api';
import {
  listAvailableHolidayCountries,
  updateSelectedHolidayCountries,
  type AvailableHolidayCountry,
} from '@/src/services/holidays-api';
import { useSubscription } from '@/src/subscription/subscription-context';
import { useRequestGeneration } from '@/src/utils/request-generation';

const MAX_HOLIDAY_COUNTRIES = 10;

function formatSyncAt(iso: string | null | undefined): string {
  if (!iso) return 'Never synced';
  try {
    return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return iso;
  }
}

export default function CalendarSettingsScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const { householdId } = useAuth();
  const { isSubscribed, backendLoaded } = useSubscription();
  const hid = (householdId && String(householdId).trim()) || '';

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [subscriptions, setSubscriptions] = useState<CalendarSubscriptionRecord[]>([]);
  const [countries, setCountries] = useState<AvailableHolidayCountry[]>([]);
  const [countrySelection, setCountrySelection] = useState<Record<string, boolean>>({});
  const [countrySearch, setCountrySearch] = useState('');
  const [savingCountries, setSavingCountries] = useState(false);

  const [feedUrl, setFeedUrl] = useState<string | null>(null);
  const [loadingFeed, setLoadingFeed] = useState(false);

  const [showAddCalendar, setShowAddCalendar] = useState(false);
  const [calendarsOpen, setCalendarsOpen] = useState(true);
  const [holidaysOpen, setHolidaysOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const [editSub, setEditSub] = useState<CalendarSubscriptionRecord | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [editName, setEditName] = useState('');
  const [editFeedUrl, setEditFeedUrl] = useState('');
  const [editColor, setEditColor] = useState('');
  const [editInterval, setEditInterval] = useState('60');
  const [editActive, setEditActive] = useState(true);

  const listReq = useRequestGeneration();

  const load = useCallback(async () => {
    if (!hid) {
      setError('Select a household first.');
      setSubscriptions([]);
      setCountries([]);
      return;
    }
    const gen = listReq.next();
    setError(null);
    try {
      const [subs, cList] = await Promise.all([
        listCalendarSubscriptions(),
        listAvailableHolidayCountries({ householdId: hid }),
      ]);
      if (!listReq.isCurrent(gen)) return;
      setSubscriptions(subs);
      setCountries(cList);
      setCountrySelection(Object.fromEntries(cList.map((c) => [c.code, c.selected])));
    } catch (e) {
      if (listReq.isCurrent(gen)) {
        setError(e instanceof Error ? e.message : 'Could not load calendar settings.');
      }
    }
  }, [hid, listReq]);

  const loadRef = useRef(load);
  loadRef.current = load;

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        setLoading(true);
        await loadRef.current();
        if (!cancelled) setLoading(false);
      })();
      return () => {
        cancelled = true;
      };
    }, [])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const selectedCountryCount = useMemo(
    () => Object.values(countrySelection).filter(Boolean).length,
    [countrySelection]
  );

  const filteredCountries = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    if (!q) return countries;
    return countries.filter((c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q));
  }, [countries, countrySearch]);

  const userCalendars = useMemo(
    () => subscriptions.filter((s) => !s.isHoliday),
    [subscriptions]
  );

  const selectedHolidayCountries = useMemo(
    () => countries.filter((c) => countrySelection[c.code]),
    [countries, countrySelection]
  );

  function toggleCountry(code: string, selected: boolean) {
    if (selected) {
      const nextCount = selectedCountryCount + (countrySelection[code] ? 0 : 1);
      if (nextCount > MAX_HOLIDAY_COUNTRIES) {
        Alert.alert(
          'Limit reached',
          `You can sync public holidays for up to ${MAX_HOLIDAY_COUNTRIES} countries. Remove one before adding another.`
        );
        return;
      }
    }
    setCountrySelection((prev) => ({ ...prev, [code]: selected }));
  }

  async function saveHolidayCountries() {
    if (!hid || savingCountries) return;
    const codes = Object.entries(countrySelection)
      .filter(([, v]) => v)
      .map(([k]) => k);
    try {
      setSavingCountries(true);
      await updateSelectedHolidayCountries(codes, { householdId: hid });
      Alert.alert('Saved', 'Holiday countries were updated. Sync may take a moment.');
      await load();
    } catch (e) {
      Alert.alert('Holidays', e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setSavingCountries(false);
    }
  }

  async function fetchFeedUrl() {
    if (!hid) return;
    setLoadingFeed(true);
    try {
      const url = await getCalendarFeedUrl({ householdId: hid });
      setFeedUrl(url);
    } catch (e) {
      Alert.alert('Feed URL', e instanceof Error ? e.message : 'Could not load feed URL.');
    } finally {
      setLoadingFeed(false);
    }
  }

  async function shareFeedUrl() {
    if (!feedUrl?.trim()) {
      Alert.alert('Feed URL', 'Load the feed URL first.');
      return;
    }
    try {
      await Share.share({
        title: 'Household calendar feed',
        message: feedUrl,
      });
    } catch {
      /* user dismissed */
    }
  }

  function confirmRegenerateToken() {
    Alert.alert(
      'Regenerate feed link?',
      'Apple Calendar, Google Calendar, and other apps using the old link will stop updating until you subscribe with the new URL.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Regenerate',
          style: 'destructive',
          onPress: () =>
            void (async () => {
              try {
                await regenerateCalendarFeedToken();
                setFeedUrl(null);
                Alert.alert('Done', 'A new feed token was generated. Load the feed URL again to copy the new link.');
              } catch (e) {
                Alert.alert('Regenerate', e instanceof Error ? e.message : 'Failed.');
              }
            })(),
        },
      ]
    );
  }

  function openAddCalendar() {
    if (backendLoaded && !isSubscribed) {
      Alert.alert(
        'Garaa+',
        'Calendar settings are included with Garaa+. Subscribe to add calendars for your household.',
        [
          { text: 'Not now', style: 'cancel' },
          {
            text: 'View plans',
            onPress: () => router.push({ pathname: '/subscribe', params: { feature: 'calendar-settings' } }),
          },
        ]
      );
      return;
    }
    setShowAddCalendar(true);
  }

  function openEditModal(sub: CalendarSubscriptionRecord) {
    setEditSub(sub);
    setEditName(sub.name);
    setEditFeedUrl(sub.feedUrl);
    setEditColor(sub.color ?? '');
    setEditInterval(String(sub.syncIntervalMinutes || 60));
    setEditActive(sub.isActive);
  }

  async function submitEdit() {
    if (!editSub || editBusy) return;
    const name = editName.trim();
    const feed = editFeedUrl.trim();
    if (!name || !feed) {
      Alert.alert('Required', 'Enter a name and ICS feed URL.');
      return;
    }
    const interval = Number.parseInt(editInterval, 10);
    if (!Number.isFinite(interval) || interval < 15 || interval > 1440) {
      Alert.alert('Sync interval', 'Use 15–1440 minutes.');
      return;
    }
    const colorRaw = editColor.trim();
    const color =
      colorRaw === '' ? null : /^#[0-9a-fA-F]{6}$/.test(colorRaw) ? colorRaw : undefined;
    if (color === undefined) {
      Alert.alert('Color', 'Use a hex color like #FF5733 or leave blank to clear.');
      return;
    }
    try {
      setEditBusy(true);
      await updateCalendarSubscription(editSub.id, {
        name,
        feedUrl: feed,
        color,
        syncIntervalMinutes: interval,
        isActive: editActive,
      });
      setEditSub(null);
      await load();
    } catch (e) {
      Alert.alert('Update', e instanceof Error ? e.message : 'Could not update.');
    } finally {
      setEditBusy(false);
    }
  }

  function subscriptionActions(sub: CalendarSubscriptionRecord) {
    Alert.alert(sub.name, undefined, [
      {
        text: 'Sync now',
        onPress: () =>
          void (async () => {
            try {
              await syncCalendarSubscription(sub.id);
              Alert.alert('Sync', 'A sync job was queued.');
              await load();
            } catch (e) {
              Alert.alert('Sync', e instanceof Error ? e.message : 'Failed.');
            }
          })(),
      },
      {
        text: 'Edit',
        onPress: () => openEditModal(sub),
      },
      {
        text: 'Delete & remove imported events',
        style: 'destructive',
        onPress: () =>
          void (async () => {
            try {
              await deleteCalendarSubscription(sub.id, { keepAppointments: false });
              await load();
            } catch (e) {
              Alert.alert('Delete', e instanceof Error ? e.message : 'Failed.');
            }
          })(),
      },
      {
        text: 'Delete but keep events',
        style: 'destructive',
        onPress: () =>
          void (async () => {
            try {
              await deleteCalendarSubscription(sub.id, { keepAppointments: true });
              await load();
            } catch (e) {
              Alert.alert('Delete', e instanceof Error ? e.message : 'Failed.');
            }
          })(),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  if (!hid) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <Text style={styles.error}>Join or select a household to manage calendar settings.</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={64}>
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={theme.textSecondary} />
          }
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled>
          {loading ? <ActivityIndicator color={theme.brand} style={styles.loader} /> : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}

          <View style={styles.titleRow}>
            <Text style={styles.h1}>Calendar settings</Text>
            <Pressable
              onPress={openAddCalendar}
              style={styles.addIconFab}
              accessibilityRole="button"
              accessibilityLabel="Add calendar">
              <MaterialIcons name="add" size={26} color="#111827" />
            </Pressable>
          </View>

          <View style={styles.glanceSection}>
            <Text style={styles.glanceLabel}>Holiday countries</Text>
            {selectedHolidayCountries.length === 0 ? (
              <Text style={styles.muted}>None selected</Text>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipScrollContent}>
                {selectedHolidayCountries.map((c) => (
                  <View key={c.code} style={styles.countryChip}>
                    <Text style={styles.countryChipText} numberOfLines={1}>
                      {c.name}
                    </Text>
                  </View>
                ))}
              </ScrollView>
            )}
          </View>

          <Pressable
            onPress={() => setCalendarsOpen((v) => !v)}
            style={styles.sectionToggle}
            accessibilityRole="button"
            accessibilityState={{ expanded: calendarsOpen }}>
            <MaterialIcons
              name={calendarsOpen ? 'expand-more' : 'chevron-right'}
              size={22}
              color={theme.textSecondary}
            />
            <Text style={styles.sectionToggleText}>Calendars</Text>
            <View style={styles.countPill}>
              <Text style={styles.countPillText}>{userCalendars.length}</Text>
            </View>
          </Pressable>
          {calendarsOpen ? (
            userCalendars.length === 0 ? (
              <Text style={styles.emptyHint}>No calendars yet. Tap + to add one.</Text>
            ) : (
              userCalendars.map((sub) => (
                <Pressable key={sub.id} onPress={() => subscriptionActions(sub)} style={styles.subCard}>
                  <View style={styles.subHeader}>
                    <Text style={styles.subName}>{sub.name}</Text>
                    <Text style={[styles.subPill, sub.isActive ? styles.subPillOn : styles.subPillOff]}>
                      {sub.isActive ? 'Active' : 'Paused'}
                    </Text>
                  </View>
                  <Text style={styles.subMeta} numberOfLines={2}>
                    {sub.feedUrl}
                  </Text>
                  <Text style={styles.subMeta}>
                    {sub.eventCount} events · last sync {formatSyncAt(sub.lastSuccessfulSyncAt ?? sub.lastSyncedAt)}
                  </Text>
                  {sub.lastSyncError ? (
                    <Text style={styles.subErr} numberOfLines={3}>
                      {sub.lastSyncError}
                    </Text>
                  ) : null}
                </Pressable>
              ))
            )
          ) : null}

          <Pressable
            onPress={() => setHolidaysOpen((v) => !v)}
            style={styles.sectionToggle}
            accessibilityRole="button"
            accessibilityState={{ expanded: holidaysOpen }}>
            <MaterialIcons
              name={holidaysOpen ? 'expand-more' : 'chevron-right'}
              size={22}
              color={theme.textSecondary}
            />
            <Text style={styles.sectionToggleText}>Public holidays</Text>
            <View style={styles.countPill}>
              <Text style={styles.countPillText}>
                {selectedCountryCount}/{MAX_HOLIDAY_COUNTRIES}
              </Text>
            </View>
          </Pressable>
          {holidaysOpen ? (
            <>
              <Text style={styles.hint}>
                Up to {MAX_HOLIDAY_COUNTRIES} countries. Holidays sync as appointments.
              </Text>
              <TextInput
                value={countrySearch}
                onChangeText={setCountrySearch}
                placeholder="Search countries…"
                placeholderTextColor={theme.textSecondary}
                style={styles.input}
              />
              {filteredCountries.map((c) => (
                <View key={c.code} style={styles.countryRow}>
                  <View style={styles.countryText}>
                    <Text style={styles.countryName}>{c.name}</Text>
                    <Text style={styles.countryCode}>{c.code}</Text>
                  </View>
                  <Switch
                    value={Boolean(countrySelection[c.code])}
                    onValueChange={(v: boolean) => toggleCountry(c.code, v)}
                    trackColor={{ false: theme.border, true: 'rgba(245, 200, 66, 0.35)' }}
                    thumbColor={countrySelection[c.code] ? theme.brand : theme.surfaceAlt}
                  />
                </View>
              ))}
              <Pressable
                onPress={() => void saveHolidayCountries()}
                disabled={savingCountries}
                style={[styles.primaryBtn, savingCountries && styles.btnDisabled]}>
                <Text style={styles.primaryBtnText}>{savingCountries ? 'Saving…' : 'Save holiday countries'}</Text>
              </Pressable>
            </>
          ) : null}

          <Pressable
            onPress={() => setExportOpen((v) => !v)}
            style={styles.sectionToggle}
            accessibilityRole="button"
            accessibilityState={{ expanded: exportOpen }}>
            <MaterialIcons
              name={exportOpen ? 'expand-more' : 'chevron-right'}
              size={22}
              color={theme.textSecondary}
            />
            <Text style={styles.sectionToggleText}>Export feed</Text>
          </Pressable>
          {exportOpen ? (
            <>
              <Text style={styles.hint}>Read-only URL for Apple, Google, or Outlook. Do not share publicly.</Text>
              <View style={styles.rowGap}>
                <Pressable
                  onPress={() => void fetchFeedUrl()}
                  disabled={loadingFeed}
                  style={[styles.secondaryBtn, loadingFeed && styles.btnDisabled]}>
                  <Text style={styles.secondaryBtnText}>{loadingFeed ? 'Loading…' : 'Load feed URL'}</Text>
                </Pressable>
                {feedUrl ? (
                  <>
                    <Text selectable style={styles.feedUrl}>
                      {feedUrl}
                    </Text>
                    <Pressable onPress={() => void shareFeedUrl()} style={styles.secondaryBtn}>
                      <Text style={styles.secondaryBtnText}>Share link</Text>
                    </Pressable>
                  </>
                ) : null}
                <Pressable onPress={confirmRegenerateToken} style={styles.dangerOutlineBtn}>
                  <Text style={styles.dangerOutlineText}>Regenerate link</Text>
                </Pressable>
              </View>
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      <AddCalendarModal
        visible={showAddCalendar}
        onRequestClose={() => setShowAddCalendar(false)}
        onSuccess={() => void load()}
        sheetTopInset={spacing.xl + spacing.md}
      />

      <Modal visible={editSub !== null} animationType="fade" transparent onRequestClose={() => !editBusy && setEditSub(null)}>
        <KeyboardAvoidingView
          style={styles.modalKav}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}>
          <View style={styles.modalBackdrop}>
            <Pressable
              style={styles.modalBackdropDismiss}
              onPress={() => !editBusy && setEditSub(null)}
              accessibilityLabel="Dismiss"
            />
            <ScrollView
              style={styles.modalScroll}
              contentContainerStyle={styles.modalScrollContent}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}
              bounces={false}
              nestedScrollEnabled>
              <View style={styles.modalCard}>
                <Text style={styles.modalTitle}>Edit subscription</Text>
                <TextInput
                  value={editName}
                  onChangeText={setEditName}
                  placeholder="Name"
                  placeholderTextColor={theme.textSecondary}
                  style={styles.input}
                />
                <TextInput
                  value={editFeedUrl}
                  onChangeText={setEditFeedUrl}
                  placeholder="Feed URL"
                  placeholderTextColor={theme.textSecondary}
                  style={styles.input}
                  autoCapitalize="none"
                />
                <TextInput
                  value={editColor}
                  onChangeText={setEditColor}
                  placeholder="Color #RRGGBB (blank to clear)"
                  placeholderTextColor={theme.textSecondary}
                  style={styles.input}
                  autoCapitalize="characters"
                />
                <TextInput
                  value={editInterval}
                  onChangeText={setEditInterval}
                  placeholder="Sync interval minutes"
                  placeholderTextColor={theme.textSecondary}
                  style={styles.input}
                  keyboardType="number-pad"
                />
                <View style={styles.switchRow}>
                  <Text style={styles.switchLabel}>Active</Text>
                  <Switch value={editActive} onValueChange={setEditActive} />
                </View>
                <View style={styles.modalActions}>
                  <Pressable onPress={() => !editBusy && setEditSub(null)} style={styles.modalCancel}>
                    <Text style={styles.modalCancelText}>Cancel</Text>
                  </Pressable>
                  <Pressable onPress={() => void submitEdit()} disabled={editBusy} style={styles.modalSave}>
                    <Text style={styles.modalSaveText}>{editBusy ? 'Saving…' : 'Save'}</Text>
                  </Pressable>
                </View>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    flex: { flex: 1 },
    content: { padding: spacing.md, paddingBottom: spacing.xl * 2, gap: spacing.sm },
    loader: { marginVertical: spacing.md },
    error: { color: theme.danger, fontSize: 14, marginBottom: spacing.sm },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      marginTop: spacing.sm,
    },
    h1: { color: theme.textPrimary, fontSize: 22, fontWeight: '800', flex: 1 },
    addIconFab: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: theme.brand,
      alignItems: 'center',
      justifyContent: 'center',
    },
    glanceSection: { marginTop: spacing.md, gap: spacing.xs },
    glanceLabel: { color: theme.textSecondary, fontSize: 12, fontWeight: '700', textTransform: 'uppercase' },
    chipScrollContent: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 2 },
    countryChip: {
      maxWidth: 200,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: radius.md,
      backgroundColor: theme.surfaceAlt,
      borderWidth: 1,
      borderColor: theme.border,
    },
    countryChipText: { color: theme.textPrimary, fontSize: 13, fontWeight: '600' },
    sectionToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginTop: spacing.lg,
      paddingVertical: spacing.sm,
    },
    sectionToggleText: { color: theme.textPrimary, fontSize: 17, fontWeight: '800', flex: 1 },
    countPill: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
      backgroundColor: theme.surfaceAlt,
      borderWidth: 1,
      borderColor: theme.border,
    },
    countPillText: { color: theme.textSecondary, fontSize: 12, fontWeight: '800' },
    emptyHint: { color: theme.textSecondary, fontSize: 14, marginTop: spacing.xs },
    hint: { color: theme.textSecondary, fontSize: 13, lineHeight: 18 },
    muted: { color: theme.textSecondary, fontSize: 14 },
    primaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: theme.brand,
      paddingVertical: 12,
      borderRadius: radius.md,
      marginTop: spacing.md,
    },
    primaryBtnText: { color: '#111827', fontWeight: '800', fontSize: 15 },
    secondaryBtn: {
      borderWidth: 2,
      borderColor: theme.brand,
      paddingVertical: 10,
      borderRadius: radius.md,
      alignItems: 'center',
    },
    secondaryBtnText: { color: theme.textPrimary, fontWeight: '800', fontSize: 14 },
    btnDisabled: { opacity: 0.6 },
    dangerOutlineBtn: {
      borderWidth: 1,
      borderColor: theme.danger,
      paddingVertical: 10,
      borderRadius: radius.md,
      alignItems: 'center',
    },
    dangerOutlineText: { color: theme.danger, fontWeight: '800', fontSize: 14 },
    rowGap: { gap: spacing.sm, marginTop: spacing.xs },
    feedUrl: {
      color: theme.textSecondary,
      fontSize: 12,
      lineHeight: 17,
      padding: spacing.sm,
      backgroundColor: theme.surfaceAlt,
      borderRadius: radius.md,
    },
    subCard: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      padding: spacing.md,
      gap: 4,
      marginTop: spacing.sm,
    },
    subHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    subName: { color: theme.textPrimary, fontSize: 16, fontWeight: '800', flex: 1 },
    subPill: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
    subPillOn: { color: '#065F46', backgroundColor: 'rgba(16, 185, 129, 0.25)' },
    subPillOff: { color: '#9CA3AF', backgroundColor: 'rgba(148, 163, 184, 0.15)' },
    subMeta: { color: theme.textSecondary, fontSize: 12 },
    subErr: { color: theme.danger, fontSize: 12, marginTop: 4 },
    input: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      borderRadius: radius.md,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: theme.textPrimary,
      marginTop: spacing.sm,
    },
    countryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    countryText: { flex: 1, minWidth: 0 },
    countryName: { color: theme.textPrimary, fontSize: 15, fontWeight: '600' },
    countryCode: { color: theme.textSecondary, fontSize: 12 },
    modalKav: {
      flex: 1,
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.55)',
    },
    /** Full-screen tap target behind the sheet; does not steal scroll gestures from the ScrollView. */
    modalBackdropDismiss: {
      ...StyleSheet.absoluteFillObject,
      zIndex: 0,
    },
    modalScroll: {
      flex: 1,
      zIndex: 1,
    },
    modalScrollContent: {
      flexGrow: 1,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.xl * 2,
      paddingBottom: spacing.xl * 3,
    },
    modalCard: {
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: theme.border,
    },
    modalTitle: { color: theme.textPrimary, fontSize: 18, fontWeight: '800', marginBottom: spacing.sm },
    modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.md },
    modalCancel: { paddingVertical: 10, paddingHorizontal: 16 },
    modalCancelText: { color: theme.textSecondary, fontWeight: '700' },
    modalSave: {
      backgroundColor: theme.brand,
      paddingVertical: 10,
      paddingHorizontal: 18,
      borderRadius: radius.md,
    },
    modalSaveText: { color: '#111827', fontWeight: '800' },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: spacing.md,
    },
    switchLabel: { color: theme.textPrimary, fontWeight: '700', fontSize: 15 },
  });
