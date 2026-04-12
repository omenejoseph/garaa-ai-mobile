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

type ConnectedHouseholdApi = {
  id: string;
  name: string;
  username?: string | null;
};

type HouseholdConnectionApiRow = {
  id: string;
  connected_household: ConnectedHouseholdApi;
  requester_household_id: string;
  receiver_household_id: string;
  message?: string | null;
  status: string;
  accepted_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type HouseholdConnectionRecord = {
  id: string;
  connectedHousehold: { id: string; name: string; username: string | null };
  requesterHouseholdId: string;
  receiverHouseholdId: string;
  message: string | null;
  status: 'pending' | 'accepted' | 'rejected';
  acceptedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type ConnectionInviteLinkApiRow = {
  id: string;
  household_id: string;
  token: string;
  short_url: string;
  expires_at: string;
  used_at?: string | null;
  used_by_household_id?: string | null;
  connection_id?: string | null;
  created_at: string;
};

export type ConnectionInviteLinkRecord = {
  id: string;
  householdId: string;
  token: string;
  shortUrl: string;
  expiresAt: string;
  usedAt: string | null;
  usedByHouseholdId: string | null;
  connectionId: string | null;
  createdAt: string;
};

function unwrapInviteLinkRow(payload: unknown): ConnectionInviteLinkApiRow {
  if (payload && typeof payload === 'object' && 'data' in payload) {
    const d = (payload as { data: ConnectionInviteLinkApiRow }).data;
    if (d && typeof d === 'object' && 'short_url' in d) return d;
  }
  if (payload && typeof payload === 'object' && 'short_url' in payload) {
    return payload as ConnectionInviteLinkApiRow;
  }
  throw new Error('Unexpected invite link response from server.');
}

function mapConnectionInviteLink(row: ConnectionInviteLinkApiRow): ConnectionInviteLinkRecord {
  return {
    id: row.id,
    householdId: row.household_id,
    token: row.token,
    shortUrl: row.short_url,
    expiresAt: row.expires_at,
    usedAt: row.used_at ?? null,
    usedByHouseholdId: row.used_by_household_id ?? null,
    connectionId: row.connection_id ?? null,
    createdAt: row.created_at,
  };
}

function mapConnection(row: HouseholdConnectionApiRow): HouseholdConnectionRecord {
  const st = row.status;
  const status: HouseholdConnectionRecord['status'] =
    st === 'accepted' || st === 'rejected' || st === 'pending' ? st : 'pending';
  const ch = row.connected_household;
  return {
    id: row.id,
    connectedHousehold: {
      id: ch.id,
      name: ch.name,
      username: ch.username ?? null,
    },
    requesterHouseholdId: row.requester_household_id,
    receiverHouseholdId: row.receiver_household_id,
    message: row.message ?? null,
    status,
    acceptedAt: row.accepted_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Walks paginated connection pages until `connectionId` is found or the list is exhausted.
 * Use when there is no single-connection GET endpoint.
 */
export async function fetchAcceptedConnectionById(
  householdId: string,
  connectionId: string,
  opts?: { perPage?: number; maxPages?: number }
): Promise<HouseholdConnectionRecord | null> {
  const perPage = opts?.perPage ?? 50;
  const maxPages = opts?.maxPages ?? 80;
  for (let page = 1; page <= maxPages; page++) {
    const { connections, meta } = await listConnections(householdId, { page, perPage });
    const found = connections.find((c) => c.id === connectionId && c.status === 'accepted');
    if (found) return found;
    if (page * perPage >= meta.total) break;
  }
  return null;
}

export async function listConnections(
  householdId: string,
  params?: { page?: number; perPage?: number; search?: string }
): Promise<{ connections: HouseholdConnectionRecord[]; meta: PaginationMeta }> {
  try {
    const res = await api.get<{ data: HouseholdConnectionApiRow[]; meta: PaginationMeta }>(
      `${API_PREFIX}/households/${householdId}/connections`,
      {
        query: {
          page: params?.page ?? 1,
          per_page: params?.perPage ?? 50,
          ...(params?.search?.trim() ? { search: params.search.trim() } : {}),
        },
      }
    );
    return { connections: res.data.map(mapConnection), meta: res.meta };
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function generateConnectionInviteLink(householdId: string): Promise<ConnectionInviteLinkRecord> {
  try {
    const res = await api.post<unknown>(`${API_PREFIX}/households/${householdId}/connections/invite-link`, {});
    return mapConnectionInviteLink(unwrapInviteLinkRow(res));
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function listConnectionInviteLinks(householdId: string): Promise<ConnectionInviteLinkRecord[]> {
  try {
    const res = await api.get<ConnectionInviteLinkApiRow[] | { data: ConnectionInviteLinkApiRow[] }>(
      `${API_PREFIX}/households/${householdId}/connections/invite-links`
    );
    const rows = Array.isArray(res) ? res : (res as { data?: ConnectionInviteLinkApiRow[] }).data ?? [];
    return rows.map(mapConnectionInviteLink);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function regenerateConnectionInviteLink(
  householdId: string,
  inviteLinkId: string
): Promise<ConnectionInviteLinkRecord> {
  try {
    const res = await api.post<unknown>(
      `${API_PREFIX}/households/${householdId}/connections/invite-links/${inviteLinkId}/regenerate`,
      {}
    );
    return mapConnectionInviteLink(unwrapInviteLinkRow(res));
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function revokeConnectionInviteLink(householdId: string, inviteLinkId: string): Promise<void> {
  try {
    await api.delete<void>(
      `${API_PREFIX}/households/${householdId}/connections/invite-links/${inviteLinkId}`
    );
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function acceptConnectionInviteLink(input: {
  token: string;
  householdId: string;
  message?: string | null;
}): Promise<HouseholdConnectionRecord> {
  try {
    const res = await api.post<{ data: HouseholdConnectionApiRow }>(
      `${API_PREFIX}/connections/invite-links/accept`,
      {
        token: input.token.trim(),
        household_id: input.householdId,
        ...(input.message?.trim() ? { message: input.message.trim() } : {}),
      }
    );
    return mapConnection(res.data);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function removeConnection(householdId: string, connectionId: string): Promise<void> {
  try {
    await api.delete(`${API_PREFIX}/households/${householdId}/connections/${connectionId}`);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}
