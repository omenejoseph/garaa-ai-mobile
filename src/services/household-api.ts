import { api } from '@/src/services/api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

type HouseholdResponse = {
  data: {
    id: string;
    name: string;
    owner_user_id: string;
    username?: string | null;
    created_at?: string;
    updated_at?: string;
  };
};

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

export type HouseholdModel = {
  id: string;
  name: string;
  ownerUserId: string;
  username: string | null;
};

export async function getHousehold(householdId: string): Promise<HouseholdModel> {
  const payload = await api.get<HouseholdResponse>(`${API_PREFIX}/households/${householdId}`);
  const row = payload.data;
  return {
    id: row.id,
    name: row.name,
    ownerUserId: row.owner_user_id,
    username: row.username ?? null,
  };
}

export async function updateHousehold(
  householdId: string,
  body: { name?: string; username?: string | null }
): Promise<void> {
  const patch: Record<string, unknown> = {};
  if (body.name !== undefined) patch.name = body.name.trim();
  if (body.username !== undefined) {
    const u = body.username;
    patch.username = u == null || u.trim() === '' ? null : u.trim();
  }
  await api.patch<unknown>(`${API_PREFIX}/households/${householdId}`, patch);
}

export async function updateHouseholdName(householdId: string, name: string): Promise<void> {
  await updateHousehold(householdId, { name });
}
