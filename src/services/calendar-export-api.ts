import { api } from '@/src/services/api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

/** Raw ICS text for a single appointment. Uses global auth + X-Household-Id unless overridden. */
export async function downloadAppointmentIcs(
  appointmentId: string,
  opts?: { householdId?: string | null }
): Promise<string> {
  const headers: Record<string, string> = {
    Accept: 'text/calendar,*/*;q=0.9',
    ...(opts?.householdId?.trim() ? { 'X-Household-Id': opts.householdId.trim() } : {}),
  };
  return api.get<string>(`${API_PREFIX}/appointments/${appointmentId}/ics`, { headers });
}

export async function getCalendarFeedUrl(opts?: { householdId?: string | null }): Promise<string> {
  const headers: Record<string, string> = opts?.householdId?.trim()
    ? { 'X-Household-Id': opts.householdId.trim() }
    : {};
  const res = await api.get<{ data: { feed_url: string } }>(`${API_PREFIX}/user/calendar-feed-url`, { headers });
  return res.data.feed_url;
}

export async function regenerateCalendarFeedToken(): Promise<string> {
  const res = await api.post<{ data: { calendar_feed_token: string } }>(
    `${API_PREFIX}/user/calendar-feed-token/regenerate`,
    undefined
  );
  return res.data.calendar_feed_token;
}
