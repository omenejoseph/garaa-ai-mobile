import { api, getUserFriendlyApiMessage } from '@/src/services/api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

function extractApiErrorMessage(error: unknown): string {
  return getUserFriendlyApiMessage(error);
}

export type SummaryType = 'morning' | 'evening';

export type SummaryStructuredData = {
  tasks_due_today?: unknown[];
  overdue_tasks?: unknown[];
  appointments_today?: unknown[];
  pending_shopping_items?: number;
  upcoming_meal_plans?: unknown[];
  meals_needing_groceries?: unknown[];
  tasks_completed_today?: unknown[];
};

export type SummaryRecord = {
  id: string;
  household_id: string;
  user_id: string;
  type: SummaryType;
  narrative: string;
  /** Optional URL to a read-aloud / narration audio file for this summary. */
  audio_url: string | null;
  data: SummaryStructuredData;
  created_at: string;
};

type Envelope<T> = { data: T };
type Paginated<T> = { data: T; meta: PaginationMeta };

type PaginationMeta = {
  current_page: number;
  per_page: number;
  total: number;
};

function mapSummary(row: Record<string, unknown>): SummaryRecord {
  const typeRaw = row.type;
  const type: SummaryType =
    typeRaw === 'evening' ? 'evening' : typeRaw === 'morning' ? 'morning' : 'morning';
  const audioRaw =
    (typeof row.audio_url === 'string' && row.audio_url.trim()) ||
    (typeof row.audioUrl === 'string' && row.audioUrl.trim()) ||
    '';
  return {
    id: String(row.id ?? ''),
    household_id: String(row.household_id ?? ''),
    user_id: String(row.user_id ?? ''),
    type,
    narrative: typeof row.narrative === 'string' ? row.narrative : '',
    audio_url: audioRaw || null,
    data:
      row.data && typeof row.data === 'object' && !Array.isArray(row.data)
        ? (row.data as SummaryStructuredData)
        : {},
    created_at: typeof row.created_at === 'string' ? row.created_at : '',
  };
}

export async function listUserSummaries(params?: {
  page?: number;
  perPage?: number;
  type?: SummaryType;
}): Promise<{ summaries: SummaryRecord[]; meta: PaginationMeta }> {
  try {
    const res = await api.get<Paginated<Record<string, unknown>[]>>(`${API_PREFIX}/user/summaries`, {
      query: {
        page: params?.page ?? 1,
        per_page: params?.perPage ?? 20,
        ...(params?.type ? { type: params.type } : {}),
      },
    });
    return { summaries: res.data.map(mapSummary), meta: res.meta };
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function listHouseholdSummaries(params?: {
  page?: number;
  perPage?: number;
  type?: SummaryType;
}): Promise<{ summaries: SummaryRecord[]; meta: PaginationMeta }> {
  try {
    const res = await api.get<Paginated<Record<string, unknown>[]>>(`${API_PREFIX}/summaries`, {
      query: {
        page: params?.page ?? 1,
        per_page: params?.perPage ?? 20,
        ...(params?.type ? { type: params.type } : {}),
      },
    });
    return { summaries: res.data.map(mapSummary), meta: res.meta };
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function getSummary(
  summaryId: string,
  opts?: { householdId?: string }
): Promise<SummaryRecord> {
  try {
    const headers =
      opts?.householdId && opts.householdId.trim()
        ? { 'X-Household-Id': opts.householdId.trim() }
        : undefined;
    const res = await api.get<Envelope<Record<string, unknown>>>(`${API_PREFIX}/summaries/${summaryId}`, {
      headers,
    });
    return mapSummary(res.data);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}
