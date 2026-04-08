import { api } from '@/src/services/api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

export type ShopRecord = {
  id: string;
  householdId: string;
  name: string;
  address?: string | null;
  notes?: string | null;
};

type ShopApiRow = {
  id: string;
  household_id: string;
  name: string;
  address?: string | null;
  notes?: string | null;
};

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

function mapShop(row: ShopApiRow): ShopRecord {
  return {
    id: row.id,
    householdId: row.household_id,
    name: row.name,
    address: row.address ?? null,
    notes: row.notes ?? null,
  };
}

export async function listShops(query?: string): Promise<ShopRecord[]> {
  const payload = await api.get<{ data: ShopApiRow[] }>(`${API_PREFIX}/shops`, {
    query: query?.trim() ? { q: query.trim() } : {},
  });
  return (payload.data ?? []).map(mapShop);
}

export async function createShop(input: {
  name: string;
  address?: string | null;
  notes?: string | null;
}): Promise<ShopRecord> {
  const name = input.name.trim();
  const address = input.address?.trim() ? input.address.trim() : null;
  const notes = input.notes?.trim() ? input.notes.trim() : null;
  const payload = await api.post<{ data: ShopApiRow }>(`${API_PREFIX}/shops`, {
    name,
    address,
    notes,
  });
  return mapShop(payload.data);
}

export async function deleteShop(shopId: string): Promise<void> {
  await api.delete(`${API_PREFIX}/shops/${shopId}`);
}
