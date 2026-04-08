import { Image } from 'expo-image';
import { Link } from 'expo-router';
import { useState } from 'react';
import { Alert, Keyboard, Pressable, StyleSheet, Text, TextInput, TouchableWithoutFeedback, View } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/auth-context';
import { TermsWebModal } from '@/src/components/terms-web-modal';
import { APP_DISPLAY_NAME, TERMS_OF_SERVICE_URL } from '@/src/design-system/branding';

export default function RegisterScreen() {
  const { register } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [termsModalOpen, setTermsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function validateRegistration() {
    const normalizedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (normalizedName.length < 2) {
      throw new Error('Name must be at least 2 characters.');
    }
    if (!emailRegex.test(normalizedEmail)) {
      throw new Error('Please enter a valid email address.');
    }
    if (password.trim().length < 8) {
      throw new Error('Password must be at least 8 characters.');
    }
    if (!termsAccepted) {
      throw new Error('Please read and accept the Terms of Service.');
    }
  }

  async function handleRegister() {
    try {
      validateRegistration();
      setIsSubmitting(true);
      await register(name, email, password, {
        acceptTerms: termsAccepted,
        phone: phone.trim() || null,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to create account.';
      Alert.alert('Registration failed', message);
    } finally {
      setIsSubmitting(false);
    }
  }

  const canSubmit = termsAccepted && !isSubmitting;

  return (
    <>
      <TermsWebModal
        visible={termsModalOpen}
        onClose={() => setTermsModalOpen(false)}
        url={TERMS_OF_SERVICE_URL}
      />
      <SafeAreaView style={styles.safeArea}>
        <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
          <View style={styles.container}>
            <Image contentFit="contain" source={require('@/assets/images/garaa-app-icon.png')} style={styles.logo} />
            <Text style={styles.title}>Create account</Text>
            <Text style={styles.subtitle}>Register to unlock your {APP_DISPLAY_NAME} workspace.</Text>

            <TextInput
              autoCapitalize="words"
              autoCorrect={false}
              onChangeText={setName}
              placeholder="Full name"
              placeholderTextColor="#6F7B9A"
              style={styles.input}
              value={name}
            />
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              onChangeText={setEmail}
              placeholder="Email"
              placeholderTextColor="#6F7B9A"
              style={styles.input}
              value={email}
            />
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="phone-pad"
              onChangeText={setPhone}
              placeholder="Phone (optional)"
              placeholderTextColor="#6F7B9A"
              style={styles.input}
              value={phone}
            />
            <View style={styles.passwordOuter}>
              <TextInput
                onChangeText={setPassword}
                placeholder="Password (min. 8 characters)"
                placeholderTextColor="#6F7B9A"
                secureTextEntry={!passwordVisible}
                style={styles.passwordInput}
                value={password}
              />
              <Pressable
                onPress={() => setPasswordVisible((v) => !v)}
                style={styles.passwordEye}
                accessibilityLabel={passwordVisible ? 'Hide password' : 'Show password'}
                hitSlop={8}>
                <MaterialIcons name={passwordVisible ? 'visibility-off' : 'visibility'} size={22} color="#6F7B9A" />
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

            <Pressable
              onPress={handleRegister}
              style={[styles.primaryButton, (!canSubmit || isSubmitting) && styles.primaryButtonDisabled]}
              disabled={!canSubmit || isSubmitting}>
              <Text style={styles.primaryText}>{isSubmitting ? 'Creating account...' : 'Register'}</Text>
            </Pressable>

            <Link href="/(auth)/login" style={styles.link}>
              Already have an account? Sign in
            </Link>
          </View>
        </TouchableWithoutFeedback>
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0B0F17',
  },
  container: {
    flex: 1,
    paddingHorizontal: 24,
    justifyContent: 'center',
    gap: 12,
  },
  title: {
    color: '#F0F2F8',
    fontSize: 34,
    fontWeight: '700',
  },
  logo: {
    width: 220,
    height: 58,
    marginBottom: 10,
  },
  subtitle: {
    color: '#8E95B0',
    fontSize: 14,
    marginBottom: 8,
  },
  input: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#25324A',
    backgroundColor: '#121827',
    color: '#F0F2F8',
    paddingHorizontal: 14,
  },
  passwordOuter: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#25324A',
    backgroundColor: '#121827',
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 6,
  },
  passwordInput: {
    flex: 1,
    height: 48,
    paddingHorizontal: 14,
    color: '#F0F2F8',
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
    marginTop: 4,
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
  primaryButton: {
    height: 46,
    borderRadius: 12,
    backgroundColor: '#F5C842',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryButtonDisabled: {
    opacity: 0.45,
  },
  primaryText: {
    color: '#1A1200',
    fontSize: 14,
    fontWeight: '700',
  },
  link: {
    color: '#A78BFA',
    fontSize: 14,
    textAlign: 'center',
    marginTop: 6,
  },
});
