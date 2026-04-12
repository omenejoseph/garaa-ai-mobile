import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  type LayoutChangeEvent,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/auth-context';
import { APP_DISPLAY_NAME } from '@/src/design-system/branding';
import { useAppTheme } from '@/src/design-system/theme';
import { spacing } from '@/src/design-system/tokens';
import {
  addMealsToPlan,
  deleteMealPlan,
  formatMealPlanDateRange,
  getMealPlan,
  removeMealFromPlan,
  updateMealPlan,
  type MealPlanRecord,
  type MealRecord,
  type MealType,
} from '@/src/services/meal-plans-api';
import { navigateBackOrReplace } from '@/src/navigation/navigate-back-or-replace';
import { useRequestGeneration } from '@/src/utils/request-generation';

const MEAL_TYPES: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];

function startOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function localYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseLocalYmd(key: string): Date {
  const [ys, ms, ds] = key.split('-');
  return new Date(Number(ys), Number(ms) - 1, Number(ds));
}

function mealTypeLabel(t: string): string {
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function addDaysLocal(d: Date, n: number): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() + n);
  return x;
}

function enumeratePlanDays(startYmd: string, endYmd: string): { ymd: string; d: Date }[] {
  const out: { ymd: string; d: Date }[] = [];
  let cur = parseLocalYmd(startYmd);
  const end = parseLocalYmd(endYmd);
  while (cur <= end) {
    out.push({
      ymd: localYmd(cur),
      d: new Date(cur.getFullYear(), cur.getMonth(), cur.getDate()),
    });
    cur = addDaysLocal(cur, 1);
  }
  return out;
}

