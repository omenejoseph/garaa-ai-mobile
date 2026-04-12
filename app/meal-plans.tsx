import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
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

import { useAuth } from '@/src/auth/auth-context';
import { useAppTheme } from '@/src/design-system/theme';
import { spacing } from '@/src/design-system/tokens';
import { getApiErrorDisplayMessage, getApiValidationErrorsByField } from '@/src/utils/api-errors';
import {
  createMealPlan,
  deleteMealPlan,
  formatMealPlanDateRange,
  getMealPlan,
  listMealPlans,
  type MealPlanRecord,
  type MealRecord,
} from '@/src/services/meal-plans-api';
import { useRequestGeneration } from '@/src/utils/request-generation';

type ViewMode = 'list' | 'calendar';

type DayMealRow = { meal: MealRecord; plan: MealPlanRecord };

function startOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function localYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseLocalYmd(key: string): Date {
  const [ys, ms, ds] = key.split('-');
  const y = Number(ys);
  const mo = Number(ms) - 1;
  const d = Number(ds);
  return new Date(y, mo, d);
}

function planOverlapsMonth(plan: MealPlanRecord, month: Date): boolean {
  const y = month.getFullYear();
  const m = month.getMonth();
  const monthStart = localYmd(new Date(y, m, 1));
  const monthEnd = localYmd(new Date(y, m + 1, 0));
  return plan.startsAt <= monthEnd && plan.endsAt >= monthStart;
}

