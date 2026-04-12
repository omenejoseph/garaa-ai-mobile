import { ApiError, api } from '@/src/services/api';
import type { RecurrenceScope } from '@/src/utils/recurrence';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

type CreateTaskResponse = {
  data: {
    id: string;
    title: string;
  };
};

type TaskMessageUserApi = {
  id: string;
  name: string;
  email?: string | null;
  profile_picture_url?: string | null;
};

export type TaskMessageApiRow = {
  id: string;
  task_id: string;
  author_type: 'user' | 'agent';
  user?: TaskMessageUserApi | null;
  body: string;
  created_at: string;
};

type TaskMessageCollectionResponse = {
  data: TaskMessageApiRow[];
  meta: { current_page: number; per_page: number; total: number };
};

type TaskMessageResponse = {
  data: TaskMessageApiRow;
};

export type CreateTaskInput = {
  title: string;
  dueAt?: string;
  assignedToMembershipId?: string;
  priority?: 'low' | 'medium' | 'high';
  /** Days between occurrences (1–365). Omit or null for a one-off task. */
  recurrenceDays?: number | null;
  /**
   * Private tasks are only visible to the creator; the API assigns them to the creator.
   * Assignee passed here is ignored when true.
   */
  isPrivate?: boolean;
};

type TaskStatus = 'pending' | 'in_progress' | 'completed';
type TaskPriority = 'low' | 'medium' | 'high';

type TaskApiRow = {
  id: string;
  title: string;
  description?: string | null;
  due_at?: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  assigned_to_membership_id?: string | null;
  /** Present when API embeds assignee (not in minimal OpenAPI Task). */
  assignee?: { name?: string | null; email?: string | null } | null;
  overdue_days?: number | null;
  started_at?: string | null;
  completed_at?: string | null;
  is_recurring?: boolean;
  recurrence_days?: number | null;
  is_private?: boolean;
  series_id?: string | null;
  created_at?: string;
  updated_at?: string;
};

type CompleteTaskResponse = {
  data: TaskApiRow;
};

type TaskCollectionResponse = {
  data: TaskApiRow[];
  meta?: { current_page: number; per_page: number; total: number };
};

