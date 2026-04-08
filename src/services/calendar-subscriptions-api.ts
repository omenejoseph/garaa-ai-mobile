import { api } from '@/src/services/api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

export type CalendarSubscriptionRecord = {
  id: string;
  householdId: string;
  userId: string;
  name: string;
  feedUrl: string;
  color: string | null;
  isActive: boolean;
  isHoliday: boolean;
  countryCode: string | null;
  syncIntervalMinutes: number;
  lastSyncedAt: string | null;
  lastSuccessfulSyncAt: string | null;
  lastSyncError: string | null;
  eventCount: number;
  createdAt: string;
  updatedAt: string;
};

type CalendarSubscriptionApi = {
  id: string;
  household_id: string;
  user_id: string;
  name: string;
  feed_url: string;
  color?: string | null;
  is_active: boolean;
  is_holiday: boolean;
  country_code?: string | null;
  sync_interval_minutes: number;
  last_synced_at?: string | null;
  last_successful_sync_at?: string | null;
  last_sync_error?: string | null;
  event_count: number;
  created_at: string;
  updated_at: string;
};

function mapSubscription(row: CalendarSubscriptionApi): CalendarSubscriptionRecord {
  return {
    id: row.id,
    householdId: row.household_id,
    userId: row.user_id,
    name: row.name,
    feedUrl: row.feed_url,
    color: row.color ?? null,
    isActive: row.is_active,
    isHoliday: row.is_holiday,
    countryCode: row.country_code ?? null,
    syncIntervalMinutes: row.sync_interval_minutes,
    lastSyncedAt: row.last_synced_at ?? null,
    lastSuccessfulSyncAt: row.last_successful_sync_at ?? null,
    lastSyncError: row.last_sync_error ?? null,
    eventCount: row.event_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listCalendarSubscriptions(): Promise<CalendarSubscriptionRecord[]> {
  const res = await api.get<{ data: CalendarSubscriptionApi[] }>(`${API_PREFIX}/calendar-subscriptions`);
  return (res.data ?? []).map(mapSubscription);
}

export type CreateCalendarSubscriptionInput = {
  name: string;
  feedUrl: string;
  color?: string | null;
  syncIntervalMinutes?: number;
};

export async function createCalendarSubscription(
  input: CreateCalendarSubscriptionInput
): Promise<CalendarSubscriptionRecord> {
  const body: Record<string, unknown> = {
    name: input.name,
    feed_url: input.feedUrl,
  };
  if (input.color !== undefined) body.color = input.color;
  if (input.syncIntervalMinutes != null) body.sync_interval_minutes = input.syncIntervalMinutes;

  const res = await api.post<{ data: CalendarSubscriptionApi }>(`${API_PREFIX}/calendar-subscriptions`, body);
  return mapSubscription(res.data);
}

export async function getCalendarSubscription(subscriptionId: string): Promise<CalendarSubscriptionRecord> {
  const res = await api.get<{ data: CalendarSubscriptionApi }>(
    `${API_PREFIX}/calendar-subscriptions/${subscriptionId}`
  );
  return mapSubscription(res.data);
}

export type UpdateCalendarSubscriptionInput = {
  name?: string;
  feedUrl?: string;
  color?: string | null;
  syncIntervalMinutes?: number;
  isActive?: boolean;
};

export async function updateCalendarSubscription(
  subscriptionId: string,
  input: UpdateCalendarSubscriptionInput
): Promise<CalendarSubscriptionRecord> {
  const body: Record<string, unknown> = {};
  if (input.name !== undefined) body.name = input.name;
  if (input.feedUrl !== undefined) body.feed_url = input.feedUrl;
  if (input.color !== undefined) body.color = input.color;
  if (input.syncIntervalMinutes !== undefined) body.sync_interval_minutes = input.syncIntervalMinutes;
  if (input.isActive !== undefined) body.is_active = input.isActive;

  const res = await api.patch<{ data: CalendarSubscriptionApi }>(
    `${API_PREFIX}/calendar-subscriptions/${subscriptionId}`,
    body
  );
  return mapSubscription(res.data);
}

export async function deleteCalendarSubscription(
  subscriptionId: string,
  opts?: { keepAppointments?: boolean }
): Promise<void> {
  await api.delete<void>(`${API_PREFIX}/calendar-subscriptions/${subscriptionId}`, {
    query: opts?.keepAppointments ? { keep_appointments: 1 } : undefined,
  });
}

export async function syncCalendarSubscription(subscriptionId: string): Promise<string | undefined> {
  const res = await api.post<{ data?: { message?: string } }>(
    `${API_PREFIX}/calendar-subscriptions/${subscriptionId}/sync`,
    undefined
  );
  return res.data?.message;
}
