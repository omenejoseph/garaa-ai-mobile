import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/src/auth/auth-context';
import { Screen } from '@/src/design-system/components';
import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import { getAiCreditBalance, getUserProfile, type UserProfile } from '@/src/services/user-settings-api';
import { clearGaraaLocalStorageForDev } from '@/src/dev/clear-garaa-local-storage';
import { usePreAuthOnboarding } from '@/src/onboarding/pre-auth-onboarding-context';
import { useSubscription } from '@/src/subscription/subscription-context';
import { useRequestGeneration } from '@/src/utils/request-generation';

type MenuItem = {
  href:
    | '/tasks'
    | '/documents'
    | '/user-settings'
    | '/household'
    | '/meal-plans'
    | '/invitations'
    | '/user-summaries'
    | '/connections'
    | '/linkups'
    | '/contacts'
    | '/calendar-settings'
    | '/support'
    | '/subscribe';
  title: string;
  subtitle: string;
  /** When set, unsubscribed users (after subscription state loads) are sent to Garaa+ instead of this route. */
  requiresGaraaPlus?: boolean;
  icon:
    | 'check-circle'
    | 'description'
    | 'notifications'
    | 'group'
    | 'restaurant'
    | 'mail-outline'
    | 'auto-awesome'
    | 'groups'
    | 'event-available'
    | 'contact-page'
    | 'settings'
    | 'sync'
    | 'help-outline'
    | 'workspace-premium';
};

type MenuGroup = {
  title: string;
  items: MenuItem[];
};

const MENU_GROUPS: MenuGroup[] = [
  {
    title: 'Subscription & profile',
    items: [
      {
        href: '/subscribe',
        title: 'Garaa+',
        subtitle: 'Subscribe or restore purchases',
        icon: 'workspace-premium',
      },
      {
        href: '/user-settings',
        title: 'User settings',
        subtitle: 'Summaries, keep in touch, and appointment reminders',
        icon: 'settings',
        requiresGaraaPlus: true,
      },
    ],
  },
  {
    title: 'Planning, calendar & files',
    items: [
      {
        href: '/tasks',
        title: 'Tasks',
        subtitle: 'Household to-dos and due dates',
        icon: 'check-circle',
      },
      {
        href: '/meal-plans',
        title: 'Meal plans',
        subtitle: 'Menus and meals on the calendar',
        icon: 'restaurant',
        requiresGaraaPlus: true,
      },
      {
        href: '/calendar-settings',
        title: 'Calendar settings',
        subtitle: 'ICS feeds, public holidays, and export link',
        icon: 'sync',
        requiresGaraaPlus: true,
      },
      {
        href: '/user-summaries',
        title: 'Daily summaries',
        subtitle: 'Past morning and evening briefings',
        icon: 'auto-awesome',
        requiresGaraaPlus: true,
      },
      {
        href: '/documents',
        title: 'Documents',
        subtitle: 'Household files and paperwork',
        icon: 'description',
        requiresGaraaPlus: true,
      },
    ],
  },
  {
    title: 'Household & people',
    items: [
      {
        href: '/household',
        title: 'Household',
        subtitle: 'Members, invites, and name',
        icon: 'group',
      },
      {
        href: '/invitations',
        title: 'Invitations',
        subtitle: 'Household invites sent to you',
        icon: 'mail-outline',
      },
      {
        href: '/connections',
        title: 'Connections',
        subtitle: 'Link households and share appointments',
        icon: 'groups',
        requiresGaraaPlus: true,
      },
      {
        href: '/linkups',
        title: 'Linkups',
        subtitle: 'Schedule shared events with connections',
        icon: 'event-available',
        requiresGaraaPlus: true,
      },
      {
        href: '/contacts',
        title: 'Contacts',
        subtitle: 'Friends and family for keep-in-touch weeks',
        icon: 'contact-page',
        requiresGaraaPlus: true,
      },
    ],
  },
  {
    title: 'Support',
    items: [
      {
        href: '/support',
        title: 'Help & support',
        subtitle: 'Ask a question or report a problem',
        icon: 'help-outline',
      },
    ],
  },
];

