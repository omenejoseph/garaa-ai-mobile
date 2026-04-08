import { api, getUserFriendlyApiMessage } from '@/src/services/api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

export type UserProfile = {
  id: string;
  name: string;
  username: string | null;
  email: string;
  phone?: string | null;
  /** ISO timestamp when verified; omitted or null when not verified. */
  email_verified_at?: string | null;
  profile_picture_url: string | null;
  /** From GET /user/profile when API returns full `User`; used for onboarding gate. */
  onboarding_step?: number;
  onboarding_completed?: boolean;
};

export type KeepInTouchWeekday =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday';

export type NotificationPreferences = {
  morning_summary_enabled: boolean;
  morning_summary_time: string;
  evening_summary_enabled: boolean;
  evening_summary_time: string;
  timezone: string;
  appointment_reminders_enabled: boolean;
  appointment_reminder_intervals: number[];
  keep_in_touch_enabled: boolean;
  keep_in_touch_day: KeepInTouchWeekday | null;
};

type ApiEnvelope<T> = { data: T };
function extractApiErrorMessage(error: unknown): string {
  return getUserFriendlyApiMessage(error);
}

export async function getAiCreditBalance(): Promise<number> {
  try {
    const res = await api.get<ApiEnvelope<{ ai_credits: number }>>(`${API_PREFIX}/user/ai-credits`);
    const credits = res.data?.ai_credits;
    if (typeof credits !== 'number' || Number.isNaN(credits)) {
      throw new Error('Could not load credit balance. Please try again.');
    }
    return Math.max(0, Math.floor(credits));
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

// Backward-compatible alias for stale bundles/imports using old casing.
export async function getAiCreditbalance(): Promise<number> {
  return getAiCreditBalance();
}

type UserProfileApi = UserProfile & {
  onboarding_step?: number;
  onboarding_completed?: boolean;
};

function mapUserProfile(row: UserProfileApi): UserProfile {
  return {
    id: row.id,
    name: row.name,
    username: row.username,
    email: row.email,
    phone: row.phone,
    email_verified_at: row.email_verified_at,
    profile_picture_url: row.profile_picture_url,
    onboarding_step: typeof row.onboarding_step === 'number' ? row.onboarding_step : undefined,
    onboarding_completed:
      typeof row.onboarding_completed === 'boolean' ? row.onboarding_completed : undefined,
  };
}

export async function getUserProfile(): Promise<UserProfile> {
  try {
    const res = await api.get<ApiEnvelope<UserProfileApi>>(`${API_PREFIX}/user/profile`);
    return mapUserProfile(res.data);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

/** PATCH /user/onboarding — returns updated user (`User` in API). */
export async function updateUserOnboarding(body: {
  onboarding_step?: number;
  onboarding_completed?: boolean;
}): Promise<UserProfile> {
  try {
    const patch: Record<string, unknown> = {};
    if (body.onboarding_step !== undefined) patch.onboarding_step = body.onboarding_step;
    if (body.onboarding_completed !== undefined) patch.onboarding_completed = body.onboarding_completed;
    const res = await api.patch<ApiEnvelope<UserProfileApi>>(`${API_PREFIX}/user/onboarding`, patch);
    return mapUserProfile(res.data);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function updateUserProfile(body: {
  name?: string;
  username?: string | null;
  profile_picture_path?: string | null;
}): Promise<UserProfile> {
  try {
    const res = await api.patch<ApiEnvelope<UserProfile>>(`${API_PREFIX}/user/profile`, body);
    return res.data;
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function getNotificationPreferences(): Promise<NotificationPreferences> {
  try {
    const res = await api.get<ApiEnvelope<Partial<NotificationPreferences>>>(
      `${API_PREFIX}/user/notification-preferences`
    );
    const d = res.data;
    return {
      morning_summary_enabled: Boolean(d.morning_summary_enabled),
      morning_summary_time: d.morning_summary_time ?? '08:00',
      evening_summary_enabled: Boolean(d.evening_summary_enabled),
      evening_summary_time: d.evening_summary_time ?? '20:00',
      timezone: d.timezone ?? 'UTC',
      appointment_reminders_enabled: d.appointment_reminders_enabled !== false,
      appointment_reminder_intervals: Array.isArray(d.appointment_reminder_intervals)
        ? d.appointment_reminder_intervals
        : [15],
      keep_in_touch_enabled: Boolean(d.keep_in_touch_enabled),
      keep_in_touch_day: d.keep_in_touch_day ?? null,
    };
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function updateNotificationPreferences(
  body: Partial<{
    morning_summary_enabled: boolean;
    morning_summary_time: string;
    evening_summary_enabled: boolean;
    evening_summary_time: string;
    timezone: string;
    appointment_reminders_enabled: boolean;
    appointment_reminder_intervals: number[];
    keep_in_touch_enabled: boolean;
    keep_in_touch_day: KeepInTouchWeekday | null;
  }>
): Promise<NotificationPreferences> {
  try {
    const res = await api.patch<ApiEnvelope<NotificationPreferences>>(
      `${API_PREFIX}/user/notification-preferences`,
      body
    );
    return res.data;
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}
