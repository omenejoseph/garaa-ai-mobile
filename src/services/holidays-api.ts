import { api } from '@/src/services/api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

export type AvailableHolidayCountry = {
  code: string;
  name: string;
  selected: boolean;
};

export type SelectedHolidayCountry = {
  countryCode: string;
  countryName: string;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
};

type AvailableHolidayCountryApi = {
  code: string;
  name: string;
  selected: boolean;
};

type SelectedHolidayCountryApi = {
  country_code: string;
  country_name: string;
  last_synced_at?: string | null;
  last_sync_error?: string | null;
};

function mapAvailable(row: AvailableHolidayCountryApi): AvailableHolidayCountry {
  return {
    code: row.code,
    name: row.name,
    selected: row.selected,
  };
}

function mapSelected(row: SelectedHolidayCountryApi): SelectedHolidayCountry {
  return {
    countryCode: row.country_code,
    countryName: row.country_name,
    lastSyncedAt: row.last_synced_at ?? null,
    lastSyncError: row.last_sync_error ?? null,
  };
}

export async function listAvailableHolidayCountries(
  opts?: { householdId?: string | null }
): Promise<AvailableHolidayCountry[]> {
  const headers: Record<string, string> = opts?.householdId?.trim()
    ? { 'X-Household-Id': opts.householdId.trim() }
    : {};
  const res = await api.get<{ data: AvailableHolidayCountryApi[] }>(`${API_PREFIX}/holidays/countries`, { headers });
  return (res.data ?? []).map(mapAvailable);
}

export async function listSelectedHolidayCountries(
  opts?: { householdId?: string | null }
): Promise<SelectedHolidayCountry[]> {
  const headers: Record<string, string> = opts?.householdId?.trim()
    ? { 'X-Household-Id': opts.householdId.trim() }
    : {};
  const res = await api.get<{ data: SelectedHolidayCountryApi[] }>(`${API_PREFIX}/holidays/selected`, { headers });
  return (res.data ?? []).map(mapSelected);
}

export async function updateSelectedHolidayCountries(
  countryCodes: string[],
  opts?: { householdId?: string | null }
): Promise<string | undefined> {
  const headers: Record<string, string> = opts?.householdId?.trim()
    ? { 'X-Household-Id': opts.householdId.trim() }
    : {};
  const res = await api.put<{ data?: { message?: string } }>(
    `${API_PREFIX}/holidays/selected`,
    { country_codes: countryCodes },
    { headers }
  );
  return res.data?.message;
}
