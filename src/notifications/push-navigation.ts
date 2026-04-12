import { normalizeNotificationRowType, type InAppNotification } from '@/src/services/notifications-api';

/**
 * Maps Expo push / notification `data` to an expo-router path.
 *
 * Aligns with backend notification `type` + `resource_type` + `resource_id` — **never** uses payload `route`.
 * See push spec: appointment, connection, invitation, summary, linkup, calendar_subscription, support_ticket.
 */

function flattenPushData(data: Record<string, unknown>): Record<string, unknown> {
  const inner = data.data;
  const merged: Record<string, unknown> =
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? { ...data, ...(inner as Record<string, unknown>) }
      : { ...data };
  delete merged.route;
  return merged;
}

function pathFromResourceType(resourceTypeNorm: string, resourceId: string): string | null {
  const kind = resourceTypeNorm.toLowerCase().trim();
  switch (kind) {
    case 'appointment':
    case 'appointments':
      return `/appointments/${resourceId}`;
    case 'task':
    case 'tasks':
      return `/task/${resourceId}`;
    case 'shopping_item':
    case 'shopping-item':
    case 'shoppingitem':
      return `/shopping-item/${resourceId}`;
    case 'meal_plan':
    case 'meal-plan':
    case 'mealplan':
      return `/meal-plan/${resourceId}`;
    case 'summary':
    case 'summaries':
      return `/summaries/${resourceId}`;
    case 'document':
    case 'documents':
      return '/documents';
    case 'connection':
    case 'connections':
      return `/connections/${resourceId}`;
    case 'linkup':
    case 'linkups':
      return `/linkups/${resourceId}`;
    case 'invitation':
    case 'invitations':
      return '/invitations';
    case 'calendar_subscription':
    case 'calendar_subscriptions':
      return '/calendar-settings';
    case 'support_ticket':
    case 'support_tickets':
    case 'support':
      return `/support/${resourceId}`;
    default:
      return null;
  }
}

function entityIdFromFlat(flat: Record<string, unknown>): string {
  return (
    (typeof flat.resource_id === 'string' && flat.resource_id.trim()) ||
    (typeof flat.resourceId === 'string' && flat.resourceId.trim()) ||
    (typeof flat.appointment_id === 'string' && flat.appointment_id.trim()) ||
    (typeof flat.appointmentId === 'string' && flat.appointmentId.trim()) ||
    (typeof flat.id === 'string' && flat.id.trim()) ||
    ''
  );
}

function householdIdFromFlat(flat: Record<string, unknown>): string | undefined {
  const h =
    (typeof flat.household_id === 'string' && flat.household_id.trim()) ||
    (typeof flat.householdId === 'string' && flat.householdId.trim()) ||
    '';
  return h || undefined;
}

function invitationTokenFromFlat(flat: Record<string, unknown>): string | undefined {
  const t =
    (typeof flat.token === 'string' && flat.token.trim()) ||
    (typeof flat.invitation_token === 'string' && flat.invitation_token.trim()) ||
    '';
  return t || undefined;
}

/** When `resource_type` is omitted, infer from backend notification `type` (snake_case). */
function resourceTypeInferredFromNotificationType(kind: string): string | null {
  switch (kind) {
    case 'appointment_reminder':
    case 'appointment_invitation':
    case 'appointment_connection_invite':
    case 'appointment_message':
    case 'appointment_participation_response':
    case 'keep_in_touch_upcoming':
    case 'keep_in_touch_day_of':
      return 'appointment';
    case 'connection_request':
    case 'connection_accepted':
      return 'connection';
    case 'connection_invite':
    case 'connection_invite_link':
    case 'household_connection_invite':
      return 'connection_invite';
    case 'household_invitation':
      return 'invitation';
    case 'morning_summary':
    case 'evening_summary':
    case 'weekly_summary':
      return 'summary';
    case 'linkup_proposed':
    case 'linkup_dates_selected':
    case 'linkup_confirmed':
    case 'linkup_cancelled':
      return 'linkup';
    case 'calendar_synced':
    case 'calendar_sync_failed':
      return 'calendar_subscription';
    case 'support_ticket_reply':
      return 'support_ticket';
    case 'task_started':
    case 'task_message_posted':
      return 'task';
    default:
      return null;
  }
}

function pathForInvitationPayload(flat: Record<string, unknown>): string {
  const tok = invitationTokenFromFlat(flat);
  if (tok) return `/invitations/accept?token=${encodeURIComponent(tok)}`;
  return '/invitations';
}

function pathForConnectionInvitePayload(flat: Record<string, unknown>): string {
  const tok = invitationTokenFromFlat(flat);
  if (tok) return `/connections/accept?token=${encodeURIComponent(tok)}`;
  return '/connections';
}