export default function MenuScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const { user, patchSessionUser, signOut } = useAuth();
  const { refreshFromStorage } = usePreAuthOnboarding();
  const { isSubscribed, backendLoaded } = useSubscription();

  const [profileDetail, setProfileDetail] = useState<UserProfile | null>(null);
  const [aiCredits, setAiCredits] = useState<number | null>(null);
  /** Menu section keys are collapsed unless explicitly set to `true`. */
  const [menuGroupExpanded, setMenuGroupExpanded] = useState<Record<string, boolean>>({});

  const menuReq = useRequestGeneration();

  useFocusEffect(
    useCallback(() => {
      const gen = menuReq.next();
      void (async () => {
        try {
          const [p, credits] = await Promise.all([getUserProfile(), getAiCreditBalance()]);
          if (!menuReq.isCurrent(gen)) return;
          setProfileDetail(p);
          setAiCredits(credits);
          await patchSessionUser({
            id: p.id,
            name: p.name,
            email: p.email,
            username: p.username,
            profilePictureUrl: p.profile_picture_url,
          });
        } catch {
          if (menuReq.isCurrent(gen)) {
            setProfileDetail(null);
            setAiCredits(null);
          }
        }
      })();
    }, [patchSessionUser, menuReq])
  );

  const displayName = profileDetail?.name ?? user?.name ?? 'Guest';
  const displayEmail = profileDetail?.email ?? user?.email ?? '—';
  const displayUsername = profileDetail?.username ?? user?.username ?? null;
  const avatarUri = profileDetail?.profile_picture_url ?? user?.profilePictureUrl ?? null;

  function onMenuItemPress(item: MenuItem) {
    if (item.requiresGaraaPlus && backendLoaded && !isSubscribed) {
      const feature = item.href.replace(/^\//, '');
      router.push({ pathname: '/subscribe', params: { feature } });
      return;
    }
    router.push(item.href);
  }

  function toggleMenuGroup(groupTitle: string) {
    setMenuGroupExpanded((prev) => {
      if (prev[groupTitle] === true) {
        return {};
      }
      return Object.fromEntries(MENU_GROUPS.map((g) => [g.title, g.title === groupTitle]));
    });
  }

  return (
    <Screen safeAreaEdges={['top', 'left', 'right']}>
      <View style={styles.profileCard}>
        <View style={styles.profileTop}>
          <View style={styles.avatarWrap}>
            {avatarUri ? (
              <Image source={{ uri: avatarUri }} style={styles.avatar} contentFit="cover" />
            ) : (
              <View style={styles.avatarPlaceholder}>
                <MaterialIcons name="person" size={32} color={theme.brand} />
              </View>
            )}
          </View>
          <View style={styles.profileText}>
            <Text style={styles.profileName} numberOfLines={1}>
              {displayName}
            </Text>
            <Text style={styles.profileEmail} numberOfLines={1}>
              {displayEmail}
            </Text>
            {displayUsername ? (
              <Text style={styles.profileUsername} numberOfLines={1}>
                @{displayUsername}
              </Text>
            ) : null}
          </View>
        </View>
        <View style={styles.creditPill}>
          <MaterialIcons name="bolt" size={16} color={theme.brand} />
          <Text style={styles.creditPillLabel}>AI credits</Text>
          <Text style={styles.creditPillValue}>{aiCredits ?? '—'}</Text>
        </View>
        <Pressable
          onPress={() => router.push('/profile')}
          style={({ pressed }: { pressed: boolean }) => [styles.editBtn, pressed && styles.editBtnPressed]}
          accessibilityRole="button"
          accessibilityLabel="Edit profile">
          <MaterialIcons name="edit" size={18} color={theme.background} />
          <Text style={styles.editBtnText}>Edit profile</Text>
        </Pressable>
      </View>

      <View style={styles.list}>
        {MENU_GROUPS.map((group, groupIndex) => {
          const expanded = menuGroupExpanded[group.title] === true;
          return (
            <View
              key={group.title}
              style={[styles.menuGroup, groupIndex > 0 && styles.menuGroupSpaced]}>
              <Pressable
                onPress={() => toggleMenuGroup(group.title)}
                style={({ pressed }: { pressed: boolean }) => [
                  styles.groupHeader,
                  expanded && styles.groupHeaderExpanded,
                  pressed && styles.groupHeaderPressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel={`${group.title}. ${expanded ? 'Expanded' : 'Collapsed'}. Double tap to ${expanded ? 'collapse' : 'expand'}.`}
                accessibilityState={{ expanded }}>
                <Text
                  style={[styles.groupHeaderTitle, expanded && styles.groupHeaderTitleExpanded]}
                  numberOfLines={2}>
                  {group.title}
                </Text>
                <MaterialIcons
                  name={expanded ? 'expand-less' : 'expand-more'}
                  size={26}
                  color={expanded ? theme.brand : theme.textSecondary}
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                />
              </Pressable>
              {expanded ? (
                <View style={styles.groupItems}>
                  {group.items.map((item) => (
                    <Pressable
                      key={item.href}
                      onPress={() => onMenuItemPress(item)}
                      style={({ pressed }: { pressed: boolean }) => [styles.row, pressed && styles.rowPressed]}
                      accessibilityRole="button"
                      accessibilityLabel={`${group.title}: ${item.title}`}>
                      <View style={styles.rowIcon}>
                        <MaterialIcons name={item.icon} size={22} color={theme.brand} />
                      </View>
                      <View style={styles.rowText}>
                        <Text style={styles.rowTitle}>{item.title}</Text>
                        <Text style={styles.rowSubtitle}>{item.subtitle}</Text>
                      </View>
                      <MaterialIcons name="chevron-right" size={22} color={theme.textSecondary} />
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          );
        })}

        <Pressable
          onPress={() => {
            Alert.alert('Log out?', 'You will need to sign in again to use the app.', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Log out',
                style: 'destructive',
                onPress: () => {
                  void signOut();
                },
              },
            ]);
          }}
          style={({ pressed }: { pressed: boolean }) => [styles.logoutRow, pressed && styles.logoutRowPressed]}
          accessibilityRole="button"
          accessibilityLabel="Log out">
          <View style={styles.logoutIconWrap}>
            <MaterialIcons name="logout" size={22} color={theme.danger} />
          </View>
          <View style={styles.rowText}>
            <Text style={styles.logoutTitle}>Log out</Text>
            <Text style={styles.logoutSubtitle}>Sign out of this account on this device</Text>
          </View>
        </Pressable>

        {__DEV__ ? (
          <Pressable
            onPress={() => {
              Alert.alert(
                'Developer',
                'Clear all local Garaa storage and sign out? Use this to test the welcome flow from a cold state.',
                [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Clear storage',
                    style: 'destructive',
                    onPress: () => {
                      void (async () => {
                        await signOut();
                        await clearGaraaLocalStorageForDev();
                        await refreshFromStorage();
                        router.replace('/welcome');
                      })();
                    },
                  },
                ]
              );
            }}
            style={({ pressed }: { pressed: boolean }) => [styles.devClearRow, pressed && styles.devClearRowPressed]}
            accessibilityRole="button"
            accessibilityLabel="Clear local storage (development only)">
            <View style={styles.devClearIconWrap}>
              <MaterialIcons name="cleaning-services" size={22} color="#F59E0B" />
            </View>
            <View style={styles.rowText}>
              <Text style={styles.devClearTitle}>Clear local storage</Text>
              <Text style={styles.devClearSubtitle}>Dev only — welcome flow and cached data</Text>
            </View>
          </Pressable>
        ) : null}
      </View>
    </Screen>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    profileCard: {
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.border,
      padding: spacing.lg,
      gap: spacing.md,
    },
    profileTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    avatarWrap: {
      width: 64,
      height: 64,
      borderRadius: 32,
      overflow: 'hidden',
      backgroundColor: theme.surfaceAlt,
    },
    avatar: { width: '100%', height: '100%' },
    avatarPlaceholder: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    profileText: { flex: 1, minWidth: 0, gap: 2 },
    profileName: {
      color: theme.textPrimary,
      fontSize: 18,
      fontWeight: '800',
    },
    profileEmail: {
      color: theme.textSecondary,
      fontSize: 14,
    },
    profileUsername: {
      color: theme.textSecondary,
      fontSize: 13,
      fontWeight: '600',
    },
    editBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      backgroundColor: theme.brand,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
      borderRadius: radius.md,
    },
    editBtnPressed: { opacity: 0.9 },
    editBtnText: {
      color: theme.background,
      fontSize: 15,
      fontWeight: '800',
    },
    creditPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      alignSelf: 'flex-start',
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceAlt,
      borderRadius: radius.full,
      paddingVertical: 6,
      paddingHorizontal: 10,
    },
    creditPillLabel: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '700',
      textTransform: 'uppercase',
    },
    creditPillValue: {
      color: theme.brand,
      fontSize: 13,
      fontWeight: '900',
    },
    list: {
      gap: 0,
    },
    menuGroup: {
      gap: spacing.sm,
    },
    menuGroupSpaced: {
      marginTop: spacing.md,
    },
    groupHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.border,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.md,
    },
    groupHeaderExpanded: {
      borderColor: theme.brand,
      borderWidth: 2,
      backgroundColor: theme.surfaceAlt,
    },
    groupHeaderPressed: {
      opacity: 0.92,
    },
    groupHeaderTitle: {
      flex: 1,
      color: theme.textPrimary,
      fontSize: 18,
      fontWeight: '700',
    },
    groupHeaderTitleExpanded: {
      fontWeight: '800',
    },
    groupItems: {
      gap: spacing.sm,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.border,
      padding: spacing.md,
    },
    rowPressed: {
      opacity: 0.92,
    },
    rowIcon: {
      width: 44,
      height: 44,
      borderRadius: radius.md,
      backgroundColor: theme.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowText: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    rowTitle: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '700',
    },
    rowSubtitle: {
      color: theme.textSecondary,
      fontSize: 13,
      lineHeight: 18,
    },
    logoutRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.danger,
      padding: spacing.md,
      marginTop: spacing.lg,
    },
    logoutRowPressed: {
      opacity: 0.88,
    },
    devClearRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: '#B45309',
      padding: spacing.md,
      marginTop: spacing.sm,
    },
    devClearRowPressed: {
      opacity: 0.88,
    },
    devClearIconWrap: {
      width: 44,
      height: 44,
      borderRadius: radius.md,
      backgroundColor: 'rgba(245, 158, 11, 0.15)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    devClearTitle: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '700',
    },
    devClearSubtitle: {
      color: theme.textSecondary,
      fontSize: 13,
      lineHeight: 18,
    },
    logoutIconWrap: {
      width: 44,
      height: 44,
      borderRadius: radius.md,
      backgroundColor: 'rgba(248, 113, 113, 0.12)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    logoutTitle: {
      color: theme.danger,
      fontSize: 16,
      fontWeight: '800',
    },
    logoutSubtitle: {
      color: theme.textSecondary,
      fontSize: 13,
      lineHeight: 18,
    },
  });
