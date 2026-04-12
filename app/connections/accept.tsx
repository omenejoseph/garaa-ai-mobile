import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useState } from 'react';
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
import { navigateBackOrReplace } from '@/src/navigation/navigate-back-or-replace';
import { acceptConnectionInviteLink } from '@/src/services/connections-api';

export default function AcceptConnectionInviteScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const navigation = useNavigation();
  const { isAuthenticated, householdId, user } = useAuth();
  const { token: tokenParam } = useLocalSearchParams<{ token?: string }>();
  const token = typeof tokenParam === 'string' ? tokenParam : '';

  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function onAccept() {
    if (!token.trim()) {
      Alert.alert('Invalid link', 'This invite is missing a token. Open the full link you were sent.');
      return;
    }
    if (!householdId) {
      Alert.alert('No household', 'Select or create a household, then open this link again.');
      return;
    }
    try {
      setSubmitting(true);
      await acceptConnectionInviteLink({
        token: token.trim(),
        householdId,
        message: message.trim() || null,
      });
      Alert.alert('Connected', 'You are now connected with the other household.', [
        { text: 'OK', onPress: () => router.replace('/connections') },
      ]);
    } catch (e) {
      Alert.alert('Could not connect', e instanceof Error ? e.message : 'Request failed.');
    } finally {
      setSubmitting(false);
    }
  }

  if (!token.trim()) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <View style={styles.centered}>
          <MaterialIcons name="error-outline" size={48} color="#FF6B6B" />
          <Text style={styles.title}>Invalid invite</Text>
          <Text style={styles.meta}>Open the connection invite link you received.</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!isAuthenticated) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <View style={styles.centered}>
          <MaterialIcons name="link" size={48} color={theme.brand} />
          <Text style={styles.title}>Sign in to connect</Text>
          <Text style={styles.meta}>
            Connect household links work after you sign in. Save this link, sign in, then open it again — or paste the
            token after signing in if your app supports it.
          </Text>
          <Pressable style={styles.primaryBtn} onPress={() => router.push('/login')}>
            <Text style={styles.primaryBtnText}>Sign in</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={64}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Text style={styles.title}>Accept connection</Text>
          <Text style={styles.meta}>
            Signed in as {user?.name ?? user?.email ?? 'member'}. Your active household will be linked to the
            household that shared this invite. Switch households in the app first if you need a different one.
          </Text>

          <Text style={styles.label}>Optional message</Text>
          <TextInput
            value={message}
            onChangeText={setMessage}
            placeholder="Say hi to the other household…"
            placeholderTextColor={theme.textSecondary}
            style={styles.input}
            multiline
            maxLength={500}
          />

          <Pressable
            onPress={() => void onAccept()}
            disabled={submitting}
            style={[styles.primaryBtn, submitting && styles.primaryBtnDisabled]}>
            {submitting ? (
              <ActivityIndicator color="#111827" />
            ) : (
              <Text style={styles.primaryBtnText}>Connect households</Text>
            )}
          </Pressable>

          <Pressable
            onPress={() => navigateBackOrReplace(router, { navigation, fallback: '/connections' })}
            disabled={submitting}
            style={styles.textBtn}>
            <Text style={styles.textBtnLabel}>Cancel</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function makeStyles(theme: ReturnType<typeof useAppTheme>) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: '#0B0F17' },
    flex: { flex: 1 },
    scroll: { padding: spacing.lg, paddingBottom: spacing.xl },
    centered: { flex: 1, padding: spacing.lg, justifyContent: 'center', alignItems: 'center' },
    title: { color: theme.textPrimary, fontSize: 22, fontWeight: '800', textAlign: 'center', marginTop: spacing.md },
    meta: {
      color: theme.textSecondary,
      fontSize: 15,
      textAlign: 'center',
      marginTop: spacing.md,
      lineHeight: 22,
    },
    label: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '700',
      marginTop: spacing.lg,
      marginBottom: spacing.xs,
    },
    input: {
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      padding: spacing.md,
      color: theme.textPrimary,
      backgroundColor: '#111A31',
      minHeight: 88,
      textAlignVertical: 'top',
    },
    primaryBtn: {
      marginTop: spacing.lg,
      backgroundColor: theme.brand,
      borderRadius: radius.md,
      paddingVertical: 14,
      alignItems: 'center',
    },
    primaryBtnDisabled: { opacity: 0.65 },
    primaryBtnText: { color: '#111827', fontWeight: '800', fontSize: 16 },
    textBtn: { marginTop: spacing.md, alignItems: 'center', padding: spacing.sm },
    textBtnLabel: { color: theme.textSecondary, fontWeight: '700' },
  });
}
