import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useLocalSearchParams, useRouter } from 'expo-router';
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
import { TermsWebModal } from '@/src/components/terms-web-modal';
import { APP_DISPLAY_NAME, TERMS_OF_SERVICE_URL } from '@/src/design-system/branding';
import { acceptInvitationByToken } from '@/src/services/invitations-api';

type AccountMode = 'new' | 'existing';

export default function AcceptInvitationScreen() {
  const router = useRouter();
  const { establishSession } = useAuth();
  const { token: tokenParam } = useLocalSearchParams<{ token?: string }>();
  const token = typeof tokenParam === 'string' ? tokenParam : '';

  const [accountMode, setAccountMode] = useState<AccountMode>('new');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [termsModalOpen, setTermsModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit() {
    if (!token.trim()) {
      Alert.alert('Invalid link', 'This invitation link is missing a token.');
      return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(normalizedEmail)) {
      Alert.alert('Email', 'Enter the email you will use to sign in to GaraaAI.');
      return;
    }
    if (!password || password.length < 8) {
      Alert.alert('Password', 'Enter a password with at least 8 characters.');
      return;
    }
    if (accountMode === 'new') {
      if (password !== passwordConfirmation) {
        Alert.alert('Password', 'Password and confirmation must match.');
        return;
      }
      if (!termsAccepted) {
        Alert.alert('Terms of Service', 'Please read and accept the Terms of Service to continue.');
        return;
      }
    }

    try {
      setSubmitting(true);
      const result = await acceptInvitationByToken({
        token: token.trim(),
        email: normalizedEmail,
        password,
        passwordConfirmation: accountMode === 'new' ? passwordConfirmation : undefined,
        phone: phone.trim() || null,
      });
      await establishSession(result);
      router.replace('/(tabs)');
    } catch (e) {
      Alert.alert('Could not accept invitation', e instanceof Error ? e.message : 'Request failed.');
    } finally {
      setSubmitting(false);
    }
  }

  if (!token) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.centered}>
          <MaterialIcons name="error-outline" size={48} color="#FF6B6B" />
          <Text style={styles.title}>Invalid invitation</Text>
          <Text style={styles.meta}>Open the link from your invitation message.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const canSubmit =
    accountMode === 'existing' ? !submitting : termsAccepted && !submitting;

  return (
    <>
      <TermsWebModal
        visible={termsModalOpen}
        onClose={() => setTermsModalOpen(false)}
        url={TERMS_OF_SERVICE_URL}
      />
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={64}>
          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
            <Text style={styles.title}>Join household</Text>
            <Text style={styles.meta}>
              Enter the email you’ll use to sign in, and your password. This is required for shared-link invitations; use
              the same email if you were invited by email or SMS.
            </Text>

            <Text style={styles.label}>Email</Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor="#6F7B9A"
              style={styles.input}
              autoCapitalize="none"
              keyboardType="email-address"
            />

            <Text style={styles.label}>Phone (optional)</Text>
            <TextInput
              value={phone}
              onChangeText={setPhone}
              placeholder="For your profile — optional"
              placeholderTextColor="#6F7B9A"
              style={styles.input}
              keyboardType="phone-pad"
            />

            <Text style={styles.label}>Account</Text>
            <View style={styles.modeRow}>
              <Pressable
                onPress={() => setAccountMode('new')}
                style={[styles.modeChip, accountMode === 'new' && styles.modeChipActive]}>
                <Text style={[styles.modeChipText, accountMode === 'new' && styles.modeChipTextActive]}>New account</Text>
              </Pressable>
              <Pressable
                onPress={() => setAccountMode('existing')}
                style={[styles.modeChip, accountMode === 'existing' && styles.modeChipActive]}>
                <Text style={[styles.modeChipText, accountMode === 'existing' && styles.modeChipTextActive]}>
                  I already have an account
                </Text>
              </Pressable>
            </View>

            <Text style={styles.label}>Password</Text>
            <Text style={styles.hintSmall}>
              {accountMode === 'new'
                ? `Choose a password for your new ${APP_DISPLAY_NAME} account.`
                : `Use the password you already use to sign in to ${APP_DISPLAY_NAME}.`}
            </Text>
            <View style={styles.passwordOuter}>
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="At least 8 characters"
                placeholderTextColor="#6F7B9A"
                style={styles.passwordInput}
                secureTextEntry={!passwordVisible}
                autoCapitalize="none"
              />
              <Pressable
                onPress={() => setPasswordVisible((v) => !v)}
                style={styles.passwordEye}
                accessibilityLabel={passwordVisible ? 'Hide password' : 'Show password'}
                hitSlop={8}>
                <MaterialIcons name={passwordVisible ? 'visibility-off' : 'visibility'} size={22} color="#6F7B9A" />
              </Pressable>
            </View>

            {accountMode === 'new' ? (
              <>
                <Text style={styles.label}>Confirm password</Text>
                <View style={styles.passwordOuter}>
                  <TextInput
                    value={passwordConfirmation}
                    onChangeText={setPasswordConfirmation}
                    placeholder="Re-enter password"
                    placeholderTextColor="#6F7B9A"
                    style={styles.passwordInput}
                    secureTextEntry={!confirmVisible}
                    autoCapitalize="none"
                  />
                  <Pressable
                    onPress={() => setConfirmVisible((v) => !v)}
                    style={styles.passwordEye}
                    accessibilityLabel={confirmVisible ? 'Hide password confirmation' : 'Show password confirmation'}
                    hitSlop={8}>
                    <MaterialIcons name={confirmVisible ? 'visibility-off' : 'visibility'} size={22} color="#6F7B9A" />
                  </Pressable>
                </View>

                <Pressable
                  onPress={() => setTermsAccepted(!termsAccepted)}
                  style={styles.termsRow}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: termsAccepted }}>
                  <MaterialIcons
                    name={termsAccepted ? 'check-box' : 'check-box-outline-blank'}
                    size={24}
                    color={termsAccepted ? '#F5C842' : '#6F7B9A'}
                  />
                  <Text style={styles.termsLabel}>
                    I agree to the{' '}
                    <Text style={styles.termsLink} onPress={() => setTermsModalOpen(true)}>
                      Terms of Service
                    </Text>
                  </Text>
                </Pressable>
              </>
            ) : null}

            <Pressable
              onPress={() => void onSubmit()}
              disabled={!canSubmit}
              style={[styles.btn, (!canSubmit || submitting) && styles.btnDisabled]}>
              {submitting ? (
                <ActivityIndicator color="#111827" />
              ) : (
                <Text style={styles.btnText}>Accept & sign in</Text>
              )}
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0B0F17' },
  flex: { flex: 1 },
  scroll: { padding: 20, paddingTop: 24, gap: 10 },
  centered: { flex: 1, padding: 24, justifyContent: 'center', alignItems: 'center', gap: 12 },
  title: { color: '#F5F7FF', fontSize: 22, fontWeight: '700' },
  meta: { color: '#9DA9C2', fontSize: 14, lineHeight: 20 },
  label: { color: '#8E95B0', fontSize: 12, fontWeight: '700', marginTop: 4 },
  hintSmall: { color: '#64748B', fontSize: 12, lineHeight: 16, marginTop: -4 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#25324A',
    backgroundColor: '#121827',
    borderRadius: 12,
    paddingHorizontal: 14,
    color: '#F5F7FF',
    fontSize: 16,
  },
  modeRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  modeChip: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#25324A',
    backgroundColor: '#121827',
  },
  modeChipActive: {
    borderColor: '#F5C842',
    backgroundColor: '#2A2208',
  },
  modeChipText: { color: '#94A3B8', fontSize: 13, fontWeight: '600' },
  modeChipTextActive: { color: '#FDE68A' },
  passwordOuter: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#25324A',
    backgroundColor: '#121827',
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 6,
  },
  passwordInput: {
    flex: 1,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: '#F5F7FF',
    fontSize: 16,
  },
  passwordEye: {
    padding: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  termsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginTop: 8,
  },
  termsLabel: {
    flex: 1,
    color: '#CBD5E1',
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    paddingTop: 2,
  },
  termsLink: {
    color: '#A78BFA',
    fontWeight: '800',
    textDecorationLine: 'underline',
  },
  btn: {
    marginTop: 16,
    backgroundColor: '#FCD34D',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  btnDisabled: { opacity: 0.45 },
  btnText: { color: '#111827', fontSize: 16, fontWeight: '800' },
});
