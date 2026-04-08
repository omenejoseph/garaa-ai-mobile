import { Image } from 'expo-image';
import * as AppleAuthentication from 'expo-apple-authentication';
import { Asset } from 'expo-asset';
import * as Google from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';
import { Link } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import {
  Alert,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { SvgUri } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/auth-context';
import { APP_DISPLAY_NAME } from '@/src/design-system/branding';

WebBrowser.maybeCompleteAuthSession();

function extractGoogleOAuthToken(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const payload = data as {
    authentication?: { accessToken?: string; idToken?: string };
    params?: { access_token?: string; id_token?: string };
  };
  const access = payload.authentication?.accessToken ?? payload.params?.access_token;
  if (typeof access === 'string' && access.trim()) return access.trim();
  const id = payload.authentication?.idToken ?? payload.params?.id_token;
  if (typeof id === 'string' && id.trim()) return id.trim();
  return null;
}

export default function LoginScreen() {
  const { signIn, signInWithSocial, lastUsedEmail } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [socialSubmitting, setSocialSubmitting] = useState<'google' | 'apple' | null>(null);
  const [appleAvailable, setAppleAvailable] = useState(false);

  const googleClientIds = useMemo(
    () => ({
      ios: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '',
      android: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ?? '',
      web: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '',
    }),
    []
  );
  const googleIconUri = useMemo(
    () => Asset.fromModule(require('@/assets/images/ios_light_sq_na.svg')).uri,
    []
  );

  const [googleRequest, googleResponse, promptGoogle] = Google.useAuthRequest({
    iosClientId: googleClientIds.ios || undefined,
    androidClientId: googleClientIds.android || undefined,
    webClientId: googleClientIds.web || undefined,
  });

  useEffect(() => {
    if (lastUsedEmail) {
      setEmail(lastUsedEmail);
    }
  }, [lastUsedEmail]);

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    void (async () => {
      try {
        const available = await AppleAuthentication.isAvailableAsync();
        setAppleAvailable(available);
      } catch {
        setAppleAvailable(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!googleResponse) return;
    if (googleResponse.type !== 'success') {
      if (socialSubmitting === 'google') setSocialSubmitting(null);
      return;
    }
    const token = extractGoogleOAuthToken(googleResponse);
    if (!token) {
      setSocialSubmitting(null);
      Alert.alert('Google sign-in failed', 'No OAuth token was returned by Google.');
      return;
    }
    void (async () => {
      try {
        await signInWithSocial('google', token);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unable to sign in with Google.';
        Alert.alert('Google sign-in failed', message);
      } finally {
        setSocialSubmitting(null);
      }
    })();
  }, [googleResponse, signInWithSocial, socialSubmitting]);

  function validateCredentials() {
    const normalizedEmail = email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(normalizedEmail)) {
      throw new Error('Please enter a valid email address.');
    }
    if (password.trim().length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }
  }

  async function handleSignIn() {
    try {
      validateCredentials();
      setIsSubmitting(true);
      await signIn(email, password);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to sign in.';
      Alert.alert('Sign in failed', message);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleGoogleSignIn() {
    if (isSubmitting || socialSubmitting) return;
    const hasClientIdForPlatform =
      Platform.OS === 'ios'
        ? Boolean(googleClientIds.ios.trim())
        : Platform.OS === 'android'
          ? Boolean(googleClientIds.android.trim())
          : Boolean(googleClientIds.web.trim());
    if (!hasClientIdForPlatform) {
      Alert.alert('Google sign-in', 'Google OAuth is not configured for this app build yet.');
      return;
    }
    if (!googleRequest) {
      Alert.alert('Google sign-in', 'Google sign-in is not ready yet. Please try again.');
      return;
    }
    try {
      setSocialSubmitting('google');
      await promptGoogle();
    } catch (error) {
      setSocialSubmitting(null);
      const message = error instanceof Error ? error.message : 'Unable to start Google sign-in.';
      Alert.alert('Google sign-in failed', message);
    }
  }

  async function handleAppleSignIn() {
    if (isSubmitting || socialSubmitting) return;
    if (Platform.OS !== 'ios' || !appleAvailable) {
      Alert.alert('Apple sign-in', 'Sign in with Apple is not available on this device.');
      return;
    }
    try {
      setSocialSubmitting('apple');
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      });
      const identityToken = credential.identityToken?.trim();
      if (!identityToken) {
        throw new Error('Apple did not return a valid identity token.');
      }
      await signInWithSocial('apple', identityToken);
    } catch (error) {
      if (error instanceof Error && error.message.includes('ERR_REQUEST_CANCELED')) {
        return;
      }
      const message = error instanceof Error ? error.message : 'Unable to sign in with Apple.';
      Alert.alert('Apple sign-in failed', message);
    } finally {
      setSocialSubmitting(null);
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
        <View style={styles.container}>
          <View style={styles.headerWrap}>
            <Image contentFit="contain" source={require('@/assets/images/garaa-app-icon.png')} style={styles.logo} />
            <Text style={styles.title}>Welcome back</Text>
            <Text style={styles.subtitle}>Sign in to continue to {APP_DISPLAY_NAME}.</Text>

            <View style={styles.socialRow}>
              {Platform.OS === 'ios' && appleAvailable ? (
                <Pressable
                  onPress={() => void handleAppleSignIn()}
                  disabled={isSubmitting || socialSubmitting !== null}
                  style={[styles.socialIconButton, styles.appleIconButton, (isSubmitting || socialSubmitting !== null) && styles.socialButtonDisabled]}>
                  <MaterialIcons name="apple" size={30} color="#FFFFFF" />
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => void handleGoogleSignIn()}
                disabled={isSubmitting || socialSubmitting !== null}
                style={[
                  styles.socialIconButton,
                  styles.googleIconButton,
                  (isSubmitting || socialSubmitting !== null) && styles.socialButtonDisabled,
                ]}>
                <SvgUri uri={googleIconUri} width={44} height={44} />
              </Pressable>
            </View>
          </View>

          <View style={styles.formWrap}>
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
            <View style={styles.passwordOuter}>
              <TextInput
                onChangeText={setPassword}
                placeholder="Password"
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
          </View>

          <Pressable onPress={handleSignIn} style={styles.primaryButton} disabled={Boolean(socialSubmitting)}>
            <Text style={styles.primaryText}>{isSubmitting ? 'Signing in...' : 'Sign In'}</Text>
          </Pressable>

          <Link href="/(auth)/forgot-password" style={styles.link}>
            Forgot password?
          </Link>

          <Link href="/(auth)/register" style={styles.link}>
            Create an account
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
  headerWrap: {
    alignItems: 'center',
    alignSelf: 'center',
  },
  formWrap: {
    width: '100%',
    alignSelf: 'center',
    maxWidth: 520,
    gap: 12,
  },
  title: {
    color: '#F0F2F8',
    fontSize: 34,
    fontWeight: '700',
    textAlign: 'center',
  },
  logo: {
    width: 220,
    height: 58,
    marginBottom: 10,
    alignSelf: 'center',
  },
  subtitle: {
    color: '#8E95B0',
    fontSize: 14,
    marginBottom: 8,
    textAlign: 'center',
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
  socialRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 14,
    marginBottom: 4,
  },
  socialIconButton: {
    width: 58,
    height: 58,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 3,
  },
  appleIconButton: {
    backgroundColor: '#000000',
    borderColor: '#000000',
  },
  googleIconButton: {
    backgroundColor: 'transparent',
    borderColor: 'transparent',
    shadowOpacity: 0,
    elevation: 0,
  },
  socialButtonDisabled: {
    opacity: 0.6,
  },
  link: {
    color: '#A78BFA',
    fontSize: 14,
    textAlign: 'center',
    marginTop: 6,
  },
});
