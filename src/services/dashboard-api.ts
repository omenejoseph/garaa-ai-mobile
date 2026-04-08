import { api } from '@/src/services/api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

type DashboardResponse = {
  data: {
    counts: {
      appointments_today: number;
      tasks_due_today: number;
      overdue_tasks: number;
      pending_shopping_items: number;
      reminders_today: number;
    };
    timeline: {
      id: string;
      type: 'appointment' | 'task';
      title: string;
      sort_order: number;
      starts_at?: string;
      due_at?: string;
      location?: string | null;
      priority?: 'low' | 'medium' | 'high';
      is_overdue?: boolean;
      /** Present for task rows when the API includes workflow status. */
      status?: 'pending' | 'in_progress' | 'completed';
      user?: { id: string; name: string; email: string } | null;
    }[];
  };
};

export type DashboardModel = {
  counts: {
    tasks: number;
    appointments: number;
    shoppingItems: number;
    reminders: number;
    overdueTasks: number;
  };
  timeline: {
    id: string;
    title: string;
    type: 'task' | 'appointment';
    subtitle: string;
    tag: string;
    isUrgent: boolean;
    ownerName?: string | null;
    ownerEmail?: string | null;
    /** Task timeline rows only; omitted for appointments. */
    taskStatus?: 'pending' | 'in_progress' | 'completed';
  }[];
};

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

function formatWhen(iso?: string): string {
  if (!iso) return 'No date';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'No date';
  return date.toLocaleString(undefined, {
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatAppointmentSubtitle(startsAt?: string, location?: string | null): string {
  const when = formatWhen(startsAt);
  const place = location?.trim();
  if (!place) return when;
  return `${when} · ${place}`;
}

export async function getDashboard(): Promise<DashboardModel> {
  const response = await api.get<DashboardResponse>(`${API_PREFIX}/dashboard`);
  const counts = response.data.counts;
  const timeline = response.data.timeline ?? [];

  return {
    counts: {
      tasks: counts.tasks_due_today,
      appointments: counts.appointments_today,
      shoppingItems: counts.pending_shopping_items,
      reminders: counts.reminders_today,
      overdueTasks: counts.overdue_tasks,
    },
    timeline: timeline.map((item) => {
      const isTask = item.type === 'task';
      const isUrgent = Boolean(item.is_overdue) || item.priority === 'high';
      const ownerName =
        !isTask && item.user ? (item.user.name?.trim() || item.user.email?.trim() || null) : null;
      const ownerEmail = !isTask && item.user ? (item.user.email?.trim() || null) : null;
      return {
        id: item.id,
        title: item.title,
        type: isTask ? 'task' : 'appointment',
        subtitle: isTask ? formatWhen(item.due_at) : formatAppointmentSubtitle(item.starts_at, item.location),
        tag: isTask ? (isUrgent ? 'Urgent' : 'Task') : 'Appointment',
        isUrgent,
        ownerName,
        ownerEmail,
        ...(isTask && item.status ? { taskStatus: item.status } : {}),
      };
    }),
  };
}
