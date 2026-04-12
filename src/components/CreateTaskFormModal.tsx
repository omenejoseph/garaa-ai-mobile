import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useEffect, useRef, useState } from 'react';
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
} from 'react-native';

import { AssigneePicker } from '@/src/components/AssigneePicker';
import { RecurrenceIntervalEditor } from '@/src/components/RecurrenceIntervalEditor';
import { spacing } from '@/src/design-system/tokens';
import { type MemberOption } from '@/src/services/members-api';
import { parseRecurrenceInterval, type RecurrenceIntervalUnit } from '@/src/utils/recurrence';

export type CreateTaskFormSubmitPayload = {
  title: string;
  dueAt: string;
  assignedToMembershipId?: string;
  recurrenceDays?: number;
  isPrivate?: boolean;
};

type Props = {
  visible: boolean;
  onRequestClose: () => void;
  members: MemberOption[];
  isLoadingMembers: boolean;
  isSubmitting: boolean;
  /**
   * When true, an empty title is replaced with a time-based label (dashboard quick add).
   * When false, an alert is shown if the title is blank (tasks tab).
   */
  allowEmptyTitle?: boolean;
  modalTitle?: string;
  submitLabel?: string;
  onSubmit: (payload: CreateTaskFormSubmitPayload) => Promise<void>;
};

/** End of the given local calendar day (default due time when only the date is chosen). */
function endOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 0, 0);
}

function getDefaultDueDate(): Date {
  const now = new Date();
  return endOfLocalDay(now);
}

