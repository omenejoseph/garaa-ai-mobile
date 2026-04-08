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

export type HouseholdSearchResult = {
  id: string;
  name: string;
  username: string | null;
};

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

export async function searchHouseholdsByUsername(username: string): Promise<HouseholdSearchResult[]> {
  try {
    const q = username.trim();
    if (!q) return [];
    const res = await api.get<{ data: { id: string; name: string; username?: string | null }[] }>(
      `${API_PREFIX}/households/search`,
      { query: { username: q } }
    );
    return (res.data ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      username: r.username ?? null,
    }));
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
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

export async function listPendingConnectionRequests(
  householdId: string,
  params?: { page?: number; perPage?: number }
): Promise<{ requests: HouseholdConnectionRecord[]; meta: PaginationMeta }> {
  try {
    const res = await api.get<{ data: HouseholdConnectionApiRow[]; meta: PaginationMeta }>(
      `${API_PREFIX}/households/${householdId}/connections/requests`,
      {
        query: {
          page: params?.page ?? 1,
          per_page: params?.perPage ?? 50,
        },
      }
    );
    return { requests: res.data.map(mapConnection), meta: res.meta };
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function sendConnectionRequest(
  householdId: string,
  body: { username: string; message?: string | null }
): Promise<HouseholdConnectionRecord> {
  try {
    const res = await api.post<{ data: HouseholdConnectionApiRow }>(
      `${API_PREFIX}/households/${householdId}/connections`,
      {
        username: body.username.trim(),
        ...(body.message != null && body.message.trim() ? { message: body.message.trim() } : {}),
      }
    );
    return mapConnection(res.data);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function acceptConnectionRequest(
  householdId: string,
  connectionId: string
): Promise<HouseholdConnectionRecord> {
  try {
    const res = await api.post<{ data: HouseholdConnectionApiRow }>(
      `${API_PREFIX}/households/${householdId}/connections/${connectionId}/accept`,
      {}
    );
    return mapConnection(res.data);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function rejectConnectionRequest(
  householdId: string,
  connectionId: string
): Promise<HouseholdConnectionRecord> {
  try {
    const res = await api.post<{ data: HouseholdConnectionApiRow }>(
      `${API_PREFIX}/households/${householdId}/connections/${connectionId}/reject`,
      {}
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
