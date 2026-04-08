import { api } from '@/src/services/api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

function hh(householdId?: string | null): { headers?: Record<string, string> } {
  return householdId?.trim() ? { headers: { 'X-Household-Id': householdId.trim() } } : {};
}

type PaginationMeta = {
  current_page: number;
  per_page: number;
  total: number;
};

type ContactApiRow = {
  id: string;
  household_id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
  keep_in_touch_frequency_days?: number | null;
  last_contacted_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type ContactRecord = {
  id: string;
  householdId: string;
  name: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
  keepInTouchFrequencyDays: number | null;
  lastContactedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

function mapContact(row: ContactApiRow): ContactRecord {
  return {
    id: row.id,
    householdId: row.household_id,
    name: row.name,
    phone: row.phone ?? null,
    email: row.email ?? null,
    notes: row.notes ?? null,
    keepInTouchFrequencyDays: row.keep_in_touch_frequency_days ?? null,
    lastContactedAt: row.last_contacted_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export type CreateContactInput = {
  name: string;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
  keepInTouchFrequencyDays?: number | null;
};

export type UpdateContactInput = {
  name?: string;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
  keepInTouchFrequencyDays?: number | null;
};

export async function listContacts(params?: {
  search?: string;
  keepInTouchOnly?: boolean;
  page?: number;
  perPage?: number;
  householdId?: string | null;
}): Promise<{ contacts: ContactRecord[]; meta: PaginationMeta }> {
  const payload = await api.get<{ data: ContactApiRow[]; meta: PaginationMeta }>(`${API_PREFIX}/contacts`, {
    query: {
      search: params?.search?.trim() || undefined,
      keep_in_touch_only: params?.keepInTouchOnly === true ? true : undefined,
      page: params?.page ?? 1,
      per_page: params?.perPage ?? 100,
    },
    ...hh(params?.householdId),
  });
  return {
    contacts: (payload.data ?? []).map(mapContact),
    meta: payload.meta,
  };
}

export async function getContact(
  contactId: string,
  opts?: { householdId?: string | null }
): Promise<ContactRecord> {
  const payload = await api.get<{ data: ContactApiRow }>(
    `${API_PREFIX}/contacts/${contactId}`,
    hh(opts?.householdId)
  );
  return mapContact(payload.data);
}

export async function createContact(
  input: CreateContactInput,
  opts?: { householdId?: string | null }
): Promise<ContactRecord> {
  const payload = await api.post<{ data: ContactApiRow }>(
    `${API_PREFIX}/contacts`,
    {
      name: input.name.trim(),
      phone: input.phone?.trim() ? input.phone.trim() : null,
      email: input.email?.trim() ? input.email.trim() : null,
      notes: input.notes?.trim() ? input.notes.trim() : null,
      keep_in_touch_frequency_days: input.keepInTouchFrequencyDays ?? null,
    },
    hh(opts?.householdId)
  );
  return mapContact(payload.data);
}

export async function updateContact(
  contactId: string,
  input: UpdateContactInput,
  opts?: { householdId?: string | null }
): Promise<ContactRecord> {
  const body: Record<string, unknown> = {};
  if (input.name !== undefined) body.name = input.name.trim();
  if (input.phone !== undefined) body.phone = input.phone?.trim() ? input.phone.trim() : null;
  if (input.email !== undefined) body.email = input.email?.trim() ? input.email.trim() : null;
  if (input.notes !== undefined) body.notes = input.notes?.trim() ? input.notes.trim() : null;
  if (input.keepInTouchFrequencyDays !== undefined) {
    body.keep_in_touch_frequency_days = input.keepInTouchFrequencyDays;
  }
  const payload = await api.put<{ data: ContactApiRow }>(
    `${API_PREFIX}/contacts/${contactId}`,
    body,
    hh(opts?.householdId)
  );
  return mapContact(payload.data);
}

export async function deleteContact(contactId: string, opts?: { householdId?: string | null }): Promise<void> {
  await api.delete(`${API_PREFIX}/contacts/${contactId}`, hh(opts?.householdId));
}
