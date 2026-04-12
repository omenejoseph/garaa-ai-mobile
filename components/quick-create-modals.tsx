import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type PressableStateCallbackType,
} from 'react-native';

import { AssigneePicker } from '@/src/components/AssigneePicker';
import { CreateTaskFormModal, type CreateTaskFormSubmitPayload } from '@/src/components/CreateTaskFormModal';
import { PerAppointmentReminderEditor } from '@/src/components/PerAppointmentReminderEditor';
import { RecurrenceIntervalEditor } from '@/src/components/RecurrenceIntervalEditor';
import { useAuth } from '@/src/auth/auth-context';
import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import { notifyHomeDashboardRefresh } from '@/src/quick-create/dashboard-refresh-registry';
import { createAppointment } from '@/src/services/appointments-api';
import { listHouseholdMembers, type MemberOption } from '@/src/services/members-api';
import {
  newReminderRowId,
  reminderRowsToSortedMinutesForAppointment,
  type ReminderIntervalRow,
} from '@/src/services/notification-reminder-utils';
import { createShoppingItem, type ShoppingItemCategory } from '@/src/services/shopping-items-api';
import { createQuickTask } from '@/src/services/tasks-api';
import { parseRecurrenceInterval, type RecurrenceIntervalUnit } from '@/src/utils/recurrence';

function getDefaultAppointmentStartDate(): Date {
  const now = new Date();
  const next = new Date(now);
  next.setMinutes(0, 0, 0);
  next.setHours(now.getHours() + 1);
  return next;
}