export default function MealPlanDetailScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const navigation = useNavigation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { householdId } = useAuth();

  const [plan, setPlan] = useState<MealPlanRecord | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [draftName, setDraftName] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [draftStarts, setDraftStarts] = useState<Date>(startOfToday());
  const [draftEnds, setDraftEnds] = useState<Date>(startOfToday());
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);
  const [isSavingPlan, setIsSavingPlan] = useState(false);

  const [planDetailsOpen, setPlanDetailsOpen] = useState(false);
  const [selectedDayYmd, setSelectedDayYmd] = useState<string | null>(null);
  const dayStripRef = useRef<ScrollView>(null);
  const dayTabPositions = useRef<Record<string, number>>({});

  const [showAddMeal, setShowAddMeal] = useState(false);
  const [mealTitle, setMealTitle] = useState('');
  const [mealRecipe, setMealRecipe] = useState('');
  const [mealNotes, setMealNotes] = useState('');
  const [mealType, setMealType] = useState<MealType>('dinner');
  const [isAddingMeal, setIsAddingMeal] = useState(false);
  const [removingMealId, setRemovingMealId] = useState<string | null>(null);
  const [isDeletingPlan, setIsDeletingPlan] = useState(false);

  const planIdRef = useRef(id);
  planIdRef.current = typeof id === 'string' ? id : '';
  const detailReq = useRequestGeneration();

  const refresh = useCallback(async () => {
    if (!id || typeof id !== 'string') {
      setLoadError('Missing meal plan.');
      setIsLoading(false);
      setPlan(null);
      return;
    }
    const targetId = id;
    const gen = detailReq.next();
    setIsLoading(true);
    if (detailReq.isCurrent(gen)) {
      setLoadError(null);
    }
    try {
      const row = await getMealPlan(targetId);
      if (!detailReq.isCurrent(gen) || planIdRef.current !== targetId) return;
      setPlan(row);
      setDraftName(row.name ?? '');
      setDraftNotes(row.notes ?? '');
      setDraftStarts(parseLocalYmd(row.startsAt));
      setDraftEnds(parseLocalYmd(row.endsAt));
    } catch (e) {
      if (!detailReq.isCurrent(gen) || planIdRef.current !== targetId) return;
      setPlan(null);
      setLoadError(e instanceof Error ? e.message : 'Could not load meal plan.');
    } finally {
      if (detailReq.isCurrent(gen) && planIdRef.current === targetId) {
        setIsLoading(false);
      }
    }
  }, [id, detailReq]);

  useFocusEffect(
    useCallback(() => {
      if (!householdId) return;
      void refresh();
    }, [householdId, refresh])
  );

  useLayoutEffect(() => {
    if (!plan) {
      navigation.setOptions({ title: 'Meal plan' });
      return;
    }
    const title =
      plan.name.trim() ? plan.name.trim() : formatMealPlanDateRange(plan.startsAt, plan.endsAt);
    navigation.setOptions({ title });
  }, [navigation, plan]);

  const planDays = useMemo(() => {
    if (!plan) return [];
    return enumeratePlanDays(plan.startsAt, plan.endsAt);
  }, [plan]);

  useEffect(() => {
    if (!plan || planDays.length === 0) return;
    const todayKey = localYmd(startOfToday());
    const todayInPlan = planDays.some((x) => x.ymd === todayKey);
    setSelectedDayYmd((prev) => {
      if (prev && planDays.some((x) => x.ymd === prev)) return prev;
      return todayInPlan ? todayKey : planDays[0].ymd;
    });
  }, [plan, planDays]);

  useEffect(() => {
    if (!selectedDayYmd) return;
    const x = dayTabPositions.current[selectedDayYmd];
    if (x === undefined) return;
    dayStripRef.current?.scrollTo({ x: Math.max(0, x - 48), animated: true });
  }, [selectedDayYmd]);

  const sortedMealsForDay = useMemo(() => {
    if (!plan || !selectedDayYmd) return [];
    const order: Record<string, number> = { breakfast: 0, lunch: 1, dinner: 2, snack: 3 };
    return plan.meals
      .filter((m) => m.date === selectedDayYmd)
      .sort((a, b) => (order[a.type] ?? 9) - (order[b.type] ?? 9) || a.title.localeCompare(b.title));
  }, [plan, selectedDayYmd]);

  const selectedDayDate = selectedDayYmd ? parseLocalYmd(selectedDayYmd) : null;

  const isDirty = useMemo(() => {
    if (!plan) return false;
    return (
      draftName.trim() !== plan.name.trim() ||
      (draftNotes.trim() || '') !== (plan.notes ?? '') ||
      localYmd(draftStarts) !== plan.startsAt ||
      localYmd(draftEnds) !== plan.endsAt
    );
  }, [plan, draftName, draftNotes, draftStarts, draftEnds]);

  async function savePlan() {
    if (!plan || !id || isSavingPlan) return;
    const starts = localYmd(draftStarts);
    const ends = localYmd(draftEnds);
    if (ends < starts) {
      Alert.alert('Invalid range', 'End date must be on or after the start date.');
      return;
    }
    try {
      setIsSavingPlan(true);
      const updated = await updateMealPlan(id, {
        name: draftName.trim() ? draftName.trim() : null,
        notes: draftNotes.trim() || null,
        startsAt: starts,
        endsAt: ends,
      });
      setPlan(updated);
    } catch (e) {
      Alert.alert('Save failed', e instanceof Error ? e.message : 'Request failed.');
    } finally {
      setIsSavingPlan(false);
    }
  }

  function openAddMeal() {
    if (!plan || !selectedDayYmd) return;
    setMealType('dinner');
    setMealTitle('');
    setMealRecipe('');
    setMealNotes('');
    setShowAddMeal(true);
  }

  async function submitAddMeal() {
    if (!plan || !id || !selectedDayYmd || isAddingMeal) return;
    const title = mealTitle.trim();
    if (!title) {
      Alert.alert('Title required', 'Enter something for this meal.');
      return;
    }
    const dateStr = selectedDayYmd;
    if (dateStr < plan.startsAt || dateStr > plan.endsAt) {
      Alert.alert('Date out of range', 'Pick a day in the strip above.');
      return;
    }
    try {
      setIsAddingMeal(true);
      const added = await addMealsToPlan(id, [
        {
          date: dateStr,
          type: mealType,
          title,
          recipe: mealRecipe.trim() || null,
          notes: mealNotes.trim() || null,
        },
      ]);
      setPlan((prev) => {
        if (!prev) return prev;
        const nextMeals = [...prev.meals, ...added];
        return { ...prev, meals: nextMeals };
      });
      setShowAddMeal(false);
    } catch (e) {
      Alert.alert('Could not add meal', e instanceof Error ? e.message : 'Request failed.');
    } finally {
      setIsAddingMeal(false);
    }
  }

  function confirmRemoveMeal(meal: MealRecord) {
    if (!id || removingMealId) return;
    Alert.alert('Remove meal?', `Remove “${meal.title}”?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => void removeMeal(meal),
      },
    ]);
  }

  async function removeMeal(meal: MealRecord) {
    if (!id) return;
    try {
      setRemovingMealId(meal.id);
      await removeMealFromPlan(id, meal.id);
      setPlan((prev) =>
        prev ? { ...prev, meals: prev.meals.filter((m) => m.id !== meal.id) } : prev
      );
    } catch (e) {
      Alert.alert('Remove failed', e instanceof Error ? e.message : 'Request failed.');
    } finally {
      setRemovingMealId(null);
    }
  }

  function confirmDeletePlan() {
    if (!plan || !id || isDeletingPlan) return;
    const label = plan.name.trim() ? plan.name.trim() : formatMealPlanDateRange(plan.startsAt, plan.endsAt);
    Alert.alert('Delete meal plan?', `This removes all meals for ${label}.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => void deletePlan(),
      },
    ]);
  }

  async function deletePlan() {
    if (!id) return;
    try {
      setIsDeletingPlan(true);
      await deleteMealPlan(id);
      navigateBackOrReplace(router, { navigation, fallback: '/meal-plans' });
    } catch (e) {
      Alert.alert('Delete failed', e instanceof Error ? e.message : 'Request failed.');
    } finally {
      setIsDeletingPlan(false);
    }
  }

  const openMealPlanAssistant = useCallback(() => {
    if (!id || typeof id !== 'string') return;
    router.push({
      pathname: '/assistant',
      params: {
        mealPlanId: id,
        fresh: '1',
        auto: '1',
        session: String(Date.now()),
      },
    });
  }, [id, router]);

  if (!householdId) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <Text style={styles.centerMeta}>Join a household to manage meal plans.</Text>
      </SafeAreaView>
    );
  }

  if (isLoading) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ActivityIndicator color="#FCD34D" style={{ marginTop: spacing.lg }} />
      </SafeAreaView>
    );
  }

  if (loadError || !plan) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <Text style={styles.errorText}>{loadError ?? 'Meal plan not found.'}</Text>
        <Pressable style={styles.retryBtn} onPress={() => void refresh()}>
          <Text style={styles.retryText}>Try again</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  const todayKey = localYmd(startOfToday());

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Pressable
          onPress={() => setPlanDetailsOpen((o) => !o)}
          style={styles.planDetailsToggle}
          accessibilityRole="button"
          accessibilityLabel={planDetailsOpen ? 'Hide plan details' : 'Show plan details'}>
          <View style={styles.planDetailsToggleText}>
            <Text style={styles.planDetailsToggleTitle}>Plan details</Text>
            <Text style={styles.planDetailsToggleHint}>
              {planDetailsOpen ? 'Hide dates and optional name' : 'Dates, optional name, notes, delete plan'}
            </Text>
          </View>
          <MaterialIcons
            name={planDetailsOpen ? 'expand-less' : 'expand-more'}
            size={28}
            color="#B7C3E0"
          />
        </Pressable>

        {!planDetailsOpen ? (
          <>
            <View style={styles.planRangeBanner}>
              <Text style={styles.planRangeBannerRange}>{formatMealPlanDateRange(plan.startsAt, plan.endsAt)}</Text>
              {plan.name.trim() ? <Text style={styles.planRangeBannerName}>{plan.name.trim()}</Text> : null}
            </View>
            <Pressable
              style={[styles.deletePlanQuickBtn, isDeletingPlan && styles.primaryBtnDisabled]}
              onPress={confirmDeletePlan}
              disabled={isDeletingPlan}
              accessibilityRole="button"
              accessibilityLabel="Delete meal plan">
              <MaterialIcons name="delete-outline" size={20} color="#F87171" />
              <Text style={styles.deletePlanQuickText}>Delete meal plan</Text>
            </Pressable>
          </>
        ) : null}

        {planDetailsOpen ? (
          <View style={styles.card}>
            <Text style={styles.inputLabel}>Start</Text>
            <Pressable onPress={() => setShowStartPicker(true)} style={styles.dateBtn}>
              <MaterialIcons name="calendar-today" size={14} color="#CBD5E1" />
              <Text style={styles.dateBtnText}>
                {draftStarts.toLocaleDateString(undefined, {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </Text>
            </Pressable>
            {showStartPicker ? (
              <DateTimePicker
                value={draftStarts}
                mode="date"
                display="default"
                onChange={(_e: DateTimePickerEvent, d?: Date) => {
                  if (Platform.OS === 'android') setShowStartPicker(false);
                  if (d) setDraftStarts(d);
                }}
              />
            ) : null}

            <Text style={styles.inputLabel}>End</Text>
            <Pressable onPress={() => setShowEndPicker(true)} style={styles.dateBtn}>
              <MaterialIcons name="event" size={14} color="#CBD5E1" />
              <Text style={styles.dateBtnText}>
                {draftEnds.toLocaleDateString(undefined, {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </Text>
            </Pressable>
            {showEndPicker ? (
              <DateTimePicker
                value={draftEnds}
                mode="date"
                display="default"
                onChange={(_e: DateTimePickerEvent, d?: Date) => {
                  if (Platform.OS === 'android') setShowEndPicker(false);
                  if (d) setDraftEnds(d);
                }}
              />
            ) : null}

            <Text style={styles.inputLabel}>Name (optional)</Text>
            <TextInput
              onChangeText={setDraftName}
              placeholder="Add a label if you like"
              placeholderTextColor="#6F7B9A"
              style={styles.input}
              value={draftName}
            />

            <Text style={styles.inputLabel}>Notes</Text>
            <TextInput
              multiline
              onChangeText={setDraftNotes}
              placeholder="Optional notes"
              placeholderTextColor="#6F7B9A"
              style={styles.textArea}
              textAlignVertical="top"
              value={draftNotes}
            />

            <Pressable
              style={[styles.primaryBtn, !isDirty && styles.primaryBtnDisabled]}
              onPress={() => void savePlan()}
              disabled={!isDirty || isSavingPlan}>
              <Text style={styles.primaryBtnText}>{isSavingPlan ? 'Saving…' : 'Save plan'}</Text>
            </Pressable>

            <Pressable
              style={[styles.dangerBtn, isDeletingPlan && styles.primaryBtnDisabled]}
              onPress={confirmDeletePlan}
              disabled={isDeletingPlan}>
              <Text style={styles.dangerBtnText}>{isDeletingPlan ? 'Deleting…' : 'Delete meal plan'}</Text>
            </Pressable>
          </View>
        ) : null}

        <Pressable
          style={styles.planWithAiBtn}
          onPress={openMealPlanAssistant}
          accessibilityRole="button"
          accessibilityLabel={`Plan meals with ${APP_DISPLAY_NAME}`}>
          <MaterialIcons name="smart-toy" size={22} color="#111827" />
          <View style={styles.planWithAiTextCol}>
            <Text style={styles.planWithAiTitle}>Plan with {APP_DISPLAY_NAME}</Text>
            <Text style={styles.planWithAiSubtitle}>
              Opens the assistant with this plan’s dates and meals so it can suggest menus and add items.
            </Text>
          </View>
          <MaterialIcons name="chevron-right" size={22} color="#6F7B9A" />
        </Pressable>

        <Text style={[styles.sectionLabel, styles.mealsSectionLabel]}>Meals by day</Text>
        <Text style={styles.dayStripHelp}>Tap a day, then add breakfast, lunch, or dinner for that date.</Text>

        <ScrollView
          ref={dayStripRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.dayStripContent}
          style={styles.dayStrip}>
          {planDays.map(({ ymd, d }) => {
            const selected = ymd === selectedDayYmd;
            const isToday = ymd === todayKey;
            return (
              <Pressable
                key={ymd}
                onLayout={(e: LayoutChangeEvent) => {
                  dayTabPositions.current[ymd] = e.nativeEvent.layout.x;
                }}
                onPress={() => setSelectedDayYmd(ymd)}
                style={[
                  styles.dayTab,
                  selected && styles.dayTabSelected,
                  isToday && !selected && styles.dayTabToday,
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`${d.toLocaleDateString(undefined, { weekday: 'long' })}, ${d.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}`}>
                <Text style={[styles.dayTabWeekday, selected && styles.dayTabWeekdaySelected]}>
                  {d.toLocaleDateString(undefined, { weekday: 'short' })}
                </Text>
                <Text style={[styles.dayTabDate, selected && styles.dayTabDateSelected]}>
                  {d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.mealsHeader}>
          <View style={styles.mealsTitleBlock}>
            <Text style={styles.selectedDayTitle}>
              {selectedDayDate
                ? selectedDayDate.toLocaleDateString(undefined, {
                    weekday: 'long',
                    month: 'long',
                    day: 'numeric',
                  })
                : '—'}
            </Text>
            {selectedDayYmd === todayKey ? <Text style={styles.todayPill}>Today</Text> : null}
          </View>
          <Pressable
            style={[styles.smallAddBtn, !selectedDayYmd && styles.primaryBtnDisabled]}
            onPress={openAddMeal}
            disabled={!selectedDayYmd}>
            <MaterialIcons name="add" size={18} color="#151B2E" />
            <Text style={styles.smallAddText}>Add meal</Text>
          </Pressable>
        </View>

        {sortedMealsForDay.length === 0 ? (
          <Text style={styles.meta}>No meals on this day yet.</Text>
        ) : null}

        {sortedMealsForDay.map((meal) => (
          <View key={meal.id} style={styles.mealCard}>
            <Pressable
              style={styles.mealCardPressable}
              onPress={() => router.push(`/meal/${plan.id}/${meal.id}`)}
              accessibilityRole="button"
              accessibilityLabel={`Open meal ${meal.title}`}>
              <View style={styles.mealCardMain}>
                <Text style={styles.mealTitle}>{meal.title}</Text>
                <Text style={styles.mealMeta}>{mealTypeLabel(meal.type)} · Groceries & details</Text>
                {meal.recipe ? <Text style={styles.mealBody}>Recipe: {meal.recipe}</Text> : null}
                {meal.notes ? <Text style={styles.mealBody}>{meal.notes}</Text> : null}
              </View>
            </Pressable>
            <Pressable
              onPress={() => confirmRemoveMeal(meal)}
              disabled={removingMealId === meal.id}
              style={styles.iconBtn}
              accessibilityLabel="Remove meal">
              <MaterialIcons name="delete-outline" size={22} color="#F87171" />
            </Pressable>
          </View>
        ))}
      </ScrollView>

      <Modal animationType="fade" transparent visible={showAddMeal} onRequestClose={() => setShowAddMeal(false)}>
        <Pressable style={styles.modalBackdrop} onPress={Keyboard.dismiss}>
          <Pressable style={styles.modalCard} onPress={Keyboard.dismiss}>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.modalScroll}>
              <Text style={styles.modalTitle}>Add meal</Text>
              {selectedDayDate ? (
                <View style={styles.modalDateBanner}>
                  <MaterialIcons name="event" size={18} color="#FCD34D" />
                  <Text style={styles.modalDateBannerText}>
                    {selectedDayDate.toLocaleDateString(undefined, {
                      weekday: 'long',
                      month: 'long',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </Text>
                </View>
              ) : null}

              <Text style={styles.inputLabel}>Type</Text>
              <View style={styles.typeRow}>
                {MEAL_TYPES.map((t) => (
                  <Pressable
                    key={t}
                    onPress={() => setMealType(t)}
                    style={[styles.typeChip, mealType === t && styles.typeChipActive]}>
                    <Text style={[styles.typeChipText, mealType === t && styles.typeChipTextActive]}>
                      {mealTypeLabel(t)}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <TextInput
                onChangeText={setMealTitle}
                placeholder="Title (e.g. Pasta night)"
                placeholderTextColor="#6F7B9A"
                style={styles.input}
                value={mealTitle}
              />
              <TextInput
                onChangeText={setMealRecipe}
                placeholder="Recipe link or notes (optional)"
                placeholderTextColor="#6F7B9A"
                style={styles.input}
                value={mealRecipe}
              />
              <TextInput
                multiline
                onChangeText={setMealNotes}
                placeholder="Extra notes (optional)"
                placeholderTextColor="#6F7B9A"
                style={styles.textArea}
                textAlignVertical="top"
                value={mealNotes}
              />

              <View style={styles.modalActions}>
                <Pressable
                  style={styles.modalCancelBtn}
                  onPress={() => {
                    setShowAddMeal(false);
                  }}>
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </Pressable>
                <Pressable style={styles.modalAddBtn} onPress={() => void submitAddMeal()} disabled={isAddingMeal}>
                  <Text style={styles.modalAddText}>{isAddingMeal ? 'Adding…' : 'Add meal'}</Text>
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
    scroll: { padding: spacing.md, paddingBottom: spacing.xl * 2 },
    centerMeta: {
      color: '#8E95B0',
      padding: spacing.lg,
      textAlign: 'center',
    },
    errorText: {
      color: theme.danger,
      padding: spacing.md,
      fontSize: 15,
    },
    retryBtn: {
      alignSelf: 'center',
      marginTop: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: 10,
      borderRadius: 10,
      backgroundColor: '#FCD34D',
    },
    retryText: {
      color: '#111827',
      fontWeight: '800',
    },
    sectionLabel: {
      color: '#8E95B0',
      fontSize: 12,
      fontWeight: '800',
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      marginBottom: spacing.xs,
    },
    mealsSectionLabel: {
      marginTop: spacing.sm,
    },
    planDetailsToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.xs,
      marginBottom: spacing.xs,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
    },
    planDetailsToggleText: {
      flex: 1,
      marginRight: spacing.sm,
    },
    planDetailsToggleTitle: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '800',
    },
    planDetailsToggleHint: {
      color: '#6F7B9A',
      fontSize: 12,
      marginTop: 4,
    },
    planRangeBanner: {
      borderRadius: 12,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
      marginBottom: spacing.md,
      gap: 4,
    },
    planRangeBannerRange: {
      color: theme.textPrimary,
      fontSize: 17,
      fontWeight: '800',
    },
    planRangeBannerName: {
      color: '#B7C3E0',
      fontSize: 14,
      fontWeight: '600',
    },
    deletePlanQuickBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      marginBottom: spacing.md,
      paddingVertical: 12,
      paddingHorizontal: spacing.md,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: 'rgba(248, 113, 113, 0.45)',
      backgroundColor: 'rgba(248, 113, 113, 0.06)',
    },
    deletePlanQuickText: {
      color: '#F87171',
      fontSize: 14,
      fontWeight: '800',
    },
    planWithAiBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      marginBottom: spacing.md,
      paddingVertical: 14,
      paddingHorizontal: spacing.md,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: 'rgba(252, 211, 77, 0.45)',
      backgroundColor: 'rgba(252, 211, 77, 0.12)',
    },
    planWithAiTextCol: {
      flex: 1,
    },
    planWithAiTitle: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '800',
    },
    planWithAiSubtitle: {
      color: '#6F7B9A',
      fontSize: 13,
      marginTop: 4,
      lineHeight: 18,
    },
    dayStrip: {
      marginBottom: spacing.md,
      marginHorizontal: -spacing.xs,
    },
    dayStripContent: {
      paddingHorizontal: spacing.xs,
      gap: 8,
      paddingVertical: 4,
    },
    dayStripHelp: {
      color: '#6F7B9A',
      fontSize: 13,
      marginBottom: spacing.sm,
      lineHeight: 18,
    },
    dayTab: {
      minWidth: 56,
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: '#2A3552',
      backgroundColor: '#10182D',
      alignItems: 'center',
    },
    dayTabSelected: {
      borderColor: '#FCD34D',
      backgroundColor: 'rgba(252, 211, 77, 0.18)',
    },
    dayTabToday: {
      borderColor: 'rgba(52, 211, 153, 0.45)',
    },
    dayTabWeekday: {
      color: '#8E95B0',
      fontSize: 11,
      fontWeight: '800',
      textTransform: 'uppercase',
    },
    dayTabWeekdaySelected: {
      color: '#FCD34D',
    },
    dayTabDate: {
      color: theme.textPrimary,
      fontSize: 13,
      fontWeight: '800',
      marginTop: 4,
    },
    dayTabDateSelected: {
      color: theme.textPrimary,
    },
    mealsTitleBlock: {
      flex: 1,
      marginRight: spacing.sm,
    },
    selectedDayTitle: {
      color: theme.textPrimary,
      fontSize: 18,
      fontWeight: '800',
    },
    todayPill: {
      alignSelf: 'flex-start',
      marginTop: 6,
      fontSize: 11,
      fontWeight: '800',
      color: '#34D399',
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    card: {
      borderRadius: 14,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      padding: spacing.md,
      marginBottom: spacing.md,
      gap: spacing.xs,
    },
    inputLabel: {
      color: '#8E95B0',
      fontSize: 12,
      fontWeight: '700',
      marginTop: spacing.xs,
    },
    input: {
      height: 42,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#0F1527',
      color: '#F0F2F8',
      paddingHorizontal: 12,
    },
    textArea: {
      minHeight: 72,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#0F1527',
      color: '#F0F2F8',
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    dateBtn: {
      height: 40,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#10182D',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    dateBtnText: {
      color: '#CBD5E1',
      fontSize: 12,
      fontWeight: '700',
    },
    primaryBtn: {
      marginTop: spacing.sm,
      backgroundColor: '#FCD34D',
      borderRadius: 10,
      paddingVertical: 12,
      alignItems: 'center',
    },
    primaryBtnDisabled: {
      opacity: 0.45,
    },
    primaryBtnText: {
      color: '#111827',
      fontWeight: '800',
    },
    mealsHeader: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      marginBottom: spacing.sm,
    },
    smallAddBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: '#FCD34D',
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 10,
    },
    smallAddText: {
      color: '#151B2E',
      fontWeight: '800',
      fontSize: 13,
    },
    meta: {
      color: '#6F7B9A',
      marginBottom: spacing.sm,
      fontSize: 14,
    },
    mealCard: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      borderRadius: 12,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#10182D',
      padding: spacing.sm,
      marginBottom: spacing.sm,
    },
    mealCardPressable: { flex: 1 },
    mealCardMain: { flex: 1 },
    mealTitle: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '700',
    },
    mealMeta: {
      color: '#6F7B9A',
      fontSize: 12,
      marginTop: 4,
    },
    mealBody: {
      color: '#B7C3E0',
      fontSize: 14,
      marginTop: 6,
      lineHeight: 20,
    },
    iconBtn: {
      padding: 6,
    },
    dangerBtn: {
      marginTop: spacing.md,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: 'rgba(248, 113, 113, 0.5)',
      paddingVertical: 12,
      alignItems: 'center',
    },
    dangerBtnText: {
      color: '#F87171',
      fontWeight: '800',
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
      maxHeight: '90%',
    },
    modalScroll: {
      gap: spacing.sm,
    },
    modalTitle: {
      color: theme.textPrimary,
      fontSize: 17,
      fontWeight: '800',
    },
    modalDateBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: 10,
      backgroundColor: 'rgba(252, 211, 77, 0.1)',
      borderWidth: 1,
      borderColor: 'rgba(252, 211, 77, 0.25)',
    },
    modalDateBannerText: {
      flex: 1,
      color: '#E2E8F0',
      fontSize: 14,
      fontWeight: '700',
    },
    typeRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    typeChip: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: '#2A3552',
      backgroundColor: '#10182D',
    },
    typeChipActive: {
      borderColor: '#FCD34D',
      backgroundColor: 'rgba(252, 211, 77, 0.15)',
    },
    typeChipText: {
      color: '#B7C3E0',
      fontSize: 12,
      fontWeight: '700',
    },
    typeChipTextActive: {
      color: '#FCD34D',
    },
    modalActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: spacing.sm,
      marginTop: spacing.sm,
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
