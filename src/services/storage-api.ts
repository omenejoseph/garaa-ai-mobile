import { api } from '@/src/services/api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

type UploadUrlResponse = {
  data: {
    url: string;
    headers: Record<string, string>;
    path: string;
    expires_at: string;
  };
};

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

export async function createUploadUrl(input: { path: string; contentType: string }) {
  const payload = await api.post<UploadUrlResponse>(`${API_PREFIX}/storage/upload-url`, {
    path: input.path,
    content_type: input.contentType,
  });

  return payload.data;
}

export async function uploadFileToPresignedUrl(input: {
  url: string;
  headers: Record<string, string>;
  fileUri: string;
  contentType: string;
}): Promise<void> {
  const fileResponse = await fetch(input.fileUri);
  const blob = await fileResponse.blob();
  const requestHeaders: Record<string, string> = {
    ...input.headers,
    'Content-Type': input.contentType,
  };

  const uploadResponse = await fetch(input.url, {
    method: 'PUT',
    headers: requestHeaders,
    body: blob,
  });

  if (!uploadResponse.ok) {
    throw new Error(`Upload failed with status ${uploadResponse.status}.`);
  }
}
