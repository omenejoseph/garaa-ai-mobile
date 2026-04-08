export type MemberRole = 'owner' | 'partner' | 'delegate';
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
