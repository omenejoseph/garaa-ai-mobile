import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useOptionalAuth } from '@/src/auth/auth-context';

export function EmailVerificationBanner() {
  const insets = useSafeAreaInsets();
  const auth = useOptionalAuth();
  const user = auth?.user ?? null;
  const resendVerificationEmail = auth?.resendVerificationEmail;
  const refreshUserFromProfile = auth?.refreshUserFromProfile;

  const [resendBusy, setResendBusy] = useState(false);
  const [checkBusy, setCheckBusy] = useState(false);

  const visible = useMemo(() => {
    if (!auth || !resendVerificationEmail || !refreshUserFromProfile) return false;
    const email = user?.email?.trim();
    if (!email || !email.includes('@')) return false;
    return user?.emailVerifiedAt === null;
  }, [auth, user, resendVerificationEmail, refreshUserFromProfile]);

  const onResend = useCallback(async () => {
    if (!resendVerificationEmail) return;
    setResendBusy(true);
    try {
      const msg = await resendVerificationEmail();
      Alert.alert('Email sent', msg);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not resend verification email.';
      Alert.alert('Resend failed', message);
    } finally {
      setResendBusy(false);
    }
  }, [resendVerificationEmail]);

  const onCheckVerified = useCallback(async () => {
    if (!refreshUserFromProfile) return;
    setCheckBusy(true);
    try {
      const ok = await refreshUserFromProfile();
      if (!ok) {
        Alert.alert(
          'Not verified yet',
          'We still do not see a verified email on your account. Open the link in your inbox, then tap I’ve verified again.'
        );
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not refresh your profile.';
      Alert.alert('Check failed', message);
    } finally {
      setCheckBusy(false);
    }
  }, [refreshUserFromProfile]);

  if (!visible) return null;

  return (
    <View style={[styles.wrap, { paddingTop: 10 + insets.top }]}>
      <MaterialIcons name="mark-email-unread" size={22} color="#FDE68A" style={styles.icon} />
      <View style={styles.textCol}>
        <Text style={styles.title}>Verify your email</Text>
        <Text style={styles.body}>We sent a link to {user?.email?.trim()}. Check your inbox to verify your account.</Text>
      </View>
      <View style={styles.actionsCol}>
        <Pressable
          onPress={() => void onCheckVerified()}
          disabled={resendBusy || checkBusy}
          style={[styles.checkBtn, (resendBusy || checkBusy) && styles.btnDisabled]}
          accessibilityRole="button"
          accessibilityLabel="I have verified my email">
          {checkBusy ? (
            <ActivityIndicator size="small" color="#FDE68A" />
          ) : (
            <Text style={styles.checkBtnText}>I&apos;ve verified</Text>
          )}
        </Pressable>
        <Pressable
          onPress={() => void onResend()}
          disabled={resendBusy || checkBusy}
          style={[styles.resend, (resendBusy || checkBusy) && styles.btnDisabled]}
          accessibilityRole="button"
          accessibilityLabel="Resend verification email">
          {resendBusy ? (
            <ActivityIndicator size="small" color="#111827" />
          ) : (
            <Text style={styles.resendText}>Resend</Text>
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 10,
    paddingHorizontal: 14,
    backgroundColor: '#422006',
    borderBottomWidth: 1,
    borderBottomColor: '#713F12',
  },
  icon: {
    alignSelf: 'flex-start',
    marginTop: 2,
  },
  textCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  title: {
    color: '#FDE68A',
    fontSize: 14,
    fontWeight: '800',
  },
  body: {
    color: '#FCD34D',
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  actionsCol: {
    flexDirection: 'column',
    gap: 6,
    alignItems: 'stretch',
  },
  checkBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FCD34D',
    backgroundColor: 'transparent',
    minWidth: 112,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkBtnText: {
    color: '#FDE68A',
    fontSize: 12,
    fontWeight: '800',
  },
  resend: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#FCD34D',
    minWidth: 76,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDisabled: {
    opacity: 0.6,
  },
  resendText: {
    color: '#111827',
    fontSize: 12,
    fontWeight: '800',
  },
});
