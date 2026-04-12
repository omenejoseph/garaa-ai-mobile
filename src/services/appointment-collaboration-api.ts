import { api, getUserFriendlyApiMessage } from '@/src/services/api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

function extractApiErrorMessage(error: unknown): string {
  return getUserFriendlyApiMessage(error);
}

type PaginationMeta = {
  current_page: number;
  per_page: number;
  total: number;
};

type EmbeddedUserApi = {
  id: string;
  name: string;
  email: string;
  username?: string | null;
  phone?: string | null;
  profile_picture_url?: string | null;
};

/** Raw row from list/respond/invite — supports legacy `{ user: {...} }` or flattened user fields on the row. */
type AppointmentParticipantApiRow = {
  id: string;
  user?: EmbeddedUserApi | null;
  status: string;
  responded_at?: string | null;
  created_at?: string;
  name?: string;
  username?: string | null;
  email?: string | null;
  phone?: string | null;
  profile_picture_url?: string | null;
  source?: string;
};

function mapParticipantApiRow(p: AppointmentParticipantApiRow): AppointmentParticipantRecord {
  const st = p.status;
  const status: AppointmentParticipantStatus =
    st === 'pending' || st === 'accepted' || st === 'declined' ? st : 'pending';

  const nested = p.user;
  const hasNestedUser =
    nested != null && (Boolean(nested.name?.trim()) || Boolean(nested.email?.trim()));

  let user: EmbeddedUserApi | null = null;
  if (hasNestedUser && nested) {
    user = {
      id: nested.id,
      name: nested.name ?? '',
      email: nested.email ?? '',
      username: nested.username ?? null,
      phone: nested.phone ?? null,
      profile_picture_url: nested.profile_picture_url ?? null,
    };
  } else if (
    (p.name != null && String(p.name).trim() !== '') ||
    (p.email != null && String(p.email).trim() !== '') ||
    (p.username != null && String(p.username).trim() !== '') ||
    (p.profile_picture_url != null && String(p.profile_picture_url).trim() !== '')
  ) {
    const name =
      (p.name && String(p.name).trim()) ||
      (p.username && String(p.username).trim()) ||
      (p.email && String(p.email).trim()) ||
      'User';
    user = {
      id: p.id,
      name,
      email: p.email?.trim() ? p.email.trim() : '',
      username: p.username ?? null,
      phone: p.phone ?? null,
      profile_picture_url: p.profile_picture_url ?? null,
    };
  }

  return {
    id: p.id,
    user,
    status,
    respondedAt: p.responded_at ?? null,
    createdAt: p.created_at ?? new Date().toISOString(),
  };
}

type AppointmentMessageApi = {
  id: string;
  user: EmbeddedUserApi | null;
  body: string;
  created_at: string;
};

export type AppointmentMessageRecord = {
  id: string;
  user: EmbeddedUserApi | null;
  body: string;
  createdAt: string;
};

