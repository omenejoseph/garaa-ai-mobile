import { api, getUserFriendlyApiMessage } from '@/src/services/api';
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

function extractApiErrorMessage(error: unknown): string {
  return getUserFriendlyApiMessage(error);
}

type PaginationMeta = {
  current_page: number;
  per_page: number;
  total: number;
};

export async function listUserAppointments(params?: {
  from?: string;
  to?: string;
  page?: number;
  perPage?: number;
}): Promise<AppointmentRecord[]> {
  try {
    const res = await api.get<{ data: AppointmentApiRow[]; meta: PaginationMeta }>(
      `${API_PREFIX}/user/appointments`,
      {
        query: {
          from: params?.from,
          to: params?.to,
          page: params?.page ?? 1,
          per_page: params?.perPage ?? 500,
        },
      }
    );
    return (res.data ?? []).map(mapAppointmentFromApiRow);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}
