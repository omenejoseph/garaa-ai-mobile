import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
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
import { createUploadUrl, uploadFileToPresignedUrl } from '@/src/services/storage-api';
import { getUserProfile, updateUserProfile } from '@/src/services/user-settings-api';

export default function ProfileScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const { user, signOut, patchSessionUser } = useAuth();

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [profileUserId, setProfileUserId] = useState<string | null>(null);

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;

      (async () => {
        setIsLoading(true);
        setLoadError(null);
        try {
          const profile = await getUserProfile();
          if (cancelled) return;
          setProfileUserId(profile.id);
          setName(profile.name);
          setUsername(profile.username ?? '');
          await patchSessionUser({
            id: profile.id,
            name: profile.name,
            email: profile.email,
            username: profile.username,
            profilePictureUrl: profile.profile_picture_url,
          });
        } catch (e) {
          if (!cancelled) {
            setLoadError(e instanceof Error ? e.message : 'Could not load profile.');
          }
        } finally {
          if (!cancelled) setIsLoading(false);
        }
      })();

      return () => {
        cancelled = true;
      };
    }, [patchSessionUser])
  );

  const profileImageUrl = user?.profilePictureUrl;

  const onSaveProfile = async () => {
    if (!name.trim()) {
      Alert.alert('Name required', 'Please enter your display name.');
      return;
    }
    setSavingProfile(true);
    setActionError(null);
    try {
      const updated = await updateUserProfile({
        name: name.trim(),
        username: username.trim() ? username.trim() : null,
      });
      await patchSessionUser({
        id: updated.id,
        name: updated.name,
        email: updated.email,
        username: updated.username,
        profilePictureUrl: updated.profile_picture_url,
      });
      setUsername(updated.username ?? '');
      Alert.alert('Saved', 'Your profile was updated.');
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Could not save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const onPickPhoto = async () => {
    setActionError(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Allow photo library access to set a profile picture.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    });
    if (result.canceled || !result.assets?.[0]?.uri) return;

    setSavingPhoto(true);
    try {
      const uri = result.assets[0].uri;
      const filename = `avatar-${Date.now()}.jpg`;
      const storagePath = `documents/profile/${profileUserId ?? 'user'}/${filename}`;
      const upload = await createUploadUrl({ path: storagePath, contentType: 'image/jpeg' });
      await uploadFileToPresignedUrl({
        url: upload.url,
        headers: upload.headers,
        fileUri: uri,
        contentType: 'image/jpeg',
      });
      const updated = await updateUserProfile({ profile_picture_path: upload.path });
      await patchSessionUser({
        id: updated.id,
        name: updated.name,
        email: updated.email,
        username: updated.username,
        profilePictureUrl: updated.profile_picture_url,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Upload failed.';
      setActionError(msg);
      Alert.alert('Photo upload failed', msg);
    } finally {
      setSavingPhoto(false);
    }
  };

  const onRemovePhoto = () => {
    Alert.alert('Remove photo?', 'Your profile will use the default avatar.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setSavingPhoto(true);
            setActionError(null);
            try {
              const updated = await updateUserProfile({ profile_picture_path: null });
              await patchSessionUser({
                id: updated.id,
                name: updated.name,
                email: updated.email,
                username: updated.username,
                profilePictureUrl: updated.profile_picture_url,
              });
            } catch (e) {
              setActionError(e instanceof Error ? e.message : 'Could not remove photo.');
            } finally {
              setSavingPhoto(false);
            }
          })();
        },
      },
    ]);
  };

  if (isLoading) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={theme.brand} />
          <Text style={styles.loadingText}>Loading profile…</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}>
          {loadError ? (
            <View style={styles.errorBanner}>
              <MaterialIcons name="error-outline" size={20} color={theme.danger} />
              <Text style={styles.errorBannerText}>{loadError}</Text>
            </View>
          ) : null}
          {actionError ? (
            <View style={styles.errorBanner}>
              <MaterialIcons name="error-outline" size={20} color={theme.danger} />
              <Text style={styles.errorBannerText}>{actionError}</Text>
            </View>
          ) : null}

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Profile photo</Text>
            <View style={styles.avatarRow}>
              <Pressable onPress={() => void onPickPhoto()} disabled={savingPhoto} style={styles.avatarPress}>
                {profileImageUrl ? (
                  <Image source={{ uri: profileImageUrl }} style={styles.avatarImage} contentFit="cover" />
                ) : (
                  <View style={styles.avatarPlaceholder}>
                    <MaterialIcons name="person" size={40} color={theme.brand} />
                  </View>
                )}
                {savingPhoto ? (
                  <View style={styles.avatarBusy}>
                    <ActivityIndicator color={theme.brand} />
                  </View>
                ) : null}
              </Pressable>
              <View style={styles.avatarActions}>
                <Pressable
                  onPress={() => void onPickPhoto()}
                  disabled={savingPhoto}
                  style={styles.secondaryBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Change profile photo">
                  <MaterialIcons name="photo-camera" size={18} color={theme.textPrimary} />
                  <Text style={styles.secondaryBtnText}>Change photo</Text>
                </Pressable>
                {profileImageUrl ? (
                  <Pressable
                    onPress={onRemovePhoto}
                    disabled={savingPhoto}
                    style={styles.dangerOutlineBtn}>
                    <Text style={styles.dangerOutlineText}>Remove</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
            <Text style={styles.hint}>Uses a presigned upload to storage, then links the path on your profile.</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Account</Text>
            <Text style={styles.fieldLabel}>Email</Text>
            <Text style={styles.readOnlyField}>{user?.email ?? '—'}</Text>
            <Text style={styles.fieldLabel}>Display name</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Your name"
              placeholderTextColor={theme.textSecondary}
              style={styles.input}
              autoCapitalize="words"
            />
            <Text style={styles.fieldLabel}>Username</Text>
            <TextInput
              value={username}
              onChangeText={setUsername}
              placeholder="Optional"
              placeholderTextColor={theme.textSecondary}
              style={styles.input}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Pressable
              onPress={() => void onSaveProfile()}
              disabled={savingProfile}
              style={[styles.primaryBtn, savingProfile && styles.btnDisabled]}
              accessibilityRole="button"
              accessibilityLabel="Save profile">
              {savingProfile ? (
                <ActivityIndicator color={theme.background} />
              ) : (
                <Text style={styles.primaryBtnText}>Save profile</Text>
              )}
            </Pressable>
          </View>

          <Pressable
            onPress={() => {
              Alert.alert('Sign out?', 'You will need to sign in again to use the app.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
              ]);
            }}
            style={styles.signOutBtn}
            accessibilityRole="button"
            accessibilityLabel="Sign out">
            <MaterialIcons name="logout" size={20} color={theme.danger} />
            <Text style={styles.signOutText}>Sign out</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    flex: { flex: 1 },
    safe: { flex: 1, backgroundColor: theme.background },
    scrollContent: {
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
      paddingBottom: spacing.xl,
      gap: spacing.lg,
    },
    loadingWrap: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
    },
    loadingText: { color: theme.textSecondary, fontSize: 15 },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radius.md,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.danger,
    },
    errorBannerText: { flex: 1, color: theme.danger, fontSize: 14, lineHeight: 20 },
    card: {
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.border,
      padding: spacing.lg,
      gap: spacing.sm,
    },
    sectionTitle: {
      color: theme.textPrimary,
      fontSize: 18,
      fontWeight: '800',
      marginBottom: spacing.xs,
    },
    hint: {
      color: theme.textSecondary,
      fontSize: 13,
      lineHeight: 20,
    },
    avatarRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      marginTop: spacing.sm,
    },
    avatarPress: {
      width: 88,
      height: 88,
      borderRadius: 44,
      overflow: 'hidden',
      backgroundColor: theme.surfaceAlt,
    },
    avatarImage: { width: '100%', height: '100%' },
    avatarPlaceholder: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarBusy: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: 'rgba(0,0,0,0.35)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarActions: { flex: 1, gap: spacing.sm },
    secondaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceAlt,
    },
    secondaryBtnText: { color: theme.textPrimary, fontSize: 15, fontWeight: '600' },
    dangerOutlineBtn: {
      alignSelf: 'flex-start',
      paddingVertical: spacing.xs,
    },
    dangerOutlineText: { color: theme.danger, fontSize: 14, fontWeight: '600' },
    fieldLabel: {
      color: theme.textSecondary,
      fontSize: 13,
      fontWeight: '600',
      marginTop: spacing.sm,
    },
    readOnlyField: {
      color: theme.textPrimary,
      fontSize: 16,
      paddingVertical: spacing.sm,
    },
    input: {
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: Platform.OS === 'ios' ? spacing.md : spacing.sm,
      fontSize: 16,
      color: theme.textPrimary,
      backgroundColor: theme.background,
    },
    primaryBtn: {
      marginTop: spacing.md,
      backgroundColor: theme.brand,
      borderRadius: radius.md,
      paddingVertical: spacing.md,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 48,
    },
    btnDisabled: { opacity: 0.6 },
    primaryBtnText: { color: theme.background, fontSize: 16, fontWeight: '800' },
    signOutBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
    },
    signOutText: {
      color: theme.danger,
      fontSize: 16,
      fontWeight: '700',
    },
  });
