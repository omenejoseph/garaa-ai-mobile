import { ApiError, api, getUserFriendlyApiMessage } from '@/src/services/api';
import { createUploadUrl, uploadFileToPresignedUrl } from '@/src/services/storage-api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

type ApiErrorPayload = { message?: string; errors?: Record<string, string[]> };

function extractApiErrorMessage(error: unknown): string {
  return getUserFriendlyApiMessage(error);
}

type PaginationMeta = {
  current_page: number;
  per_page: number;
  total: number;
};

export type SupportTicketStatus = 'open' | 'awaiting_reply' | 'resolved' | 'closed';
export type SupportTicketPriority = 'low' | 'medium' | 'high';

type AttachmentApi = {
  id: string;
  original_filename: string;
  mime_type: string;
  url: string;
};

type MessageApi = {
  id: string;
  user_id: string;
  user_name?: string | null;
  body: string;
  is_admin_reply: boolean;
  attachments?: AttachmentApi[];
  created_at: string;
};

type TicketApi = {
  id: string;
  user_id: string;
  subject: string;
  status: string;
  priority: string;
  closed_at?: string | null;
  messages?: MessageApi[];
  created_at: string;
  updated_at: string;
};

export type SupportTicketMessageRecord = {
  id: string;
  userId: string;
  userName: string | null;
  body: string;
  isAdminReply: boolean;
  attachments: { id: string; originalFilename: string; mimeType: string; url: string }[];
  createdAt: string;
};

export type SupportTicketRecord = {
  id: string;
  userId: string;
  subject: string;
  status: SupportTicketStatus;
  priority: SupportTicketPriority;
  closedAt: string | null;
  messages: SupportTicketMessageRecord[];
  createdAt: string;
  updatedAt: string;
};

/** Payload for API `attachments` on create ticket / send message (after upload). */
export type SupportTicketAttachmentPayload = {
  storagePath: string;
  originalFilename: string;
  mimeType: string;
};

function safeStorageFilename(name: string): string {
  const base = name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_');
  return base.slice(0, 200) || 'file';
}

/**
 * Upload one file to storage for a support ticket message or new ticket.
 * Use `ticketId` when replying; omit or pass `undefined` while creating a new ticket (path uses `new`).
 */
export async function uploadSupportTicketAttachment(input: {
  userId: string;
  ticketId?: string;
  fileUri: string;
  filename: string;
  mimeType: string;
}): Promise<SupportTicketAttachmentPayload> {
  const safeName = safeStorageFilename(input.filename);
  const segment = input.ticketId?.trim() || 'new';
  /** API upload-url only allows paths under `documents/` or `audio/` (see UploadUrlRequest.pattern). */
  const path = `documents/support-tickets/${input.userId}/${segment}/${Date.now()}-${safeName}`;
  const upload = await createUploadUrl({ path, contentType: input.mimeType });
  await uploadFileToPresignedUrl({
    url: upload.url,
    headers: upload.headers,
    fileUri: input.fileUri,
    contentType: input.mimeType,
  });
  return {
    storagePath: upload.path,
    originalFilename: input.filename.slice(0, 255),
    mimeType: input.mimeType.slice(0, 255),
  };
}

function mapStatus(s: string): SupportTicketStatus {
  if (s === 'awaiting_reply' || s === 'resolved' || s === 'closed') return s;
  return 'open';
}

function mapPriority(s: string): SupportTicketPriority {
  if (s === 'low' || s === 'high') return s;
  return 'medium';
}

function mapMessage(m: MessageApi): SupportTicketMessageRecord {
  return {
    id: m.id,
    userId: m.user_id,
    userName: m.user_name ?? null,
    body: m.body,
    isAdminReply: Boolean(m.is_admin_reply),
    attachments: Array.isArray(m.attachments)
      ? m.attachments.map((a) => ({
          id: a.id,
          originalFilename: a.original_filename,
          mimeType: a.mime_type,
          url: a.url,
        }))
      : [],
    createdAt: m.created_at,
  };
}

export function mapTicketFromApi(row: TicketApi): SupportTicketRecord {
  return {
    id: row.id,
    userId: row.user_id,
    subject: row.subject,
    status: mapStatus(row.status),
    priority: mapPriority(row.priority),
    closedAt: row.closed_at ?? null,
    messages: Array.isArray(row.messages) ? row.messages.map(mapMessage) : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listSupportTickets(params?: {
  status?: SupportTicketStatus;
  page?: number;
  perPage?: number;
}): Promise<{ tickets: SupportTicketRecord[]; meta: PaginationMeta }> {
  try {
    const res = await api.get<{ data: TicketApi[]; meta: PaginationMeta }>(
      `${API_PREFIX}/user/support-tickets`,
      {
        query: {
          status: params?.status,
          page: params?.page ?? 1,
          per_page: params?.perPage ?? 50,
        },
      }
    );
    return {
      tickets: (res.data ?? []).map(mapTicketFromApi),
      meta: res.meta,
    };
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export type CreateSupportTicketInput = {
  subject: string;
  body: string;
  priority?: SupportTicketPriority;
  attachments?: SupportTicketAttachmentPayload[];
};

export async function createSupportTicket(input: CreateSupportTicketInput): Promise<SupportTicketRecord> {
  try {
    const subject = input.subject.trim();
    let body = input.body.trim();
    const attachments = input.attachments?.length ? input.attachments : undefined;
    if (!body && attachments?.length) {
      body = 'Screenshot attached.';
    }
    const res = await api.post<{ data: TicketApi }>(`${API_PREFIX}/user/support-tickets`, {
      subject,
      body,
      priority: input.priority ?? 'medium',
      ...(attachments
        ? {
            attachments: attachments.map((a) => ({
              storage_path: a.storagePath,
              original_filename: a.originalFilename,
              mime_type: a.mimeType,
            })),
          }
        : {}),
    });
    return mapTicketFromApi(res.data);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export async function getSupportTicket(ticketId: string): Promise<SupportTicketRecord> {
  try {
    const res = await api.get<{ data: TicketApi }>(`${API_PREFIX}/user/support-tickets/${ticketId}`);
    return mapTicketFromApi(res.data);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}

export type SendSupportTicketMessageInput = {
  body: string;
  attachments?: SupportTicketAttachmentPayload[];
};

export async function sendSupportTicketMessage(
  ticketId: string,
  input: string | SendSupportTicketMessageInput
): Promise<SupportTicketMessageRecord> {
  try {
    const payload =
      typeof input === 'string'
        ? { body: input.trim(), attachments: undefined as SupportTicketAttachmentPayload[] | undefined }
        : {
            body: input.body.trim(),
            attachments: input.attachments?.length ? input.attachments : undefined,
          };
    let { body } = payload;
    const { attachments } = payload;
    if (!body && attachments?.length) {
      body = 'Screenshot attached.';
    }
    const res = await api.post<{ data: MessageApi }>(`${API_PREFIX}/user/support-tickets/${ticketId}/messages`, {
      body,
      ...(attachments
        ? {
            attachments: attachments.map((a) => ({
              storage_path: a.storagePath,
              original_filename: a.originalFilename,
              mime_type: a.mimeType,
            })),
          }
        : {}),
    });
    return mapMessage(res.data);
  } catch (e) {
    throw new Error(extractApiErrorMessage(e));
  }
}
