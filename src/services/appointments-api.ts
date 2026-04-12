import { api } from '@/src/services/api';
import type { RecurrenceScope } from '@/src/utils/recurrence';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

type AppointmentUserApi = {
  id: string;
  name: string;
  email: string;
};

type AppointmentContactApiRow = {
  id: string;
  household_id?: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
  keep_in_touch_frequency_days?: number | null;
  last_contacted_at?: string | null;
  contacted_at?: string | null;
  pivot_notes?: string | null;
  created_at?: string;
  updated_at?: string;
};

/** Raw appointment JSON from list/detail/cross-household endpoints. */
export type AppointmentApiRow = {
  id: string;
  type?: 'general' | 'keep_in_touch' | 'holiday';
  title: string;
  location?: string | null;
  notes?: string | null;
  starts_at: string;
  ends_at?: string | null;
  shared_with_household?: boolean;
  shared_with_all_connections?: boolean;
  shared_connection_ids?: string[];
  created_by_user_id?: string | null;
  assigned_to_membership_id?: string | null;
  is_recurring?: boolean;
  recurrence_days?: number | null;
  series_id?: string | null;
  user?: AppointmentUserApi | null;
  contacts?: AppointmentContactApiRow[];
  created_at: string;
  updated_at: string;
  household_id?: string;
  household_name?: string;
  is_from_connection?: boolean;
  is_external?: boolean;
  calendar_subscription_id?: string | null;
  /** `scheduled` (default) or `cancelled` */
  status?: string | null;
};

type AppointmentCollectionResponse = {
  data: AppointmentApiRow[];
};

type AppointmentResponse = {
  data: AppointmentApiRow;
};

export type AppointmentOwner = {
  id: string;
  name: string;
  email: string;
};

export type AppointmentContactRecord = {
  id: string;
  householdId: string | null;
  name: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
  keepInTouchFrequencyDays: number | null;
  lastContactedAt: string | null;
  contactedAt: string | null;
  pivotNotes: string | null;
};

export type AppointmentStatus = 'scheduled' | 'cancelled';

export type AppointmentRecord = {
  id: string;
  type: 'general' | 'keep_in_touch' | 'holiday';
  status: AppointmentStatus;
  title: string;
  location?: string | null;
  notes?: string | null;
  startsAt: string;
  endsAt?: string | null;
  sharedWithHousehold: boolean;
  sharedWithAllConnections: boolean;
  sharedConnectionIds: string[];
  owner: AppointmentOwner | null;
  assignedToMembershipId?: string | null;
  isRecurring: boolean;
  recurrenceDays?: number | null;
  seriesId?: string | null;
  /** Present for GET /user/appointments rows */
  sourceHouseholdId?: string | null;
  sourceHouseholdName?: string | null;
  isFromConnection?: boolean;
  contacts?: AppointmentContactRecord[];
  /** Imported from an ICS / calendar subscription; start/end updates are ignored by API. */
  isExternal?: boolean;
  calendarSubscriptionId?: string | null;
};

type ListAppointmentsFilters = {
  /** ISO 8601 — appointments starting on or after this instant */
  from?: string;
  /** ISO 8601 — appointments starting on or before this instant */
  to?: string;
  page?: number;
  perPage?: number;
};

export type CreateAppointmentInput = {
  title: string;
  startsAt: string;
  endsAt?: string;
  location?: string;
  notes?: string;
  type?: 'general' | 'keep_in_touch';
  contactIds?: string[];
  /** When true, the appointment is visible to the whole household. */
  sharedWithHousehold?: boolean;
  /** Share with all connected households (current and future). */
  sharedWithAllConnections?: boolean;
  /** Share only with these connection UUIDs. */
  sharedWithConnectionIds?: string[];
  /** When supported by API, assigns the appointment to a household membership. */
  assignedToMembershipId?: string;
  /** Days between occurrences (1–365). Omit for a one-off appointment. */
  recurrenceDays?: number | null;
  /**
   * Optional reminder lead times in minutes before start (max 10, 5–40320 each).
   * Omit to use the user's global defaults at creation.
   */
  reminderIntervals?: number[];
};