export type TaskRecord = {
  id: string;
  title: string;
  description?: string | null;
  dueAt?: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  assignedToMembershipId?: string | null;
  /** When API includes embedded assignee; otherwise resolve via members list in UI. */
  assigneeDisplayName?: string | null;
  /** Days overdue when returned by API; null or 0 when not overdue. */
  overdueDays?: number | null;
  /** First transition to in_progress; null if never started. */
  startedAt?: string | null;
  completedAt?: string | null;
  isRecurring: boolean;
  recurrenceDays?: number | null;
  /** Only visible to the creator; API omits these for other household members. */
  isPrivate: boolean;
  seriesId?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type TaskMessageRecord = {
  id: string;
  taskId: string;
  authorType: 'user' | 'agent';
  user: {
    id: string;
    name: string;
    email: string | null;
    profilePictureUrl: string | null;
  } | null;
  body: string;
  createdAt: string;
};

type ListTasksFilters = {
  /** Filter tasks linked to this appointment (`GET /tasks?appointment_id=`). */
  appointmentId?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueFrom?: string;
  dueTo?: string;
  /** When true, requests only tasks assigned to the authenticated user (`mine=true`). */
  mine?: boolean;
  /** When true, requests only unassigned tasks (`unassigned=true`). Client filters if unsupported. */
  unassigned?: boolean;
  page?: number;
  perPage?: number;
};

type TaskResponse = {
  data: TaskApiRow;
};

export type UpdateTaskInput = {
  title?: string;
  description?: string | null;
  dueAt?: string | null;
  assignedToMembershipId?: string | null;
  priority?: TaskPriority;
  status?: TaskStatus;
  isPrivate?: boolean;
  /** For recurring tasks: which occurrences receive the update. */
  scope?: RecurrenceScope;
};

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

/** New tasks are always created with `medium` priority; `input.priority` is ignored. */
export async function createQuickTask(input: CreateTaskInput): Promise<{ id: string; title: string }> {
  const isPrivate = Boolean(input.isPrivate);
  const payload = await api.post<CreateTaskResponse>(`${API_PREFIX}/tasks`, {
    title: input.title,
    due_at: input.dueAt,
    ...(isPrivate ? {} : { assigned_to_membership_id: input.assignedToMembershipId }),
    priority: 'medium',
    ...(input.recurrenceDays != null
      ? { recurrence_days: input.recurrenceDays }
      : {}),
    ...(isPrivate ? { is_private: true } : {}),
  });
  return {
    id: payload.data.id,
    title: payload.data.title,
  };
}

export type CreateAppointmentTaskInput = CreateTaskInput;

/**
 * Creates a household task and links it to the appointment via `POST …/tasks/attach` (many-to-many).
 */
export async function createTaskForAppointment(
  appointmentId: string,
  input: CreateAppointmentTaskInput
): Promise<{ id: string; title: string }> {
  const created = await createQuickTask(input);
  await attachTasksToAppointment(appointmentId, [created.id]);
  return created;
}

/**
 * Idempotent: already-linked tasks are ignored by the server.
 */
export async function attachTasksToAppointment(appointmentId: string, taskIds: string[]): Promise<void> {
  if (taskIds.length === 0) return;
  await api.post(`${API_PREFIX}/appointments/${appointmentId}/tasks/attach`, {
    task_ids: taskIds,
  });
}

export async function detachTasksFromAppointment(appointmentId: string, taskIds: string[]): Promise<void> {
  if (taskIds.length === 0) return;
  await api.post(`${API_PREFIX}/appointments/${appointmentId}/tasks/detach`, {
    task_ids: taskIds,
  });
}

export async function completeTask(taskId: string): Promise<TaskRecord> {
  const payload = await api.post<CompleteTaskResponse>(`${API_PREFIX}/tasks/${taskId}/complete`);
  return mapTaskRow(payload.data);
}

/** Idempotent: repeated calls keep the original `started_at`. */
export async function startTask(taskId: string): Promise<TaskRecord> {
  const payload = await api.post<TaskResponse>(`${API_PREFIX}/tasks/${taskId}/start`);
  return mapTaskRow(payload.data);
}

export async function deleteTask(taskId: string, scope?: RecurrenceScope): Promise<void> {
  await api.delete<void>(`${API_PREFIX}/tasks/${taskId}`, {
    query: scope ? { scope } : undefined,
  });
}

function mapTaskRow(task: TaskApiRow): TaskRecord {
  const embedded =
    task.assignee?.name?.trim() ||
    (task.assignee?.email?.trim() ? task.assignee.email.trim() : null);
  return {
    id: task.id,
    title: task.title,
    description: task.description ?? null,
    dueAt: task.due_at ?? null,
    status: task.status,
    priority: task.priority,
    assignedToMembershipId: task.assigned_to_membership_id ?? null,
    assigneeDisplayName: embedded || null,
    overdueDays: task.overdue_days ?? null,
    isRecurring: Boolean(task.is_recurring),
    recurrenceDays: task.recurrence_days ?? null,
    isPrivate: Boolean(task.is_private),
    seriesId: task.series_id ?? null,
    createdAt: task.created_at ?? null,
    updatedAt: task.updated_at ?? null,
  };
}

function mapTaskMessage(row: TaskMessageApiRow): TaskMessageRecord {
  const u = row.user;
  return {
    id: row.id,
    taskId: row.task_id,
    authorType: row.author_type,
    user:
      u && row.author_type === 'user'
        ? {
            id: u.id,
            name: u.name,
            email: u.email ?? null,
            profilePictureUrl: u.profile_picture_url ?? null,
          }
        : null,
    body: row.body,
    createdAt: row.created_at,
  };
}

export async function listTaskMessages(
  taskId: string,
  opts?: { page?: number; perPage?: number }
): Promise<{ messages: TaskMessageRecord[]; meta: { current_page: number; per_page: number; total: number } }> {
  const payload = await api.get<TaskMessageCollectionResponse>(`${API_PREFIX}/tasks/${taskId}/messages`, {
    query: {
      page: opts?.page ?? 1,
      per_page: opts?.perPage ?? 50,
    },
  });
  return {
    messages: (payload.data ?? []).map(mapTaskMessage),
    meta: payload.meta,
  };
}

export async function storeTaskMessage(
  taskId: string,
  body: string,
  mentions?: string[]
): Promise<TaskMessageRecord> {
  const trimmed = body.trim();
  const json: { body: string; mentions?: string[] } = { body: trimmed };
  if (mentions?.length) json.mentions = mentions;
  const payload = await api.post<TaskMessageResponse>(`${API_PREFIX}/tasks/${taskId}/messages`, json);
  return mapTaskMessage(payload.data);
}

export async function getTask(taskId: string): Promise<TaskRecord> {
  const payload = await api.get<TaskResponse>(`${API_PREFIX}/tasks/${taskId}`);
  return mapTaskRow(payload.data);
}

export async function updateTask(taskId: string, input: UpdateTaskInput): Promise<TaskRecord> {
  const body: Record<string, unknown> = {};
  if (input.title !== undefined) body.title = input.title;
  if (input.description !== undefined) body.description = input.description;
  if (input.dueAt !== undefined) body.due_at = input.dueAt;
  if (input.assignedToMembershipId !== undefined) {
    body.assigned_to_membership_id = input.assignedToMembershipId;
  }
  if (input.priority !== undefined) body.priority = input.priority;
  if (input.status !== undefined) body.status = input.status;
  if (input.isPrivate !== undefined) body.is_private = input.isPrivate;
  if (input.scope !== undefined) body.scope = input.scope;

  const payload = await api.put<TaskResponse>(`${API_PREFIX}/tasks/${taskId}`, body);
  return mapTaskRow(payload.data);
}

export async function listTasks(filters?: ListTasksFilters): Promise<TaskRecord[]> {
  const payload = await api.get<TaskCollectionResponse>(`${API_PREFIX}/tasks`, {
    query: {
      appointment_id: filters?.appointmentId,
      status: filters?.status,
      priority: filters?.priority,
      due_from: filters?.dueFrom,
      due_to: filters?.dueTo,
      ...(filters?.mine ? { mine: 'true' } : {}),
      ...(filters?.unassigned ? { unassigned: 'true' } : {}),
      page: filters?.page,
      per_page: filters?.perPage ?? 100,
    },
  });

  return (payload.data ?? []).map(mapTaskRow);
}

/**
 * Tasks linked to an appointment via many-to-many.
 * Uses GET /appointments/{id}/tasks, or GET /tasks?appointment_id= when the nested list is unavailable.
 */
export async function listTasksForAppointment(appointmentId: string): Promise<TaskRecord[]> {
  try {
    const payload = await api.get<{ data: TaskApiRow[] }>(`${API_PREFIX}/appointments/${appointmentId}/tasks`);
    return (payload.data ?? []).map(mapTaskRow);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 405)) {
      try {
        return await listTasks({ appointmentId, perPage: 100 });
      } catch {
        return [];
      }
    }
    throw e instanceof Error ? e : new Error('Could not load appointment tasks.');
  }
}
