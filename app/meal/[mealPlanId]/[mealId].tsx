import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  type GestureResponderEvent,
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
  attachShoppingItemsToMeal,
  detachShoppingItemsFromMeal,
  listMealShoppingItems,
} from '@/src/services/meals-api';
import {
  createShoppingItem,
  listShoppingItems,
  type ShoppingItem,
} from '@/src/services/shopping-items-api';
import { getMealPlan, type MealRecord } from '@/src/services/meal-plans-api';
import { useRequestGeneration } from '@/src/utils/request-generation';

function mealTypeLabel(t: string): string {
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export default function MealDetailScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const navigation = useNavigation();
  const { householdId } = useAuth();
  const { mealPlanId, mealId } = useLocalSearchParams<{ mealPlanId: string; mealId: string }>();

  const planId = typeof mealPlanId === 'string' ? mealPlanId : '';
  const mid = typeof mealId === 'string' ? mealId : '';

  const [meal, setMeal] = useState<MealRecord | null>(null);
  const [planLabel, setPlanLabel] = useState('');
  const [linkedItems, setLinkedItems] = useState<ShoppingItem[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [showAttach, setShowAttach] = useState(false);
  const [attachCandidates, setAttachCandidates] = useState<ShoppingItem[]>([]);
  const [selectedAttachIds, setSelectedAttachIds] = useState<Record<string, boolean>>({});
  const [isAttachBusy, setIsAttachBusy] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [newItemName, setNewItemName] = useState('');
  const [newItemQty, setNewItemQty] = useState('');
  const [isCreateBusy, setIsCreateBusy] = useState(false);

  const [detachingId, setDetachingId] = useState<string | null>(null);

  const planIdRef = useRef(planId);
  planIdRef.current = planId;
  const mealIdRef = useRef(mid);
  mealIdRef.current = mid;
  const detailReq = useRequestGeneration();

  const refresh = useCallback(async () => {
    if (!planId || !mid) {
      setLoadError('Missing meal.');
      setIsLoading(false);
      setMeal(null);
      return;
    }
    const gen = detailReq.next();
    setIsLoading(true);
    if (detailReq.isCurrent(gen)) {
      setLoadError(null);
    }
    try {
      const plan = await getMealPlan(planId);
      if (!detailReq.isCurrent(gen) || planIdRef.current !== planId || mealIdRef.current !== mid) return;
      const m = plan.meals.find((x) => x.id === mid) ?? null;
      setMeal(m);
      setPlanLabel(plan.name.trim() ? plan.name.trim() : '');
      if (!m) {
        setLoadError('This meal is no longer on the plan.');
        setLinkedItems([]);
        return;
      }
      const linked = await listMealShoppingItems(mid);
      if (!detailReq.isCurrent(gen) || planIdRef.current !== planId || mealIdRef.current !== mid) return;
      setLinkedItems(linked);
    } catch (e) {
      if (!detailReq.isCurrent(gen) || planIdRef.current !== planId || mealIdRef.current !== mid) return;
      setMeal(null);
      setLinkedItems([]);
      setLoadError(e instanceof Error ? e.message : 'Could not load meal.');
    } finally {
      if (detailReq.isCurrent(gen) && planIdRef.current === planId && mealIdRef.current === mid) {
        setIsLoading(false);
      }
    }
  }, [planId, mid, detailReq]);

  useFocusEffect(
    useCallback(() => {
      if (!householdId) return;
      void refresh();
    }, [householdId, refresh])
  );

  useLayoutEffect(() => {
    navigation.setOptions({ title: meal?.title ?? 'Meal' });
  }, [navigation, meal?.title]);

  const openAttachModal = useCallback(async () => {
    if (!mid) return;
    setSelectedAttachIds({});
    setShowAttach(true);
    try {
      const linkedIds = new Set(linkedItems.map((i) => i.id));
      const pending = await listShoppingItems({ status: 'pending', perPage: 200 });
      const candidates = pending.filter((i) => !linkedIds.has(i.id));
      setAttachCandidates(candidates);
    } catch {
      setAttachCandidates([]);
      Alert.alert('Could not load shopping items', 'Try again in a moment.');
    }
  }, [mid, linkedItems]);

  async function submitAttach() {
    const ids = Object.keys(selectedAttachIds).filter((k) => selectedAttachIds[k]);
    if (!mid || ids.length === 0) return;
    setIsAttachBusy(true);
    try {
      await attachShoppingItemsToMeal(mid, ids);
      setShowAttach(false);
      await refresh();
    } catch (e) {
      Alert.alert('Attach failed', e instanceof Error ? e.message : 'Request failed.');
    } finally {
      setIsAttachBusy(false);
    }
  }

  async function onDetach(item: ShoppingItem) {
    if (!mid) return;
    Alert.alert('Remove from meal?', `${item.name} will stay on your shopping list but won’t be linked to this meal.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove link',
        style: 'destructive',
        onPress: async () => {
          try {
            setDetachingId(item.id);
            await detachShoppingItemsFromMeal(mid, [item.id]);
            await refresh();
          } catch (e) {
            Alert.alert('Could not update', e instanceof Error ? e.message : 'Request failed.');
          } finally {
            setDetachingId(null);
          }
        },
      },
    ]);
  }

  async function submitCreateAndAttach() {
    const name = newItemName.trim();
    if (!mid || !name) return;
    setIsCreateBusy(true);
    try {
      const row = await createShoppingItem({
        name,
        quantity: newItemQty.trim() || undefined,
        category: 'grocery',
      });
      await attachShoppingItemsToMeal(mid, [row.id]);
      setShowCreate(false);
      setNewItemName('');
      setNewItemQty('');
      await refresh();
    } catch (e) {
      Alert.alert('Could not add item', e instanceof Error ? e.message : 'Request failed.');
    } finally {
      setIsCreateBusy(false);
    }
  }

  const openGroceryAssistant = useCallback(() => {
    if (!mid || !planId) return;
    router.push({
      pathname: '/assistant',
      params: {
        groceryMealId: mid,
        navPlanId: planId,
        fresh: '1',
        auto: '1',
        session: String(Date.now()),
      },
    });
  }, [mid, planId, router]);

  const mealDateLabel = useMemo(() => {
    if (!meal) return '';
    const d = new Date(`${meal.date}T12:00:00`);
    return d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  }, [meal]);

  if (!householdId) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <Text style={styles.centerMeta}>Join a household to view meals.</Text>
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

  if (loadError || !meal) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <Text style={styles.errorText}>{loadError ?? 'Meal not found.'}</Text>
        <Pressable style={styles.retryBtn} onPress={() => void refresh()}>
          <Text style={styles.retryText}>Try again</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Text style={styles.mealTitle}>{meal.title}</Text>
          <Text style={styles.meta}>
            {mealTypeLabel(meal.type)} · {mealDateLabel}
          </Text>
          {planLabel ? <Text style={styles.planTag}>Plan: {planLabel}</Text> : null}
          {meal.recipe ? <Text style={styles.body}>Recipe: {meal.recipe}</Text> : null}
          {meal.notes ? <Text style={styles.body}>{meal.notes}</Text> : null}
        </View>

        <Pressable style={styles.assistantCta} onPress={openGroceryAssistant} accessibilityRole="button">
          <MaterialIcons name="shopping-cart" size={22} color="#111827" />
          <View style={styles.assistantCtaTextCol}>
            <Text style={styles.assistantCtaTitle}>Plan groceries with {APP_DISPLAY_NAME}</Text>
            <Text style={styles.assistantCtaSub}>
              Opens the assistant with this meal’s details so it can suggest a shopping list you can add in one tap.
            </Text>
          </View>
          <MaterialIcons name="chevron-right" size={22} color="#6F7B9A" />
        </Pressable>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionLabel}>Shopping list for this meal</Text>
          <View style={styles.sectionActions}>
            <Pressable style={styles.smallBtn} onPress={() => setShowCreate(true)}>
              <MaterialIcons name="add" size={18} color="#151B2E" />
              <Text style={styles.smallBtnText}>New item</Text>
            </Pressable>
            <Pressable style={styles.smallBtn} onPress={() => void openAttachModal()}>
              <MaterialIcons name="playlist-add" size={18} color="#151B2E" />
              <Text style={styles.smallBtnText}>Attach</Text>
            </Pressable>
          </View>
        </View>

        {linkedItems.length === 0 ? (
          <Text style={styles.emptyMeta}>No items linked yet. Attach pending list items or create a new one.</Text>
        ) : null}

        {linkedItems.map((item) => (
          <View key={item.id} style={styles.itemRow}>
            <View style={styles.itemMain}>
              <Text style={styles.itemName}>{item.name}</Text>
              {item.quantity ? <Text style={styles.itemQty}>{item.quantity}</Text> : null}
              <Text style={styles.itemStatus}>{item.status}</Text>
            </View>
            <Pressable
              onPress={() => onDetach(item)}
              disabled={detachingId === item.id}
              style={styles.iconBtn}
              accessibilityLabel="Unlink item from meal">
              <MaterialIcons name="link-off" size={22} color="#F87171" />
            </Pressable>
          </View>
        ))}
      </ScrollView>

      <Modal visible={showAttach} animationType="slide" transparent onRequestClose={() => setShowAttach(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => !isAttachBusy && setShowAttach(false)}>
          <Pressable style={styles.modalSheet} onPress={(e: GestureResponderEvent) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>Attach shopping items</Text>
            <Text style={styles.modalHint}>Pending items from your list. Already linked items are hidden.</Text>
            <FlatList
              data={attachCandidates}
              keyExtractor={(i: ShoppingItem) => i.id}
              style={styles.attachList}
              ListEmptyComponent={<Text style={styles.emptyMeta}>No pending items left to attach.</Text>}
              renderItem={({ item }: { item: ShoppingItem }) => {
                const on = Boolean(selectedAttachIds[item.id]);
                return (
                  <Pressable
                    style={[styles.attachRow, on && styles.attachRowOn]}
                    onPress={() =>
                      setSelectedAttachIds((prev) => ({
                        ...prev,
                        [item.id]: !prev[item.id],
                      }))
                    }>
                    <MaterialIcons name={on ? 'check-box' : 'check-box-outline-blank'} size={22} color="#FCD34D" />
                    <View style={styles.attachRowText}>
                      <Text style={styles.itemName}>{item.name}</Text>
                      {item.quantity ? <Text style={styles.itemQty}>{item.quantity}</Text> : null}
                    </View>
                  </Pressable>
                );
              }}
            />
            <View style={styles.modalFooter}>
              <Pressable style={styles.modalCancel} onPress={() => !isAttachBusy && setShowAttach(false)}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.modalPrimary, isAttachBusy && styles.btnDisabled]}
                disabled={isAttachBusy}
                onPress={() => void submitAttach()}>
                <Text style={styles.modalPrimaryText}>{isAttachBusy ? 'Attaching…' : 'Attach selected'}</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={showCreate} animationType="fade" transparent onRequestClose={() => setShowCreate(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => !isCreateBusy && setShowCreate(false)}>
          <Pressable style={styles.modalCard} onPress={(e: GestureResponderEvent) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>New grocery item</Text>
            <Text style={styles.inputLabel}>Name</Text>
            <TextInput
              style={styles.input}
              value={newItemName}
              onChangeText={setNewItemName}
              placeholder="e.g. Cherry tomatoes"
              placeholderTextColor="#6F7B9A"
            />
            <Text style={styles.inputLabel}>Quantity (optional)</Text>
            <TextInput
              style={styles.input}
              value={newItemQty}
              onChangeText={setNewItemQty}
              placeholder="e.g. 2 lbs"
              placeholderTextColor="#6F7B9A"
            />
            <View style={styles.modalFooter}>
              <Pressable style={styles.modalCancel} onPress={() => !isCreateBusy && setShowCreate(false)}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.modalPrimary, (isCreateBusy || !newItemName.trim()) && styles.btnDisabled]}
                disabled={isCreateBusy || !newItemName.trim()}
                onPress={() => void submitCreateAndAttach()}>
                <Text style={styles.modalPrimaryText}>{isCreateBusy ? 'Adding…' : 'Create & link'}</Text>
              </Pressable>
            </View>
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
    card: {
      borderRadius: 14,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      padding: spacing.md,
      marginBottom: spacing.md,
      gap: 6,
    },
    mealTitle: {
      color: theme.textPrimary,
      fontSize: 22,
      fontWeight: '800',
    },
    meta: {
      color: '#8E95B0',
      fontSize: 14,
      fontWeight: '600',
    },
    planTag: {
      color: '#B7C3E0',
      fontSize: 13,
      fontWeight: '600',
    },
    body: {
      color: '#E2E8F0',
      fontSize: 15,
      lineHeight: 22,
      marginTop: 4,
    },
    assistantCta: {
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
    assistantCtaTextCol: { flex: 1 },
    assistantCtaTitle: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '800',
    },
    assistantCtaSub: {
      color: '#6F7B9A',
      fontSize: 13,
      marginTop: 4,
      lineHeight: 18,
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.sm,
      gap: spacing.sm,
    },
    sectionLabel: {
      color: '#8E95B0',
      fontSize: 12,
      fontWeight: '800',
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      flex: 1,
    },
    sectionActions: {
      flexDirection: 'row',
      gap: 8,
    },
    smallBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: 10,
      backgroundColor: '#FCD34D',
    },
    smallBtnText: {
      color: '#111827',
      fontSize: 12,
      fontWeight: '800',
    },
    emptyMeta: {
      color: '#6F7B9A',
      fontSize: 14,
      marginBottom: spacing.md,
      lineHeight: 20,
    },
    itemRow: {
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: 12,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#10182D',
      padding: spacing.md,
      marginBottom: spacing.sm,
    },
    itemMain: { flex: 1 },
    itemName: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '700',
    },
    itemQty: {
      color: '#8E95B0',
      fontSize: 13,
      marginTop: 4,
    },
    itemStatus: {
      color: '#6F7B9A',
      fontSize: 11,
      marginTop: 4,
      textTransform: 'uppercase',
      fontWeight: '700',
    },
    iconBtn: { padding: 4 },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.55)',
      justifyContent: 'flex-end',
    },
    modalSheet: {
      backgroundColor: '#141C33',
      borderTopLeftRadius: 16,
      borderTopRightRadius: 16,
      padding: spacing.md,
      maxHeight: '88%',
      borderWidth: 1,
      borderColor: '#25324A',
    },
    modalCard: {
      alignSelf: 'center',
      width: '90%',
      maxWidth: 400,
      backgroundColor: '#141C33',
      borderRadius: 14,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: '#25324A',
    },
    modalTitle: {
      color: theme.textPrimary,
      fontSize: 18,
      fontWeight: '800',
      marginBottom: spacing.sm,
    },
    modalHint: {
      color: '#6F7B9A',
      fontSize: 13,
      marginBottom: spacing.sm,
    },
    attachList: { maxHeight: 360 },
    attachRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 12,
      paddingHorizontal: 8,
      borderRadius: 10,
    },
    attachRowOn: { backgroundColor: 'rgba(252, 211, 77, 0.1)' },
    attachRowText: { flex: 1 },
    modalFooter: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 12,
      marginTop: spacing.md,
    },
    modalCancel: {
      paddingVertical: 12,
      paddingHorizontal: 16,
    },
    modalCancelText: { color: '#8E95B0', fontWeight: '700' },
    modalPrimary: {
      backgroundColor: '#FCD34D',
      paddingVertical: 12,
      paddingHorizontal: 18,
      borderRadius: 10,
    },
    modalPrimaryText: { color: '#111827', fontWeight: '800' },
    btnDisabled: { opacity: 0.45 },
    inputLabel: {
      color: '#8E95B0',
      fontSize: 12,
      fontWeight: '700',
      marginTop: spacing.sm,
    },
    input: {
      marginTop: 6,
      height: 44,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#0F1527',
      color: '#F0F2F8',
      paddingHorizontal: 12,
    },
  });
}
