import { api } from '@/src/services/api';
import type {
  HouseholdInvitationRecord,
  InvitationChannel,
  InvitationStatus,
  MemberRelationship,
  MemberRole,
} from '@/src/types/membership';

export type { HouseholdInvitationRecord, MemberRelationship, MemberRole } from '@/src/types/membership';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

type MembersApiRow = {
  id: string;
  household_id: string;
  user_id: string;
  role: MemberRole;
  relationship?: MemberRelationship | null;
  user: {
    id: string;
    name: string;
    email?: string | null;
    phone?: string | null;
  };
};

type MembersResponse = {
  data: MembersApiRow[];
};

type PaginationMeta = {
  current_page?: number;
  per_page?: number;
  total?: number;
};

export type HouseholdMember = {
  id: string;
  householdId: string;
  userId: string;
  role: MemberRole;
  relationship: MemberRelationship | null;
  user: { id: string; name: string; email: string | null; phone?: string | null };
};

export type MemberOption = {
  membershipId: string;
  label: string;
};

type InvitationApiRow = {
  id: string;
  household_id: string;
  household_name?: string | null;
  channel: InvitationChannel;
  contact?: string | null;
  name: string;
  role: MemberRole;
  relationship?: MemberRelationship | null;
  status: InvitationStatus;
  expires_at: string;
  created_at: string;
  updated_at: string;
};

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

/** Lock header to the household in the URL (viewer’s household from callers), not whatever is in global API state. */
function householdContextHeaders(householdId: string): { headers: Record<string, string> } {
  const id = householdId.trim();
  if (!id) return { headers: {} };
  return { headers: { 'X-Household-Id': id } };
}

function mapMember(row: MembersApiRow): HouseholdMember {
  return {
    id: row.id,
    householdId: row.household_id,
    userId: row.user_id,
    role: row.role,
    relationship: row.relationship ?? null,
    user: {
      id: row.user.id,
      name: row.user.name,
      email: row.user.email ?? null,
      phone: row.user.phone ?? null,
    },
  };
}