function pathForSummaryNotification(
  kind: string,
  entityId: string,
  flat: Record<string, unknown>
): string | null {
  if (kind !== 'morning_summary' && kind !== 'evening_summary' && kind !== 'weekly_summary') {
    return null;
  }
  if (entityId) {
    const hid = householdIdFromFlat(flat);
    return hid
      ? `/summaries/${entityId}?household_id=${encodeURIComponent(hid)}`
      : `/summaries/${entityId}`;
  }
  return '/user-summaries';
}

function backendNotificationKind(data: Record<string, unknown>, options?: ResolvePushPathOptions): string {
  const fromOptions = options?.notificationType ? normalizeNotificationRowType(options.notificationType) : '';
  if (fromOptions) return fromOptions;

  const candidates = [
    typeof data.notification_type === 'string' ? data.notification_type : '',
    typeof data.notificationType === 'string' ? data.notificationType : '',
    typeof data.type === 'string' ? data.type : '',
  ];
  for (const c of candidates) {
    const k = normalizeNotificationRowType(c);
    if (k) return k;
  }
  return '';
}

export type ResolvePushPathOptions = {
  /** API notification `type` when known (e.g. notification list row). */
  notificationType?: string;
};

/** Default tab stack (dashboard) when notification data cannot be routed from type + id + resource_type. */
export const PUSH_NOTIFICATION_DASHBOARD_PATH = '/(tabs)' as const;

/**
 * In-app notification tray: structured fields only (no `route`).
 */
export function resolvePathFromNotificationTrayItem(item: InAppNotification): string {
  const d = item.data;
  return resolvePathFromPushData(
    {
      resourceType: d.resourceType ?? undefined,
      resourceId: d.resourceId ?? undefined,
      resource_type: d.resourceType ?? undefined,
      resource_id: d.resourceId ?? undefined,
      /** Notification class (e.g. `AppointmentMessage`); kept separate from resource_type. */
      type: d.type ?? undefined,
      id: d.id ?? undefined,
      household_id: d.household_id ?? d.householdId ?? undefined,
      householdId: d.householdId ?? undefined,
      token: d.token ?? undefined,
      invitation_token: d.invitation_token ?? undefined,
    },
    { notificationType: item.type || undefined }
  );
}

export function resolvePathFromPushData(
  data: Record<string, unknown> | null | undefined,
  options?: ResolvePushPathOptions
): string {
  if (!data || typeof data !== 'object') {
    return PUSH_NOTIFICATION_DASHBOARD_PATH;
  }

  const flat = flattenPushData(data);
  const entityId = entityIdFromFlat(flat);
  const kind = backendNotificationKind(flat, options);

  // Type-specific targets (backend “Route” column → app paths; never from payload `route`.)
  if (kind === 'task_started' && entityId) {
    return `/task/${entityId}`;
  }
  if (kind === 'task_message_posted' && entityId) {
    return `/task/${entityId}?tab=messages`;
  }
  if (kind === 'appointment_message' && entityId) {
    return `/appointments/${entityId}?tab=chat`;
  }
  if (kind === 'calendar_synced' || kind === 'calendar_sync_failed') {
    return '/calendar-settings';
  }
  if (kind === 'support_ticket_reply' && entityId) {
    return `/support/${entityId}`;
  }

  const summaryPath = pathForSummaryNotification(kind, entityId, flat);
  if (summaryPath) return summaryPath;

  if (kind === 'household_invitation') {
    return pathForInvitationPayload(flat);
  }

  if (
    kind === 'connection_invite' ||
    kind === 'connection_invite_link' ||
    kind === 'household_connection_invite'
  ) {
    return pathForConnectionInvitePayload(flat);
  }

  if (kind === 'appointment_reminder' && entityId) {
    return `/appointments/${entityId}`;
  }

  let resourceTypeRaw =
    (typeof flat.resource_type === 'string' && flat.resource_type) ||
    (typeof flat.resourceType === 'string' && flat.resourceType) ||
    '';
  const resourceTypeNorm = resourceTypeRaw.toLowerCase().trim().replace(/-/g, '_');
  const effectiveResource =
    resourceTypeNorm || (kind ? resourceTypeInferredFromNotificationType(kind) : null) || '';

  if (entityId && effectiveResource) {
    if (effectiveResource === 'invitation' || effectiveResource === 'invitations') {
      return pathForInvitationPayload(flat);
    }
    const path = pathFromResourceType(effectiveResource, entityId);
    if (path) return path;
  }

  if (effectiveResource === 'invitation' || effectiveResource === 'invitations') {
    return pathForInvitationPayload(flat);
  }

  return PUSH_NOTIFICATION_DASHBOARD_PATH;
}
