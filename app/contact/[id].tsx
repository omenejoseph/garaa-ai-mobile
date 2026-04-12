import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/auth-context';
import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import {
  createContact,
  deleteContact,
  getContact,
  updateContact,
} from '@/src/services/contacts-api';
import {
  apiDaysToReachOut,
  reachOutToApiDays,
  type ReachFrequencyUnit,
} from '@/src/utils/reach-out-frequency';
import { navigateBackOrReplace } from '@/src/navigation/navigate-back-or-replace';
import { useRequestGeneration } from '@/src/utils/request-generation';

export default function ContactDetailScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const navigation = useNavigation();
  const { id: idParam } = useLocalSearchParams<{ id: string }>();
  const id = typeof idParam === 'string' ? idParam : Array.isArray(idParam) ? idParam[0] ?? '' : '';
  const { householdId } = useAuth();

  const isNew = id === 'new';

  const [loading, setLoading] = useState(!isNew);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [freqAmount, setFreqAmount] = useState('');
  const [freqUnit, setFreqUnit] = useState<ReachFrequencyUnit>('weeks');
  const [saving, setSaving] = useState(false);

  const contactIdRef = useRef(id);
  contactIdRef.current = id;
  const detailReq = useRequestGeneration();

  useFocusEffect(
    useCallback(() => {
      if (isNew) {
        setLoading(false);
        navigation.setOptions({ title: 'New contact' });
        return;
      }
      const targetId = id;
      const gen = detailReq.next();
      navigation.setOptions({ title: 'Contact' });
      void (async () => {
        setLoading(true);
        setLoadError(null);
        try {
          const c = await getContact(targetId, { householdId: householdId ?? null });
          if (!detailReq.isCurrent(gen) || contactIdRef.current !== targetId) return;
          setName(c.name);
          setPhone(c.phone ?? '');
          setEmail(c.email ?? '');
          setNotes(c.notes ?? '');
          const decoded = apiDaysToReachOut(c.keepInTouchFrequencyDays);
          if (decoded) {
            setFreqAmount(decoded.amount);
            setFreqUnit(decoded.unit);
          } else {
            setFreqAmount('');
            setFreqUnit('weeks');
          }
        } catch (e) {
          if (detailReq.isCurrent(gen) && contactIdRef.current === targetId) {
            setLoadError(e instanceof Error ? e.message : 'Could not load contact.');
          }
        } finally {
          if (detailReq.isCurrent(gen) && contactIdRef.current === targetId) {
            setLoading(false);
          }
        }
      })();
    }, [id, isNew, householdId, navigation, detailReq])
  );

  const parseReachOutDays = (): number | null => {
    const t = freqAmount.trim();
    if (!t) return null;
    const n = parseInt(t, 10);
    if (!Number.isFinite(n) || n < 1) return null;
    const caps =
      freqUnit === 'days' ? 365 : freqUnit === 'weeks' ? 52 : 12;
    if (n > caps) return null;
    const days = reachOutToApiDays(n, freqUnit);
    return days >= 1 && days <= 365 ? days : null;
  };

  const onSave = async () => {
    if (!name.trim()) {
      Alert.alert('Name required', 'Add a name for this contact.');
      return;
    }
    const freq = parseReachOutDays();
    if (freqAmount.trim() && freq == null) {
      Alert.alert(
        'Frequency',
        freqUnit === 'days'
          ? 'Use 1–365 days, or leave blank.'
          : freqUnit === 'weeks'
            ? 'Use 1–52 weeks, or leave blank.'
            : 'Use 1–12 months, or leave blank.'
      );
      return;
    }
    setSaving(true);
    try {
      if (isNew) {
        await createContact(
          {
            name: name.trim(),
            phone: phone.trim() || null,
            email: email.trim() || null,
            notes: notes.trim() || null,
            keepInTouchFrequencyDays: freq,
          },
          { householdId: householdId ?? null }
        );
        Alert.alert('Saved', 'Contact was created.', [
          {
            text: 'OK',
            onPress: () => navigateBackOrReplace(router, { navigation, fallback: '/contacts' }),
          },
        ]);
      } else {
        await updateContact(
          id,
          {
            name: name.trim(),
            phone: phone.trim() || null,
            email: email.trim() || null,
            notes: notes.trim() || null,
            keepInTouchFrequencyDays: freq,
          },
          { householdId: householdId ?? null }
        );
        Alert.alert('Saved', 'Contact was updated.');
      }
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setSaving(false);
    }
  };

  const onDelete = () => {
    if (isNew) return;
    Alert.alert('Delete contact?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteContact(id, { householdId: householdId ?? null });
              navigateBackOrReplace(router, { navigation, fallback: '/contacts' });
            } catch (e) {
              Alert.alert('Delete failed', e instanceof Error ? e.message : 'Try again.');
            }
          })();
        },
      },
    ]);
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <ActivityIndicator color={theme.brand} style={styles.loader} />
      </SafeAreaView>
    );
  }

  if (loadError && !isNew) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <Text style={styles.error}>{loadError}</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={88}>
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <Text style={styles.label}>Name</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="e.g. Alex"
            placeholderTextColor={theme.textSecondary}
            style={styles.input}
          />

          <Text style={styles.label}>Phone</Text>
          <TextInput
            value={phone}
            onChangeText={setPhone}
            placeholder="Optional"
            placeholderTextColor={theme.textSecondary}
            style={styles.input}
            keyboardType="phone-pad"
          />

          <Text style={styles.label}>Email</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="Optional"
            placeholderTextColor={theme.textSecondary}
            style={styles.input}
            keyboardType="email-address"
            autoCapitalize="none"
          />

          <Text style={styles.label}>Reach out every</Text>
          <View style={styles.freqRow}>
            <TextInput
              value={freqAmount}
              onChangeText={(t: string) => setFreqAmount(t.replace(/\D/g, ''))}
              placeholder="—"
              placeholderTextColor={theme.textSecondary}
              style={styles.freqAmountInput}
              keyboardType="number-pad"
              maxLength={3}
            />
            <View style={styles.freqUnitRow}>
              {(
                [
                  { unit: 'days' as const, label: 'Days' },
                  { unit: 'weeks' as const, label: 'Weeks' },
                  { unit: 'months' as const, label: 'Months' },
                ] as const
              ).map(({ unit, label }) => (
                <Pressable
                  key={unit}
                  onPress={() => setFreqUnit(unit)}
                  style={[styles.freqUnitPill, freqUnit === unit && styles.freqUnitPillActive]}>
                  <Text
                    style={[styles.freqUnitPillText, freqUnit === unit && styles.freqUnitPillTextActive]}>
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
          <Text style={styles.hint}>
            Leave blank to let weekly keep-in-touch suggestions rotate you through everyone occasionally. Months are
            saved as 30-day intervals on the server.
          </Text>

          <Text style={styles.label}>Notes</Text>
          <TextInput
            value={notes}
            onChangeText={setNotes}
            placeholder="Optional"
            placeholderTextColor={theme.textSecondary}
            style={[styles.input, styles.inputMultiline]}
            multiline
          />

          <Pressable
            onPress={() => void onSave()}
            disabled={saving}
            style={[styles.saveBtn, saving && styles.btnMuted]}>
            {saving ? (
              <ActivityIndicator color={theme.background} />
            ) : (
              <Text style={styles.saveBtnText}>{isNew ? 'Create contact' : 'Save changes'}</Text>
            )}
          </Pressable>

          {!isNew ? (
            <Pressable onPress={onDelete} style={styles.deleteBtn}>
              <MaterialIcons name="delete-outline" size={22} color={theme.danger} />
              <Text style={styles.deleteBtnText}>Delete contact</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    flex: { flex: 1 },
    safe: { flex: 1, backgroundColor: theme.background },
    scroll: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.sm },
    loader: { marginTop: spacing.xl },
    error: { color: theme.danger, padding: spacing.md },
    label: {
      color: theme.textSecondary,
      fontSize: 13,
      fontWeight: '600',
      marginTop: spacing.sm,
    },
    hint: {
      color: theme.textSecondary,
      fontSize: 12,
      lineHeight: 18,
      marginTop: -spacing.xs,
    },
    input: {
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      fontSize: 16,
      color: theme.textPrimary,
      backgroundColor: theme.surface,
    },
    inputMultiline: { minHeight: 96, textAlignVertical: 'top' },
    saveBtn: {
      marginTop: spacing.lg,
      backgroundColor: theme.brand,
      borderRadius: radius.md,
      paddingVertical: spacing.md,
      alignItems: 'center',
      minHeight: 48,
      justifyContent: 'center',
    },
    saveBtnText: { color: theme.background, fontSize: 16, fontWeight: '800' },
    btnMuted: { opacity: 0.6 },
    deleteBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      marginTop: spacing.lg,
      paddingVertical: spacing.md,
    },
    deleteBtnText: { color: theme.danger, fontSize: 16, fontWeight: '700' },
    freqRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      flexWrap: 'wrap',
    },
    freqAmountInput: {
      width: 72,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
      fontSize: 18,
      fontWeight: '700',
      color: theme.textPrimary,
      textAlign: 'center',
      backgroundColor: theme.surface,
    },
    freqUnitRow: {
      flex: 1,
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      minWidth: 180,
    },
    freqUnitPill: {
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceAlt,
    },
    freqUnitPillActive: {
      borderColor: theme.brand,
      backgroundColor: theme.brand,
    },
    freqUnitPillText: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.textSecondary,
    },
    freqUnitPillTextActive: {
      color: theme.background,
    },
  });