function mapInvitationRow(row: InvitationApiRow): HouseholdInvitationRecord {
  const contactRaw = row.contact;
  return {
    id: row.id,
    householdId: row.household_id,
    householdName: row.household_name ?? null,
    channel: row.channel,
    contact: typeof contactRaw === 'string' && contactRaw.trim() ? contactRaw.trim() : null,
    name: row.name,
    role: row.role,
    relationship: row.relationship ?? null,
    status: row.status,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listHouseholdMembersDetailed(householdId: string): Promise<HouseholdMember[]> {
  const payload = await api.get<MembersResponse>(`${API_PREFIX}/households/${householdId}/members`);
  return (payload.data ?? []).map(mapMember);
}

export async function listHouseholdMembers(householdId: string): Promise<MemberOption[]> {
  const rows = await listHouseholdMembersDetailed(householdId);
  return rows.map((member) => ({
    membershipId: member.id,
    label: member.user.name?.trim() || formatRoleLabel(member.role),
  }));
}

function formatRoleLabel(role?: MemberRole): string {
  if (!role) return 'Member';
  return role.charAt(0).toUpperCase() + role.slice(1);
}

export type InviteHouseholdMemberInput = {
  name: string;
  role: MemberRole;
  email?: string | null;
  phone?: string | null;
  relationship?: MemberRelationship | null;
};

/**
 * Creates a pending invitation (email or SMS). At least one of email or phone is required.
 */
export async function inviteHouseholdMember(
  householdId: string,
  input: InviteHouseholdMemberInput
): Promise<HouseholdInvitationRecord> {
  const body: Record<string, unknown> = {
    name: input.name.trim(),
    role: input.role,
  };
  const email = input.email?.trim();
  const phone = input.phone?.trim();
  if (email) body.email = email;
  if (phone) body.phone = phone;
  if (input.relationship != null) body.relationship = input.relationship;

  const payload = await api.post<{ data: InvitationApiRow }>(
    `${API_PREFIX}/households/${householdId}/members`,
    body,
    householdContextHeaders(householdId)
  );
  return mapInvitationRow(payload.data);
}

/**
 * Lists invitations for the household from GET /households/{id}/invitations (paginated).
 */
export async function listHouseholdInvitations(
  householdId: string,
  opts?: { page?: number; perPage?: number }
): Promise<{ invitations: HouseholdInvitationRecord[]; meta: PaginationMeta | null }> {
  const payload = await api.get<{ data: InvitationApiRow[]; meta?: PaginationMeta }>(
    `${API_PREFIX}/households/${householdId}/invitations`,
    {
      query: {
        page: opts?.page,
        per_page: opts?.perPage ?? 100,
      },
      ...householdContextHeaders(householdId),
    }
  );
  return {
    invitations: (payload.data ?? []).map(mapInvitationRow),
    meta: payload.meta ?? null,
  };
}

/**
 * Regenerates the shareable URL for a pending link-based invitation. Owner-only on the API.
 */
export async function regenerateHouseholdInviteLink(
  householdId: string,
  invitationId: string
): Promise<{ invitation: HouseholdInvitationRecord; inviteUrl: string }> {
  const payload = await api.post<{ data: { invitation: InvitationApiRow; invite_url: string } }>(
    `${API_PREFIX}/households/${householdId}/invitations/${invitationId}/regenerate-link`,
    {},
    householdContextHeaders(householdId)
  );
  return {
    invitation: mapInvitationRow(payload.data.invitation),
    inviteUrl: payload.data.invite_url,
  };
}

export type UpdateHouseholdInvitationInput = {
  name: string;
  role: MemberRole;
  relationship: MemberRelationship | null;
  /** Omit keys to leave contact fields unchanged (e.g. link-based invites). */
  email?: string | null;
  phone?: string | null;
};

/** PATCH pending invitation. Owner-only on the API. */
export async function updateHouseholdInvitation(
  householdId: string,
  invitationId: string,
  input: UpdateHouseholdInvitationInput
): Promise<HouseholdInvitationRecord> {
  const body: Record<string, unknown> = {
    name: input.name.trim(),
    role: input.role,
    relationship: input.relationship,
  };
  if (input.email !== undefined) body.email = input.email?.trim() || null;
  if (input.phone !== undefined) body.phone = input.phone?.trim() || null;
  const payload = await api.patch<{ data: InvitationApiRow }>(
    `${API_PREFIX}/households/${householdId}/invitations/${invitationId}`,
    body,
    householdContextHeaders(householdId)
  );
  return mapInvitationRow(payload.data);
}

/** DELETE pending invitation. Owner-only on the API. */
export async function deleteHouseholdInvitation(householdId: string, invitationId: string): Promise<void> {
  await api.delete<void>(
    `${API_PREFIX}/households/${householdId}/invitations/${invitationId}`,
    householdContextHeaders(householdId)
  );
}

export async function generateHouseholdInviteLink(
  householdId: string,
  input: { name: string; role: MemberRole; relationship?: MemberRelationship | null }
): Promise<{ invitation: HouseholdInvitationRecord; inviteUrl: string }> {
  const body: Record<string, unknown> = {
    name: input.name.trim(),
    role: input.role,
  };
  if (input.relationship != null) body.relationship = input.relationship;

  const payload = await api.post<{ data: { invitation: InvitationApiRow; invite_url: string } }>(
    `${API_PREFIX}/households/${householdId}/invite-link`,
    body,
    householdContextHeaders(householdId)
  );
  return {
    invitation: mapInvitationRow(payload.data.invitation),
    inviteUrl: payload.data.invite_url,
  };
}

export async function updateHouseholdMemberRole(
  householdId: string,
  memberId: string,
  role: MemberRole
): Promise<void> {
  await api.patch<unknown>(`${API_PREFIX}/households/${householdId}/members/${memberId}`, { role });
}

export async function removeHouseholdMember(householdId: string, memberId: string): Promise<void> {
  await api.delete<void>(`${API_PREFIX}/households/${householdId}/members/${memberId}`);
}
