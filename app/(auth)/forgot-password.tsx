import { Image } from 'expo-image';
import { Link } from 'expo-router';
import { useState } from 'react';
import { Alert, Keyboard, Pressable, StyleSheet, Text, TextInput, TouchableWithoutFeedback, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { forgotPasswordWithApi } from '@/src/services/auth-api';

export default function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit() {
    const normalizedEmail = email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(normalizedEmail)) {
      Alert.alert('Email', 'Please enter a valid email address.');
      return;
    }

    try {
      setIsSubmitting(true);
      const message = await forgotPasswordWithApi(normalizedEmail);
      Alert.alert('Check your email', message, [{ text: 'OK' }]);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Request failed.';
      Alert.alert('Could not send reset email', msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
        <View style={styles.container}>
          <Image contentFit="contain" source={require('@/assets/images/garaa-app-icon.png')} style={styles.logo} />
          <Text style={styles.title}>Reset password</Text>
          <Text style={styles.subtitle}>
            We&apos;ll email you a link to choose a new password. For security, we don&apos;t reveal whether an account
            exists.
          </Text>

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

          <Pressable onPress={() => void handleSubmit()} style={styles.primaryButton}>
            <Text style={styles.primaryText}>{isSubmitting ? 'Sending…' : 'Send reset link'}</Text>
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
  input: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#25324A',
    backgroundColor: '#121827',
    color: '#F0F2F8',
    paddingHorizontal: 14,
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
