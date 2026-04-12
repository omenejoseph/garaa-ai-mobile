import { ApiError } from '@/src/services/api-errors-core';
import { api } from '@/src/services/api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

type SubscriptionPlanApi = 'weekly' | 'yearly';
type SubscriptionStatusApi = 'active' | 'expired' | 'cancelled' | 'billing_retry' | 'revoked';

type SubscriptionRowApi = {
  id: string;
  household_id: string;
  platform: 'apple' | 'google';
  plan: SubscriptionPlanApi;
  status: SubscriptionStatusApi;
  product_id: string;
  expires_at: string | null;
  renewed_at: string | null;
  created_at: string;
  updated_at: string;
};

type SubscriptionEnvelope = {
  data: SubscriptionRowApi | null;
};

type SubscriptionPlansEnvelope = {
  data: SubscriptionPlanCatalogRowApi[];
};

type SubscriptionPlanCatalogRowApi = {
  plan: SubscriptionPlanApi;
  product_id: string;
  credits: number;
  interval: 'week' | 'year';
  description: string;
};

export type SubscriptionPlanCatalogItem = {
  plan: SubscriptionPlanApi;
  productId: string;
  credits: number;
  interval: 'week' | 'year';
  description: string;
};

/** GET /subscriptions/plans — public; drives copy and product IDs from the server. */
export async function getSubscriptionPlans(): Promise<SubscriptionPlanCatalogItem[]> {
  try {
    const payload = await api.get<SubscriptionPlansEnvelope>(`${API_PREFIX}/subscriptions/plans`);
    const rows = payload.data;
    if (!Array.isArray(rows)) return [];
    return rows.map((r) => ({
      plan: r.plan,
      productId: r.product_id,
      credits: r.credits,
      interval: r.interval,
      description: r.description,
    }));
  } catch {
    return [];
  }
}

export type HouseholdSubscriptionPlan = SubscriptionPlanApi;
export type HouseholdSubscriptionStatus = SubscriptionStatusApi;

export type HouseholdSubscription = {
  id: string;
  householdId: string;
  platform: 'apple' | 'google';
  plan: HouseholdSubscriptionPlan;
  status: HouseholdSubscriptionStatus;
  productId: string;
  expiresAt: string | null;
  renewedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

const ENTITLED_SUBSCRIPTION_STATUSES = new Set<HouseholdSubscriptionStatus>(['active', 'billing_retry']);

/** True when GET /households/:id/subscription says the household should have product access (not store receipts). */
export function isHouseholdSubscriptionEntitled(sub: HouseholdSubscription | null | undefined): boolean {
  return Boolean(sub && ENTITLED_SUBSCRIPTION_STATUSES.has(sub.status));
}

function mapRow(row: SubscriptionRowApi): HouseholdSubscription {
  return {
    id: row.id,
    householdId: row.household_id,
    platform: row.platform,
    plan: row.plan,
    status: row.status,
    productId: row.product_id,
    expiresAt: row.expires_at,
    renewedAt: row.renewed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** GET /households/:id/subscription — `data` may be null when there is no row. */
export async function getHouseholdSubscription(householdId: string): Promise<HouseholdSubscription | null> {
  try {
    const payload = await api.get<SubscriptionEnvelope>(`${API_PREFIX}/households/${householdId}/subscription`);
    const row = payload.data;
    if (!row) return null;
    return mapRow(row);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

/** POST /households/:id/subscription/verify-purchase */
export async function verifyHouseholdSubscriptionPurchase(
  householdId: string,
  body: { signedTransactionInfo: string; platform: 'apple' | 'google' }
): Promise<HouseholdSubscription> {
  const payload = await api.post<SubscriptionEnvelope>(`${API_PREFIX}/households/${householdId}/subscription/verify-purchase`, {
    signed_transaction_info: body.signedTransactionInfo,
    platform: body.platform,
  });
  const row = payload.data;
  if (!row) {
    throw new Error('Subscription verify succeeded but no data was returned.');
  }
  return mapRow(row);
}
