import { api } from '@/src/services/api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

export type ShoppingItemStatus = 'pending' | 'bought' | 'unavailable';

export type ShoppingItemCategory =
  | 'grocery'
  | 'bathroom_essential'
  | 'household_item'
  | 'wish_list'
  | 'other';

type PaginationMeta = {
  current_page: number;
  per_page: number;
  total: number;
};

export type ShoppingItemApiRow = {
  id: string;
  household_id: string;
  name: string;
  quantity?: string | null;
  status: ShoppingItemStatus;
  category: ShoppingItemCategory;
  shop_id?: string | null;
  meal_plan_id?: string | null;
  meal_id?: string | null;
  created_at: string;
  updated_at: string;
};

type ShoppingItemCollectionResponse = {
  data: ShoppingItemApiRow[];
  meta: PaginationMeta;
};

type ShoppingItemResponse = {
  data: ShoppingItemApiRow;
};

export type ShoppingItem = {
  id: string;
  name: string;
  quantity?: string | null;
  status: ShoppingItemStatus;
  category: ShoppingItemCategory;
  shopId?: string | null;
  mealPlanId?: string | null;
  mealId?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

type ListShoppingItemsFilters = {
  status?: ShoppingItemStatus;
  category?: ShoppingItemCategory;
  shopId?: string;
  page?: number;
  perPage?: number;
};

type CreateShoppingItemInput = {
  name: string;
  quantity?: string;
  category?: ShoppingItemCategory;
  shopId?: string;
};

export type UpdateShoppingItemInput = {
  status?: ShoppingItemStatus;
  category?: ShoppingItemCategory;
  shopId?: string | null;
};

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

export function mapRow(row: ShoppingItemApiRow): ShoppingItem {
  return {
    id: row.id,
    name: row.name,
    quantity: row.quantity ?? null,
    status: row.status,
    category: row.category,
    shopId: row.shop_id ?? null,
    mealPlanId: row.meal_plan_id ?? null,
    mealId: row.meal_id ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

export async function getShoppingItem(shoppingItemId: string): Promise<ShoppingItem> {
  const payload = await api.get<ShoppingItemResponse>(`${API_PREFIX}/shopping-items/${shoppingItemId}`);
  return mapRow(payload.data);
}

export async function listShoppingItems(filters?: ListShoppingItemsFilters): Promise<ShoppingItem[]> {
  const payload = await api.get<ShoppingItemCollectionResponse>(`${API_PREFIX}/shopping-items`, {
    query: {
      status: filters?.status,
      category: filters?.category,
      shop_id: filters?.shopId,
      page: filters?.page,
      per_page: filters?.perPage ?? 100,
    },
  });

  return (payload.data ?? []).map(mapRow);
}

export async function createShoppingItem(input: CreateShoppingItemInput): Promise<ShoppingItem> {
  const payload = await api.post<ShoppingItemResponse>(`${API_PREFIX}/shopping-items`, {
    name: input.name,
    quantity: input.quantity,
    category: input.category,
    shop_id: input.shopId,
  });

  return mapRow(payload.data);
}

export async function updateShoppingItem(
  shoppingItemId: string,
  input: UpdateShoppingItemInput
): Promise<ShoppingItem> {
  const body: Record<string, unknown> = {};
  if (input.status !== undefined) body.status = input.status;
  if (input.category !== undefined) body.category = input.category;
  if (input.shopId !== undefined) body.shop_id = input.shopId;

  const payload = await api.put<ShoppingItemResponse>(`${API_PREFIX}/shopping-items/${shoppingItemId}`, body);
  return mapRow(payload.data);
}

export async function deleteShoppingItem(shoppingItemId: string): Promise<void> {
  await api.delete(`${API_PREFIX}/shopping-items/${shoppingItemId}`);
}
