import { Image } from 'expo-image';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Alert, Keyboard, Pressable, StyleSheet, Text, TextInput, TouchableWithoutFeedback, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/auth-context';
import { resetPasswordWithApi } from '@/src/services/auth-api';

export default function ResetPasswordScreen() {
  const router = useRouter();
  const { establishSession } = useAuth();
  const params = useLocalSearchParams<{ token?: string | string[] }>();
  const token = useMemo(() => {
    const raw = params.token;
    if (typeof raw === 'string') return raw.trim();
    if (Array.isArray(raw) && typeof raw[0] === 'string') return raw[0].trim();
    return '';
  }, [params.token]);

  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit() {
    if (!token) {
      Alert.alert('Invalid link', 'Open the reset link from your email again.');
      return;
    }
    if (password.length < 8) {
      Alert.alert('Password', 'Use at least 8 characters.');
      return;
    }
    if (password !== passwordConfirmation) {
      Alert.alert('Password', 'Password and confirmation must match.');
      return;
    }

    try {
      setIsSubmitting(true);
      const result = await resetPasswordWithApi({ token, password, passwordConfirmation });
      await establishSession(result);
      router.replace('/(tabs)');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Request failed.';
      Alert.alert('Could not reset password', msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!token) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.centered}>
          <Text style={styles.title}>Link expired or invalid</Text>
          <Text style={styles.subtitle}>Request a new reset link from the sign-in screen.</Text>
          <Link href="/(auth)/login" style={styles.link}>
            Back to sign in
          </Link>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
        <View style={styles.container}>
          <Image contentFit="contain" source={require('@/assets/images/garaa-app-icon.png')} style={styles.logo} />
          <Text style={styles.title}>Choose a new password</Text>
          <Text style={styles.subtitle}>Your previous sessions will be signed out after you save.</Text>

          <View style={styles.passwordOuter}>
            <TextInput
              onChangeText={setPassword}
              placeholder="New password (8+ characters)"
              placeholderTextColor="#6F7B9A"
              secureTextEntry={!passwordVisible}
              style={styles.passwordInput}
              value={password}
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

          <View style={styles.passwordOuter}>
            <TextInput
              onChangeText={setPasswordConfirmation}
              placeholder="Confirm new password"
              placeholderTextColor="#6F7B9A"
              secureTextEntry={!confirmVisible}
              style={styles.passwordInput}
              value={passwordConfirmation}
              autoCapitalize="none"
            />
            <Pressable
              onPress={() => setConfirmVisible((v) => !v)}
              style={styles.passwordEye}
              accessibilityLabel={confirmVisible ? 'Hide confirmation' : 'Show confirmation'}
              hitSlop={8}>
              <MaterialIcons name={confirmVisible ? 'visibility-off' : 'visibility'} size={22} color="#6F7B9A" />
            </Pressable>
          </View>

          <Pressable onPress={() => void handleSubmit()} style={styles.primaryButton}>
            <Text style={styles.primaryText}>{isSubmitting ? 'Saving…' : 'Save password & sign in'}</Text>
          </Pressable>

          <Link href="/(auth)/login" style={styles.link}>
            Back to sign in
          </Link>
        </View>
      </TouchableWithoutFeedback>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0B0F17',
  },
  centered: {
    flex: 1,
    paddingHorizontal: 24,
    justifyContent: 'center',
    gap: 12,
  },
  container: {
    flex: 1,
    paddingHorizontal: 24,
    justifyContent: 'center',
    gap: 12,
  },
  title: {
    color: '#F0F2F8',
    fontSize: 28,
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
    lineHeight: 20,
    marginBottom: 8,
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
  primaryButton: {
    height: 46,
    borderRadius: 12,
    backgroundColor: '#F5C842',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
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