function formatDueDateLabel(date: Date): string {
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function CreateTaskFormModal({
  visible,
  onRequestClose,
  members,
  isLoadingMembers,
  isSubmitting,
  allowEmptyTitle = false,
  modalTitle = 'Add Task',
  submitLabel = 'Add Task',
  onSubmit,
}: Props) {
  const styles = staticStyles;

  const [taskTitleInput, setTaskTitleInput] = useState('');
  const [taskDueDate, setTaskDueDate] = useState<Date>(getDefaultDueDate);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [assigneeMembershipId, setAssigneeMembershipId] = useState<string | null>(null);
  const [isPrivate, setIsPrivate] = useState(false);
  const [taskRepeats, setTaskRepeats] = useState(false);
  const [recurrenceCountInput, setRecurrenceCountInput] = useState('1');
  const [recurrenceUnit, setRecurrenceUnit] = useState<RecurrenceIntervalUnit>('weeks');

  const prevVisible = useRef(false);
  useEffect(() => {
    if (visible && !prevVisible.current) {
      setTaskTitleInput('');
      setTaskDueDate(getDefaultDueDate());
      setShowDatePicker(false);
      setAssigneeMembershipId(null);
      setIsPrivate(false);
      setTaskRepeats(false);
      setRecurrenceCountInput('1');
      setRecurrenceUnit('weeks');
    }
    prevVisible.current = visible;
  }, [visible]);

  async function handleSubmit() {
    if (isSubmitting) return;

    const rawTitle = taskTitleInput.trim();
    if (!allowEmptyTitle && !rawTitle) {
      Alert.alert('Title required', 'Please enter a task title.');
      return;
    }

    let recurrenceDays: number | undefined;
    if (taskRepeats) {
      const parsed = parseRecurrenceInterval(recurrenceCountInput, recurrenceUnit);
      if (parsed == null) {
        Alert.alert(
          'Repeat interval',
          'Enter a valid amount: days 1–365, weeks 1–52, or months 1–12 (each month counts as 30 days).'
        );
        return;
      }
      recurrenceDays = parsed;
    }

    const title =
      rawTitle ||
      `Quick task · ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;

    await onSubmit({
      title,
      dueAt: taskDueDate.toISOString(),
      assignedToMembershipId: isPrivate ? undefined : assigneeMembershipId ?? undefined,
      recurrenceDays: taskRepeats ? recurrenceDays : undefined,
      isPrivate: isPrivate || undefined,
    });
  }

  return (
    <Modal animationType="fade" transparent visible={visible} onRequestClose={onRequestClose}>
      <Pressable style={styles.modalBackdrop} onPress={Keyboard.dismiss}>
        <Pressable style={styles.modalCard} onPress={Keyboard.dismiss}>
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.modalScrollContent}>
            <Text style={styles.modalTitle}>{modalTitle}</Text>
            <TextInput
              autoFocus
              multiline
              onChangeText={setTaskTitleInput}
              placeholder="Enter task title"
              placeholderTextColor="#6F7B9A"
              style={styles.modalTextArea}
              textAlignVertical="top"
              value={taskTitleInput}
            />
            <Text style={styles.fieldLabel}>Due date</Text>
            <Pressable onPress={() => setShowDatePicker(true)} style={styles.dueBtnFull}>
              <MaterialIcons name="calendar-today" size={14} color="#CBD5E1" />
              <Text style={styles.dueBtnText}>{formatDueDateLabel(taskDueDate)}</Text>
            </Pressable>
            <Text style={styles.dueTimeHint}>Due time defaults to end of day.</Text>
            {showDatePicker ? (
              <DateTimePicker
                value={taskDueDate}
                mode="date"
                display="default"
                onChange={(_event: DateTimePickerEvent, selectedDate?: Date) => {
                  if (Platform.OS === 'android') {
                    setShowDatePicker(false);
                  }
                  if (!selectedDate) return;
                  setTaskDueDate(endOfLocalDay(selectedDate));
                }}
              />
            ) : null}
            {!isPrivate ? (
              <AssigneePicker
                label="Assign to"
                members={members}
                selectedMembershipId={assigneeMembershipId}
                onSelect={setAssigneeMembershipId}
                isLoading={isLoadingMembers}
              />
            ) : (
              <Text style={styles.fieldHint}>
                Private tasks are only visible to you and are assigned to you automatically.
              </Text>
            )}
            <View style={styles.shareRow}>
              <View style={styles.shareRowText}>
                <Text style={styles.fieldLabel}>Private</Text>
                <Text style={styles.shareHint}>Only you see this task in the household.</Text>
              </View>
              <Switch
                value={isPrivate}
                onValueChange={setIsPrivate}
                trackColor={{ false: '#374151', true: '#854d0e' }}
                thumbColor={isPrivate ? '#FCD34D' : '#9CA3AF'}
              />
            </View>
            <View style={styles.shareRow}>
              <View style={styles.shareRowText}>
                <Text style={styles.fieldLabel}>Repeat</Text>
                <Text style={styles.shareHint}>Choose how often this task comes back.</Text>
              </View>
              <Switch
                value={taskRepeats}
                onValueChange={setTaskRepeats}
                trackColor={{ false: '#374151', true: '#854d0e' }}
                thumbColor={taskRepeats ? '#FCD34D' : '#9CA3AF'}
              />
            </View>
            {taskRepeats ? (
              <RecurrenceIntervalEditor
                countInput={recurrenceCountInput}
                onChangeCount={setRecurrenceCountInput}
                unit={recurrenceUnit}
                onChangeUnit={setRecurrenceUnit}
              />
            ) : null}
            <View style={styles.modalActions}>
              <Pressable onPress={onRequestClose} style={styles.modalCancelBtn}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>
              <Pressable onPress={() => void handleSubmit()} style={styles.modalAddBtn}>
                <Text style={styles.modalAddText}>{isSubmitting ? 'Adding…' : submitLabel}</Text>
              </Pressable>
            </View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const staticStyles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(5, 8, 15, 0.65)',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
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
  shareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginTop: 4,
  },
  shareRowText: {
    flex: 1,
    minWidth: 0,
  },
  shareHint: {
    color: '#6F7B9A',
    fontSize: 11,
    marginTop: 2,
    lineHeight: 15,
  },
  fieldHint: {
    color: '#6c738c',
    fontSize: 12,
    lineHeight: 17,
    marginTop: 4,
  },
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
  dueBtnFull: {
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
  dueTimeHint: {
    color: '#6F7B9A',
    fontSize: 11,
    marginTop: -4,
  },
  modalActions: {
    marginTop: 4,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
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
    fontWeight: '800',
  },
});
