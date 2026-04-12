export type MemberRole = 'owner' | 'partner' | 'delegate';

/** User-facing label; API values remain `owner` | `partner` | `delegate`. */
export function memberRoleDisplayLabel(role: MemberRole): string {
  switch (role) {
    case 'owner':
      return 'Owner';
    case 'partner':
      return 'Partner';
    case 'delegate':
      return 'Read-only';
    default: {
      const _exhaustive: never = role;
      return _exhaustive;
    }
  }
}

/** Short explanation for the selected role (invite / edit invitation UI). */
export function memberRoleSelectionDescription(role: MemberRole): string {
  switch (role) {
    case 'owner':
      return 'Has all permissions.';
    case 'partner':
      return 'Has all permissions, but cannot manage household settings.';
    case 'delegate':
      return 'Cannot create resources.';
    default: {
      const _exhaustive: never = role;
      return _exhaustive;
    }
  }
}

/** Multiline helper shown when picking a role from an alert (e.g. change member role). */
export function memberRoleSelectionHelpAlertBody(): string {
  return [
    'Owner — has all permissions.',
    'Partner — has all permissions, but cannot manage household settings.',
    'Read-only — cannot create resources.',
    '',
    'Choose a role:',
  ].join('\n');
}

export type MemberRelationship = 'parent' | 'child' | 'spouse' | 'sibling' | 'guardian' | 'other';

export type InvitationChannel = 'email' | 'sms' | 'link';
export type InvitationStatus = 'pending' | 'accepted' | 'rejected' | 'expired';

export type HouseholdInvitationRecord = {
  id: string;
  householdId: string;
  householdName: string | null;
  channel: InvitationChannel;
  /** Null for link-based invites until the invitee accepts with their own email. */
  contact: string | null;
  name: string;
  role: MemberRole;
  relationship: MemberRelationship | null;
  status: InvitationStatus;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
};
