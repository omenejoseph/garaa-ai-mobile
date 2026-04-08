import { api } from '@/src/services/api';
import { type ShoppingItem, mapRow, type ShoppingItemApiRow } from '@/src/services/shopping-items-api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

export async function listMealShoppingItems(mealId: string): Promise<ShoppingItem[]> {
  const payload = await api.get<{ data: ShoppingItemApiRow[] }>(`${API_PREFIX}/meals/${mealId}/shopping-items`);
  return (payload.data ?? []).map((row) => mapRow(row));
}

export async function attachShoppingItemsToMeal(mealId: string, shoppingItemIds: string[]): Promise<number> {
  const payload = await api.post<{ data: { attached: number } }>(
    `${API_PREFIX}/meals/${mealId}/shopping-items/attach`,
    { shopping_item_ids: shoppingItemIds }
  );
  return payload.data?.attached ?? 0;
}

export async function detachShoppingItemsFromMeal(mealId: string, shoppingItemIds: string[]): Promise<number> {
  const payload = await api.post<{ data: { detached: number } }>(
    `${API_PREFIX}/meals/${mealId}/shopping-items/detach`,
    { shopping_item_ids: shoppingItemIds }
  );
  return payload.data?.detached ?? 0;
}
