import { api } from '@/src/services/api';
import {
  AuthApiPayload,
  AuthResult,
  extractApiErrorMessage,
  parseAuthSuccessPayload,
} from '@/src/services/auth-api';
import type { HouseholdMember } from '@/src/services/members-api';
import type { HouseholdInvitationRecord, InvitationStatus } from '@/src/types/membership';

export type { HouseholdInvitationRecord } from '@/src/types/membership';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

type PaginationMeta = {
  current_page?: number;
  per_page?: number;
  total?: number;
};

type InvitationApiRow = {
  id: string;
  household_id: string;
  household_name?: string | null;
  channel: 'email' | 'sms' | 'link';
  contact?: string | null;
  name: string;
  role: HouseholdMember['role'];
  relationship?: HouseholdMember['relationship'];
  status: InvitationStatus;
  expires_at: string;
  created_at: string;
  updated_at: string;
};

function mapInvitation(row: InvitationApiRow): HouseholdInvitationRecord {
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

export async function acceptInvitationByToken(params: {
  token: string;
  email: string;
  password: string;
  /** Required when creating a new account. Omit for existing users (API expects token + email + password only). */
  passwordConfirmation?: string;
  phone?: string | null;
}): Promise<AuthResult> {
  try {
    const body: Record<string, unknown> = {
      token: params.token.trim(),
      email: params.email.trim().toLowerCase(),
      password: params.password,
    };
    const phone = params.phone?.trim();
    if (phone) body.phone = phone;
    const confirmation = params.passwordConfirmation?.trim();
    if (confirmation) {
      body.password_confirmation = confirmation;
    }

    const payload = await api.post<AuthApiPayload>(`${API_PREFIX}/invitations/accept`, body);
    return parseAuthSuccessPayload(payload, { email: params.email.trim().toLowerCase() });
  } catch (error) {
    throw new Error(extractApiErrorMessage(error));
  }
}

export async function listUserInvitations(opts?: { page?: number; perPage?: number }): Promise<{
  invitations: HouseholdInvitationRecord[];
  meta: PaginationMeta | null;
}> {
  const payload = await api.get<{ data: InvitationApiRow[]; meta?: PaginationMeta }>(
    `${API_PREFIX}/user/invitations`,
    {
      query: {
        page: opts?.page,
        per_page: opts?.perPage ?? 50,
      },
    }
  );
  return {
    invitations: (payload.data ?? []).map(mapInvitation),
    meta: payload.meta ?? null,
  };
}

export async function acceptUserInvitation(invitationId: string): Promise<HouseholdMember> {
  type MemberApi = {
    id: string;
    household_id: string;
    user_id: string;
    role: HouseholdMember['role'];
    relationship?: HouseholdMember['relationship'];
    user: { id: string; name: string; email?: string | null; phone?: string | null };
  };
  const payload = await api.post<{ data: MemberApi }>(
    `${API_PREFIX}/user/invitations/${invitationId}/accept`
  );
  const row = payload.data;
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

export async function rejectUserInvitation(invitationId: string, reason?: string): Promise<HouseholdInvitationRecord> {
  const trimmed = reason?.trim();
  const payload = await api.post<{ data: InvitationApiRow }>(
    `${API_PREFIX}/user/invitations/${invitationId}/reject`,
    trimmed ? { reason: trimmed } : {}
  );
  return mapInvitation(payload.data);
}