export async function listAppointmentMessages(
  appointmentId: string,
  params?: { page?: number; perPage?: number }
): Promise<{ messages: AppointmentMessageRecord[]; meta: PaginationMeta }> {
  try {
    const res = await api.get<{ data: AppointmentMessageApi[]; meta: PaginationMeta }>(
      `${API_PREFIX}/appointments/${appointmentId}/messages`,
      {
        query: {
          page: params?.page ?? 1,
          per_page: params?.perPage ?? 50,
        },
      }
    );
    return {
      messages: (res.data ?? []).map((m) => ({
        id: m.id,
        user: m.user,
        body: m.body,
        createdAt: m.created_at,
      })),
      meta: res.meta,
    };
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function sendAppointmentMessage(
  appointmentId: string,
  body: string,
  mentions?: string[]
): Promise<AppointmentMessageRecord> {
  try {
    const trimmed = body.trim();
    const json: { body: string; mentions?: string[] } = { body: trimmed };
    if (mentions?.length) json.mentions = mentions;
    const res = await api.post<{ data: AppointmentMessageApi }>(`${API_PREFIX}/appointments/${appointmentId}/messages`, json);
    const m = res.data;
    return {
      id: m.id,
      user: m.user,
      body: m.body,
      createdAt: m.created_at,
    };
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export type AppointmentParticipantStatus = 'pending' | 'accepted' | 'declined';

export type AppointmentParticipantRecord = {
  id: string;
  user: EmbeddedUserApi | null;
  status: AppointmentParticipantStatus;
  respondedAt: string | null;
  createdAt: string;
};

export async function listAppointmentParticipants(appointmentId: string): Promise<AppointmentParticipantRecord[]> {
  try {
    const res = await api.get<{ data: AppointmentParticipantApiRow[] }>(
      `${API_PREFIX}/appointments/${appointmentId}/participants`
    );
    return (res.data ?? []).map(mapParticipantApiRow);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export type InviteUserToAppointmentParams = { userId: string } | { username: string };

export async function inviteUserToAppointment(
  appointmentId: string,
  params: InviteUserToAppointmentParams
): Promise<AppointmentParticipantRecord> {
  const body =
    'userId' in params
      ? { user_id: params.userId.trim() }
      : { username: params.username.trim().replace(/^@/, '') };
  try {
    const res = await api.post<{ data: AppointmentParticipantApiRow }>(
      `${API_PREFIX}/appointments/${appointmentId}/invite-user`,
      body
    );
    return mapParticipantApiRow(res.data);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function inviteNonUserToAppointment(
  appointmentId: string,
  input: { name?: string | null; email?: string | null; phone?: string | null }
): Promise<void> {
  try {
    await api.post(`${API_PREFIX}/appointments/${appointmentId}/invite-non-user`, {
      name: input.name?.trim() ? input.name.trim() : null,
      email: input.email?.trim() ? input.email.trim() : null,
      phone: input.phone?.trim() ? input.phone.trim() : null,
    });
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function inviteConnectionToAppointment(appointmentId: string, connectionId: string): Promise<void> {
  try {
    await api.post(`${API_PREFIX}/appointments/${appointmentId}/invite-connection`, {
      connection_id: connectionId,
    });
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export type InvitablePersonRecord = {
  id: string;
  name: string;
  username: string;
  email: string;
  profilePictureUrl: string | null;
  source: 'connection' | 'past_participant';
  lastInvitedAt: string | null;
};

export async function listInvitablePeople(params?: {
  search?: string;
  page?: number;
  perPage?: number;
}): Promise<{ people: InvitablePersonRecord[]; meta: PaginationMeta }> {
  try {
    const per = Math.min(params?.perPage ?? 50, 50);
    const res = await api.get<{
      data: {
        id: string;
        name: string;
        username: string;
        email: string;
        profile_picture_url?: string | null;
        source: string;
        last_invited_at?: string | null;
      }[];
      meta: PaginationMeta;
    }>(`${API_PREFIX}/appointments/invitable-people`, {
      query: {
        search: params?.search?.trim() ? params.search.trim() : undefined,
        page: params?.page ?? 1,
        per_page: per,
      },
    });
    const people: InvitablePersonRecord[] = (res.data ?? []).map((row) => {
      const src = row.source === 'past_participant' ? 'past_participant' : 'connection';
      return {
        id: row.id,
        name: row.name,
        username: row.username,
        email: row.email,
        profilePictureUrl: row.profile_picture_url ?? null,
        source: src,
        lastInvitedAt: row.last_invited_at ?? null,
      };
    });
    return { people, meta: res.meta };
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function respondToAppointmentParticipation(
  appointmentId: string,
  status: 'accepted' | 'declined'
): Promise<AppointmentParticipantRecord> {
  try {
    const res = await api.post<{ data: AppointmentParticipantApiRow }>(
      `${API_PREFIX}/appointments/${appointmentId}/respond`,
      { status }
    );
    return mapParticipantApiRow(res.data);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}
