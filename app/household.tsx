import { HeaderBackButton } from '@react-navigation/elements';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import * as Contacts from 'expo-contacts';
import { Link, useNavigation, useRouter } from 'expo-router';
import {
  createElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/auth-context';
import { APP_HOME_HREF, navigateBackOrReplace } from '@/src/navigation/navigate-back-or-replace';
import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import { getHousehold, updateHousehold } from '@/src/services/household-api';
import {
  deleteHouseholdInvitation,
  generateHouseholdInviteLink,
  listHouseholdInvitations,
  listHouseholdMembersDetailed,
  regenerateHouseholdInviteLink,
  removeHouseholdMember,
  updateHouseholdInvitation,
  updateHouseholdMemberRole,
  type HouseholdMember,
  type MemberRole,
} from '@/src/services/members-api';
import {
  memberRoleDisplayLabel,
  memberRoleSelectionDescription,
  memberRoleSelectionHelpAlertBody,
  type HouseholdInvitationRecord,
  type InvitationStatus,
  type MemberRelationship,
  type InvitationChannel,
} from '@/src/types/membership';
import {
  buildInternationalPhone,
  DIAL_OPTIONS,
  type DialOption,
  digitsOnly,
  phoneNumberFromContact,
  splitE164Digits,
  validateInvitePhoneParts,
} from '@/src/utils/international-phone';
import { useRequestGeneration } from '@/src/utils/request-generation';

const ROLES: MemberRole[] = ['owner', 'partner', 'delegate'];

function invitationStatusLabel(status: InvitationStatus): string {
  switch (status) {
    case 'pending':
      return 'Pending';
    case 'accepted':
      return 'Accepted';
    case 'rejected':
      return 'Declined';
    case 'expired':
      return 'Expired';
  }
}

function outboundInvitationChannelLabel(channel: InvitationChannel): string {
  switch (channel) {
    case 'sms':
      return 'SMS';
    case 'link':
      return 'Shareable link';
    default:
      return 'Email';
  }
}

function invitationContactToEditFields(inv: HouseholdInvitationRecord): {
  email: string;
  dialDigits: string;
  nationalDigits: string;
} {
  if (inv.channel === 'link') {
    return { email: '', dialDigits: '', nationalDigits: '' };
  }
  if (inv.channel === 'email') {
    return { email: (inv.contact ?? '').trim(), dialDigits: '', nationalDigits: '' };
  }
  const raw = (inv.contact ?? '').trim();
  const allDig = digitsOnly(raw);
  if (raw.startsWith('+') && allDig.length > 0) {
    const split = splitE164Digits(allDig);
    if (split) return { email: '', dialDigits: split.dial, nationalDigits: split.national };
  }
  return { email: '', dialDigits: '', nationalDigits: allDig };
}

const RELATIONSHIPS: { key: MemberRelationship | ''; label: string }[] = [
  { key: '', label: 'Not specified' },
  { key: 'parent', label: 'Parent' },
  { key: 'child', label: 'Child' },
  { key: 'spouse', label: 'Spouse' },
  { key: 'sibling', label: 'Sibling' },
  { key: 'guardian', label: 'Guardian' },
  { key: 'other', label: 'Other' },
];

// HeaderBackButton is typed as returning DOM `Element` under RN + React 19; treat as a normal component here.
const HeaderBackComponent = HeaderBackButton as unknown as ComponentType<Record<string, unknown>>;

export default function HouseholdScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const { user, householdId } = useAuth();
  const router = useRouter();
  const navigation = useNavigation();

  const leaveHousehold = useCallback(() => {
    navigateBackOrReplace(router, { navigation, fallback: APP_HOME_HREF });
  }, [router, navigation]);

  const applyHouseholdHeader = useCallback(() => {
    navigation.setOptions({
      headerLeft: (props: Record<string, unknown>) =>
        createElement(HeaderBackComponent, { ...props, onPress: leaveHousehold }),
    });
  }, [navigation, leaveHousehold]);

  useLayoutEffect(() => {
    applyHouseholdHeader();
  }, [applyHouseholdHeader]);

  const [householdName, setHouseholdName] = useState('');
  const [nameDraft, setNameDraft] = useState('');
  const [householdUsername, setHouseholdUsername] = useState<string | null>(null);
  const [usernameDraft, setUsernameDraft] = useState('');
  const [members, setMembers] = useState<HouseholdMember[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [editingHouseholdProfile, setEditingHouseholdProfile] = useState(false);
  const [countryPickerFor, setCountryPickerFor] = useState<'edit' | null>(null);
  const [countrySearchQuery, setCountrySearchQuery] = useState('');
  const [inviteSectionOpen, setInviteSectionOpen] = useState(false);
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<MemberRole>('delegate');
  const [inviteRelationship, setInviteRelationship] = useState<MemberRelationship | ''>('');
  const [sharingInviteLink, setSharingInviteLink] = useState(false);
  const [inviteQrData, setInviteQrData] = useState<{ name: string; url: string } | null>(null);
  const [householdInvitations, setHouseholdInvitations] = useState<HouseholdInvitationRecord[]>([]);
  const [regeneratingInvitationId, setRegeneratingInvitationId] = useState<string | null>(null);
  const [editingInvitationId, setEditingInvitationId] = useState<string | null>(null);
  const [editInvName, setEditInvName] = useState('');
  const [editInvEmail, setEditInvEmail] = useState('');
  const [editInvPhoneNational, setEditInvPhoneNational] = useState('');
  const [editInvDialDigits, setEditInvDialDigits] = useState('');
  const [editInvRole, setEditInvRole] = useState<MemberRole>('delegate');
  const [editInvRelationship, setEditInvRelationship] = useState<MemberRelationship | ''>('');
  const [savingInvitationEdit, setSavingInvitationEdit] = useState(false);
  const [deletingInvitationId, setDeletingInvitationId] = useState<string | null>(null);
  const [updatingMemberId, setUpdatingMemberId] = useState<string | null>(null);
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null);

  const filteredDialOptions = useMemo(() => {
    const raw = countrySearchQuery.trim().toLowerCase();
    if (!raw) return DIAL_OPTIONS;
    const qDigits = digitsOnly(countrySearchQuery);
    return DIAL_OPTIONS.filter((o) => {
      if (o.label.toLowerCase().includes(raw)) return true;
      if (o.iso.toLowerCase().includes(raw)) return true;
      if (qDigits && o.dial.startsWith(qDigits)) return true;
      return false;
    });
  }, [countrySearchQuery]);

  const editSelectedDialLabel = useMemo(() => {
    const d = digitsOnly(editInvDialDigits);
    if (!d) return 'Select country / region';
    const row = DIAL_OPTIONS.find((o) => o.dial === editInvDialDigits);
    return row ? row.label : `+${editInvDialDigits}`;
  }, [editInvDialDigits]);

  const closeCountryPicker = useCallback(() => {
    setCountrySearchQuery('');
    setCountryPickerFor(null);
  }, []);

  const openCountryPicker = useCallback(() => {
    setCountrySearchQuery('');
    setCountryPickerFor('edit');
  }, []);

  const householdIdRef = useRef(householdId);
  householdIdRef.current = householdId ?? null;
  const householdReq = useRequestGeneration();

  const load = useCallback(
    async (opts?: { asRefresh?: boolean }) => {
      if (!householdId) return;
      const targetHid = householdId;
      const gen = householdReq.next();
      const asRefresh = opts?.asRefresh ?? false;
      try {
        if (asRefresh) setRefreshing(true);
        else setIsLoading(true);
        const [h, list] = await Promise.all([getHousehold(targetHid), listHouseholdMembersDetailed(targetHid)]);
        if (!householdReq.isCurrent(gen) || householdIdRef.current !== targetHid) return;
        setHouseholdName(h.name);
        setNameDraft(h.name);
        setHouseholdUsername(h.username);
        setUsernameDraft(h.username ?? '');
        setMembers(list);
        const viewerIsOwner = user?.id
          ? list.some((m) => m.userId === user.id && m.role === 'owner')
          : false;
        if (viewerIsOwner) {
          try {
            const { invitations } = await listHouseholdInvitations(targetHid, { perPage: 100 });
            if (!householdReq.isCurrent(gen) || householdIdRef.current !== targetHid) return;
            setHouseholdInvitations(invitations);
          } catch (invErr) {
            if (!householdReq.isCurrent(gen) || householdIdRef.current !== targetHid) return;
            setHouseholdInvitations([]);
            const msg = invErr instanceof Error ? invErr.message : 'Could not load household invitations.';
            Alert.alert('Invitations', msg);
          }
        } else {
          setHouseholdInvitations([]);
        }
      } catch (error) {
        if (householdReq.isCurrent(gen) && householdIdRef.current === targetHid) {
          const message = error instanceof Error ? error.message : 'Failed to load household.';
          Alert.alert('Error', message);
        }
      } finally {
        if (householdReq.isCurrent(gen) && householdIdRef.current === targetHid) {
          if (asRefresh) setRefreshing(false);
          else setIsLoading(false);
        }
      }
    },
    [householdId, user?.id, householdReq]
  );

  const isHouseholdOwner = useMemo(() => {
    if (!user?.id) return false;
    return members.some((m) => m.userId === user.id && m.role === 'owner');
  }, [members, user?.id]);

  const sortedHouseholdInvitations = useMemo(() => {
    const order: Record<InvitationStatus, number> = {
      pending: 0,
      expired: 1,
      rejected: 2,
      accepted: 3,
    };
    return [...householdInvitations].sort((a, b) => {
      const os = order[a.status] - order[b.status];
      if (os !== 0) return os;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }, [householdInvitations]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSaveHouseholdProfile() {
    if (!householdId || savingName) return;
    const nextName = nameDraft.trim();
    if (!nextName) {
      Alert.alert('Name required', 'Enter a household name.');
      return;
    }
    const nextUsername = usernameDraft.trim();
    try {
      setSavingName(true);
      await updateHousehold(householdId, {
        name: nextName,
        username: nextUsername === '' ? null : nextUsername,
      });
      setHouseholdName(nextName);
      setHouseholdUsername(nextUsername === '' ? null : nextUsername);
      setEditingHouseholdProfile(false);
      Alert.alert('Saved', 'Household profile was updated.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not save household.';
      Alert.alert('Unable to save', message);
    } finally {
      setSavingName(false);
    }
  }

  function beginEditHouseholdProfile() {
    setNameDraft(householdName);
    setUsernameDraft(householdUsername ?? '');
    setEditingHouseholdProfile(true);
  }

  function cancelEditHouseholdProfile() {
    Keyboard.dismiss();
    setNameDraft(householdName);
    setUsernameDraft(householdUsername ?? '');
    setEditingHouseholdProfile(false);
  }

  function openInvitationEdit(inv: HouseholdInvitationRecord) {
    setEditingInvitationId(inv.id);
    const f = invitationContactToEditFields(inv);
    setEditInvName(inv.name);
    setEditInvEmail(f.email);
    setEditInvDialDigits(f.dialDigits);
    setEditInvPhoneNational(f.nationalDigits);
    setEditInvRole(inv.role);
    setEditInvRelationship(inv.relationship ?? '');
  }

  function closeInvitationEdit() {
    setEditingInvitationId(null);
  }

  async function handlePickContactEdit() {
    try {
      const { status } = await Contacts.requestPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          'Contacts',
          'Allow contact access in Settings to pick a phone number, or type the number manually.'
        );
        return;
      }
      const contact = await Contacts.presentContactPickerAsync();
      if (!contact) return;
      const phones = contact.phoneNumbers?.filter((p) => (p.number ?? '').trim().length > 0) ?? [];
      if (phones.length === 0) {
        Alert.alert('No phone number', 'This contact has no phone numbers.');
        return;
      }

      const choose = (pn: (typeof phones)[0]) => {
        const { dialDigits, nationalDigits } = phoneNumberFromContact(pn);
        if (dialDigits) setEditInvDialDigits(dialDigits);
        setEditInvPhoneNational(nationalDigits);
        if (!dialDigits) {
          Alert.alert('Country code', 'Choose the country code for this number, then review the digits.');
        }
      };

      if (phones.length === 1) {
        choose(phones[0]);
        return;
      }

      choose(phones[0]);
      Alert.alert(
        'Multiple numbers',
        'Filled in the first number from this contact. Change the national digits or pick another contact if needed.'
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not open contacts.';
      Alert.alert('Contacts', message);
    }
  }

  async function handleShareInviteLink() {
    if (!householdId || sharingInviteLink) return;
    const name = inviteName.trim();
    if (!name) {
      Alert.alert('Invite', "Enter the invitee's display name (how they'll appear in the household).");
      return;
    }
    try {
      setSharingInviteLink(true);
      const { invitation, inviteUrl } = await generateHouseholdInviteLink(householdId, {
        name,
        role: inviteRole,
        relationship: inviteRelationship || null,
      });
      try {
        const { invitations: refreshed } = await listHouseholdInvitations(householdId, { perPage: 100 });
        setHouseholdInvitations(refreshed);
      } catch (reErr) {
        const msg = reErr instanceof Error ? reErr.message : 'Could not refresh the invitation list.';
        Alert.alert('Invitations', `${msg} Pull down to refresh.`);
      }
      setInviteName('');
      setInviteRelationship('');
      setInviteSectionOpen(false);
      setInviteQrData({ name: invitation.name, url: inviteUrl });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not create invite link.';
      Alert.alert('Invite link failed', message);
    } finally {
      setSharingInviteLink(false);
    }
  }

  function confirmRegenerateInviteLink(inv: HouseholdInvitationRecord) {
    if (!householdId || regeneratingInvitationId) return;
    if (inv.channel !== 'link') return;
    Alert.alert(
      'Regenerate invite link?',
      'The old link will stop working. A new link is created with a fresh 7-day expiry. You can share it next.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Regenerate', onPress: () => void executeRegenerateInviteLink(inv) },
      ]
    );
  }

  async function executeRegenerateInviteLink(inv: HouseholdInvitationRecord) {
    if (!householdId || regeneratingInvitationId) return;
    if (inv.channel !== 'link') return;
    try {
      setRegeneratingInvitationId(inv.id);
      const { invitation, inviteUrl } = await regenerateHouseholdInviteLink(householdId, inv.id);
      const { invitations: refreshed } = await listHouseholdInvitations(householdId, { perPage: 100 });
      setHouseholdInvitations(refreshed);
      setInviteQrData({ name: invitation.name, url: inviteUrl });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not regenerate invite link.';
      Alert.alert('Regenerate failed', message);
    } finally {
      setRegeneratingInvitationId(null);
    }
  }

  async function shareInviteUrlFromQr() {
    if (!inviteQrData?.url) return;
    try {
      await Share.share({
        title: `${inviteQrData.name} — join ${householdName.trim() || 'our household'} on GaraaAI`,
        message: `You're invited to join our household on GaraaAI.\n\n${inviteQrData.url}`,
      });
    } catch {
      // user dismissed share sheet
    }
  }

  async function handleSaveInvitationEdit() {
    if (!householdId || !editingInvitationId || savingInvitationEdit) return;
    const name = editInvName.trim();
    const email = editInvEmail.trim();
    const fullPhone = buildInternationalPhone(editInvDialDigits, editInvPhoneNational);
    const wantsPhone = digitsOnly(editInvPhoneNational).length > 0 || digitsOnly(editInvDialDigits).length > 0;

    if (!name) {
      Alert.alert('Invitation', "Enter the invitee's display name.");
      return;
    }

    if (wantsPhone) {
      const phoneErr = validateInvitePhoneParts(editInvDialDigits, editInvPhoneNational);
      if (phoneErr) {
        Alert.alert('Phone number', phoneErr);
        return;
      }
    }

    const editingRow = householdInvitations.find((i) => i.id === editingInvitationId);
    const isLinkRow = editingRow?.channel === 'link';

    if (!isLinkRow && !email && !fullPhone) {
      Alert.alert('Invitation', 'Enter an email address and/or a full phone number with country code.');
      return;
    }

    try {
      setSavingInvitationEdit(true);
      await updateHouseholdInvitation(
        householdId,
        editingInvitationId,
        isLinkRow
          ? {
              name,
              role: editInvRole,
              relationship: editInvRelationship || null,
            }
          : {
              name,
              role: editInvRole,
              email: email || null,
              phone: fullPhone || null,
              relationship: editInvRelationship || null,
            }
      );
      try {
        const { invitations: refreshed } = await listHouseholdInvitations(householdId, { perPage: 100 });
        setHouseholdInvitations(refreshed);
      } catch (reErr) {
        const msg = reErr instanceof Error ? reErr.message : 'Could not refresh invitations.';
        Alert.alert('Invitations', msg);
      }
      closeInvitationEdit();
      Alert.alert('Saved', 'Invitation was updated.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not update invitation.';
      Alert.alert('Update failed', message);
    } finally {
      setSavingInvitationEdit(false);
    }
  }

  async function executeDeleteInvitation(inv: HouseholdInvitationRecord) {
    if (!householdId || deletingInvitationId) return;
    try {
      setDeletingInvitationId(inv.id);
      await deleteHouseholdInvitation(householdId, inv.id);
      const { invitations: refreshed } = await listHouseholdInvitations(householdId, { perPage: 100 });
      setHouseholdInvitations(refreshed);
      if (editingInvitationId === inv.id) closeInvitationEdit();
      Alert.alert('Deleted', 'Invitation was removed.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not delete invitation.';
      Alert.alert('Delete failed', message);
    } finally {
      setDeletingInvitationId(null);
    }
  }

  function confirmDeleteInvitation(inv: HouseholdInvitationRecord) {
    if (!householdId || deletingInvitationId) return;
    Alert.alert(
      'Delete invitation?',
      `Remove the pending invite for ${inv.name}${inv.contact ? ` (${inv.contact})` : ''}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Continue',
          style: 'destructive',
          onPress: () => {
            Alert.alert(
              'Are you sure?',
              'They won’t be able to use the old invite link. This can’t be undone.',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Delete',
                  style: 'destructive',
                  onPress: () => void executeDeleteInvitation(inv),
                },
              ]
            );
          },
        },
      ]
    );
  }

  function promptRoleChange(member: HouseholdMember) {
    if (!householdId || updatingMemberId) return;
    if (!isHouseholdOwner) {
      Alert.alert('Owner only', 'Only the household owner can change member roles.');
      return;
    }

    Alert.alert(`Role for ${member.user.name}`, memberRoleSelectionHelpAlertBody(), [
      ...ROLES.filter((r) => r !== member.role).map((role) => ({
        text: memberRoleDisplayLabel(role),
        onPress: async () => {
          try {
            setUpdatingMemberId(member.id);
            await updateHouseholdMemberRole(householdId, member.id, role);
            await load();
          } catch (error) {
            const message = error instanceof Error ? error.message : 'Could not update role.';
            Alert.alert('Update failed', message);
          } finally {
            setUpdatingMemberId(null);
          }
        },
      })),
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  function confirmRemove(member: HouseholdMember) {
    if (!householdId || removingMemberId) return;
    if (user?.id && member.user.id === user.id) {
      Alert.alert('Cannot remove', 'You cannot remove yourself from the household in this app.');
      return;
    }

    Alert.alert('Remove member?', `${member.user.name} will lose access to this household.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            setRemovingMemberId(member.id);
            await removeHouseholdMember(householdId, member.id);
            await load();
          } catch (error) {
            const message = error instanceof Error ? error.message : 'Could not remove member.';
            Alert.alert('Remove failed', message);
          } finally {
            setRemovingMemberId(null);
          }
        },
      },
    ]);
  }

  function formatMemberContact(m: HouseholdMember): string {
    const parts: string[] = [];
    if (m.user.email) parts.push(m.user.email);
    if (m.user.phone) parts.push(m.user.phone);
    return parts.length ? parts.join(' · ') : '—';
  }

  if (!householdId) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <Text style={styles.meta}>No household selected.</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom']}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load({ asRefresh: true })} tintColor={theme.textSecondary} colors={[theme.brand]} />}>
        {isLoading ? (
          <ActivityIndicator color={theme.brand} style={styles.loader} />
        ) : (
          <>
            <View style={styles.householdProfileHeader}>
              <Text style={[styles.sectionTitle, styles.householdProfileHeading]}>Your household</Text>
              {editingHouseholdProfile ? (
                <Pressable
                  onPress={cancelEditHouseholdProfile}
                  disabled={savingName}
                  hitSlop={8}
                  style={styles.profileHeaderActionHit}>
                  <Text style={[styles.profileHeaderAction, savingName && styles.profileHeaderActionDisabled]}>
                    Cancel
                  </Text>
                </Pressable>
              ) : (
                <Pressable
                  onPress={beginEditHouseholdProfile}
                  hitSlop={8}
                  accessibilityLabel="Edit family name and username">
                  <MaterialIcons name="edit" size={22} color={theme.brand} />
                </Pressable>
              )}
            </View>
            {!editingHouseholdProfile ? (
              <View style={styles.readFields}>
                <View>
                  <Text style={styles.readFieldLabel}>Family name</Text>
                  <Text style={styles.readFieldValue}>{householdName.trim() ? householdName : '—'}</Text>
                </View>
                <View>
                  <Text style={styles.readFieldLabel}>Family username</Text>
                  <Text style={styles.readFieldValue}>
                    {householdUsername?.trim() ? `@${householdUsername}` : 'Not set'}
                  </Text>
                </View>
              </View>
            ) : (
              <>
                <Text style={styles.sectionTitle}>Household name</Text>
                <TextInput
                  value={nameDraft}
                  onChangeText={setNameDraft}
                  placeholder="Name"
                  placeholderTextColor={theme.textSecondary}
                  style={styles.input}
                />
                <Text style={styles.sectionTitle}>Household username</Text>
                <Text style={styles.hint}>
                  Username only in the box (no @). Other households use it to find you and send a connection request.
                  Letters, numbers, dashes, and underscores.
                </Text>
                <View style={styles.usernameFieldRow}>
                  <View style={styles.usernameAtBox}>
                    <Text style={styles.usernameAtSymbol}>@</Text>
                  </View>
                  <TextInput
                    value={usernameDraft}
                    onChangeText={setUsernameDraft}
                    placeholder="smith-family"
                    placeholderTextColor={theme.textSecondary}
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={[styles.input, styles.usernameInputAffixed]}
                  />
                </View>
                <Pressable
                  onPress={() => void handleSaveHouseholdProfile()}
                  disabled={
                    savingName ||
                    (nameDraft.trim() === householdName.trim() &&
                      (usernameDraft.trim() || null) === (householdUsername ?? null))
                  }
                  style={[
                    styles.primaryBtn,
                    (savingName ||
                      (nameDraft.trim() === householdName.trim() &&
                        (usernameDraft.trim() || null) === (householdUsername ?? null))) &&
                      styles.primaryBtnDisabled,
                  ]}>
                  <Text style={styles.primaryBtnText}>{savingName ? 'Saving…' : 'Save household'}</Text>
                </Pressable>
              </>
            )}

            <Link href="/connections" asChild>
              <Pressable style={styles.linkRow}>
                <MaterialIcons name="hub" size={18} color={theme.brand} />
                <Text style={styles.linkText}>Household connections</Text>
                <MaterialIcons name="chevron-right" size={20} color={theme.textSecondary} />
              </Pressable>
            </Link>

            <Link href="/invitations" asChild>
              <Pressable style={styles.linkRow}>
                <MaterialIcons name="mail-outline" size={18} color={theme.brand} />
                <Text style={styles.linkText}>Invitations for you</Text>
                <MaterialIcons name="chevron-right" size={20} color={theme.textSecondary} />
              </Pressable>
            </Link>

            {isHouseholdOwner ? (
              <>
                <Text style={styles.sectionTitle}>Household invitations</Text>
                <Text style={styles.hint}>
                  Invitations sent from this household. As owner you can edit, regenerate link invites, or delete pending
                  invites.
                </Text>
                {sortedHouseholdInvitations.length === 0 ? (
                  <Text style={styles.previewHint}>No invitations yet. Use Invite member below.</Text>
                ) : (
                  sortedHouseholdInvitations.map((inv) => {
                    const busy = regeneratingInvitationId === inv.id;
                    const pending = inv.status === 'pending';
                    return (
                      <View key={inv.id} style={styles.outboundInviteCard}>
                        <View style={styles.outboundInviteHeader}>
                          <Text style={styles.memberName}>{inv.name}</Text>
                          <View style={[styles.inviteStatusPill, pending ? styles.inviteStatusPillPending : styles.inviteStatusPillMuted]}>
                            <Text style={[styles.inviteStatusPillText, pending ? styles.inviteStatusPillTextPending : undefined]}>
                              {invitationStatusLabel(inv.status)}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.memberEmail}>
                          {inv.channel === 'link'
                            ? `${outboundInvitationChannelLabel(inv.channel)} · invitee adds email when joining`
                            : `${inv.contact ?? '—'} · ${outboundInvitationChannelLabel(inv.channel)}`}
                          {pending ? ` · expires ${new Date(inv.expiresAt).toLocaleDateString()}` : null}
                        </Text>
                        {pending ? (
                          <View style={styles.invitePendingActions}>
                            <Pressable
                              onPress={() => openInvitationEdit(inv)}
                              disabled={busy || !!deletingInvitationId || savingInvitationEdit}
                              style={styles.inviteActionBtn}>
                              <Text style={styles.inviteActionBtnText}>Edit</Text>
                            </Pressable>
                            {inv.channel === 'link' ? (
                              <Pressable
                                onPress={() => confirmRegenerateInviteLink(inv)}
                                disabled={busy || !!deletingInvitationId || savingInvitationEdit}
                                style={styles.inviteActionBtn}>
                                <Text style={styles.inviteActionBtnText}>{busy ? 'Working…' : 'Regenerate link'}</Text>
                              </Pressable>
                            ) : null}
                            <Pressable
                              onPress={() => confirmDeleteInvitation(inv)}
                              disabled={busy || deletingInvitationId === inv.id || savingInvitationEdit}
                              style={[styles.inviteActionBtn, styles.inviteActionBtnDanger]}>
                              <Text style={styles.inviteActionBtnDangerText}>
                                {deletingInvitationId === inv.id ? '…' : 'Delete'}
                              </Text>
                            </Pressable>
                          </View>
                        ) : null}
                      </View>
                    );
                  })
                )}

                <Pressable
                  onPress={() => setInviteSectionOpen((o) => !o)}
                  style={styles.inviteSectionHeader}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: inviteSectionOpen }}>
                  <Text style={[styles.sectionTitle, styles.inviteSectionHeading]}>Invite member</Text>
                  <MaterialIcons
                    name={inviteSectionOpen ? 'expand-less' : 'chevron-right'}
                    size={24}
                    color={theme.textSecondary}
                  />
                </Pressable>
                {inviteSectionOpen ? (
                  <>
                    <Text style={styles.hint}>
                      Create a personal invite link. Share it in WhatsApp, Messages, or any app — the invitee enters their
                      email when they accept.
                    </Text>
                    <Text style={styles.fieldLabel}>Name</Text>
                    <TextInput
                      value={inviteName}
                      onChangeText={setInviteName}
                      placeholder="How they’ll appear in the household"
                      placeholderTextColor={theme.textSecondary}
                      style={styles.input}
                    />
                    <Text style={styles.fieldLabel}>Relationship (optional)</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.relRow}>
                      {RELATIONSHIPS.map(({ key, label }) => (
                        <Pressable
                          key={key || 'none'}
                          onPress={() => setInviteRelationship(key)}
                          style={[styles.roleChip, (inviteRelationship || '') === key && styles.roleChipActive]}>
                          <Text
                            style={[styles.roleChipText, (inviteRelationship || '') === key && styles.roleChipTextActive]}>
                            {label}
                          </Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                    <Text style={styles.fieldLabel}>Role</Text>
                    <View style={styles.roleRow}>
                      {ROLES.map((r) => (
                        <Pressable
                          key={r}
                          onPress={() => setInviteRole(r)}
                          style={[styles.roleChip, inviteRole === r && styles.roleChipActive]}>
                          <Text style={[styles.roleChipText, inviteRole === r && styles.roleChipTextActive]}>
                            {memberRoleDisplayLabel(r)}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                    <Text style={styles.hint}>{memberRoleSelectionDescription(inviteRole)}</Text>
                    <Pressable
                      onPress={() => void handleShareInviteLink()}
                      disabled={sharingInviteLink}
                      style={[styles.secondaryBtn, styles.shareLinkBtn, sharingInviteLink && styles.primaryBtnDisabled]}>
                      <MaterialIcons name="share" size={18} color={theme.textPrimary} />
                      <Text style={styles.secondaryBtnText}>
                        {sharingInviteLink ? 'Creating link…' : 'Share invite link'}
                      </Text>
                    </Pressable>
                  </>
                ) : null}
              </>
            ) : null}

            <Text style={styles.sectionTitle}>Members ({members.length})</Text>
            {members.map((m) => {
              const busy = updatingMemberId === m.id || removingMemberId === m.id;
              const rel = m.relationship ? ` · ${m.relationship}` : '';
              return (
                <View key={m.id} style={styles.memberCard}>
                  <View style={styles.memberHeader}>
                    <Text style={styles.memberName}>{m.user.name}</Text>
                    {isHouseholdOwner ? (
                      <Pressable onPress={() => promptRoleChange(m)} disabled={busy} style={styles.roleBadge}>
                        <Text style={styles.roleBadgeText}>
                          {memberRoleDisplayLabel(m.role)}
                          {rel}
                        </Text>
                        <MaterialIcons name="edit" size={14} color={theme.brand} />
                      </Pressable>
                    ) : (
                      <View style={styles.roleBadge}>
                        <Text style={styles.roleBadgeText}>
                          {memberRoleDisplayLabel(m.role)}
                          {rel}
                        </Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.memberEmail}>{formatMemberContact(m)}</Text>
                  <Pressable onPress={() => confirmRemove(m)} disabled={busy} style={styles.removeLink}>
                    <Text style={styles.removeLinkText}>{busy ? '…' : 'Remove from household'}</Text>
                  </Pressable>
                </View>
              );
            })}
          </>
        )}
      </ScrollView>

      <Modal visible={countryPickerFor !== null} animationType="fade" transparent onRequestClose={closeCountryPicker}>
        <Pressable style={styles.modalBackdrop} onPress={Keyboard.dismiss}>
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <Text style={styles.modalTitle}>Country / region</Text>
            <View style={styles.dialSearchRow}>
              <MaterialIcons name="search" size={20} color={theme.textSecondary} style={styles.dialSearchIcon} />
              <TextInput
                value={countrySearchQuery}
                onChangeText={setCountrySearchQuery}
                placeholder="Search by name, code, or +dial…"
                placeholderTextColor={theme.textSecondary}
                style={styles.dialSearchInput}
                autoCorrect={false}
                autoCapitalize="none"
                autoFocus={countryPickerFor !== null}
                clearButtonMode="while-editing"
              />
            </View>
            <FlatList
              data={filteredDialOptions}
              keyExtractor={(item: DialOption) => item.iso + item.dial}
              style={styles.dialList}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={
                <Text style={styles.dialEmpty}>
                  {countrySearchQuery.trim()
                    ? `No countries match “${countrySearchQuery.trim()}”.`
                    : 'No results.'}
                </Text>
              }
              renderItem={({ item }: { item: DialOption }) => (
                <Pressable
                  style={styles.dialRow}
                  onPress={() => {
                    setEditInvDialDigits(item.dial);
                    closeCountryPicker();
                  }}>
                  <Text style={styles.dialRowText}>{item.label}</Text>
                </Pressable>
              )}
            />
            <Pressable onPress={closeCountryPicker} style={styles.modalClose}>
              <Text style={styles.modalCloseText}>Close</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={inviteQrData !== null}
        animationType="fade"
        transparent
        onRequestClose={() => setInviteQrData(null)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setInviteQrData(null)}>
          <Pressable style={styles.inviteQrModalCard} onPress={() => {}}>
            <Text style={styles.modalTitle}>Invite QR code</Text>
            <Text style={styles.inviteQrHint}>
              Ask {inviteQrData?.name ?? 'your partner'} to scan this code to open the invite link.
            </Text>
            {inviteQrData?.url ? (
              <View style={styles.inviteQrWrap}>
                <QRCode value={inviteQrData.url} size={220} backgroundColor="#FFFFFF" color="#111827" />
              </View>
            ) : null}
            <Text style={styles.inviteQrUrl} numberOfLines={2}>
              {inviteQrData?.url ?? ''}
            </Text>
            <View style={styles.inviteQrFooter}>
              <Pressable style={[styles.secondaryBtn, styles.inviteQrFooterBtn]} onPress={() => setInviteQrData(null)}>
                <Text style={styles.secondaryBtnText}>Close</Text>
              </Pressable>
              <Pressable
                style={[styles.primaryBtn, styles.inviteQrFooterBtn]}
                onPress={() => void shareInviteUrlFromQr()}>
                <Text style={styles.primaryBtnText}>Share link</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={isHouseholdOwner && editingInvitationId !== null}
        animationType="fade"
        transparent
        onRequestClose={() => !savingInvitationEdit && closeInvitationEdit()}>
        <Pressable style={styles.modalBackdrop} onPress={Keyboard.dismiss}>
          <Pressable style={styles.inviteEditModalCard} onPress={() => {}}>
            <Text style={styles.modalTitle}>Edit invitation</Text>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              style={styles.inviteEditScroll}
              contentContainerStyle={styles.inviteEditScrollContent}>
              <Text style={styles.fieldLabel}>Email (optional)</Text>
              <TextInput
                value={editInvEmail}
                onChangeText={setEditInvEmail}
                placeholder="name@example.com"
                placeholderTextColor={theme.textSecondary}
                style={styles.input}
                autoCapitalize="none"
                keyboardType="email-address"
              />
              <Text style={styles.fieldLabel}>Phone (optional)</Text>
              <Pressable onPress={() => openCountryPicker()} style={styles.dialSelect}>
                <Text
                  style={[
                    styles.dialSelectText,
                    !digitsOnly(editInvDialDigits).length && styles.dialSelectPlaceholder,
                  ]}>
                  {editSelectedDialLabel}
                </Text>
                <MaterialIcons name="arrow-drop-down" size={22} color={theme.textSecondary} />
              </Pressable>
              <Text style={styles.fieldLabel}>National number</Text>
              <View style={styles.phoneRow}>
                <TextInput
                  value={editInvPhoneNational}
                  onChangeText={setEditInvPhoneNational}
                  placeholder="e.g. 801 234 5678"
                  placeholderTextColor={theme.textSecondary}
                  style={[styles.input, styles.phoneInput]}
                  keyboardType="phone-pad"
                />
                <Pressable onPress={() => void handlePickContactEdit()} style={styles.contactBtn}>
                  <MaterialIcons name="contacts" size={22} color="#111827" />
                </Pressable>
              </View>
              {editInvPhoneNational.trim() && digitsOnly(editInvDialDigits).length ? (
                <Text style={styles.previewHint}>
                  Sends as {buildInternationalPhone(editInvDialDigits, editInvPhoneNational) || '…'}
                </Text>
              ) : null}
              <Text style={styles.fieldLabel}>Name</Text>
              <TextInput
                value={editInvName}
                onChangeText={setEditInvName}
                placeholder="Display name"
                placeholderTextColor={theme.textSecondary}
                style={styles.input}
              />
              <Text style={styles.fieldLabel}>Relationship (optional)</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.relRow}>
                {RELATIONSHIPS.map(({ key, label }) => (
                  <Pressable
                    key={key || 'none'}
                    onPress={() => setEditInvRelationship(key)}
                    style={[styles.roleChip, (editInvRelationship || '') === key && styles.roleChipActive]}>
                    <Text
                      style={[styles.roleChipText, (editInvRelationship || '') === key && styles.roleChipTextActive]}>
                      {label}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
              <Text style={styles.fieldLabel}>Role</Text>
              <View style={styles.roleRow}>
                {ROLES.map((r) => (
                  <Pressable
                    key={r}
                    onPress={() => setEditInvRole(r)}
                    style={[styles.roleChip, editInvRole === r && styles.roleChipActive]}>
                    <Text style={[styles.roleChipText, editInvRole === r && styles.roleChipTextActive]}>
                      {memberRoleDisplayLabel(r)}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.hint}>{memberRoleSelectionDescription(editInvRole)}</Text>
            </ScrollView>
            <View style={styles.inviteEditFooter}>
              <Pressable
                onPress={() => {
                  if (!savingInvitationEdit) closeInvitationEdit();
                }}
                disabled={savingInvitationEdit}
                style={[styles.secondaryBtn, styles.inviteEditFooterBtn]}>
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleSaveInvitationEdit()}
                disabled={savingInvitationEdit}
                style={[
                  styles.primaryBtn,
                  savingInvitationEdit && styles.primaryBtnDisabled,
                  styles.inviteEditFooterBtn,
                ]}>
                <Text style={styles.primaryBtnText}>{savingInvitationEdit ? 'Saving…' : 'Save'}</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: theme.background,
    },
    content: {
      padding: spacing.md,
      paddingBottom: spacing.xl,
      gap: spacing.sm,
    },
    loader: {
      marginTop: spacing.lg,
    },
    sectionTitle: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '700',
      marginTop: spacing.sm,
    },
    householdProfileHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: spacing.sm,
      paddingVertical: spacing.xs,
      gap: spacing.sm,
    },
    householdProfileHeading: {
      marginTop: 0,
      flex: 1,
    },
    profileHeaderActionHit: {
      paddingVertical: 4,
      paddingHorizontal: 4,
    },
    profileHeaderAction: {
      color: theme.brand,
      fontSize: 15,
      fontWeight: '600',
    },
    profileHeaderActionDisabled: {
      opacity: 0.45,
    },
    readFields: {
      gap: spacing.md,
    },
    readFieldLabel: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '700',
    },
    readFieldValue: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '600',
      marginTop: 4,
    },
    inviteSectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: spacing.sm,
      paddingVertical: spacing.xs,
      gap: spacing.sm,
    },
    inviteSectionHeading: {
      marginTop: 0,
      flex: 1,
    },
    hint: {
      color: theme.textSecondary,
      fontSize: 13,
      lineHeight: 20,
    },
    fieldLabel: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '700',
    },
    input: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      borderRadius: radius.md,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: theme.textPrimary,
      fontSize: 15,
    },
    usernameFieldRow: {
      flexDirection: 'row',
      alignItems: 'stretch',
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      borderRadius: radius.md,
      overflow: 'hidden',
    },
    usernameAtBox: {
      justifyContent: 'center',
      paddingLeft: 12,
      paddingRight: 8,
      borderRightWidth: 1,
      borderRightColor: theme.border,
      backgroundColor: theme.surfaceAlt,
    },
    usernameAtSymbol: {
      fontSize: 16,
      fontWeight: '700',
      color: theme.textSecondary,
    },
    usernameInputAffixed: {
      flex: 1,
      minWidth: 0,
      borderWidth: 0,
      borderRadius: 0,
    },
    primaryBtn: {
      backgroundColor: theme.brand,
      borderRadius: radius.md,
      paddingVertical: 12,
      alignItems: 'center',
    },
    primaryBtnDisabled: {
      opacity: 0.5,
    },
    primaryBtnText: {
      color: '#111827',
      fontWeight: '800',
    },
    secondaryBtn: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceAlt,
      borderRadius: radius.md,
      paddingVertical: 12,
      alignItems: 'center',
    },
    shareLinkBtn: {
      flexDirection: 'row',
      gap: 8,
      justifyContent: 'center',
      marginTop: spacing.sm,
    },
    secondaryBtnText: {
      color: theme.textPrimary,
      fontWeight: '700',
    },
    linkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    linkText: {
      flex: 1,
      color: theme.brand,
      fontSize: 15,
      fontWeight: '600',
    },
    dialSelect: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      borderRadius: radius.md,
      paddingHorizontal: 12,
      paddingVertical: 12,
    },
    dialSelectText: {
      color: theme.textPrimary,
      fontSize: 14,
      fontWeight: '600',
      flex: 1,
    },
    dialSelectPlaceholder: {
      color: theme.textSecondary,
      fontWeight: '500',
    },
    phoneRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    phoneInput: {
      flex: 1,
    },
    contactBtn: {
      width: 48,
      height: 48,
      borderRadius: radius.md,
      backgroundColor: theme.brand,
      alignItems: 'center',
      justifyContent: 'center',
    },
    previewHint: {
      color: theme.textSecondary,
      fontSize: 12,
    },
    relRow: {
      flexDirection: 'row',
      gap: 8,
      paddingVertical: 4,
    },
    roleRow: {
      flexDirection: 'row',
      gap: 8,
      flexWrap: 'wrap',
    },
    roleChip: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
    },
    roleChipActive: {
      borderColor: theme.brand,
      backgroundColor: '#2A2208',
    },
    roleChipText: {
      color: theme.textSecondary,
      fontWeight: '700',
      textTransform: 'capitalize',
    },
    roleChipTextActive: {
      color: theme.brand,
    },
    memberCard: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      borderRadius: radius.md,
      padding: spacing.md,
      gap: 6,
    },
    memberHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    memberName: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '700',
      flex: 1,
    },
    roleBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 8,
      backgroundColor: theme.surfaceAlt,
      maxWidth: '55%',
    },
    roleBadgeText: {
      color: theme.brand,
      fontSize: 11,
      fontWeight: '800',
      textTransform: 'capitalize',
      flexShrink: 1,
    },
    memberEmail: {
      color: theme.textSecondary,
      fontSize: 13,
    },
    removeLink: {
      alignSelf: 'flex-start',
      marginTop: 4,
    },
    removeLinkText: {
      color: theme.danger,
      fontSize: 13,
      fontWeight: '600',
    },
    outboundInviteCard: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      borderRadius: radius.md,
      padding: spacing.md,
      gap: spacing.sm,
    },
    outboundInviteHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    inviteStatusPill: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
      borderWidth: 1,
    },
    inviteStatusPillPending: {
      borderColor: theme.brand,
      backgroundColor: '#2A2208',
    },
    inviteStatusPillMuted: {
      borderColor: theme.border,
      backgroundColor: theme.surfaceAlt,
    },
    inviteStatusPillText: {
      fontSize: 11,
      fontWeight: '800',
      color: theme.textSecondary,
      textTransform: 'capitalize',
    },
    inviteStatusPillTextPending: {
      color: theme.brand,
    },
    invitePendingActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 4,
    },
    inviteActionBtn: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceAlt,
    },
    inviteActionBtnText: {
      color: theme.brand,
      fontWeight: '700',
      fontSize: 13,
    },
    inviteActionBtnDanger: {
      borderColor: theme.danger,
      backgroundColor: 'transparent',
    },
    inviteActionBtnDangerText: {
      color: theme.danger,
      fontWeight: '700',
      fontSize: 13,
    },
    inviteEditModalCard: {
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      padding: spacing.md,
      maxHeight: '88%',
      borderWidth: 1,
      borderColor: theme.border,
    },
    inviteQrModalCard: {
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: 'center',
      gap: spacing.sm,
    },
    inviteQrHint: {
      color: theme.textSecondary,
      fontSize: 13,
      lineHeight: 18,
      textAlign: 'center',
    },
    inviteQrWrap: {
      backgroundColor: '#FFFFFF',
      borderRadius: radius.md,
      padding: spacing.sm,
      marginTop: spacing.xs,
    },
    inviteQrUrl: {
      color: theme.textSecondary,
      fontSize: 12,
      textAlign: 'center',
    },
    inviteQrFooter: {
      flexDirection: 'row',
      gap: spacing.sm,
      width: '100%',
      marginTop: spacing.xs,
    },
    inviteQrFooterBtn: {
      flex: 1,
    },
    inviteEditScroll: {
      maxHeight: 420,
    },
    inviteEditScrollContent: {
      gap: spacing.sm,
      paddingBottom: spacing.sm,
    },
    inviteEditFooter: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.md,
    },
    inviteEditFooterBtn: {
      flex: 1,
    },
    meta: {
      color: theme.textSecondary,
      padding: spacing.md,
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.55)',
      justifyContent: 'center',
      padding: spacing.md,
    },
    modalCard: {
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      padding: spacing.md,
      maxHeight: '75%',
      borderWidth: 1,
      borderColor: theme.border,
    },
    modalTitle: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '700',
      marginBottom: spacing.sm,
    },
    dialSearchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      backgroundColor: theme.surfaceAlt,
      paddingHorizontal: 10,
      marginBottom: spacing.sm,
    },
    dialSearchIcon: { marginRight: 6 },
    dialSearchInput: {
      flex: 1,
      paddingVertical: 10,
      color: theme.textPrimary,
      fontSize: 15,
    },
    dialList: { maxHeight: 320 },
    dialEmpty: {
      color: theme.textSecondary,
      fontSize: 14,
      paddingVertical: spacing.lg,
      textAlign: 'center',
    },
    dialRow: {
      paddingVertical: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    dialRowText: {
      color: theme.textPrimary,
      fontSize: 14,
    },
    modalClose: {
      marginTop: spacing.sm,
      alignItems: 'center',
    },
    modalCloseText: {
      color: theme.brand,
      fontWeight: '700',
    },
  });