function formatAppointmentDateLabel(date: Date): string {
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatAppointmentTimeLabel(date: Date): string {
  return date.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
}

type Props = {
  pickerOpen: boolean;
  onClosePicker: () => void;
};

export function QuickCreateModals({ pickerOpen, onClosePicker }: Props) {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const { householdId } = useAuth();

  const [showTaskModal, setShowTaskModal] = useState(false);
  const [showAppointmentModal, setShowAppointmentModal] = useState(false);
  const [showShoppingModal, setShowShoppingModal] = useState(false);

  const [appointmentTitleInput, setAppointmentTitleInput] = useState('');
  const [appointmentLocationInput, setAppointmentLocationInput] = useState('');
  const [appointmentNotesInput, setAppointmentNotesInput] = useState('');
  const [appointmentStartDate, setAppointmentStartDate] = useState<Date>(getDefaultAppointmentStartDate());
  const [showAppointmentDatePicker, setShowAppointmentDatePicker] = useState(false);
  const [showAppointmentTimePicker, setShowAppointmentTimePicker] = useState(false);
  const [shoppingNameInput, setShoppingNameInput] = useState('');
  const [shoppingQuantityInput, setShoppingQuantityInput] = useState('');
  const [shoppingCategory, setShoppingCategory] = useState<ShoppingItemCategory>('grocery');
  const [appointmentAssigneeMembershipId, setAppointmentAssigneeMembershipId] = useState<string | null>(null);
  const [appointmentShareWithHousehold, setAppointmentShareWithHousehold] = useState(false);
  const [appointmentRepeats, setAppointmentRepeats] = useState(false);
  const [appointmentRecurrenceCountInput, setAppointmentRecurrenceCountInput] = useState('1');
  const [appointmentRecurrenceUnit, setAppointmentRecurrenceUnit] = useState<RecurrenceIntervalUnit>('weeks');
  const [appointmentCreateReminderCustom, setAppointmentCreateReminderCustom] = useState(false);
  const [appointmentCreateReminderRows, setAppointmentCreateReminderRows] = useState<ReminderIntervalRow[]>(() => [
    { id: newReminderRowId(), amount: '15', unit: 'minutes' },
  ]);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [isLoadingMembers, setIsLoadingMembers] = useState(false);
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  const [isCreatingAppointment, setIsCreatingAppointment] = useState(false);
  const [isCreatingShoppingItem, setIsCreatingShoppingItem] = useState(false);

  useEffect(() => {
    if ((!showTaskModal && !showAppointmentModal) || !householdId) return;
    void loadMembers(householdId);
  }, [showTaskModal, showAppointmentModal, householdId]);

  async function loadMembers(targetHouseholdId: string) {
    try {
      setIsLoadingMembers(true);
      const result = await listHouseholdMembers(targetHouseholdId);
      setMembers(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load members.';
      Alert.alert('Member load failed', message);
    } finally {
      setIsLoadingMembers(false);
    }
  }

  function openAppointmentForm() {
    setAppointmentTitleInput('');
    setAppointmentLocationInput('');
    setAppointmentNotesInput('');
    setAppointmentStartDate(getDefaultAppointmentStartDate());
    setAppointmentAssigneeMembershipId(null);
    setAppointmentShareWithHousehold(false);
    setAppointmentRepeats(false);
    setAppointmentRecurrenceCountInput('1');
    setAppointmentRecurrenceUnit('weeks');
    setAppointmentCreateReminderCustom(false);
    setAppointmentCreateReminderRows([{ id: newReminderRowId(), amount: '15', unit: 'minutes' }]);
    setShowAppointmentDatePicker(false);
    setShowAppointmentTimePicker(false);
    setShowAppointmentModal(true);
  }

  function openShoppingForm() {
    setShoppingNameInput('');
    setShoppingQuantityInput('');
    setShoppingCategory('grocery');
    setShowShoppingModal(true);
  }

  const pickTask = useCallback(() => {
    onClosePicker();
    setShowTaskModal(true);
  }, [onClosePicker]);

  const pickAppointment = useCallback(() => {
    onClosePicker();
    openAppointmentForm();
  }, [onClosePicker]);

  const pickShopping = useCallback(() => {
    onClosePicker();
    openShoppingForm();
  }, [onClosePicker]);

  async function handleCreateTaskFromModal(payload: CreateTaskFormSubmitPayload) {
    if (isCreatingTask) return;
    try {
      setIsCreatingTask(true);
      await createQuickTask({
        title: payload.title,
        dueAt: payload.dueAt,
        assignedToMembershipId: payload.assignedToMembershipId,
        recurrenceDays: payload.recurrenceDays,
        isPrivate: payload.isPrivate,
      });
      await notifyHomeDashboardRefresh();
      setShowTaskModal(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to create task.';
      Alert.alert('Unable to create task', message);
    } finally {
      setIsCreatingTask(false);
    }
  }

  async function handleQuickAddAppointment() {
    if (isCreatingAppointment) return;

    const title = appointmentTitleInput.trim();
    if (!title) {
      Alert.alert('Title required', 'Please enter an appointment title.');
      return;
    }

    let recurrenceDays: number | undefined;
    if (appointmentRepeats) {
      const parsed = parseRecurrenceInterval(appointmentRecurrenceCountInput, appointmentRecurrenceUnit);
      if (parsed == null) {
        Alert.alert(
          'Repeat interval',
          'Enter a valid amount: days 1–365, weeks 1–52, or months 1–12 (each month counts as 30 days).'
        );
        return;
      }
      recurrenceDays = parsed;
    }

    let reminderIntervals: number[] | undefined;
    if (appointmentCreateReminderCustom) {
      const built = reminderRowsToSortedMinutesForAppointment(appointmentCreateReminderRows);
      if (!built.ok) {
        Alert.alert('Reminders', built.message);
        return;
      }
      reminderIntervals = built.minutes;
    }

    try {
      setIsCreatingAppointment(true);
      await createAppointment({
        title,
        startsAt: appointmentStartDate.toISOString(),
        location: appointmentLocationInput.trim() || undefined,
        notes: appointmentNotesInput.trim() || undefined,
        assignedToMembershipId: appointmentAssigneeMembershipId ?? undefined,
        sharedWithHousehold: appointmentShareWithHousehold,
        recurrenceDays: appointmentRepeats ? recurrenceDays : undefined,
        ...(reminderIntervals ? { reminderIntervals } : {}),
      });
      await notifyHomeDashboardRefresh();
      setAppointmentTitleInput('');
      setAppointmentLocationInput('');
      setAppointmentNotesInput('');
      setAppointmentStartDate(getDefaultAppointmentStartDate());
      setAppointmentAssigneeMembershipId(null);
      setAppointmentShareWithHousehold(false);
      setAppointmentRepeats(false);
      setAppointmentRecurrenceCountInput('1');
      setAppointmentRecurrenceUnit('weeks');
      setAppointmentCreateReminderCustom(false);
      setAppointmentCreateReminderRows([{ id: newReminderRowId(), amount: '15', unit: 'minutes' }]);
      setShowAppointmentModal(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to create appointment.';
      Alert.alert('Unable to create appointment', message);
    } finally {
      setIsCreatingAppointment(false);
    }
  }

  async function handleQuickAddShoppingItem() {
    if (isCreatingShoppingItem) return;
    const name = shoppingNameInput.trim();
    if (!name) {
      Alert.alert('Name required', 'Please enter an item name.');
      return;
    }

    try {
      setIsCreatingShoppingItem(true);
      await createShoppingItem({
        name,
        quantity: shoppingQuantityInput.trim() || undefined,
        category: shoppingCategory,
      });
      await notifyHomeDashboardRefresh();
      setShoppingNameInput('');
      setShoppingQuantityInput('');
      setShoppingCategory('grocery');
      setShowShoppingModal(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to create shopping item.';
      Alert.alert('Unable to create item', message);
    } finally {
      setIsCreatingShoppingItem(false);
    }
  }

  return (
    <>
      <Modal animationType="fade" transparent visible={pickerOpen} onRequestClose={onClosePicker}>
        <Pressable style={styles.modalBackdrop} onPress={onClosePicker}>
          <Pressable style={styles.pickerMenuCard} onPress={() => {}}>
            <Text style={styles.modalTitle}>Quick create</Text>
            <Text style={styles.pickerSubtitle}>Choose what to add</Text>
            <Pressable
              style={(s: PressableStateCallbackType) => [styles.pickerRow, s.pressed && styles.pickerRowPressed]}
              onPress={pickTask}
              accessibilityRole="button"
              accessibilityLabel="Create task">
              <MaterialIcons name="check-circle-outline" size={26} color={theme.brand} />
              <Text style={styles.pickerRowLabel}>Task</Text>
              <MaterialIcons name="chevron-right" size={22} color={theme.textSecondary} />
            </Pressable>
            <Pressable
              style={(s: PressableStateCallbackType) => [styles.pickerRow, s.pressed && styles.pickerRowPressed]}
              onPress={pickAppointment}
              accessibilityRole="button"
              accessibilityLabel="Create appointment">
              <MaterialIcons name="event" size={26} color="#A78BFA" />
              <Text style={styles.pickerRowLabel}>Appointment</Text>
              <MaterialIcons name="chevron-right" size={22} color={theme.textSecondary} />
            </Pressable>
            <Pressable
              style={(s: PressableStateCallbackType) => [styles.pickerRow, s.pressed && styles.pickerRowPressed]}
              onPress={pickShopping}
              accessibilityRole="button"
              accessibilityLabel="Add shopping item">
              <MaterialIcons name="shopping-basket" size={26} color="#22C55E" />
              <Text style={styles.pickerRowLabel}>Shopping item</Text>
              <MaterialIcons name="chevron-right" size={22} color={theme.textSecondary} />
            </Pressable>
            <Pressable onPress={onClosePicker} style={styles.pickerCancelBtn}>
              <Text style={styles.modalCancelText}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <CreateTaskFormModal
        visible={showTaskModal}
        onRequestClose={() => setShowTaskModal(false)}
        members={members}
        isLoadingMembers={isLoadingMembers}
        isSubmitting={isCreatingTask}
        allowEmptyTitle
        onSubmit={handleCreateTaskFromModal}
      />

      <Modal
        animationType="fade"
        transparent
        visible={showAppointmentModal}
        onRequestClose={() => setShowAppointmentModal(false)}>
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => {
            Keyboard.dismiss();
          }}>
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.modalScrollContent}>
              <Text style={styles.modalTitle}>Add Appointment</Text>
              <TextInput
                autoFocus
                onChangeText={setAppointmentTitleInput}
                placeholder="Appointment title"
                placeholderTextColor="#6F7B9A"
                style={styles.modalInput}
                value={appointmentTitleInput}
              />
              <TextInput
                onChangeText={setAppointmentLocationInput}
                placeholder="Location"
                placeholderTextColor="#6F7B9A"
                style={styles.modalInput}
                value={appointmentLocationInput}
              />
              <TextInput
                multiline
                onChangeText={setAppointmentNotesInput}
                placeholder="Notes (optional)"
                placeholderTextColor="#6F7B9A"
                style={styles.modalTextArea}
                textAlignVertical="top"
                value={appointmentNotesInput}
              />
              <Text style={styles.fieldLabel}>Start Date</Text>
              <View style={styles.dueRow}>
                <Pressable
                  onPress={() => {
                    Keyboard.dismiss();
                    setShowAppointmentTimePicker(false);
                    setShowAppointmentDatePicker((prev) => !prev);
                  }}
                  style={styles.dueBtn}>
                  <MaterialIcons name="calendar-today" size={14} color="#CBD5E1" />
                  <Text style={styles.dueBtnText}>{formatAppointmentDateLabel(appointmentStartDate)}</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    Keyboard.dismiss();
                    setShowAppointmentDatePicker(false);
                    setShowAppointmentTimePicker((prev) => !prev);
                  }}
                  style={styles.dueBtn}>
                  <MaterialIcons name="schedule" size={14} color="#CBD5E1" />
                  <Text style={styles.dueBtnText}>{formatAppointmentTimeLabel(appointmentStartDate)}</Text>
                </Pressable>
              </View>
              {showAppointmentDatePicker ? (
                <View style={styles.pickerWrap}>
                  <DateTimePicker
                    value={appointmentStartDate}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    themeVariant="dark"
                    textColor="#F0F2F8"
                    style={styles.iosPicker}
                    onChange={(event: DateTimePickerEvent, selectedDate?: Date) => {
                      if (Platform.OS === 'android' || event.type === 'dismissed') {
                        setShowAppointmentDatePicker(false);
                      }
                      if (!selectedDate) return;
                      const updated = new Date(appointmentStartDate);
                      updated.setFullYear(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate());
                      setAppointmentStartDate(updated);
                    }}
                  />
                </View>
              ) : null}
              {showAppointmentTimePicker ? (
                <View style={styles.pickerWrap}>
                  <DateTimePicker
                    value={appointmentStartDate}
                    mode="time"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    themeVariant="dark"
                    textColor="#F0F2F8"
                    style={styles.iosPicker}
                    onChange={(event: DateTimePickerEvent, selectedTime?: Date) => {
                      if (Platform.OS === 'android' || event.type === 'dismissed') {
                        setShowAppointmentTimePicker(false);
                      }
                      if (!selectedTime) return;
                      const updated = new Date(appointmentStartDate);
                      updated.setHours(selectedTime.getHours(), selectedTime.getMinutes(), 0, 0);
                      setAppointmentStartDate(updated);
                    }}
                  />
                </View>
              ) : null}
              {Platform.OS === 'ios' && (showAppointmentDatePicker || showAppointmentTimePicker) ? (
                <View style={styles.pickerActions}>
                  <Pressable
                    onPress={() => {
                      setShowAppointmentDatePicker(false);
                      setShowAppointmentTimePicker(false);
                    }}
                    style={styles.modalCancelBtn}>
                    <Text style={styles.modalCancelText}>Done</Text>
                  </Pressable>
                </View>
              ) : null}
              <View style={styles.shareRow}>
                <View style={styles.shareRowText}>
                  <Text style={styles.fieldLabel}>Share with household</Text>
                  <Text style={styles.shareHint}>When off, only you see this appointment.</Text>
                </View>
                <Switch
                  value={appointmentShareWithHousehold}
                  onValueChange={setAppointmentShareWithHousehold}
                  trackColor={{ false: '#374151', true: '#854d0e' }}
                  thumbColor={appointmentShareWithHousehold ? '#FCD34D' : '#9CA3AF'}
                />
              </View>
              <View style={styles.shareRow}>
                <View style={styles.shareRowText}>
                  <Text style={styles.fieldLabel}>Repeat</Text>
                  <Text style={styles.shareHint}>Choose how often this appointment repeats.</Text>
                </View>
                <Switch
                  value={appointmentRepeats}
                  onValueChange={setAppointmentRepeats}
                  trackColor={{ false: '#374151', true: '#854d0e' }}
                  thumbColor={appointmentRepeats ? '#FCD34D' : '#9CA3AF'}
                />
              </View>
              {appointmentRepeats ? (
                <RecurrenceIntervalEditor
                  countInput={appointmentRecurrenceCountInput}
                  onChangeCount={setAppointmentRecurrenceCountInput}
                  unit={appointmentRecurrenceUnit}
                  onChangeUnit={setAppointmentRecurrenceUnit}
                />
              ) : null}
              <PerAppointmentReminderEditor
                customEnabled={appointmentCreateReminderCustom}
                onCustomEnabledChange={setAppointmentCreateReminderCustom}
                rows={appointmentCreateReminderRows}
                onRowsChange={setAppointmentCreateReminderRows}
              />
              <AssigneePicker
                label="Assign to"
                members={members}
                selectedMembershipId={appointmentAssigneeMembershipId}
                onSelect={setAppointmentAssigneeMembershipId}
                isLoading={isLoadingMembers}
              />
              <View style={styles.modalActions}>
                <Pressable onPress={() => setShowAppointmentModal(false)} style={styles.modalCancelBtn}>
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </Pressable>
                <Pressable onPress={() => void handleQuickAddAppointment()} style={styles.modalAddBtn}>
                  <Text style={styles.modalAddText}>{isCreatingAppointment ? 'Adding...' : 'Add Appointment'}</Text>
                </Pressable>
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal animationType="fade" transparent visible={showShoppingModal} onRequestClose={() => setShowShoppingModal(false)}>
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => {
            Keyboard.dismiss();
          }}>
          <Pressable style={styles.modalCard} onPress={Keyboard.dismiss}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.modalScrollContent}>
              <Text style={styles.modalTitle}>Add shopping item</Text>
              <TextInput
                autoFocus
                onChangeText={setShoppingNameInput}
                placeholder="Item name"
                placeholderTextColor="#6F7B9A"
                style={styles.modalInput}
                value={shoppingNameInput}
              />
              <TextInput
                onChangeText={setShoppingQuantityInput}
                placeholder="Quantity (optional)"
                placeholderTextColor="#6F7B9A"
                style={styles.modalInput}
                value={shoppingQuantityInput}
              />
              <Text style={styles.fieldLabel}>Category</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryChipRow}>
                {(
                  [
                    { key: 'grocery' as const, label: 'Groceries' },
                    { key: 'bathroom_essential' as const, label: 'Bathroom' },
                    { key: 'household_item' as const, label: 'Household' },
                    { key: 'wish_list' as const, label: 'Wish list' },
                    { key: 'other' as const, label: 'Other' },
                  ] as const
                ).map((opt) => (
                  <Pressable
                    key={opt.key}
                    onPress={() => setShoppingCategory(opt.key)}
                    style={[styles.categoryChip, shoppingCategory === opt.key && styles.categoryChipActive]}>
                    <Text
                      style={[styles.categoryChipText, shoppingCategory === opt.key && styles.categoryChipTextActive]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
              <View style={styles.modalActions}>
                <Pressable onPress={() => setShowShoppingModal(false)} style={styles.modalCancelBtn}>
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </Pressable>
                <Pressable onPress={() => void handleQuickAddShoppingItem()} style={styles.modalAddBtn}>
                  <Text style={styles.modalAddText}>{isCreatingShoppingItem ? 'Adding...' : 'Add item'}</Text>
                </Pressable>
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

function makeStyles(theme: ReturnType<typeof useAppTheme>) {
  return StyleSheet.create({
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(5, 8, 15, 0.65)',
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
    },
    pickerMenuCard: {
      backgroundColor: '#121A2D',
      borderWidth: 1,
      borderColor: '#25324A',
      borderRadius: 16,
      padding: spacing.md,
      maxWidth: 420,
      width: '100%',
      alignSelf: 'center',
    },
    pickerSubtitle: {
      color: theme.textSecondary,
      fontSize: 13,
      marginBottom: spacing.sm,
    },
    pickerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: 14,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.md,
      marginTop: spacing.xs,
      backgroundColor: '#141C33',
      borderWidth: 1,
      borderColor: '#25324A',
    },
    pickerRowPressed: {
      opacity: 0.88,
    },
    pickerRowLabel: {
      flex: 1,
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '700',
    },
    pickerCancelBtn: {
      marginTop: spacing.md,
      alignItems: 'center',
      paddingVertical: spacing.sm,
    },
    modalCard: {
      backgroundColor: '#121A2D',
      borderWidth: 1,
      borderColor: '#25324A',
      borderRadius: 16,
      padding: spacing.md,
      maxHeight: '88%',
    },
    modalScrollContent: {
      gap: spacing.sm,
    },
    modalTitle: {
      color: '#F0F2F8',
      fontSize: 18,
      fontWeight: '700',
    },
    fieldLabel: {
      color: '#8E95B0',
      fontSize: 12,
      fontWeight: '700',
      marginTop: 2,
    },
    categoryChipRow: {
      flexDirection: 'row',
      gap: 6,
      paddingVertical: 4,
    },
    categoryChip: {
      borderRadius: radius.full,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    categoryChipActive: {
      borderColor: '#FCD34D',
      backgroundColor: '#2A2208',
    },
    categoryChipText: {
      color: '#CBD5E1',
      fontSize: 11,
      fontWeight: '700',
    },
    categoryChipTextActive: {
      color: '#FCD34D',
    },
    shareRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginTop: 4,
    },
    shareRowText: { flex: 1 },
    shareHint: { color: '#6F7B9A', fontSize: 11, marginTop: 2 },
    modalTextArea: {
      minHeight: 88,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#0F1527',
      color: '#F0F2F8',
      paddingHorizontal: 12,
      paddingVertical: 10,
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
    dueRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    dueBtn: {
      flex: 1,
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
    dueBtnText: {
      color: '#CBD5E1',
      fontSize: 12,
      fontWeight: '700',
    },
    modalActions: {
      marginTop: spacing.xs,
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: spacing.sm,
    },
    pickerActions: {
      marginTop: spacing.xs,
      flexDirection: 'row',
      justifyContent: 'flex-end',
    },
    pickerWrap: {
      borderWidth: 1,
      borderColor: '#25324A',
      borderRadius: 10,
      backgroundColor: '#0F1527',
      paddingVertical: 6,
      paddingHorizontal: 2,
      minHeight: 180,
      justifyContent: 'center',
    },
    iosPicker: {
      width: '100%',
      height: 170,
    },
    modalCancelBtn: {
      height: 38,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      paddingHorizontal: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    modalCancelText: {
      color: '#CBD5E1',
      fontSize: 13,
      fontWeight: '700',
    },
    modalAddBtn: {
      height: 38,
      borderRadius: 10,
      backgroundColor: '#FCD34D',
      paddingHorizontal: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    modalAddText: {
      color: '#111827',
      fontSize: 13,
      fontWeight: '700',
    },
  });
}
