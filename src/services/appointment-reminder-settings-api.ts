import { api } from '@/src/services/api';
import type { RecurrenceScope } from '@/src/utils/recurrence';

/** Same values as recurring task/appointment scope: fan-out for series reminder changes. */
export type AppointmentReminderSettingsScope = RecurrenceScope;

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

type AppointmentReminderSettingsApiRow = {
  id: string | null;
  appointment_id: string;
  user_id: string;
  reminder_intervals: number[];
  is_custom: boolean;
  created_at: string | null;
  updated_at: string | null;
};

type AppointmentReminderSettingsResponse = {
  data: AppointmentReminderSettingsApiRow;
};

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

export type AppointmentReminderSettings = {
  id: string | null;
  appointmentId: string;
  userId: string;
  reminderIntervals: number[];
  isCustom: boolean;
  createdAt: string | null;
  updatedAt: string | null;
};

function mapRow(row: AppointmentReminderSettingsApiRow): AppointmentReminderSettings {
  return {
    id: row.id,
    appointmentId: row.appointment_id,
    userId: row.user_id,
    reminderIntervals: Array.isArray(row.reminder_intervals) ? row.reminder_intervals : [],
    isCustom: Boolean(row.is_custom),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function getAppointmentReminderSettings(
  appointmentId: string,
  opts?: { householdId?: string | null }
): Promise<AppointmentReminderSettings> {
  const headers =
    opts?.householdId && opts.householdId.trim() ? { 'X-Household-Id': opts.householdId.trim() } : undefined;
  const payload = await api.get<AppointmentReminderSettingsResponse>(
    `${API_PREFIX}/appointments/${appointmentId}/reminder-settings`,
    { headers }
  );
  return mapRow(payload.data);
}

export async function updateAppointmentReminderSettings(
  appointmentId: string,
  input: { reminderIntervals: number[]; scope?: AppointmentReminderSettingsScope },
  opts?: { householdId?: string | null }
): Promise<AppointmentReminderSettings> {
  const headers =
    opts?.householdId && opts.householdId.trim() ? { 'X-Household-Id': opts.householdId.trim() } : undefined;
  const body: { reminder_intervals: number[]; scope?: AppointmentReminderSettingsScope } = {
    reminder_intervals: input.reminderIntervals,
  };
  if (input.scope != null && input.scope !== 'this') body.scope = input.scope;
  const payload = await api.put<AppointmentReminderSettingsResponse>(
    `${API_PREFIX}/appointments/${appointmentId}/reminder-settings`,
    body,
    { headers }
  );
  return mapRow(payload.data);
}

export async function resetAppointmentReminderSettings(
  appointmentId: string,
  opts?: { householdId?: string | null; scope?: AppointmentReminderSettingsScope }
): Promise<void> {
  const headers =
    opts?.householdId && opts.householdId.trim() ? { 'X-Household-Id': opts.householdId.trim() } : undefined;
  const query =
    opts?.scope != null && opts.scope !== 'this' ? { scope: opts.scope } : undefined;
  await api.delete<void>(`${API_PREFIX}/appointments/${appointmentId}/reminder-settings`, { headers, query });
}
