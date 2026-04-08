import { api, ApiError } from '@/src/services/api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

export type AudioExtractionStatus = 'pending' | 'processing' | 'completed' | 'failed' | null | undefined;

export type AudioAutomationType = 'tasks' | 'appointments' | 'reminders' | 'shopping_items';

export type AudioMessage = {
  id: string;
  householdId: string;
  uploadedByUserId: string;
  originalFilename: string;
  mimeType: string;
  extractionStatus: AudioExtractionStatus;
  transcription: string | null;
  extractedPayload: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
};

export type AudioAutomationPreview = {
  audioMessageId: string;
  suggestions: Record<string, unknown>;
};

export type AudioAutomationApplyResult = {
  audioMessageId: string;
  created: Record<string, unknown>;
};

type AudioMessageApi = {
  id: string;
  household_id: string;
  uploaded_by_user_id: string;
  original_filename: string;
  mime_type: string;
  extraction_status?: AudioExtractionStatus;
  transcription?: string | null;
  extracted_payload?: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
};

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

function mapAudioMessage(row: AudioMessageApi): AudioMessage {
  return {
    id: row.id,
    householdId: row.household_id,
    uploadedByUserId: row.uploaded_by_user_id,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    extractionStatus: row.extraction_status ?? null,
    transcription: row.transcription ?? null,
    extractedPayload: row.extracted_payload ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function createAudioMessage(input: {
  storagePath: string;
  originalFilename: string;
  mimeType: string;
}): Promise<AudioMessage> {
  const payload = await api.post<{ data: AudioMessageApi }>(`${API_PREFIX}/audio-messages`, {
    storage_path: input.storagePath,
    original_filename: input.originalFilename,
    mime_type: input.mimeType,
  });
  return mapAudioMessage(payload.data);
}

export async function getAudioMessage(audioMessageId: string): Promise<AudioMessage> {
  const payload = await api.get<{ data: AudioMessageApi }>(`${API_PREFIX}/audio-messages/${audioMessageId}`);
  return mapAudioMessage(payload.data);
}

export async function waitForAudioExtraction(
  audioMessageId: string,
  options?: { maxAttempts?: number; intervalMs?: number }
): Promise<AudioMessage> {
  const maxAttempts = options?.maxAttempts ?? 90;
  const intervalMs = options?.intervalMs ?? 2000;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const msg = await getAudioMessage(audioMessageId);
    if (msg.extractionStatus === 'completed') return msg;
    if (msg.extractionStatus === 'failed') {
      throw new Error('Could not understand this recording. Try again or speak more clearly.');
    }
    await sleep(intervalMs);
  }

  throw new Error('Processing is taking too long. You can open chat and describe what you need instead.');
}

export async function previewAudioAutomation(audioMessageId: string): Promise<AudioAutomationPreview> {
  try {
    const payload = await api.post<{
      data: { audio_message_id: string; suggestions: Record<string, unknown> };
    }>(`${API_PREFIX}/audio-messages/${audioMessageId}/automation-preview`, {});

    return {
      audioMessageId: payload.data.audio_message_id,
      suggestions: payload.data.suggestions ?? {},
    };
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      throw new Error('AUDIO_PREVIEW_NOT_READY');
    }
    throw error;
  }
}

export async function previewAudioAutomationWhenReady(
  audioMessageId: string,
  options?: { maxAttempts?: number; intervalMs?: number }
): Promise<AudioAutomationPreview> {
  const maxAttempts = options?.maxAttempts ?? 30;
  const intervalMs = options?.intervalMs ?? 2000;

  for (let i = 0; i < maxAttempts; i++) {
    try {
      return await previewAudioAutomation(audioMessageId);
    } catch (error) {
      const notReady = error instanceof Error && error.message === 'AUDIO_PREVIEW_NOT_READY';
      if (notReady) {
        await sleep(intervalMs);
        continue;
      }
      throw error;
    }
  }

  throw new Error('Suggestions are not ready yet. Try opening chat to continue.');
}

export async function applyAudioAutomation(input: {
  audioMessageId: string;
  types: AudioAutomationType[];
}): Promise<AudioAutomationApplyResult> {
  const payload = await api.post<{
    data: { audio_message_id: string; created: Record<string, unknown> };
  }>(`${API_PREFIX}/audio-messages/${input.audioMessageId}/automation-apply`, {
    types: input.types,
  });

  return {
    audioMessageId: payload.data.audio_message_id,
    created: payload.data.created ?? {},
  };
}

export function suggestionKeyToApplyType(key: string): AudioAutomationType | null {
  const k = key.toLowerCase().replace(/-/g, '_');
  if (k === 'tasks' || k === 'task') return 'tasks';
  if (k === 'appointments' || k === 'appointment' || k === 'appts') return 'appointments';
  if (k === 'reminders' || k === 'reminder') return 'reminders';
  if (
    k === 'shopping_items' ||
    k === 'shopping_item' ||
    k === 'groceries' ||
    k === 'grocery' ||
    k === 'grocery_items'
  ) {
    return 'shopping_items';
  }
  return null;
}

export function hasSuggestionPayload(value: unknown): boolean {
  if (value == null) return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value as object).length > 0;
  if (typeof value === 'string') return value.trim().length > 0;
  return true;
}
