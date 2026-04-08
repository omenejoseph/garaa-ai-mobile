import { api } from '@/src/services/api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

type PaginationMeta = {
  current_page: number;
  per_page: number;
  total: number;
};

type MealApiRow = {
  id: string;
  meal_plan_id: string;
  date: string;
  type: MealType;
  title: string;
  recipe?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
};

type MealPlanApiRow = {
  id: string;
  household_id: string;
  name?: string | null;
  starts_at: string;
  ends_at: string;
  notes?: string | null;
  meals?: MealApiRow[];
  created_at: string;
  updated_at: string;
};

type MealPlanCollectionResponse = {
  data: MealPlanApiRow[];
  meta: PaginationMeta;
};

type MealPlanResponse = {
  data: MealPlanApiRow;
};

export type MealRecord = {
  id: string;
  mealPlanId: string;
  date: string;
  type: MealType;
  title: string;
  recipe?: string | null;
  notes?: string | null;
};

export type MealPlanRecord = {
  id: string;
  householdId: string;
  name: string;
  startsAt: string;
  endsAt: string;
  notes?: string | null;
  meals: MealRecord[];
};

/** Local-date label for a meal plan range (no time zone shift). */
export function formatMealPlanDateRange(startsAt: string, endsAt: string): string {
  const [sy, sm, sd] = startsAt.slice(0, 10).split('-').map(Number);
  const [ey, em, ed] = endsAt.slice(0, 10).split('-').map(Number);
  const a = new Date(sy, sm - 1, sd);
  const b = new Date(ey, em - 1, ed);
  return `${a.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${b.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })}`;
}

export type CreateMealPlanInput = {
  name?: string | null;
  startsAt: string;
  endsAt: string;
  notes?: string | null;
  meals?: {
    date: string;
    type: MealType;
    title: string;
    recipe?: string | null;
    notes?: string | null;
  }[];
};

export type UpdateMealPlanInput = {
  name?: string | null;
  startsAt?: string;
  endsAt?: string;
  notes?: string | null;
};

export type MealInput = {
  date: string;
  type: MealType;
  title: string;
  recipe?: string | null;
  notes?: string | null;
};

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

function mapMeal(row: MealApiRow): MealRecord {
  return {
    id: row.id,
    mealPlanId: row.meal_plan_id,
    date: row.date.slice(0, 10),
    type: row.type,
    title: row.title,
    recipe: row.recipe ?? null,
    notes: row.notes ?? null,
  };
}

function mapMealPlan(row: MealPlanApiRow): MealPlanRecord {
  return {
    id: row.id,
    householdId: row.household_id,
    name: row.name ?? '',
    startsAt: row.starts_at.slice(0, 10),
    endsAt: row.ends_at.slice(0, 10),
    notes: row.notes ?? null,
    meals: (row.meals ?? []).map(mapMeal),
  };
}

type ListMealPlansFilters = {
  from?: string;
  to?: string;
  page?: number;
  perPage?: number;
};

export async function listMealPlans(filters?: ListMealPlansFilters): Promise<MealPlanRecord[]> {
  const payload = await api.get<MealPlanCollectionResponse>(`${API_PREFIX}/meal-plans`, {
    query: {
      from: filters?.from,
      to: filters?.to,
      page: filters?.page,
      per_page: filters?.perPage ?? 100,
    },
  });

  return (payload.data ?? []).map(mapMealPlan);
}

export async function getMealPlan(mealPlanId: string): Promise<MealPlanRecord> {
  const payload = await api.get<MealPlanResponse>(`${API_PREFIX}/meal-plans/${mealPlanId}`);
  return mapMealPlan(payload.data);
}

export async function createMealPlan(input: CreateMealPlanInput): Promise<MealPlanRecord> {
  const trimmedName = input.name?.trim() ?? '';
  const payload = await api.post<MealPlanResponse>(`${API_PREFIX}/meal-plans`, {
    name: trimmedName.length ? trimmedName : null,
    starts_at: input.startsAt.slice(0, 10),
    ends_at: input.endsAt.slice(0, 10),
    notes: input.notes?.trim() ? input.notes.trim() : null,
    meals: input.meals?.length
      ? input.meals.map((m) => ({
          date: m.date.slice(0, 10),
          type: m.type,
          title: m.title.trim(),
          recipe: m.recipe?.trim() ? m.recipe.trim() : null,
          notes: m.notes?.trim() ? m.notes.trim() : null,
        }))
      : undefined,
  });

  return mapMealPlan(payload.data);
}