function mealTypeLabel(t: string): string {
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export default function MealPlansScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const { householdId } = useAuth();

  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [plans, setPlans] = useState<MealPlanRecord[]>([]);
  const [calendarPlans, setCalendarPlans] = useState<MealPlanRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [calendarMonth, setCalendarMonth] = useState<Date>(() => startOfMonth(startOfToday()));
  const [selectedDayKey, setSelectedDayKey] = useState<string>(() => localYmd(startOfToday()));

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createNotes, setCreateNotes] = useState('');
  const [createStarts, setCreateStarts] = useState<Date>(() => startOfToday());
  const [createEnds, setCreateEnds] = useState<Date>(() => addDays(startOfToday(), 6));
  const [showCreateStartPicker, setShowCreateStartPicker] = useState(false);
  const [showCreateEndPicker, setShowCreateEndPicker] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [deletingPlanId, setDeletingPlanId] = useState<string | null>(null);
  const [createModalFieldErrors, setCreateModalFieldErrors] = useState<Record<string, string>>({});

  const plansReq = useRequestGeneration();
  const calendarMonthRequestGen = useRef(0);
  const calendarMonthInflightRef = useRef<{ key: string; promise: Promise<void> } | null>(null);

  const loadPlans = useCallback(async (opts?: { asRefresh?: boolean }) => {
    const asRefresh = opts?.asRefresh ?? false;
    const gen = plansReq.next();
    try {
      if (asRefresh) setRefreshing(true);
      else setIsLoading(true);
      if (plansReq.isCurrent(gen)) {
        setErrorMessage(null);
      }
      const list = await listMealPlans({ perPage: 150 });
      if (!plansReq.isCurrent(gen)) return;
      const sorted = [...list].sort((a, b) => (a.startsAt < b.startsAt ? 1 : a.startsAt > b.startsAt ? -1 : 0));
      setPlans(sorted);
    } catch (error) {
      if (!plansReq.isCurrent(gen)) return;
      const message = error instanceof Error ? error.message : 'Failed to load meal plans.';
      setErrorMessage(message);
    } finally {
      if (plansReq.isCurrent(gen)) {
        if (asRefresh) setRefreshing(false);
        else setIsLoading(false);
      }
    }
  }, [plansReq]);

  const loadCalendarMonth = useCallback(async (month: Date, opts?: { quiet?: boolean }) => {
    const y = month.getFullYear();
    const mo = month.getMonth();
    const key = `${y}-${mo}`;
    const existing = calendarMonthInflightRef.current;
    if (existing?.key === key) {
      return existing.promise;
    }
    const quiet = opts?.quiet ?? false;
    const gen = ++calendarMonthRequestGen.current;

    const work = (async () => {
      try {
        if (!quiet) setCalendarLoading(true);
        if (gen === calendarMonthRequestGen.current) {
          setErrorMessage(null);
        }
        const list = await listMealPlans({ perPage: 200 });
        if (gen !== calendarMonthRequestGen.current) return;
        const overlapping = list.filter((p) => planOverlapsMonth(p, month));
        const enriched = await Promise.all(
          overlapping.map(async (p) => {
            if (p.meals.length > 0) return p;
            try {
              return await getMealPlan(p.id);
            } catch {
              return p;
            }
          })
        );
        if (gen !== calendarMonthRequestGen.current) return;
        setCalendarPlans(enriched);
      } catch (error) {
        if (gen !== calendarMonthRequestGen.current) return;
        const message = error instanceof Error ? error.message : 'Failed to load meals for this month.';
        setErrorMessage(message);
        setCalendarPlans([]);
      } finally {
        if (gen === calendarMonthRequestGen.current && !quiet) {
          setCalendarLoading(false);
        }
      }
    })();

    calendarMonthInflightRef.current = { key, promise: work };
    void work.finally(() => {
      if (calendarMonthInflightRef.current?.promise === work) {
        calendarMonthInflightRef.current = null;
      }
    });
    return work;
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!householdId) return;
      void loadPlans();
    }, [householdId, loadPlans])
  );

  useEffect(() => {
    if (viewMode !== 'calendar' || !householdId) return;
    void loadCalendarMonth(calendarMonth);
  }, [viewMode, calendarMonth, householdId, loadCalendarMonth]);

  useEffect(() => {
    if (viewMode !== 'calendar') return;
    setSelectedDayKey((prev) => {
      const sel = parseLocalYmd(prev);
      const cy = calendarMonth.getFullYear();
      const cm = calendarMonth.getMonth();
      if (sel.getFullYear() === cy && sel.getMonth() === cm) return prev;
      const today = startOfToday();
      if (today.getFullYear() === cy && today.getMonth() === cm) {
        return localYmd(today);
      }
      return localYmd(new Date(cy, cm, 1));
    });
  }, [calendarMonth, viewMode]);

  const calendarMonthDayKeys = useMemo(() => {
    const y = calendarMonth.getFullYear();
    const m = calendarMonth.getMonth();
    const monthStart = localYmd(new Date(y, m, 1));
    const monthEnd = localYmd(new Date(y, m + 1, 0));
    const set = new Set<string>();
    for (const plan of calendarPlans) {
      for (const meal of plan.meals) {
        if (meal.date >= monthStart && meal.date <= monthEnd) {
          set.add(meal.date);
        }
      }
    }
    return set;
  }, [calendarPlans, calendarMonth]);

  const mealsForSelectedCalendarDay = useMemo(() => {
    const rows: DayMealRow[] = [];
    for (const plan of calendarPlans) {
      for (const meal of plan.meals) {
        if (meal.date === selectedDayKey) {
          rows.push({ meal, plan });
        }
      }
    }
    const order: Record<string, number> = { breakfast: 0, lunch: 1, dinner: 2, snack: 3 };
    rows.sort((a, b) => (order[a.meal.type] ?? 9) - (order[b.meal.type] ?? 9) || a.meal.title.localeCompare(b.meal.title));
    return rows;
  }, [calendarPlans, selectedDayKey]);

  const calendarCells = useMemo(() => {
    const y = calendarMonth.getFullYear();
    const m = calendarMonth.getMonth();
    const firstDow = new Date(y, m, 1).getDay();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const todayKey = localYmd(new Date());
    const cells: (
      | { type: 'empty' }
      | { type: 'day'; day: number; key: string; isToday: boolean }
    )[] = [];
    for (let i = 0; i < firstDow; i++) cells.push({ type: 'empty' });
    for (let day = 1; day <= daysInMonth; day++) {
      const key = localYmd(new Date(y, m, day));
      cells.push({ type: 'day', day, key, isToday: key === todayKey });
    }
    return cells;
  }, [calendarMonth]);

  function goCalendarPrevMonth() {
    setCalendarMonth((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1));
  }

  function goCalendarNextMonth() {
    setCalendarMonth((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1));
  }

  function openCreateModal() {
    const today = startOfToday();
    setCreateName('');
    setCreateNotes('');
    setCreateStarts(today);
    setCreateEnds(addDays(today, 6));
    setCreateModalFieldErrors({});
    setShowCreateModal(true);
  }

  function confirmDeletePlanFromList(p: MealPlanRecord) {
    if (deletingPlanId) return;
    const label = p.name.trim() ? p.name.trim() : formatMealPlanDateRange(p.startsAt, p.endsAt);
    Alert.alert('Delete meal plan?', `Remove “${label}” and all its meals?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => void executeDeletePlanFromList(p.id),
      },
    ]);
  }

  async function executeDeletePlanFromList(planId: string) {
    try {
      setDeletingPlanId(planId);
      await deleteMealPlan(planId);
      await loadPlans();
      if (viewMode === 'calendar') {
        void loadCalendarMonth(calendarMonth, { quiet: true });
      }
    } catch (error) {
      Alert.alert('Delete failed', error instanceof Error ? error.message : 'Request failed.');
    } finally {
      setDeletingPlanId(null);
    }
  }

  async function handleCreate() {
    if (isCreating) return;
    const starts = localYmd(createStarts);
    const ends = localYmd(createEnds);
    if (ends < starts) {
      Alert.alert('Invalid range', 'End date must be on or after the start date.');
      return;
    }
    try {
      setIsCreating(true);
      setCreateModalFieldErrors({});
      await createMealPlan({
        name: createName.trim() ? createName.trim() : null,
        startsAt: starts,
        endsAt: ends,
        notes: createNotes.trim() || null,
      });
      setShowCreateModal(false);
      setCreateModalFieldErrors({});
      await loadPlans({ asRefresh: true });
      if (viewMode === 'calendar') {
        void loadCalendarMonth(calendarMonth, { quiet: true });
      }
    } catch (error) {
      const summary = getApiErrorDisplayMessage(error);
      const byField = getApiValidationErrorsByField(error);
      setCreateModalFieldErrors(byField);
      Alert.alert('Could not create meal plan', summary);
    } finally {
      setIsCreating(false);
    }
  }

  function renderMealRow(row: DayMealRow, keySuffix: string) {
    return (
      <Pressable
        key={`${row.meal.id}-${keySuffix}`}
        onPress={() => router.push(`/meal-plan/${row.plan.id}`)}
        style={styles.mealRow}>
        <View style={styles.mealRowMain}>
          <Text style={styles.mealRowTitle} numberOfLines={2}>
            {row.meal.title}
          </Text>
          <Text style={styles.mealRowMeta}>
            {mealTypeLabel(row.meal.type)} ·{' '}
            {row.plan.name.trim() ? row.plan.name : formatMealPlanDateRange(row.plan.startsAt, row.plan.endsAt)}
          </Text>
        </View>
        <MaterialIcons name="chevron-right" size={22} color="#6F7B9A" />
      </Pressable>
    );
  }

  if (!householdId) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <Text style={styles.centerMeta}>Join or create a household to use meal plans.</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              void loadPlans({ asRefresh: true });
              if (viewMode === 'calendar') void loadCalendarMonth(calendarMonth, { quiet: true });
            }}
            tintColor="#FCD34D"
          />
        }>
        <View style={styles.headerBlock}>
          <View style={styles.headerTopRow}>
            <View>
              <Text style={styles.pageTitle}>Meal plans</Text>
              <Text style={styles.pageSubtitle}>Weekly menus and scheduled meals</Text>
            </View>
            <View style={styles.viewToggleRow}>
              <Pressable
                onPress={() => {
                  setViewMode('list');
                  void loadPlans();
                }}
                style={[styles.viewToggleBtn, viewMode === 'list' && styles.viewToggleBtnActive]}
                accessibilityRole="button"
                accessibilityLabel="List view">
                <MaterialIcons name="view-list" size={20} color={viewMode === 'list' ? '#FCD34D' : '#6F7B9A'} />
              </Pressable>
              <Pressable
                onPress={() => {
                  setViewMode('calendar');
                  const t = startOfToday();
                  setCalendarMonth(startOfMonth(t));
                  setSelectedDayKey(localYmd(t));
                }}
                style={[styles.viewToggleBtn, viewMode === 'calendar' && styles.viewToggleBtnActive]}
                accessibilityRole="button"
                accessibilityLabel="Calendar view">
                <MaterialIcons name="calendar-month" size={20} color={viewMode === 'calendar' ? '#FCD34D' : '#6F7B9A'} />
              </Pressable>
            </View>
          </View>
          <View style={styles.headerAddRow}>
            <Pressable style={styles.addButton} onPress={openCreateModal}>
              <MaterialIcons name="add" size={16} color="#151B2E" />
              <Text style={styles.addButtonText}>Meal plan</Text>
            </Pressable>
          </View>
        </View>

        {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}
        {isLoading && viewMode === 'list' ? <Text style={styles.metaText}>Loading…</Text> : null}

        {viewMode === 'list' && !isLoading && plans.length === 0 ? (
          <Text style={styles.metaText}>No meal plans yet. Create one to get started.</Text>
        ) : null}

        {viewMode === 'list'
          ? plans.map((p) => (
              <View key={p.id} style={styles.planCardRow}>
                <Pressable
                  style={styles.planCardMain}
                  onPress={() => router.push(`/meal-plan/${p.id}`)}
                  disabled={deletingPlanId === p.id}>
                  <Text style={styles.planRangeTitle}>{formatMealPlanDateRange(p.startsAt, p.endsAt)}</Text>
                  {p.name.trim() ? <Text style={styles.planOptionalName}>{p.name}</Text> : null}
                  <Text style={styles.planMeta}>
                    {p.meals.length} meal{p.meals.length === 1 ? '' : 's'}
                  </Text>
                </Pressable>
                <Pressable
                  style={styles.planDeleteBtn}
                  onPress={() => confirmDeletePlanFromList(p)}
                  disabled={deletingPlanId === p.id}
                  accessibilityRole="button"
                  accessibilityLabel="Delete meal plan">
                  <MaterialIcons name="delete-outline" size={24} color="#F87171" />
                </Pressable>
              </View>
            ))
          : null}

        {viewMode === 'calendar' ? (
          <>
            {calendarLoading ? <Text style={styles.metaText}>Loading this month…</Text> : null}
            <View style={styles.calCard}>
              <View style={styles.calNav}>
                <Pressable onPress={goCalendarPrevMonth} style={styles.calNavBtn} accessibilityLabel="Previous month">
                  <MaterialIcons name="chevron-left" size={26} color="#CBD5E1" />
                </Pressable>
                <Text style={styles.calNavTitle} numberOfLines={1}>
                  {calendarMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
                </Text>
                <Pressable onPress={goCalendarNextMonth} style={styles.calNavBtn} accessibilityLabel="Next month">
                  <MaterialIcons name="chevron-right" size={26} color="#CBD5E1" />
                </Pressable>
              </View>
              <View style={styles.calWeekRow}>
                {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((w, i) => (
                  <Text key={`${i}-${w}`} style={styles.calWeekLabel}>
                    {w}
                  </Text>
                ))}
              </View>
              <View style={styles.calGrid}>
                {calendarCells.map((cell, idx) =>
                  cell.type === 'empty' ? (
                    <View key={`cal-empty-${idx}`} style={styles.calDayCellEmpty} />
                  ) : (
                    <Pressable
                      key={cell.key}
                      onPress={() => setSelectedDayKey(cell.key)}
                      style={[
                        styles.calDayCell,
                        cell.isToday && styles.calDayCellToday,
                        selectedDayKey === cell.key && styles.calDayCellSelected,
                      ]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: selectedDayKey === cell.key }}
                      accessibilityLabel={`Day ${cell.day}`}>
                      <Text style={styles.calDayNum}>{cell.day}</Text>
                      {calendarMonthDayKeys.has(cell.key) ? (
                        <View style={styles.calDot} />
                      ) : (
                        <View style={styles.calDotPlaceholder} />
                      )}
                    </Pressable>
                  )
                )}
              </View>
            </View>

            <Text style={styles.section}>
              {parseLocalYmd(selectedDayKey).toLocaleDateString(undefined, {
                weekday: 'long',
                month: 'long',
                day: 'numeric',
              })}
            </Text>
            {!calendarLoading && mealsForSelectedCalendarDay.length === 0 ? (
              <Text style={styles.metaText}>No meals on this day. Open a plan to add meals.</Text>
            ) : null}
            <View style={styles.calDayList}>
              {mealsForSelectedCalendarDay.map((row) => renderMealRow(row, selectedDayKey))}
            </View>
          </>
        ) : null}
      </ScrollView>

      <Modal
        animationType="fade"
        transparent
        visible={showCreateModal}
        onRequestClose={() => {
          setCreateModalFieldErrors({});
          setShowCreateModal(false);
        }}>
        <Pressable style={styles.modalBackdrop} onPress={Keyboard.dismiss}>
          <Pressable style={styles.modalCard} onPress={Keyboard.dismiss}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.modalScrollContent}>
              <Text style={styles.modalTitle}>New meal plan</Text>
              <Text style={styles.fieldLabel}>Start date</Text>
              <Pressable
                onPress={() => {
                  setShowCreateStartPicker(true);
                  setCreateModalFieldErrors((prev) => {
                    const next = { ...prev };
                    delete next.starts_at;
                    return next;
                  });
                }}
                style={[styles.dateBtn, createModalFieldErrors.starts_at ? styles.modalControlInvalid : null]}>
                <MaterialIcons name="calendar-today" size={14} color="#CBD5E1" />
                <Text style={styles.dateBtnText}>
                  {createStarts.toLocaleDateString(undefined, {
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}
                </Text>
              </Pressable>
              {showCreateStartPicker ? (
                <DateTimePicker
                  value={createStarts}
                  mode="date"
                  display="default"
                  onChange={(_e: DateTimePickerEvent, date?: Date) => {
                    if (Platform.OS === 'android') setShowCreateStartPicker(false);
                    if (date) setCreateStarts(date);
                    setCreateModalFieldErrors((prev) => {
                      const next = { ...prev };
                      delete next.starts_at;
                      return next;
                    });
                  }}
                />
              ) : null}
              {createModalFieldErrors.starts_at ? (
                <Text style={styles.modalFieldError}>{createModalFieldErrors.starts_at}</Text>
              ) : null}

              <Text style={styles.fieldLabel}>End date</Text>
              <Pressable
                onPress={() => {
                  setShowCreateEndPicker(true);
                  setCreateModalFieldErrors((prev) => {
                    const next = { ...prev };
                    delete next.ends_at;
                    return next;
                  });
                }}
                style={[styles.dateBtn, createModalFieldErrors.ends_at ? styles.modalControlInvalid : null]}>
                <MaterialIcons name="event" size={14} color="#CBD5E1" />
                <Text style={styles.dateBtnText}>
                  {createEnds.toLocaleDateString(undefined, {
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}
                </Text>
              </Pressable>
              {showCreateEndPicker ? (
                <DateTimePicker
                  value={createEnds}
                  mode="date"
                  display="default"
                  onChange={(_e: DateTimePickerEvent, date?: Date) => {
                    if (Platform.OS === 'android') setShowCreateEndPicker(false);
                    if (date) setCreateEnds(date);
                    setCreateModalFieldErrors((prev) => {
                      const next = { ...prev };
                      delete next.ends_at;
                      return next;
                    });
                  }}
                />
              ) : null}
              {createModalFieldErrors.ends_at ? (
                <Text style={styles.modalFieldError}>{createModalFieldErrors.ends_at}</Text>
              ) : null}

              <Text style={styles.fieldLabel}>Name (optional)</Text>
              <TextInput
                onChangeText={(t: string) => {
                  setCreateName(t);
                  setCreateModalFieldErrors((prev) => {
                    if (!prev.name) return prev;
                    const next = { ...prev };
                    delete next.name;
                    return next;
                  });
                }}
                placeholder="e.g. Spring break menu"
                placeholderTextColor="#6F7B9A"
                style={[styles.modalInput, createModalFieldErrors.name ? styles.modalControlInvalid : null]}
                value={createName}
              />
              {createModalFieldErrors.name ? (
                <Text style={styles.modalFieldError}>{createModalFieldErrors.name}</Text>
              ) : null}

              <Text style={styles.fieldLabel}>Notes (optional)</Text>
              <TextInput
                multiline
                onChangeText={(t: string) => {
                  setCreateNotes(t);
                  setCreateModalFieldErrors((prev) => {
                    if (!prev.notes) return prev;
                    const next = { ...prev };
                    delete next.notes;
                    return next;
                  });
                }}
                placeholder="Notes (optional)"
                placeholderTextColor="#6F7B9A"
                style={[styles.modalTextArea, createModalFieldErrors.notes ? styles.modalControlInvalid : null]}
                textAlignVertical="top"
                value={createNotes}
              />
              {createModalFieldErrors.notes ? (
                <Text style={styles.modalFieldError}>{createModalFieldErrors.notes}</Text>
              ) : null}

              {Object.entries(createModalFieldErrors)
                .filter(([k]) => !['starts_at', 'ends_at', 'name', 'notes'].includes(k))
                .map(([key, message]) => (
                  <Text key={key} style={styles.modalFieldError}>
                    {message}
                  </Text>
                ))}

              <View style={styles.modalActions}>
                <Pressable
                  style={styles.modalCancelBtn}
                  onPress={() => {
                    setCreateModalFieldErrors({});
                    setShowCreateModal(false);
                    setShowCreateStartPicker(false);
                    setShowCreateEndPicker(false);
                  }}>
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </Pressable>
                <Pressable style={styles.modalAddBtn} onPress={() => void handleCreate()} disabled={isCreating}>
                  <Text style={styles.modalAddText}>{isCreating ? 'Saving…' : 'Create'}</Text>
                </Pressable>
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

function makeStyles(theme: ReturnType<typeof useAppTheme>) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: '#0B0F17' },
    scrollContent: { padding: spacing.md, paddingBottom: spacing.xl * 2 },
    centerMeta: {
      color: '#8E95B0',
      padding: spacing.lg,
      textAlign: 'center',
    },
    headerBlock: {
      marginBottom: spacing.md,
    },
    headerTopRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    pageTitle: {
      color: theme.textPrimary,
      fontSize: 24,
      fontWeight: '800',
    },
    pageSubtitle: {
      color: '#8E95B0',
      fontSize: 14,
      marginTop: 4,
    },
    viewToggleRow: {
      flexDirection: 'row',
      borderRadius: 12,
      borderWidth: 1,
      borderColor: '#25324A',
      overflow: 'hidden',
    },
    viewToggleBtn: {
      paddingHorizontal: 12,
      paddingVertical: 10,
      backgroundColor: '#141C33',
    },
    viewToggleBtnActive: {
      backgroundColor: 'rgba(252, 211, 77, 0.14)',
    },
    headerAddRow: {
      marginTop: spacing.sm,
    },
    addButton: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: '#FCD34D',
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 12,
    },
    addButtonText: {
      color: '#151B2E',
      fontWeight: '800',
      fontSize: 14,
    },
    errorText: {
      color: theme.danger,
      marginBottom: spacing.sm,
      fontSize: 13,
    },
    metaText: {
      color: '#8E95B0',
      marginBottom: spacing.sm,
      fontSize: 14,
    },
    planCardRow: {
      flexDirection: 'row',
      alignItems: 'stretch',
      borderRadius: 14,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      marginBottom: spacing.sm,
      overflow: 'hidden',
    },
    planCardMain: {
      flex: 1,
      padding: spacing.md,
      paddingRight: spacing.xs,
    },
    planDeleteBtn: {
      justifyContent: 'center',
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.md,
    },
    planRangeTitle: {
      color: theme.textPrimary,
      fontSize: 17,
      fontWeight: '800',
    },
    planOptionalName: {
      color: '#B7C3E0',
      fontSize: 14,
      marginTop: 6,
    },
    planMeta: {
      color: '#6F7B9A',
      fontSize: 12,
      marginTop: 8,
      fontWeight: '700',
    },
    section: {
      color: theme.textPrimary,
      fontSize: 17,
      fontWeight: '800',
      marginTop: spacing.sm,
      marginBottom: spacing.xs,
    },
    mealRow: {
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: 12,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#10182D',
      paddingVertical: 12,
      paddingHorizontal: spacing.sm,
      marginBottom: spacing.xs,
    },
    mealRowMain: { flex: 1 },
    mealRowTitle: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '700',
    },
    mealRowMeta: {
      color: '#6F7B9A',
      fontSize: 12,
      marginTop: 4,
    },
    calCard: {
      borderRadius: 16,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      padding: spacing.sm,
      marginBottom: spacing.md,
    },
    calNav: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.sm,
    },
    calNavBtn: {
      padding: 4,
      minWidth: 36,
      alignItems: 'center',
    },
    calNavTitle: {
      flex: 1,
      textAlign: 'center',
      color: theme.textPrimary,
      fontSize: 17,
      fontWeight: '800',
    },
    calWeekRow: {
      flexDirection: 'row',
      marginBottom: 4,
    },
    calWeekLabel: {
      width: '14.28%',
      textAlign: 'center',
      color: '#6F7B9A',
      fontSize: 11,
      fontWeight: '700',
    },
    calGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
    },
    calDayCellEmpty: {
      width: '14.28%',
      paddingVertical: 8,
    },
    calDayCell: {
      width: '14.28%',
      aspectRatio: 1,
      maxHeight: 52,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 10,
      marginBottom: 4,
    },
    calDayCellToday: {
      borderWidth: 1,
      borderColor: '#FCD34D',
    },
    calDayCellSelected: {
      backgroundColor: 'rgba(252, 211, 77, 0.18)',
    },
    calDayNum: {
      color: theme.textPrimary,
      fontSize: 14,
      fontWeight: '700',
    },
    calDot: {
      width: 5,
      height: 5,
      borderRadius: 3,
      backgroundColor: '#34D399',
      marginTop: 3,
    },
    calDotPlaceholder: {
      height: 8,
      marginTop: 3,
    },
    calDayList: {
      gap: spacing.xs,
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(2, 6, 23, 0.74)',
      justifyContent: 'center',
      padding: spacing.md,
    },
    modalCard: {
      borderRadius: 18,
      borderWidth: 1,
      borderColor: '#28314A',
      backgroundColor: '#0C1324',
      padding: spacing.md,
      maxHeight: '88%',
    },
    modalScrollContent: {
      gap: spacing.sm,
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
    modalTextArea: {
      minHeight: 72,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#0F1527',
      color: '#F0F2F8',
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    fieldLabel: {
      color: '#8E95B0',
      fontSize: 12,
      fontWeight: '700',
      marginTop: 2,
    },
    modalFieldError: {
      color: theme.danger,
      fontSize: 12,
      lineHeight: 17,
      marginTop: 6,
      fontWeight: '600',
    },
    modalControlInvalid: {
      borderColor: theme.danger,
    },
    dateBtn: {
      height: 40,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingHorizontal: 8,
    },
    dateBtnText: {
      color: '#CBD5E1',
      fontSize: 12,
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
}
