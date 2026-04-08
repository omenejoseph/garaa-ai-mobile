import { api } from '@/src/services/api';
import {
  mapAppointmentFromApiRow,
  type AppointmentApiRow,
  type AppointmentRecord,
} from '@/src/services/appointments-api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

function hhHeaders(householdId?: string | null): { headers?: Record<string, string> } {
  return householdId?.trim() ? { headers: { 'X-Household-Id': householdId.trim() } } : {};
}

async function parseAppointmentResponse(payload: unknown): Promise<AppointmentRecord> {
  const row = (payload as { data?: AppointmentApiRow })?.data;
  if (!row) throw new Error('Invalid appointment response.');
  return mapAppointmentFromApiRow(row);
}

export async function attachContactsToAppointment(
  appointmentId: string,
  contactIds: string[],
  opts?: { householdId?: string | null }
): Promise<AppointmentRecord> {
  const payload = await api.post<{ data: AppointmentApiRow }>(
    `${API_PREFIX}/appointments/${appointmentId}/contacts/attach`,
    { contact_ids: contactIds },
    hhHeaders(opts?.householdId)
  );
  return parseAppointmentResponse(payload);
}

export async function detachContactsFromAppointment(
  appointmentId: string,
  contactIds: string[],
  opts?: { householdId?: string | null }
): Promise<AppointmentRecord> {
  const payload = await api.post<{ data: AppointmentApiRow }>(
    `${API_PREFIX}/appointments/${appointmentId}/contacts/detach`,
    { contact_ids: contactIds },
    hhHeaders(opts?.householdId)
  );
  return parseAppointmentResponse(payload);
}

export async function markAppointmentContactReached(
  appointmentId: string,
  contactId: string,
  opts?: { householdId?: string | null }
): Promise<AppointmentRecord> {
  const payload = await api.post<{ data: AppointmentApiRow }>(
    `${API_PREFIX}/appointments/${appointmentId}/contacts/${contactId}/reached`,
    {},
    hhHeaders(opts?.householdId)
  );
  return parseAppointmentResponse(payload);
}

export async function unmarkAppointmentContactReached(
  appointmentId: string,
  contactId: string,
  opts?: { householdId?: string | null }
): Promise<AppointmentRecord> {
  const payload = await api.delete<{ data: AppointmentApiRow }>(
    `${API_PREFIX}/appointments/${appointmentId}/contacts/${contactId}/reached`,
    hhHeaders(opts?.householdId)
  );
  return parseAppointmentResponse(payload);
}