export type UpdateAppointmentInput = {
  title?: string;
  startsAt?: string;
  endsAt?: string | null;
  location?: string | null;
  notes?: string | null;
  sharedWithHousehold?: boolean;
  sharedWithAllConnections?: boolean;
  sharedWithConnectionIds?: string[];
  assignedToMembershipId?: string | null;
  contactIds?: string[];
  /** For recurring appointments: which occurrences receive the update. */
  scope?: RecurrenceScope;
};

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

function mapOwner(user?: AppointmentUserApi | null): AppointmentOwner | null {
  if (!user?.id) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
  };
}

function mapAppointmentContact(row: AppointmentContactApiRow): AppointmentContactRecord {
  return {
    id: row.id,
    householdId: row.household_id ?? null,
    name: row.name,
    phone: row.phone ?? null,
    email: row.email ?? null,
    notes: row.notes ?? null,
    keepInTouchFrequencyDays: row.keep_in_touch_frequency_days ?? null,
    lastContactedAt: row.last_contacted_at ?? null,
    contactedAt: row.contacted_at ?? null,
    pivotNotes: row.pivot_notes ?? null,
  };
}

export function mapAppointmentFromApiRow(appointment: AppointmentApiRow): AppointmentRecord {
  const sharedIds = Array.isArray(appointment.shared_connection_ids)
    ? appointment.shared_connection_ids.filter((x): x is string => typeof x === 'string')
    : [];
  const apptType: AppointmentRecord['type'] =
    appointment.type === 'keep_in_touch'
      ? 'keep_in_touch'
      : appointment.type === 'holiday'
        ? 'holiday'
        : 'general';
  const st = appointment.status?.toLowerCase();
  const status: AppointmentStatus = st === 'cancelled' ? 'cancelled' : 'scheduled';
  const row: AppointmentRecord = {
    id: appointment.id,
    type: apptType,
    status,
    title: appointment.title,
    location: appointment.location ?? null,
    notes: appointment.notes ?? null,
    startsAt: appointment.starts_at,
    endsAt: appointment.ends_at ?? null,
    sharedWithHousehold: Boolean(appointment.shared_with_household ?? false),
    sharedWithAllConnections: Boolean(appointment.shared_with_all_connections ?? false),
    sharedConnectionIds: sharedIds,
    owner: mapOwner(appointment.user ?? null),
    assignedToMembershipId: appointment.assigned_to_membership_id ?? null,
    isRecurring: Boolean(appointment.is_recurring),
    recurrenceDays: appointment.recurrence_days ?? null,
    seriesId: appointment.series_id ?? null,
    isFromConnection: Boolean(appointment.is_from_connection),
    isExternal: Boolean(appointment.is_external),
    calendarSubscriptionId: appointment.calendar_subscription_id ?? null,
  };
  if (Array.isArray(appointment.contacts) && appointment.contacts.length > 0) {
    row.contacts = appointment.contacts.map(mapAppointmentContact);
  }
  if (appointment.household_id) {
    row.sourceHouseholdId = appointment.household_id;
    row.sourceHouseholdName = appointment.household_name ?? null;
  }
  return row;
}

export async function getAppointment(
  appointmentId: string,
  opts?: { householdId?: string | null }
): Promise<AppointmentRecord> {
  const headers =
    opts?.householdId && opts.householdId.trim() ? { 'X-Household-Id': opts.householdId.trim() } : undefined;
  const payload = await api.get<AppointmentResponse>(`${API_PREFIX}/appointments/${appointmentId}`, { headers });
  return mapAppointmentFromApiRow(payload.data);
}

