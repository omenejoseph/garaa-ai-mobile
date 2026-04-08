import { api } from '@/src/services/api';

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

type ChatRole = 'user' | 'assistant';

type ChatMessageApi = {
  id: string;
  role: ChatRole;
  content: string;
  metadata?: Record<string, unknown> | null;
  audio_url?: string | null;
  audio_mime_type?: string | null;
  image_url?: string | null;
  created_at: string;
};

type ConversationApi = {
  id: string;
  messages?: ChatMessageApi[];
  created_at: string;
  updated_at: string;
};

type ConversationCollectionResponse = {
  data: ConversationApi[];
};

type ConversationResponse = {
  data: ConversationApi;
};

export type ChatMessage = {
  id: string;
  role: ChatRole;
  content: string;
  metadata?: Record<string, unknown> | null;
  audioUrl?: string | null;
  audioMimeType?: string | null;
  /** Presigned URL for an attached image (user or assistant). */
  imageUrl?: string | null;
  createdAt: string;
};

export type ConversationThread = {
  id: string;
  messages: ChatMessage[];
};

export type ChatStreamEvent = {
  event: string;
  data: unknown;
};

type AcceptRecommendationsResponse = {
  data: {
    message_id: string;
    created: {
      tasks?: number;
      appointments?: number;
      shoppingItems?: number;
      mealPlans?: number;
      documents?: number;
      updated?: number;
      completed?: number;
      deleted?: number;
    };
  };
};

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

function mapMessage(item: ChatMessageApi): ChatMessage {
  return {
    id: item.id,
    role: item.role,
    content: item.content,
    metadata: item.metadata ?? null,
    audioUrl: item.audio_url ?? null,
    audioMimeType: item.audio_mime_type ?? null,
    imageUrl: item.image_url ?? null,
    createdAt: item.created_at,
  };
}

function mapConversation(item: ConversationApi): ConversationThread {
  return {
    id: item.id,
    messages: (item.messages ?? []).map(mapMessage),
  };
}

export async function listConversations(perPage = 20): Promise<ConversationThread[]> {
  const payload = await api.get<ConversationCollectionResponse>(`${API_PREFIX}/chat/conversations`, {
    query: {
      per_page: perPage,
    },
  });
  return (payload.data ?? []).map(mapConversation);
}

export async function getConversation(conversationId: string): Promise<ConversationThread> {
  const payload = await api.get<ConversationResponse>(`${API_PREFIX}/chat/conversations/${conversationId}`);
  return mapConversation(payload.data);
}

export async function sendChatMessage(input: { message: string; conversationId?: string | null }): Promise<void> {
  await api.post<string>(`${API_PREFIX}/chat`, {
    message: input.message,
    conversation_id: input.conversationId ?? null,
  });
}

export async function sendChatMessageStream(input: {
  message?: string;
  audioStoragePath?: string;
  audioOriginalFilename?: string;
  audioMimeType?: string;
  imageStoragePath?: string;
  conversationId?: string | null;
  /** When set, backend can scope tools/context to this meal plan (see API spec). */
  mealPlanId?: string | null;
  /** When set, backend can scope context to this meal (e.g. grocery list generation). */
  mealId?: string | null;
  onEvent: (event: ChatStreamEvent) => void;
}): Promise<void> {
  const trimmedMessage = input.message?.trim();
  const hasText = Boolean(trimmedMessage);
  const hasAudio = Boolean(input.audioStoragePath);
  const hasImage = Boolean(input.imageStoragePath?.trim());
  if (!hasText && !hasAudio && !hasImage) {
    throw new Error('Message text, audio, or image is required.');
  }

  await api.stream(`${API_PREFIX}/chat`, {
    body: {
      ...(hasText ? { message: trimmedMessage } : {}),
      conversation_id: input.conversationId ?? null,
      ...(input.mealPlanId?.trim() ? { meal_plan_id: input.mealPlanId.trim() } : {}),
      ...(input.mealId?.trim() ? { meal_id: input.mealId.trim() } : {}),
      ...(hasAudio
        ? {
            audio_storage_path: input.audioStoragePath,
            audio_original_filename: input.audioOriginalFilename,
            audio_mime_type: input.audioMimeType,
          }
        : {}),
      ...(hasImage ? { image_storage_path: input.imageStoragePath!.trim() } : {}),
    },
    onEvent: (event) => {
      input.onEvent({
        event: event.event,
        data: event.data,
      });
    },
  });
}

export async function acceptChatRecommendations(input: { messageId: string; indices: number[] }): Promise<void> {
  await api.post<AcceptRecommendationsResponse>(`${API_PREFIX}/chat/messages/${input.messageId}/accept`, {
    indices: input.indices,
  });
}
