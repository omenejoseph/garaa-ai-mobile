import { api, getUserFriendlyApiMessage } from '@/src/services/api';
import { mapAppointmentFromApiRow, type AppointmentApiRow, type AppointmentRecord } from '@/src/services/appointments-api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

function extractApiErrorMessage(error: unknown): string {
  return getUserFriendlyApiMessage(error);
}

type PaginationMeta = {
  current_page: number;
  per_page: number;
  total: number;
};

type EmbeddedHouseholdApi = {
  id: string;
  name: string;
  username?: string | null;
};

type LinkupProposedDateApi = {
  id: string;
  proposed_date: string;
  proposed_start_time?: string | null;
  proposed_end_time?: string | null;
  selected_by_recipient: boolean;
  confirmed: boolean;
  created_at: string;
  updated_at: string;
};

type LinkupApi = {
  id: string;
  title: string;
  notes?: string | null;
  status: string;
  creator_household: EmbeddedHouseholdApi;
  recipient_household: EmbeddedHouseholdApi;
  household_connection_id: string;
  proposed_dates: LinkupProposedDateApi[];
  confirmed_date?: LinkupProposedDateApi | null;
  appointment?: AppointmentApiRow | null;
  created_by?: { id: string; name: string; email: string; username?: string | null; profile_picture_url?: string | null } | null;
  confirmed_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type LinkupStatus = 'proposed' | 'date_selected' | 'confirmed' | 'cancelled';

export type LinkupProposedDateRecord = {
  id: string;
  proposedDate: string;
  proposedStartTime: string | null;
  proposedEndTime: string | null;
  selectedByRecipient: boolean;
  confirmed: boolean;
  createdAt: string;
  updatedAt: string;
};

export type LinkupRecord = {
  id: string;
  title: string;
  notes: string | null;
  status: LinkupStatus;
  creatorHousehold: { id: string; name: string; username: string | null };
  recipientHousehold: { id: string; name: string; username: string | null };
  householdConnectionId: string;
  proposedDates: LinkupProposedDateRecord[];
  confirmedDate: LinkupProposedDateRecord | null;
  appointment: AppointmentRecord | null;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
};

function mapProposedDate(row: LinkupProposedDateApi): LinkupProposedDateRecord {
  return {
    id: row.id,
    proposedDate: row.proposed_date.slice(0, 10),
    proposedStartTime: row.proposed_start_time ?? null,
    proposedEndTime: row.proposed_end_time ?? null,
    selectedByRecipient: Boolean(row.selected_by_recipient),
    confirmed: Boolean(row.confirmed),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapLinkup(row: LinkupApi): LinkupRecord {
  const st = row.status;
  const status: LinkupStatus =
    st === 'proposed' || st === 'date_selected' || st === 'confirmed' || st === 'cancelled' ? st : 'proposed';
  const ch = row.creator_household;
  const rh = row.recipient_household;
  return {
    id: row.id,
    title: row.title,
    notes: row.notes ?? null,
    status,
    creatorHousehold: {
      id: ch.id,
      name: ch.name,
      username: ch.username ?? null,
    },
    recipientHousehold: {
      id: rh.id,
      name: rh.name,
      username: rh.username ?? null,
    },
    householdConnectionId: row.household_connection_id,
    proposedDates: (row.proposed_dates ?? []).map(mapProposedDate),
    confirmedDate: row.confirmed_date ? mapProposedDate(row.confirmed_date) : null,
    appointment: row.appointment ? mapAppointmentFromApiRow(row.appointment) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    confirmedAt: row.confirmed_at ?? null,
  };
}

export type CreateLinkupProposedDateInput = {
  date: string;
  startTime?: string | null;
  endTime?: string | null;
};

export type CreateLinkupInput = {
  title: string;
  notes?: string | null;
  householdConnectionId: string;
  proposedDates: CreateLinkupProposedDateInput[];
};

export async function listLinkups(
  params?: {
    status?: LinkupStatus;
    page?: number;
    perPage?: number;
  }
): Promise<{ linkups: LinkupRecord[]; meta: PaginationMeta }> {
  try {
    const res = await api.get<{ data: LinkupApi[]; meta: PaginationMeta }>(`${API_PREFIX}/linkups`, {
      query: {
        ...(params?.status ? { status: params.status } : {}),
        page: params?.page ?? 1,
        per_page: params?.perPage ?? 100,
      },
    });
    return {
      linkups: (res.data ?? []).map(mapLinkup),
      meta: res.meta,
    };
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function createLinkup(input: CreateLinkupInput): Promise<LinkupRecord> {
  try {
    const res = await api.post<{ data: LinkupApi }>(`${API_PREFIX}/linkups`, {
      title: input.title.trim(),
      notes: input.notes?.trim() ? input.notes.trim() : null,
      household_connection_id: input.householdConnectionId,
      proposed_dates: input.proposedDates.map((p) => ({
        date: p.date.slice(0, 10),
        start_time: p.startTime?.trim() ? p.startTime.trim().slice(0, 5) : null,
        end_time: p.endTime?.trim() ? p.endTime.trim().slice(0, 5) : null,
      })),
    });
    return mapLinkup(res.data);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function getLinkup(linkupId: string): Promise<LinkupRecord> {
  try {
    const res = await api.get<{ data: LinkupApi }>(`${API_PREFIX}/linkups/${linkupId}`);
    return mapLinkup(res.data);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function selectLinkupDates(linkupId: string, selectedDateIds: string[]): Promise<LinkupRecord> {
  try {
    const res = await api.post<{ data: LinkupApi }>(`${API_PREFIX}/linkups/${linkupId}/select-dates`, {
      selected_date_ids: selectedDateIds,
    });
    return mapLinkup(res.data);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export type ConfirmLinkupInput = {
  confirmedDateId: string;
  appointmentTitle?: string | null;
  appointmentNotes?: string | null;
};

export async function confirmLinkup(linkupId: string, input: ConfirmLinkupInput): Promise<LinkupRecord> {
  try {
    const res = await api.post<{ data: LinkupApi }>(`${API_PREFIX}/linkups/${linkupId}/confirm`, {
      confirmed_date_id: input.confirmedDateId,
      appointment_title: input.appointmentTitle?.trim() ? input.appointmentTitle.trim() : null,
      appointment_notes: input.appointmentNotes?.trim() ? input.appointmentNotes.trim() : null,
    });
    return mapLinkup(res.data);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function cancelLinkup(linkupId: string): Promise<void> {
  try {
    await api.post<null>(`${API_PREFIX}/linkups/${linkupId}/cancel`, {});
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}
