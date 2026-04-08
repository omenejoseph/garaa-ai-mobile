import { api } from '@/src/services/api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

export type DocumentRecord = {
  id: string;
  household_id: string;
  title: string | null;
  original_filename: string;
  storage_path: string;
  mime_type?: string;
  document_type?: string | null;
  /** From API; treat missing as public. */
  is_private?: boolean;
  extraction_status: 'pending' | 'processing' | 'completed' | 'failed';
  created_at: string;
  updated_at: string;
};

type PaginationMeta = {
  current_page: number;
  per_page: number;
  total: number;
};

type DocumentCollectionResponse = {
  data: DocumentRecord[];
  meta: PaginationMeta;
};

export async function listDocuments(params?: {
  page?: number;
  perPage?: number;
}): Promise<{ documents: DocumentRecord[]; meta: PaginationMeta }> {
  const res = await api.get<DocumentCollectionResponse>(`${API_PREFIX}/documents`, {
    query: {
      page: params?.page ?? 1,
      per_page: params?.perPage ?? 20,
    },
  });
  return { documents: res.data, meta: res.meta };
}

export async function createDocument(input: {
  storagePath: string;
  originalFilename: string;
  mimeType: string;
  title: string;
  isPrivate: boolean;
}): Promise<DocumentRecord> {
  const body = {
    storage_path: input.storagePath,
    original_filename: input.originalFilename.slice(0, 255),
    mime_type: input.mimeType.slice(0, 255),
    title: input.title.trim().slice(0, 255),
    is_private: input.isPrivate,
  };

  const res = await api.post<{ data: DocumentRecord }>(`${API_PREFIX}/documents`, body);
  return res.data;
}

export async function deleteDocument(documentId: string): Promise<void> {
  await api.delete(`${API_PREFIX}/documents/${documentId}`);
}

export async function getDocumentDownloadUrl(
  documentId: string
): Promise<{ url: string; filename: string }> {
  const res = await api.get<{ data: { url: string; filename: string } }>(
    `${API_PREFIX}/documents/${documentId}/download`
  );
  return res.data;
}