export async function updateMealPlan(mealPlanId: string, input: UpdateMealPlanInput): Promise<MealPlanRecord> {
  const body: Record<string, unknown> = {};
  if (input.name !== undefined) {
    const t = input.name?.trim() ?? '';
    body.name = t.length ? t : null;
  }
  if (input.startsAt !== undefined) body.starts_at = input.startsAt.slice(0, 10);
  if (input.endsAt !== undefined) body.ends_at = input.endsAt.slice(0, 10);
  if (input.notes !== undefined) body.notes = input.notes?.trim() ? input.notes.trim() : null;

  const payload = await api.put<MealPlanResponse>(`${API_PREFIX}/meal-plans/${mealPlanId}`, body);
  return mapMealPlan(payload.data);
}

export async function deleteMealPlan(mealPlanId: string): Promise<void> {
  await api.delete(`${API_PREFIX}/meal-plans/${mealPlanId}`);
}

export async function addMealsToPlan(mealPlanId: string, meals: MealInput[]): Promise<MealRecord[]> {
  const payload = await api.post<{ data: MealApiRow[] }>(`${API_PREFIX}/meal-plans/${mealPlanId}/meals`, {
    meals: meals.map((m) => ({
      date: m.date.slice(0, 10),
      type: m.type,
      title: m.title.trim(),
      recipe: m.recipe?.trim() ? m.recipe.trim() : null,
      notes: m.notes?.trim() ? m.notes.trim() : null,
    })),
  });

  return (payload.data ?? []).map(mapMeal);
}

export async function removeMealFromPlan(mealPlanId: string, mealId: string): Promise<void> {
  await api.delete(`${API_PREFIX}/meal-plans/${mealPlanId}/meals/${mealId}`);
}

export type AiMealPlanSuggestion = {
  name: string;
  notes: string | null;
  meals: {
    date: string;
    type: MealType;
    title: string;
    recipe: string | null;
    notes: string | null;
  }[];
};

export async function listAppointmentMealPlans(appointmentId: string): Promise<MealPlanRecord[]> {
  const payload = await api.get<{ data: MealPlanApiRow[] }>(`${API_PREFIX}/appointments/${appointmentId}/meal-plans`);
  return (payload.data ?? []).map(mapMealPlan);
}

export async function createAppointmentMealPlan(
  appointmentId: string,
  input: CreateMealPlanInput
): Promise<MealPlanRecord> {
  const trimmedName = input.name?.trim() ?? '';
  const payload = await api.post<MealPlanResponse>(`${API_PREFIX}/appointments/${appointmentId}/meal-plans`, {
    name: trimmedName.length ? trimmedName : null,
    starts_at: input.startsAt.slice(0, 10),
    ends_at: input.endsAt.slice(0, 10),
    notes: input.notes?.trim() ? input.notes.trim() : null,
    meals: input.meals?.length
      ? input.meals.map((m) => ({
          date: m.date.slice(0, 10),
          type: m.type,
          title: m.title.trim(),
          recipe: m.recipe?.trim() ? m.recipe.trim() : null,
          notes: m.notes?.trim() ? m.notes.trim() : null,
        }))
      : undefined,
  });
  return mapMealPlan(payload.data);
}

export async function suggestAppointmentMealsWithAi(
  appointmentId: string,
  prompt: string
): Promise<AiMealPlanSuggestion> {
  const payload = await api.post<{
    data: {
      name?: string;
      notes?: string | null;
      meals: {
        date: string;
        type: MealType;
        title: string;
        recipe?: string | null;
        notes?: string | null;
      }[];
    };
  }>(`${API_PREFIX}/appointments/${appointmentId}/ai-meal-plan`, { prompt: prompt.trim() });
  const d = payload.data;
  return {
    name: d.name ?? 'Suggested plan',
    notes: d.notes ?? null,
    meals: (d.meals ?? []).map((m) => ({
      date: m.date.slice(0, 10),
      type: m.type,
      title: m.title,
      recipe: m.recipe ?? null,
      notes: m.notes ?? null,
    })),
  };
}
