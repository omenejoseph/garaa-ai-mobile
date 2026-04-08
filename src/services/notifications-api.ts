import { api, getUserFriendlyApiMessage } from '@/src/services/api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

function extractApiErrorMessage(error: unknown): string {
  return getUserFriendlyApiMessage(error);
}

export type NotificationData = {
  title: string;
  body: string;
  resourceType: string | null;
  resourceId: string | null;
  action: string | null;
  /**
   * Some payloads use `type` + `id` for deep links instead of resourceType/resourceId
   * (e.g. type `appointment` + id, or `summary` + id).
   */
  type: string | null;
  id: string | null;
  household_id: string | null;
  householdId: string | null;
  token: string | null;
  invitation_token: string | null;
};

export type InAppNotification = {
  id: string;
  type: string;
  data: NotificationData;
  read_at: string | null;
  created_at: string;
};

export type NotificationStats = {
  total: number;
  unread: number;
  read: number;
};

type PaginationMeta = {
  current_page: number;
  per_page: number;
  total: number;
};

type ApiEnvelope<T> = { data: T };
type PaginatedEnvelope<T> = { data: T; meta: PaginationMeta };

function pickStr(obj: Record<string, unknown>, key: string): string | undefined {
  const v = obj[key];
  return typeof v === 'string' ? v : undefined;
}

/**
 * Aligns API notification.type with routing keys (snake_case).
 * Handles `appointment-reminder`, `AppointmentReminder`, etc.
 */
export function normalizeNotificationRowType(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const s = raw.trim();
  if (!s) return '';
  const pascalSplit = s
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2');
  return pascalSplit.toLowerCase().replace(/-/g, '_').replace(/_+/g, '_');
}

export function parseNotificationData(raw: unknown): NotificationData {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      title: '',
      body: '',
      resourceType: null,
      resourceId: null,
      action: null,
      type: null,
      id: null,
      household_id: null,
      householdId: null,
      token: null,
      invitation_token: null,
    };
  }
  const o = raw as Record<string, unknown>;
  // Any `route` field in the payload is intentionally not parsed — navigation uses type/id only.
  return {
    title: pickStr(o, 'title') ?? '',
    body: pickStr(o, 'body') ?? '',
    resourceType: pickStr(o, 'resourceType') ?? pickStr(o, 'resource_type') ?? null,
    resourceId:
      pickStr(o, 'resourceId') ??
      pickStr(o, 'resource_id') ??
      pickStr(o, 'appointment_id') ??
      pickStr(o, 'appointmentId') ??
      null,
    action: pickStr(o, 'action') ?? null,
    type: pickStr(o, 'type') ?? null,
    id: pickStr(o, 'id') ?? null,
    household_id: pickStr(o, 'household_id') ?? null,
    householdId: pickStr(o, 'householdId') ?? null,
    token: pickStr(o, 'token') ?? null,
    invitation_token: pickStr(o, 'invitation_token') ?? null,
  };
}

function mapNotification(row: Record<string, unknown>): InAppNotification {
  return {
    id: String(row.id ?? ''),
    type: typeof row.type === 'string' ? normalizeNotificationRowType(row.type) : '',
    data: parseNotificationData(row.data),
    read_at: pickStr(row, 'read_at') ?? null,
    created_at: pickStr(row, 'created_at') ?? '',
  };
}

export async function getNotificationStats(): Promise<NotificationStats> {
  try {
    const res = await api.get<ApiEnvelope<NotificationStats>>(`${API_PREFIX}/user/notifications/stats`);
    return res.data;
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function listNotifications(params?: {
  page?: number;
  perPage?: number;
}): Promise<{ notifications: InAppNotification[]; meta: PaginationMeta }> {
  try {
    const res = await api.get<PaginatedEnvelope<Record<string, unknown>[]>>(`${API_PREFIX}/user/notifications`, {
      query: {
        page: params?.page ?? 1,
        per_page: params?.perPage ?? 20,
      },
    });
    return {
      notifications: res.data.map((row) => mapNotification(row)),
      meta: res.meta,
    };
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function markNotificationRead(notificationId: string): Promise<InAppNotification> {
  try {
    const res = await api.patch<ApiEnvelope<Record<string, unknown>>>(
      `${API_PREFIX}/user/notifications/${notificationId}/read`
    );
    return mapNotification(res.data);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function markAllNotificationsRead(): Promise<void> {
  try {
    await api.post(`${API_PREFIX}/user/notifications/read-all`);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function deleteNotification(notificationId: string): Promise<void> {
  try {
    await api.delete(`${API_PREFIX}/user/notifications/${notificationId}`);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function deleteAllNotifications(): Promise<void> {
  try {
    await api.delete(`${API_PREFIX}/user/notifications`);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}