export async function listAppointments(filters?: ListAppointmentsFilters): Promise<AppointmentRecord[]> {
  const payload = await api.get<AppointmentCollectionResponse>(`${API_PREFIX}/appointments`, {
    query: {
      from: filters?.from,
      to: filters?.to,
      page: filters?.page,
      per_page: filters?.perPage ?? 100,
    },
  });

  return (payload.data ?? []).map(mapAppointmentFromApiRow);
}

export async function createAppointment(input: CreateAppointmentInput): Promise<AppointmentRecord> {
  const body: Record<string, unknown> = {
    title: input.title,
    type: input.type ?? 'general',
    location: input.location,
    notes: input.notes,
    starts_at: input.startsAt,
    ends_at: input.endsAt,
    shared_with_household: input.sharedWithHousehold ?? false,
    shared_with_all_connections: input.sharedWithAllConnections ?? false,
    ...(input.assignedToMembershipId
      ? { assigned_to_membership_id: input.assignedToMembershipId }
      : {}),
    ...(input.recurrenceDays != null ? { recurrence_days: input.recurrenceDays } : {}),
  };
  if (input.contactIds && input.contactIds.length > 0) {
    body.contact_ids = input.contactIds;
  }
  if (input.sharedWithConnectionIds && input.sharedWithConnectionIds.length > 0) {
    body.shared_with_connection_ids = input.sharedWithConnectionIds;
  }
  if (input.reminderIntervals !== undefined) {
    body.reminder_intervals = input.reminderIntervals;
  }

  const payload = await api.post<AppointmentResponse>(`${API_PREFIX}/appointments`, body);
  return mapAppointmentFromApiRow(payload.data);
}

export async function updateAppointment(
  appointmentId: string,
  input: UpdateAppointmentInput
): Promise<AppointmentRecord> {
  const body: Record<string, unknown> = {};
  if (input.title !== undefined) body.title = input.title;
  if (input.location !== undefined) body.location = input.location;
  if (input.notes !== undefined) body.notes = input.notes;
  if (input.startsAt !== undefined) body.starts_at = input.startsAt;
  if (input.endsAt !== undefined) body.ends_at = input.endsAt;
  if (input.sharedWithHousehold !== undefined) body.shared_with_household = input.sharedWithHousehold;
  if (input.sharedWithAllConnections !== undefined) {
    body.shared_with_all_connections = input.sharedWithAllConnections;
  }
  if (input.sharedWithConnectionIds !== undefined) {
    body.shared_with_connection_ids = input.sharedWithConnectionIds;
  }
  if (input.assignedToMembershipId !== undefined) {
    body.assigned_to_membership_id = input.assignedToMembershipId;
  }
  if (input.scope !== undefined) body.scope = input.scope;
  if (input.contactIds !== undefined) body.contact_ids = input.contactIds;

  const payload = await api.put<AppointmentResponse>(`${API_PREFIX}/appointments/${appointmentId}`, body);
  return mapAppointmentFromApiRow(payload.data);
}

export async function deleteAppointment(
  appointmentId: string,
  scope?: RecurrenceScope,
  opts?: { householdId?: string | null }
): Promise<void> {
  const headers =
    opts?.householdId && opts.householdId.trim() ? { 'X-Household-Id': opts.householdId.trim() } : undefined;
  await api.delete<void>(`${API_PREFIX}/appointments/${appointmentId}`, {
    query: scope ? { scope } : undefined,
    headers,
  });
}

/** Soft-cancel: appointment stays visible with `status: cancelled`. Use DELETE to remove permanently. */
export async function cancelAppointment(
  appointmentId: string,
  scope?: RecurrenceScope,
  opts?: { householdId?: string | null }
): Promise<AppointmentRecord> {
  const headers =
    opts?.householdId && opts.householdId.trim() ? { 'X-Household-Id': opts.householdId.trim() } : undefined;
  const payload = await api.post<AppointmentResponse>(
    `${API_PREFIX}/appointments/${appointmentId}/cancel`,
    {},
    {
      query: scope ? { scope } : undefined,
      headers,
    }
  );
  return mapAppointmentFromApiRow(payload.data);
}
