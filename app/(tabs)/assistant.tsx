import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import {
  getRecordingPermissionsAsync,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  InteractionManager,
  Keyboard,
  type LayoutChangeEvent,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import Markdown from 'react-native-markdown-display';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/src/auth/auth-context';
import { getStoredValue, setStoredValue } from '@/src/auth/session-storage';
import { APP_DISPLAY_NAME } from '@/src/design-system/branding';
import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import {
  getConversation,
  listConversations,
  acceptChatRecommendations,
  sendChatMessageStream,
  type ChatMessage,
  type ChatStreamEvent,
} from '@/src/services/chat-api';
import { getMealPlan } from '@/src/services/meal-plans-api';
import { buildMealGroceryAssistantPrompt } from '@/src/utils/meal-grocery-assistant-prompt';
import { buildMealPlanAssistantPrompt } from '@/src/utils/meal-plan-assistant-prompt';
import { ApiError, getUserFriendlyApiMessage } from '@/src/services/api';
import { isFirebaseLoggingEnabled } from '@/src/firebase/logging';
import { createUploadUrl, uploadFileToPresignedUrl } from '@/src/services/storage-api';
import { formatMealPlanDateRange } from '@/src/services/meal-plans-api';
import { buildChatRecommendationDetail, buildMealPlanChatDetail } from '@/src/utils/suggestion-details';
import { useSubscription } from '@/src/subscription/subscription-context';
import { useRequestGeneration } from '@/src/utils/request-generation';

const ACCEPTED_RECOMMENDATIONS_KEY = 'assistant.acceptedRecommendations.v1';
const MAX_RECORDING_SECONDS = 120;

function normalizeRouteParam(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return '';
}

function extractStreamText(data: unknown): string {
  if (typeof data === 'string') return data;
  if (!data || typeof data !== 'object') return '';

  const payload = data as Record<string, unknown>;
  const candidates = ['text', 'delta', 'content', 'token'];

  for (const key of candidates) {
    const value = payload[key];
    if (typeof value === 'string' && value.length > 0) return value;
  }

  return '';
}

function extractStreamImageUrl(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const payload = data as Record<string, unknown>;
  const url = payload.image_url ?? payload.imageUrl;
  if (typeof url === 'string' && url.length > 0) return url;
  return null;
}

function extractStreamErrorMessage(data: unknown): string | null {
  if (typeof data === 'string' && data.trim()) return data.trim();
  if (!data || typeof data !== 'object') return null;
  const payload = data as Record<string, unknown>;
  for (const key of ['message', 'error', 'detail', 'description']) {
    const value = payload[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

/** When the server signals transcription failure on `text_start` or `error` payloads. */
function extractTranscriptionFailureHint(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const p = data as Record<string, unknown>;
  if (p.transcription_error === true || p.transcription_failed === true) {
    return extractStreamErrorMessage(data) ?? "We couldn't transcribe this audio.";
  }
  if (typeof p.transcription_error === 'string' && p.transcription_error.trim()) {
    return p.transcription_error.trim();
  }
  return null;
}

function chatErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const payload = error.payload;
    if (payload && typeof payload === 'object') {
      const p = payload as Record<string, unknown>;
      const m = p.message ?? p.error;
      if (typeof m === 'string' && m.trim()) return m.trim();
    }
    return getUserFriendlyApiMessage(error);
  }
  if (error instanceof Error) return getUserFriendlyApiMessage(error);
  return 'Something went wrong. Please try again.';
}

async function openChatImagePreview(url: string) {
  try {
    const can = await Linking.canOpenURL(url);
    if (can) await Linking.openURL(url);
    else Alert.alert('Preview', 'This link cannot be opened on your device.');
  } catch {
    Alert.alert('Preview', 'Could not open the image link.');
  }
}

function getArrayField(payload: Record<string, unknown>, keys: string[]): unknown[] {
  for (const key of keys) {
    const value = payload[key];
    if (Array.isArray(value)) return value;
  }
  return [];
}

function toTextArray(items: unknown[]): string[] {
  return items
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      if (!item || typeof item !== 'object') return '';
      const obj = item as Record<string, unknown>;
      const candidates = ['title', 'question', 'text', 'name', 'content'];
      for (const key of candidates) {
        const value = obj[key];
        if (typeof value === 'string' && value.trim()) return value.trim();
      }
      return '';
    })
    .filter(Boolean);
}

type ClarificationPrompt = {
  question: string;
  options: string[];
};

type RecommendationItem = {
  index: number;
  label: string;
  action: 'create' | 'update' | 'complete' | 'delete';
  entityType: 'task' | 'appointment' | 'shopping_item' | 'meal_plan' | 'document' | 'other';
  detail?: string;
};

function normalizeRecommendationAction(raw: unknown): RecommendationItem['action'] | null {
  if (raw === true) return 'complete';
  if (typeof raw !== 'string') return null;
  const a = raw.toLowerCase().trim().replace(/[\s-]+/g, '_');
  if (a === 'create' || a === 'add' || a === 'new' || a === 'insert') return 'create';
  if (a === 'update' || a === 'edit' || a === 'modify' || a === 'patch' || a === 'change') return 'update';
  if (
    a === 'complete' ||
    a === 'completed' ||
    a === 'mark_complete' ||
    a === 'mark_completed' ||
    a === 'finish' ||
    a === 'done'
  ) {
    return 'complete';
  }
  if (a === 'delete' || a === 'remove' || a === 'destroy' || a === 'trash' || a === 'cancel_item') return 'delete';
  return null;
}

/** Merge nested API shapes (e.g. `{ payload: { action } }`) and read action from common key aliases. */
function recommendationRecordFields(item: unknown): Record<string, unknown> {
  if (!item || typeof item !== 'object') return {};
  const src = item as Record<string, unknown>;
  const nested = [src.recommendation, src.payload, src.data, src.attributes, src.item].filter(
    (v): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v))
  );
  if (nested.length === 0) return { ...src };
  return nested.reduce<Record<string, unknown>>((acc, layer) => ({ ...acc, ...layer }), { ...src });
}

function pickRawRecommendationAction(rec: Record<string, unknown>): unknown {
  const keyAliases = ['action', 'operation', 'verb', 'intent', 'op', 'suggested_action', 'recommendation_action'];
  for (const k of keyAliases) {
    const v = rec[k];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  for (const key of Object.keys(rec)) {
    const lk = key.toLowerCase();
    if (keyAliases.includes(lk)) return rec[key];
  }
  if (rec.complete === true || rec.mark_complete === true || rec.mark_completed === true) return 'complete';
  return undefined;
}

function resolveRecommendationAction(rec: Record<string, unknown>): RecommendationItem['action'] {
  const normalized = normalizeRecommendationAction(pickRawRecommendationAction(rec));
  if (normalized) return normalized;

  const hasId =
    (typeof rec.id === 'string' && rec.id.length > 0) ||
    (typeof rec.item_id === 'string' && rec.item_id.length > 0);

  const status = typeof rec.status === 'string' ? rec.status.toLowerCase().trim() : '';
  if (status === 'completed' || status === 'complete') return 'complete';

  const title =
    typeof rec.title === 'string'
      ? rec.title.trim()
      : typeof rec.name === 'string'
        ? rec.name.trim()
        : '';

  const hasPatchFields =
    Boolean(title) ||
    ['due_at', 'starts_at', 'location', 'notes', 'description', 'quantity', 'priority', 'ends_at'].some((k) => {
      const v = rec[k];
      if (v == null) return false;
      if (typeof v === 'string') return v.trim().length > 0;
      return true;
    });

  if (hasId && hasPatchFields) return 'update';

  return 'create';
}

function entityLabel(t: RecommendationItem['entityType']): string {
  switch (t) {
    case 'task':
      return 'Task';
    case 'appointment':
      return 'Appointment';
    case 'shopping_item':
      return 'Shopping item';
    case 'meal_plan':
      return 'Meal plan';
    case 'document':
      return 'Document';
    default:
      return 'Item';
  }
}

function recommendationPrimaryButtonLabel(rec: RecommendationItem): string {
  const ent = entityLabel(rec.entityType);
  switch (rec.action) {
    case 'create':
      if (rec.entityType === 'shopping_item') return 'Add item';
      if (rec.entityType === 'meal_plan') return 'Save meal plan';
      if (rec.entityType === 'document') return 'Create document';
      return `Create ${ent.toLowerCase()}`;
    case 'update':
      return `Update ${ent.toLowerCase()}`;
    case 'complete':
      return 'Mark complete';
    case 'delete':
      return 'Delete';
    default:
      return 'Apply';
  }
}

function recommendationAppliedLabel(rec: RecommendationItem): string {
  switch (rec.action) {
    case 'create':
      return 'Created';
    case 'update':
      return 'Updated';
    case 'complete':
      return 'Done';
    case 'delete':
      return 'Deleted';
    default:
      return 'Applied';
  }
}

function recommendationConfirmCopy(rec: RecommendationItem): { title: string; message: string; confirmStyle?: 'destructive' } {
  const ent = entityLabel(rec.entityType).toLowerCase();
  switch (rec.action) {
    case 'create':
      if (rec.entityType === 'document') {
        return {
          title: 'Create document?',
          message:
            'Add this document record to your household with the title and privacy setting from the assistant?',
        };
      }
      if (rec.entityType === 'meal_plan') {
        return {
          title: 'Save meal plan?',
          message: 'Create this meal plan for your household with the dates and meals from the assistant?',
        };
      }
      return {
        title: 'Create from suggestion?',
        message: `Create this ${ent} using the details from the assistant?`,
      };
    case 'update':
      return {
        title: 'Update item?',
        message: `Apply these changes to your ${ent}?`,
      };
    case 'complete':
      if (rec.entityType === 'task') {
        return {
          title: 'Complete task?',
          message: 'Mark this task as completed?',
        };
      }
      return {
        title: 'Complete item?',
        message: 'Mark this item as completed?',
      };
    case 'delete':
      return {
        title: 'Delete item?',
        message: `Delete this ${ent}? This cannot be undone.`,
        confirmStyle: 'destructive',
      };
    default:
      return { title: 'Apply recommendation?', message: 'Apply this suggestion?' };
  }
}

function extractClarifications(metadata: Record<string, unknown>): ClarificationPrompt[] {
  const raw = metadata.clarifications;
  if (!Array.isArray(raw)) return [];

  return raw
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const payload = item as Record<string, unknown>;
      const question = typeof payload.question === 'string' ? payload.question.trim() : '';
      const options = Array.isArray(payload.options)
        ? payload.options.filter((option): option is string => typeof option === 'string' && option.trim().length > 0)
        : [];

      if (!question || options.length === 0) return null;
      return { question, options };
    })
    .filter((item): item is ClarificationPrompt => item !== null);
}

function extractSuggestionsFromMetadata(metadata: unknown): {
  quickReplies: string[];
  taskSuggestions: string[];
  clarifications: ClarificationPrompt[];
  recommendations: RecommendationItem[];
  messageId?: string;
} {
  if (!metadata || typeof metadata !== 'object') {
    return { quickReplies: [], taskSuggestions: [], clarifications: [], recommendations: [] };
  }

  let payload = metadata as Record<string, unknown>;
  const innerData = payload.data;
  if (innerData && typeof innerData === 'object' && !Array.isArray(innerData)) {
    const d = innerData as Record<string, unknown>;
    if (Array.isArray(d.recommendations) || Array.isArray(d.clarifications) || d.message_id != null) {
      payload = { ...payload, ...d };
    }
  }
  const quickReplyKeys = ['quick_replies', 'suggested_questions', 'follow_up_questions', 'questions'];
  const taskSuggestionKeys = ['task_suggestions', 'tasks', 'recommendations', 'suggested_tasks'];
  const clarifications = extractClarifications(payload);
  const directQuickReplies = toTextArray(getArrayField(payload, quickReplyKeys));
  const rawRecommendations = Array.isArray(payload.recommendations) ? payload.recommendations : [];
  const recommendations: RecommendationItem[] = rawRecommendations.map((item, index) => {
    if (typeof item === 'string') {
      return { index, label: item, action: 'create' as const, entityType: 'other' as const };
    }

    if (!item || typeof item !== 'object') {
      return { index, label: `Recommendation ${index + 1}`, action: 'create' as const, entityType: 'other' as const };
    }

    const rec = recommendationRecordFields(item);
    const action = resolveRecommendationAction(rec);

    const typeCandidate =
      typeof rec.type === 'string'
        ? rec.type
        : typeof rec.entity_type === 'string'
          ? rec.entity_type
          : typeof rec.kind === 'string'
            ? rec.kind
            : '';
    const normalizedType = typeCandidate.toLowerCase();
    let entityType: RecommendationItem['entityType'] = 'other';
    if (normalizedType === 'task' || normalizedType.includes('task')) entityType = 'task';
    else if (
      normalizedType === 'shopping_item' ||
      normalizedType.includes('shopping_item') ||
      normalizedType === 'grocery' ||
      normalizedType.includes('grocery')
    ) {
      entityType = 'shopping_item';
    } else if (normalizedType === 'meal_plan' || normalizedType.includes('meal_plan')) entityType = 'meal_plan';
    else if (normalizedType.includes('appoint')) entityType = 'appointment';
    else if (normalizedType === 'document' || normalizedType.includes('document')) entityType = 'document';

    if (entityType === 'other' && Array.isArray(rec.meals) && rec.meals.length > 0) {
      const first = rec.meals[0];
      if (first && typeof first === 'object') {
        const fo = first as Record<string, unknown>;
        if (typeof fo.date === 'string' && typeof fo.title === 'string') {
          entityType = 'meal_plan';
        }
      }
    }

    const labelCandidates = ['title', 'name', 'text', 'content', 'summary', 'description'];
    let label = '';
    for (const key of labelCandidates) {
      const value = rec[key];
      if (typeof value === 'string' && value.trim()) {
        label = value.trim();
        break;
      }
    }
    if (!label) {
      const ent = entityLabel(entityType);
      const verb =
        action === 'create' ? 'Create' : action === 'update' ? 'Update' : action === 'complete' ? 'Complete' : 'Delete';
      label =
        entityType === 'other'
          ? `${verb} suggestion ${index + 1}`
          : `${verb} ${ent.toLowerCase()} ${index + 1}`;
    }

    if (entityType === 'meal_plan') {
      const start = typeof rec.starts_at === 'string' ? rec.starts_at.slice(0, 10) : '';
      const end = typeof rec.ends_at === 'string' ? rec.ends_at.slice(0, 10) : '';
      if (start && end) {
        label = formatMealPlanDateRange(start, end);
      } else if (Array.isArray(rec.meals)) {
        const ymds = rec.meals
          .map((m) =>
            m && typeof m === 'object' && typeof (m as Record<string, unknown>).date === 'string'
              ? String((m as Record<string, unknown>).date).slice(0, 10)
              : ''
          )
          .filter((d): d is string => Boolean(d))
          .sort();
        if (ymds.length > 0) {
          label = formatMealPlanDateRange(ymds[0], ymds[ymds.length - 1]);
        }
      }
    }

    const detail =
      entityType === 'meal_plan'
        ? buildMealPlanChatDetail(rec) ?? buildChatRecommendationDetail(rec)
        : buildChatRecommendationDetail(rec);

    return { index, label, action, entityType, detail };
  });

  const messageId = typeof payload.message_id === 'string' ? payload.message_id : undefined;

  return {
    quickReplies: Array.from(new Set(directQuickReplies)),
    taskSuggestions: toTextArray(getArrayField(payload, taskSuggestionKeys)),
    clarifications,
    recommendations,
    messageId,
  };
}

function buildClarificationDraft(clarifications: ClarificationPrompt[], selectedAnswers: Record<string, string>): string {
  const lines: string[] = [];

  clarifications.forEach((prompt) => {
    const selected = selectedAnswers[prompt.question];
    if (!selected) return;
    lines.push(`${prompt.question}: ${selected}`);
  });

  return lines.join('\n');
}

function formatRecordingSeconds(seconds: number): string {
  const mins = Math.floor(seconds / 60)
    .toString()
    .padStart(2, '0');
  const secs = (seconds % 60).toString().padStart(2, '0');
  return `${mins}:${secs}`;
}

type PendingVoiceDraft = {
  uri: string;
  durationSeconds: number;
  filename: string;
};

type VoiceSendRetryPayload = {
  audioStoragePath: string;
  audioOriginalFilename?: string;
  audioMimeType?: string;
  optimisticUserText: string;
  mealPlanId?: string | null;
  mealId?: string | null;
  /** Optional detail from the stream or HTTP error. */
  failureDetail?: string | null;
};

function TypingIndicator({ dotColor }: { dotColor: string }) {
  const a1 = useRef(new Animated.Value(0)).current;
  const a2 = useRef(new Animated.Value(0)).current;
  const a3 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const bounce = (v: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(v, {
            toValue: 1,
            duration: 280,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(v, {
            toValue: 0,
            duration: 280,
            easing: Easing.in(Easing.quad),
            useNativeDriver: true,
          }),
        ])
      );

    const loops = [bounce(a1, 0), bounce(a2, 120), bounce(a3, 240)];
    loops.forEach((animation) => animation.start());
    return () => loops.forEach((animation) => animation.stop());
  }, [a1, a2, a3]);

  const dotStyle = (anim: Animated.Value) => ({
    opacity: anim.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
    transform: [
      {
        translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [0, -5] }),
      },
    ],
  });

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 6 }}>
      {[a1, a2, a3].map((anim, i) => (
        <Animated.View
          key={i}
          style={[{ width: 7, height: 7, borderRadius: 4, backgroundColor: dotColor }, dotStyle(anim)]}
        />
      ))}
    </View>
  );
}

function AudioPlayButton({
  uri,
  iconColor,
  circleBackground,
  size = 22,
}: {
  uri: string;
  iconColor: string;
  circleBackground: string;
  size?: number;
}) {
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);

  const toggle = useCallback(() => {
    if (status.playing) {
      player.pause();
      return;
    }
    if (status.duration > 0 && status.currentTime >= status.duration - 0.05) {
      void player.seekTo(0);
    }
    player.play();
  }, [player, status.playing, status.currentTime, status.duration]);

  return (
    <Pressable
      onPress={toggle}
      style={{
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: circleBackground,
        alignItems: 'center',
        justifyContent: 'center',
      }}>
      <MaterialIcons name={status.playing ? 'pause' : 'play-arrow'} size={size} color={iconColor} />
    </Pressable>
  );
}

export default function AssistantScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const markdownStyles = useMemo(() => makeMarkdownStyles(theme), [theme]);
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  /** RN %-maxWidth + markdown flex rows often mis-measure; cap assistant text to explicit px width. */
  const assistantBubbleMaxWidth = useMemo(() => {
    const chrome = spacing.sm * 2 + spacing.md * 2 + insets.left + insets.right;
    const contentW = Math.max(220, windowWidth - chrome);
    return Math.floor(contentW * 0.88);
  }, [windowWidth, insets.left, insets.right]);
  const { householdId } = useAuth();
  const { isSubscribed, backendLoaded } = useSubscription();
  const params = useLocalSearchParams<{
    transcript?: string;
    auto?: string | string[];
    mealPlanId?: string;
    /** Meal-scoped grocery assistant (use with `navPlanId`; do not set `mealPlanId` here). */
    groceryMealId?: string;
    navPlanId?: string;
    fresh?: string;
    session?: string;
  }>();
  const transcriptAppliedRef = useRef<string | null>(null);
  const mealPlanSessionHandledRef = useRef<string | null>(null);
  const mealPlanBootstrapInFlightRef = useRef(false);
  const mealGrocerySessionHandledRef = useRef<string | null>(null);
  const mealGroceryBootstrapInFlightRef = useRef(false);
  const mealPlanBootReq = useRequestGeneration();
  const mealGroceryBootReq = useRequestGeneration();
  /** Drop stale thread payloads if `loadLatestConversation` is triggered again while requests are in flight. */
  const conversationLoadGenRef = useRef(0);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isSending, setIsSending] = useState(false);
  /** True while voice draft is uploading / being sent (before `isSending` turns on). Prevents double taps on Send. */
  const [sendingVoice, setSendingVoice] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [quickReplies, setQuickReplies] = useState<string[]>([]);
  const [taskSuggestions, setTaskSuggestions] = useState<string[]>([]);
  const [clarifications, setClarifications] = useState<ClarificationPrompt[]>([]);
  const [selectedClarificationAnswers, setSelectedClarificationAnswers] = useState<Record<string, string>>({});
  const [recommendations, setRecommendations] = useState<RecommendationItem[]>([]);
  const [recommendationMessageId, setRecommendationMessageId] = useState<string | null>(null);
  const [acceptedRecommendationMap, setAcceptedRecommendationMap] = useState<Record<string, boolean>>({});
  const [acceptingRecommendationIndex, setAcceptingRecommendationIndex] = useState<number | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [pendingVoiceDraft, setPendingVoiceDraft] = useState<PendingVoiceDraft | null>(null);
  /** After a failed voice send, same uploaded `audio_storage_path` can be retried without re-recording. */
  const [voiceSendRetry, setVoiceSendRetry] = useState<VoiceSendRetryPayload | null>(null);
  /** When set, user opened the assistant from a meal plan and can jump back to that plan. */
  const [mealPlanReturnId, setMealPlanReturnId] = useState<string | null>(null);
  /** When set, user opened grocery assistant from a meal detail screen. */
  const [mealGroceryReturn, setMealGroceryReturn] = useState<{ mealId: string; planId: string } | null>(null);
  const scrollRef = useRef<ScrollView | null>(null);
  /** `y` of each message row within the scroll content (from `onLayout`), for anchoring long assistant replies at the top. */
  const messageLayoutYRef = useRef<Record<string, number>>({});
  const recordingLimitIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopRecordingInFlightRef = useRef(false);
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(audioRecorder, 250);

  const clearRecordingLimitInterval = useCallback(() => {
    if (!recordingLimitIntervalRef.current) return;
    clearInterval(recordingLimitIntervalRef.current);
    recordingLimitIntervalRef.current = null;
  }, []);

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    });
  }, []);

  const scrollToAssistantMessageTop = useCallback((messageId: string, animated = true) => {
    requestAnimationFrame(() => {
      const y = messageLayoutYRef.current[messageId];
      if (y === undefined || !scrollRef.current) return;
      const inset = 8;
      scrollRef.current.scrollTo({ y: Math.max(0, y - inset), animated });
    });
  }, []);

  useEffect(() => {
    void (async () => {
      const raw = await getStoredValue(ACCEPTED_RECOMMENDATIONS_KEY);
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw) as Record<string, boolean>;
        setAcceptedRecommendationMap(parsed);
      } catch {
        // Ignore malformed persisted state.
      }
    })();
  }, []);

  useEffect(() => {
    void setStoredValue(ACCEPTED_RECOMMENDATIONS_KEY, JSON.stringify(acceptedRecommendationMap));
  }, [acceptedRecommendationMap]);

  useFocusEffect(
    useCallback(() => {
      const raw = params.transcript;
      const next =
        typeof raw === 'string' ? raw : Array.isArray(raw) ? (raw[0] ?? '') : '';
      const trimmed = next.trim();
      if (!trimmed) return;
      if (transcriptAppliedRef.current === trimmed) return;
      transcriptAppliedRef.current = trimmed;
      setDraft((prev) => (prev.trim() ? prev : trimmed));
    }, [params.transcript])
  );

  const loadLatestConversation = useCallback(async (opts?: {
    asRefresh?: boolean;
    silent?: boolean;
  }): Promise<ChatMessage[] | null> => {
    const asRefresh = opts?.asRefresh ?? false;
    const silent = opts?.silent ?? false;
    const gen = ++conversationLoadGenRef.current;
    try {
      if (!silent) {
        if (asRefresh) setRefreshing(true);
        else setIsLoading(true);
      }
      if (gen === conversationLoadGenRef.current) {
        setErrorMessage(null);
      }
      const threads = await listConversations(20);
      if (gen !== conversationLoadGenRef.current) return null;
      const latest = threads[0];
      if (!latest) {
        if (gen !== conversationLoadGenRef.current) return null;
        setConversationId(null);
        setMessages([]);
        setQuickReplies([]);
        setTaskSuggestions([]);
        setClarifications([]);
        setSelectedClarificationAnswers({});
        setRecommendations([]);
        setRecommendationMessageId(null);
        return [];
      }

      if (gen !== conversationLoadGenRef.current) return null;
      setConversationId(latest.id);
      const fullThread = latest.messages.length > 0 ? latest : await getConversation(latest.id);
      if (gen !== conversationLoadGenRef.current) return null;
      setMessages(fullThread.messages);

      const latestAssistant = [...fullThread.messages].reverse().find((item) => item.role === 'assistant');
      const suggestionSet = extractSuggestionsFromMetadata(latestAssistant?.metadata);
      setQuickReplies(suggestionSet.quickReplies);
      setTaskSuggestions(suggestionSet.taskSuggestions);
      setClarifications(suggestionSet.clarifications);
      setSelectedClarificationAnswers({});
      setRecommendations(suggestionSet.recommendations);
      setRecommendationMessageId(latestAssistant?.id ?? suggestionSet.messageId ?? null);
      return fullThread.messages;
    } catch (error) {
      if (gen !== conversationLoadGenRef.current) return null;
      const message = error instanceof Error ? error.message : 'Failed to load assistant conversation.';
      setErrorMessage(message);
      return null;
    } finally {
      if (!silent && gen === conversationLoadGenRef.current) {
        if (asRefresh) setRefreshing(false);
        else setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const mealPlanId = normalizeRouteParam(params.mealPlanId);
    const groceryMealId = normalizeRouteParam(params.groceryMealId);
    const fresh = normalizeRouteParam(params.fresh);
    const sessionNonce = normalizeRouteParam(params.session);
    if (mealPlanId && fresh === '1' && sessionNonce) {
      return;
    }
    if (groceryMealId && fresh === '1' && sessionNonce) {
      return;
    }
    if (mealPlanBootstrapInFlightRef.current) {
      return;
    }
    if (mealGroceryBootstrapInFlightRef.current) {
      return;
    }
    void loadLatestConversation();
  }, [loadLatestConversation, params.mealPlanId, params.groceryMealId, params.fresh, params.session]);

  const orderedMessages = useMemo(() => {
    return [...messages].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }, [messages]);

  /** After a user send → bottom; while assistant shell is empty → bottom; once assistant has text → top of that bubble. */
  const applyScrollForThread = useCallback(() => {
    /** Voice draft / retry card is below the thread — scroll to end so actions are visible. */
    if (pendingVoiceDraft || voiceSendRetry) {
      InteractionManager.runAfterInteractions(() => {
        scrollToBottom();
        setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 150);
      });
      return;
    }
    if (orderedMessages.length === 0) return;
    const last = orderedMessages[orderedMessages.length - 1];
    if (last.role === 'user') {
      scrollToBottom();
      return;
    }
    if (last.role === 'assistant') {
      const assistantTypingShell = isSending && (!last.content || !last.content.trim());
      if (assistantTypingShell) {
        scrollToBottom();
        return;
      }
      if (last.content?.trim()) {
        const y = messageLayoutYRef.current[last.id];
        if (y !== undefined) {
          scrollToAssistantMessageTop(last.id);
        } else {
          scrollToBottom();
        }
        return;
      }
    }
    scrollToBottom();
  }, [pendingVoiceDraft, voiceSendRetry, orderedMessages, isSending, scrollToAssistantMessageTop, scrollToBottom]);

  useEffect(() => {
    applyScrollForThread();
  }, [
    isSending,
    orderedMessages,
    quickReplies,
    taskSuggestions,
    clarifications,
    recommendations,
    pendingVoiceDraft,
    voiceSendRetry,
    applyScrollForThread,
  ]);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (event) => {
      const nextHeight = event.endCoordinates?.height ?? 0;
      setKeyboardHeight(Math.max(0, nextHeight));
      requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [scrollToBottom]);

  useEffect(() => {
    return () => {
      clearRecordingLimitInterval();
      if (audioRecorder.isRecording) {
        void audioRecorder.stop();
      }
    };
  }, [audioRecorder, clearRecordingLimitInterval]);

  const sendMessageWithStream = useCallback(
    async (input: {
      optimisticUserText: string;
      message?: string;
      audioStoragePath?: string;
      audioOriginalFilename?: string;
      audioMimeType?: string;
      imageStoragePath?: string;
      /** Local `file://` URI for instant thumbnail until the server returns `image_url`. */
      localImageUri?: string;
      mealPlanId?: string | null;
      mealId?: string | null;
      /** When `null`, start or continue the thread the API assigns; avoids stale state right after `setConversationId(null)`. */
      conversationIdOverride?: string | null;
    }) => {
      if (isSending) return;
      const trimmed = input.message?.trim();
      if (!trimmed && !input.audioStoragePath && !input.imageStoragePath) return;

      const conversationIdForRequest =
        input.conversationIdOverride !== undefined ? input.conversationIdOverride : conversationId;

      const optimisticMessage: ChatMessage = {
        id: `local-${Date.now()}`,
        role: 'user',
        content: input.optimisticUserText,
        imageUrl: input.localImageUri ?? null,
        createdAt: new Date().toISOString(),
      };
      const streamingAssistantId = `stream-assistant-${Date.now()}`;
      const streamingAssistantMessage: ChatMessage = {
        id: streamingAssistantId,
        role: 'assistant',
        content: '',
        createdAt: new Date().toISOString(),
      };

      const streamOutcome = {
        hadAudio: Boolean(input.audioStoragePath),
        assistantHasContent: false,
        streamError: null as string | null,
        transcriptionFailed: false,
      };

      try {
        setIsSending(true);
        setErrorMessage(null);
        setVoiceSendRetry(null);
        setDraft('');
        setQuickReplies([]);
        setTaskSuggestions([]);
        setClarifications([]);
        setSelectedClarificationAnswers({});
        setRecommendations([]);
        setRecommendationMessageId(null);
        setMessages((prev) => [...prev, optimisticMessage, streamingAssistantMessage]);
        await sendChatMessageStream({
          message: trimmed,
          audioStoragePath: input.audioStoragePath,
          audioOriginalFilename: input.audioOriginalFilename,
          audioMimeType: input.audioMimeType,
          imageStoragePath: input.imageStoragePath,
          conversationId: conversationIdForRequest,
          mealPlanId: input.mealPlanId ?? null,
          mealId: input.mealId ?? null,
          onEvent: (event: ChatStreamEvent) => {
            if (isFirebaseLoggingEnabled()) {
              console.log('[assistant][stream-event]', event.event, event.data);
            }

            if (event.event === 'error') {
              const errMsg = extractStreamErrorMessage(event.data) ?? 'Something went wrong.';
              streamOutcome.streamError = errMsg;
              scrollToBottom();
              return;
            }

            if (event.event === 'text_start') {
              const serverImageUrl = extractStreamImageUrl(event.data);
              const initialText = extractStreamText(event.data);
              if (streamOutcome.hadAudio) {
                const tFail = extractTranscriptionFailureHint(event.data);
                if (tFail) {
                  streamOutcome.transcriptionFailed = true;
                  streamOutcome.streamError = streamOutcome.streamError ?? tFail;
                }
              }
              if (initialText) {
                streamOutcome.assistantHasContent = true;
              }
              setMessages((prev) => {
                let next = prev.map((m) => ({ ...m }));
                if (serverImageUrl && next.length >= 2) {
                  const userIdx = next.length - 2;
                  if (next[userIdx]?.role === 'user') {
                    next[userIdx] = { ...next[userIdx], imageUrl: serverImageUrl };
                  }
                }
                if (initialText) {
                  next = next.map((item) =>
                    item.id === streamingAssistantId ? { ...item, content: initialText } : item
                  );
                }
                return next;
              });
              if (initialText) {
                scrollToAssistantMessageTop(streamingAssistantId, false);
              } else {
                scrollToBottom();
              }
              return;
            }

            if (event.event === 'text_delta') {
              const delta = extractStreamText(event.data);
              if (!delta) return;
              streamOutcome.assistantHasContent = true;
              setMessages((prev) =>
                prev.map((item) => (item.id === streamingAssistantId ? { ...item, content: `${item.content}${delta}` } : item))
              );
              scrollToAssistantMessageTop(streamingAssistantId, false);
              return;
            }

            if (event.event === 'text_end') {
              const finalText = extractStreamText(event.data);
              if (finalText) {
                streamOutcome.assistantHasContent = true;
              }
              if (!finalText) return;
              setMessages((prev) =>
                prev.map((item) => (item.id === streamingAssistantId ? { ...item, content: finalText } : item))
              );
              scrollToAssistantMessageTop(streamingAssistantId, true);
              return;
            }

            if (event.event === 'metadata') {
              const suggestionSet = extractSuggestionsFromMetadata(event.data);
              if (suggestionSet.quickReplies.length > 0) {
                setQuickReplies(suggestionSet.quickReplies);
              }
              if (suggestionSet.taskSuggestions.length > 0) {
                setTaskSuggestions(suggestionSet.taskSuggestions);
              }
              if (suggestionSet.clarifications.length > 0) {
                setClarifications(suggestionSet.clarifications);
                setSelectedClarificationAnswers({});
              }
              if (suggestionSet.recommendations.length > 0) {
                setRecommendations(suggestionSet.recommendations);
              }
              if (suggestionSet.messageId) {
                setRecommendationMessageId(suggestionSet.messageId);
              }
              scrollToAssistantMessageTop(streamingAssistantId, false);
            }
          },
        });

        const audioOnly =
          Boolean(input.audioStoragePath) && !trimmed && !input.imageStoragePath?.trim();
        const streamFailed =
          streamOutcome.streamError != null || streamOutcome.transcriptionFailed;
        const emptyAssistantAfterAudio =
          audioOnly && !streamOutcome.assistantHasContent && !streamFailed;

        const loaded = await loadLatestConversation({ silent: true });
        const lastAssistant = loaded
          ? [...loaded].reverse().find((item) => item.role === 'assistant')
          : null;
        const serverHasAssistantReply = Boolean(lastAssistant?.content?.trim());

        if (audioOnly && (streamFailed || emptyAssistantAfterAudio) && !serverHasAssistantReply) {
          setVoiceSendRetry({
            audioStoragePath: input.audioStoragePath!,
            audioOriginalFilename: input.audioOriginalFilename,
            audioMimeType: input.audioMimeType,
            optimisticUserText: input.optimisticUserText,
            mealPlanId: input.mealPlanId ?? null,
            mealId: input.mealId ?? null,
            failureDetail: streamOutcome.streamError,
          });
          setErrorMessage(null);
        }
      } catch (error) {
        setMessages((prev) => prev.filter((item) => item.id !== streamingAssistantId));
        const message = chatErrorMessage(error);
        if (input.audioStoragePath) {
          setVoiceSendRetry({
            audioStoragePath: input.audioStoragePath,
            audioOriginalFilename: input.audioOriginalFilename,
            audioMimeType: input.audioMimeType,
            optimisticUserText: input.optimisticUserText,
            mealPlanId: input.mealPlanId ?? null,
            mealId: input.mealId ?? null,
            failureDetail: message,
          });
          setErrorMessage(null);
        } else {
          setErrorMessage(message);
        }
      } finally {
        setIsSending(false);
      }
    },
    [conversationId, isSending, loadLatestConversation, scrollToBottom, scrollToAssistantMessageTop]
  );

  const retryVoiceSend = useCallback(async () => {
    if (!voiceSendRetry || isSending || sendingVoice) return;
    const payload = voiceSendRetry;
    await sendMessageWithStream({
      optimisticUserText: payload.optimisticUserText,
      audioStoragePath: payload.audioStoragePath,
      audioOriginalFilename: payload.audioOriginalFilename,
      audioMimeType: payload.audioMimeType,
      mealPlanId: payload.mealPlanId ?? undefined,
      mealId: payload.mealId ?? undefined,
    });
  }, [voiceSendRetry, isSending, sendingVoice, sendMessageWithStream]);

  useFocusEffect(
    useCallback(() => {
      const mealPlanId = normalizeRouteParam(params.mealPlanId);
      const groceryMealId = normalizeRouteParam(params.groceryMealId);
      const fresh = normalizeRouteParam(params.fresh);
      const auto = normalizeRouteParam(params.auto);
      const sessionNonce = normalizeRouteParam(params.session);

      if (groceryMealId) {
        return;
      }

      if (!mealPlanId || fresh !== '1' || !sessionNonce) {
        return;
      }

      const dedupeKey = `${mealPlanId}|${auto}|${sessionNonce}`;
      if (mealPlanSessionHandledRef.current === dedupeKey) {
        return;
      }

      mealPlanBootstrapInFlightRef.current = true;
      const bootGen = mealPlanBootReq.next();

      void (async () => {
        setConversationId(null);
        setMessages([]);
        setQuickReplies([]);
        setTaskSuggestions([]);
        setClarifications([]);
        setSelectedClarificationAnswers({});
        setRecommendations([]);
        setRecommendationMessageId(null);
        setErrorMessage(null);
        setDraft('');
        setPendingVoiceDraft(null);
        setVoiceSendRetry(null);
        setIsLoading(true);
        setMealPlanReturnId(mealPlanId);
        setMealGroceryReturn(null);

        try {
          const planRow = await getMealPlan(mealPlanId);
          if (!mealPlanBootReq.isCurrent(bootGen)) return;
          const prompt = buildMealPlanAssistantPrompt(planRow);
          const shouldAutoSend = auto === '1' || auto === 'true';
          if (shouldAutoSend && prompt.trim()) {
            await sendMessageWithStream({
              message: prompt,
              optimisticUserText: 'Help plan this meal plan',
              mealPlanId,
              conversationIdOverride: null,
            });
          } else {
            setDraft(prompt);
          }
          if (mealPlanBootReq.isCurrent(bootGen)) {
            mealPlanSessionHandledRef.current = dedupeKey;
          }
        } catch (error) {
          if (mealPlanBootReq.isCurrent(bootGen)) {
            setErrorMessage(error instanceof Error ? error.message : 'Could not open meal plan assistant.');
          }
        } finally {
          mealPlanBootstrapInFlightRef.current = false;
          if (mealPlanBootReq.isCurrent(bootGen)) {
            setIsLoading(false);
            router.setParams({
              mealPlanId: undefined,
              fresh: undefined,
              auto: undefined,
              session: undefined,
            });
          }
        }
      })();

      return () => {
        mealPlanBootReq.next();
      };
    }, [params.mealPlanId, params.groceryMealId, params.fresh, params.auto, params.session, sendMessageWithStream])
  );

  useFocusEffect(
    useCallback(() => {
      const groceryMealId = normalizeRouteParam(params.groceryMealId);
      const navPlanId = normalizeRouteParam(params.navPlanId);
      const fresh = normalizeRouteParam(params.fresh);
      const auto = normalizeRouteParam(params.auto);
      const sessionNonce = normalizeRouteParam(params.session);

      if (!groceryMealId || !navPlanId || fresh !== '1' || !sessionNonce) {
        return;
      }

      const dedupeKey = `grocery|${groceryMealId}|${navPlanId}|${auto}|${sessionNonce}`;
      if (mealGrocerySessionHandledRef.current === dedupeKey) {
        return;
      }

      mealGroceryBootstrapInFlightRef.current = true;
      const bootGen = mealGroceryBootReq.next();

      void (async () => {
        setConversationId(null);
        setMessages([]);
        setQuickReplies([]);
        setTaskSuggestions([]);
        setClarifications([]);
        setSelectedClarificationAnswers({});
        setRecommendations([]);
        setRecommendationMessageId(null);
        setErrorMessage(null);
        setDraft('');
        setPendingVoiceDraft(null);
        setVoiceSendRetry(null);
        setIsLoading(true);
        setMealPlanReturnId(null);
        setMealGroceryReturn({ mealId: groceryMealId, planId: navPlanId });

        try {
          const planRow = await getMealPlan(navPlanId);
          if (!mealGroceryBootReq.isCurrent(bootGen)) return;
          const mealRow = planRow.meals.find((m) => m.id === groceryMealId);
          if (!mealRow) {
            if (mealGroceryBootReq.isCurrent(bootGen)) {
              setErrorMessage('That meal is no longer on this plan.');
            }
            return;
          }
          const prompt = buildMealGroceryAssistantPrompt(mealRow, planRow);
          const shouldAutoSend = auto === '1' || auto === 'true';
          if (shouldAutoSend && prompt.trim()) {
            await sendMessageWithStream({
              message: prompt,
              optimisticUserText: 'Help me build a grocery list for this meal',
              mealId: groceryMealId,
              conversationIdOverride: null,
            });
          } else {
            setDraft(prompt);
          }
          if (mealGroceryBootReq.isCurrent(bootGen)) {
            mealGrocerySessionHandledRef.current = dedupeKey;
          }
        } catch (error) {
          if (mealGroceryBootReq.isCurrent(bootGen)) {
            setErrorMessage(error instanceof Error ? error.message : 'Could not open grocery assistant.');
          }
        } finally {
          mealGroceryBootstrapInFlightRef.current = false;
          if (mealGroceryBootReq.isCurrent(bootGen)) {
            setIsLoading(false);
            router.setParams({
              groceryMealId: undefined,
              navPlanId: undefined,
              fresh: undefined,
              auto: undefined,
              session: undefined,
            });
          }
        }
      })();

      return () => {
        mealGroceryBootReq.next();
      };
    }, [params.groceryMealId, params.navPlanId, params.fresh, params.auto, params.session, sendMessageWithStream])
  );

  async function handleSendMessage() {
    if (isSending || sendingVoice) return;
    const text = draft.trim();
    if (!text) return;
    await sendMessageWithStream({
      message: text,
      optimisticUserText: text,
    });
  }

  const sendAssistantPickedImage = useCallback(
    async (asset: ImagePicker.ImagePickerAsset) => {
      const uri = asset.uri;
      const filename =
        asset.fileName?.replace(/^.*[/\\]/, '').replace(/^\s+|\s+$/g, '') ||
        `photo-${Date.now()}.jpg`;
      const contentType = asset.mimeType && asset.mimeType.length > 0 ? asset.mimeType : 'image/jpeg';
      const prefix = householdId ?? 'local';
      /** Storage API allows only paths matching ^(documents|audio)/ — not chat/. */
      const uploadPath = `documents/chat/${prefix}/${filename}`;
      const upload = await createUploadUrl({ path: uploadPath, contentType });
      await uploadFileToPresignedUrl({
        url: upload.url,
        headers: upload.headers,
        fileUri: uri,
        contentType,
      });
      await sendMessageWithStream({
        message: 'What do you see in this image? What should I do next?',
        imageStoragePath: upload.path,
        optimisticUserText: '📷 Photo',
        localImageUri: uri,
      });
    },
    [householdId, sendMessageWithStream]
  );

  const handleCameraPress = useCallback(async () => {
    if (isSending || sendingVoice || recorderState.isRecording) return;

    const afterInteractions = async () => {
      await new Promise<void>((resolve) => {
        InteractionManager.runAfterInteractions(() => resolve());
      });
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });
    };

    const openCamera = async () => {
      try {
        setErrorMessage(null);
        const cameraExisting = await ImagePicker.getCameraPermissionsAsync();
        const cameraResult = cameraExisting.granted
          ? cameraExisting
          : await ImagePicker.requestCameraPermissionsAsync();
        if (!cameraResult.granted) {
          Alert.alert(
            'Camera permission needed',
            `${APP_DISPLAY_NAME} needs camera access to take a photo. You can enable it in system settings.`,
            [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Settings', onPress: () => void Linking.openSettings() },
            ]
          );
          return;
        }

        if (Platform.OS === 'android') {
          const libExisting = await ImagePicker.getMediaLibraryPermissionsAsync(false);
          if (!libExisting.granted) {
            await ImagePicker.requestMediaLibraryPermissionsAsync(false);
          }
        }

        await afterInteractions();
        const result = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          quality: 0.85,
          allowsEditing: false,
        });
        if (result.canceled || !result.assets?.[0]) return;
        await sendAssistantPickedImage(result.assets[0]);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Could not use the camera.';
        setErrorMessage(message);
      }
    };

    const openLibrary = async () => {
      try {
        setErrorMessage(null);
        const permExisting = await ImagePicker.getMediaLibraryPermissionsAsync();
        const perm = permExisting.granted
          ? permExisting
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          Alert.alert(
            'Photos permission needed',
            `${APP_DISPLAY_NAME} needs access to your photo library to choose an image. You can enable it in system settings.`,
            [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Settings', onPress: () => void Linking.openSettings() },
            ]
          );
          return;
        }

        await afterInteractions();
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 0.85,
          allowsEditing: false,
          allowsMultipleSelection: false,
        });
        if (result.canceled || !result.assets?.[0]) return;
        await sendAssistantPickedImage(result.assets[0]);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Could not open your photo library.';
        setErrorMessage(message);
      }
    };

    if (Platform.OS === 'web') {
      try {
        await openLibrary();
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Could not choose a photo.';
        setErrorMessage(message);
      }
      return;
    }

    Alert.alert('Add photo', 'Take a new photo or choose one from your library.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Photo library', onPress: () => void openLibrary() },
      { text: 'Take photo', onPress: () => void openCamera() },
    ]);
  }, [isSending, sendingVoice, recorderState.isRecording, sendAssistantPickedImage]);

  const finishRecordingToDraft = useCallback(
    async (reason: 'manual' | 'limit') => {
      if (stopRecordingInFlightRef.current) return;
      if (!audioRecorder.isRecording) return;

      stopRecordingInFlightRef.current = true;
      clearRecordingLimitInterval();

      try {
        const statusBeforeStop = audioRecorder.getStatus();
        await audioRecorder.stop();
        const uri = audioRecorder.uri;
        const durationMillis = statusBeforeStop.durationMillis > 0 ? statusBeforeStop.durationMillis : 1000;
        const durationSeconds = Math.max(1, Math.ceil(durationMillis / 1000));

        if (!uri) {
          throw new Error('Recording file is unavailable.');
        }

        const filename = `voice-${Date.now()}.m4a`;
        setPendingVoiceDraft({ uri, durationSeconds, filename });

        if (reason === 'limit') {
          Alert.alert('Maximum length', 'Recording stopped at 2 minutes. Preview, delete, or send when you are ready.');
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to save recording.';
        setErrorMessage(message);
      } finally {
        stopRecordingInFlightRef.current = false;
        try {
          await setAudioModeAsync({
            allowsRecording: false,
            playsInSilentMode: true,
          });
        } catch {
          // no-op
        }
      }
    },
    [audioRecorder, clearRecordingLimitInterval]
  );

  const sendVoiceDraft = useCallback(async () => {
    if (!pendingVoiceDraft || isSending || sendingVoice) return;
    const draft = pendingVoiceDraft;
    const mimeType = 'audio/m4a';

    try {
      setSendingVoice(true);
      setErrorMessage(null);
      const uploadPath = `audio/${draft.filename}`;
      const upload = await createUploadUrl({
        path: uploadPath,
        contentType: mimeType,
      });
      await uploadFileToPresignedUrl({
        url: upload.url,
        headers: upload.headers,
        fileUri: draft.uri,
        contentType: mimeType,
      });

      // Hide draft as soon as upload succeeds so it is not shown while the assistant streams.
      setPendingVoiceDraft(null);

      await sendMessageWithStream({
        optimisticUserText: `Voice message (${formatRecordingSeconds(draft.durationSeconds)})`,
        audioStoragePath: upload.path,
        audioOriginalFilename: draft.filename,
        audioMimeType: mimeType,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to send voice message.';
      setErrorMessage(message);
    } finally {
      setSendingVoice(false);
    }
  }, [isSending, sendingVoice, pendingVoiceDraft, sendMessageWithStream]);

  const startRecording = useCallback(async () => {
    if (isSending || sendingVoice || audioRecorder.isRecording) return;
    try {
      setErrorMessage(null);
      const currentPermission = await getRecordingPermissionsAsync();
      const permission = currentPermission.granted ? currentPermission : await requestRecordingPermissionsAsync();

      if (!permission.granted) {
        Alert.alert('Microphone permission needed', 'Please allow microphone access to send voice messages.');
        return;
      }

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });

      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();

      clearRecordingLimitInterval();
      recordingLimitIntervalRef.current = setInterval(() => {
        const status = audioRecorder.getStatus();
        if (status.isRecording && status.durationMillis >= MAX_RECORDING_SECONDS * 1000) {
          void finishRecordingToDraft('limit');
        }
      }, 400);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to start recording.';
      setErrorMessage(message);
      clearRecordingLimitInterval();
    }
  }, [audioRecorder, clearRecordingLimitInterval, finishRecordingToDraft, isSending, sendingVoice]);

  const handleRecordPress = useCallback(async () => {
    try {
      if (audioRecorder.isRecording) {
        await finishRecordingToDraft('manual');
        return;
      }
      if (pendingVoiceDraft) {
        Alert.alert('Discard recording?', 'Discard the current voice message and record a new one?', [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: () => {
              setPendingVoiceDraft(null);
              void startRecording();
            },
          },
        ]);
        return;
      }
      await startRecording();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to access microphone.';
      setErrorMessage(message);
    }
  }, [audioRecorder, finishRecordingToDraft, pendingVoiceDraft, startRecording]);

  const handleRecordPressRef = useRef(handleRecordPress);
  handleRecordPressRef.current = handleRecordPress;
  const handleCameraPressRef = useRef(handleCameraPress);
  handleCameraPressRef.current = handleCameraPress;

  /**
   * Deep-link style `auto` param: run mic or camera after the screen is ready.
   * Do NOT call `router.setParams` before the delayed callback — clearing `auto` re-runs this
   * effect and the cleanup would `clearTimeout`, so record/camera never fired.
   */
  useEffect(() => {
    const auto = normalizeRouteParam(params.auto);
    if (auto !== 'record' && auto !== 'camera') return;
    if (isLoading) return;

    if (backendLoaded && !isSubscribed) {
      router.setParams({ auto: undefined });
      Alert.alert(
        'Garaa+',
        'The AI assistant is included with Garaa+. Subscribe to unlock it for your household.',
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'View plans', onPress: () => router.push({ pathname: '/subscribe', params: { feature: 'assistant' } }) },
        ],
      );
      return;
    }

    const delay = Platform.OS === 'ios' ? 500 : 350;
    const t = setTimeout(() => {
      void InteractionManager.runAfterInteractions(() => {
        if (auto === 'record') {
          void handleRecordPressRef.current();
        } else {
          void handleCameraPressRef.current();
        }
        router.setParams({ auto: undefined });
      });
    }, delay);

    return () => clearTimeout(t);
  }, [isLoading, params.auto, backendLoaded, isSubscribed]);

  async function handleAcceptRecommendation(rec: RecommendationItem) {
    if (!recommendationMessageId || acceptingRecommendationIndex !== null) {
      return;
    }
    const recommendationKey = `${recommendationMessageId}:${rec.index}`;
    if (acceptedRecommendationMap[recommendationKey]) {
      return;
    }

    const confirm = recommendationConfirmCopy(rec);
    Alert.alert(confirm.title, confirm.message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: rec.action === 'delete' ? 'Delete' : 'Apply',
        ...(confirm.confirmStyle ? { style: confirm.confirmStyle } : {}),
        onPress: async () => {
          try {
            setAcceptingRecommendationIndex(rec.index);
            await acceptChatRecommendations({
              messageId: recommendationMessageId,
              indices: [rec.index],
            });
            setAcceptedRecommendationMap((prev) => ({
              ...prev,
              [recommendationKey]: true,
            }));
          } catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to apply recommendation.';
            Alert.alert('Unable to apply recommendation', message);
          } finally {
            setAcceptingRecommendationIndex(null);
          }
        },
      },
    ]);
  }

  function startNewConversation() {
    setConversationId(null);
    setMessages([]);
    setQuickReplies([]);
    setTaskSuggestions([]);
    setClarifications([]);
    setSelectedClarificationAnswers({});
    setRecommendations([]);
    setRecommendationMessageId(null);
    setErrorMessage(null);
    setDraft('');
    setPendingVoiceDraft(null);
    setVoiceSendRetry(null);
    setMealPlanReturnId(null);
    setMealGroceryReturn(null);
    transcriptAppliedRef.current = null;
    mealPlanSessionHandledRef.current = null;
    mealPlanBootstrapInFlightRef.current = false;
    mealGrocerySessionHandledRef.current = null;
    mealGroceryBootstrapInFlightRef.current = false;
    setIsLoading(false);
  }

  function goBackToMealPlan() {
    if (!mealPlanReturnId) return;
    const id = mealPlanReturnId;
    setMealPlanReturnId(null);
    router.push(`/meal-plan/${id}`);
  }

  function goBackToMeal() {
    if (!mealGroceryReturn) return;
    const { mealId, planId } = mealGroceryReturn;
    setMealGroceryReturn(null);
    router.push(`/meal/${planId}/${mealId}`);
  }

  function handleClarificationOptionSelect(question: string, option: string) {
    setSelectedClarificationAnswers((prev) => {
      const next = {
        ...prev,
        [question]: option,
      };
      setDraft(buildClarificationDraft(clarifications, next));
      return next;
    });
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <View style={styles.content}>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.title}>{APP_DISPLAY_NAME}</Text>
            <Text style={styles.subtitle}>online · household assistant</Text>
          </View>
          <View style={styles.headerRight}>
            <Pressable onPress={startNewConversation} style={styles.newChatButton}>
              <MaterialIcons name="add-comment" size={14} color="#111827" />
              <Text style={styles.newChatText}>New</Text>
            </Pressable>
            <View style={styles.avatar}>
              <Text style={styles.avatarLabel}>R</Text>
            </View>
          </View>
        </View>

        {mealGroceryReturn ? (
          <Pressable
            onPress={goBackToMeal}
            style={styles.mealPlanBackBar}
            accessibilityRole="button"
            accessibilityLabel="Back to meal">
            <MaterialIcons name="restaurant" size={18} color="#111827" />
            <Text style={styles.mealPlanBackBarText}>Back to meal</Text>
            <MaterialIcons name="chevron-right" size={20} color="#374151" />
          </Pressable>
        ) : mealPlanReturnId ? (
          <Pressable
            onPress={goBackToMealPlan}
            style={styles.mealPlanBackBar}
            accessibilityRole="button"
            accessibilityLabel="Back to meal plan">
            <MaterialIcons name="restaurant-menu" size={18} color="#111827" />
            <Text style={styles.mealPlanBackBarText}>Back to meal plan</Text>
            <MaterialIcons name="chevron-right" size={20} color="#374151" />
          </Pressable>
        ) : null}

        <ScrollView
          ref={scrollRef}
          style={styles.messagesScroll}
          contentContainerStyle={styles.messagesContent}
          keyboardShouldPersistTaps="handled"
          removeClippedSubviews={false}
          onContentSizeChange={() => {
            requestAnimationFrame(() => applyScrollForThread());
          }}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadLatestConversation({ asRefresh: true })}
              tintColor={theme.textSecondary}
              colors={[theme.brand]}
            />
          }>
          {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}
          {isLoading ? <Text style={styles.metaText}>Loading assistant...</Text> : null}
          {!isLoading && orderedMessages.length === 0 ? (
            <Text style={styles.metaText}>Start a conversation with {APP_DISPLAY_NAME}.</Text>
          ) : null}
          {orderedMessages.map((message) => {
            const isUser = message.role === 'user';
            const lastMessage = orderedMessages[orderedMessages.length - 1];
            const showAssistantTyping =
              !isUser &&
              isSending &&
              lastMessage?.id === message.id &&
              (!message.content || message.content.trim().length === 0);

            return (
              <View
                key={message.id}
                style={styles.messageRow}
                onLayout={(e: LayoutChangeEvent) => {
                  const y = e.nativeEvent.layout.y;
                  messageLayoutYRef.current[message.id] = y;
                  if (
                    message.role === 'assistant' &&
                    lastMessage?.id === message.id &&
                    Boolean(message.content?.trim())
                  ) {
                    scrollToAssistantMessageTop(message.id, false);
                  }
                }}>
                <View
                  style={[
                    styles.bubble,
                    isUser ? styles.userBubble : styles.assistantBubble,
                    !isUser
                      ? {
                          maxWidth: assistantBubbleMaxWidth,
                          alignSelf: 'stretch',
                          width: '100%',
                        }
                      : null,
                  ]}>
                {!isUser ? <Text style={styles.assistantTag}>HOMEAI</Text> : null}
                {isUser ? (
                  <View style={styles.userMessageWrap}>
                    {message.content ? <Text style={styles.userText}>{message.content}</Text> : null}
                    {message.imageUrl ? (
                      <View style={styles.imageAttachmentBlock}>
                        <Image
                          source={{ uri: message.imageUrl }}
                          style={styles.chatImagePreview}
                          contentFit="cover"
                          accessibilityLabel="Attached image preview"
                        />
                        <Pressable
                          onPress={() => void openChatImagePreview(message.imageUrl!)}
                          style={styles.previewLinkPressable}
                          accessibilityRole="link"
                          accessibilityLabel="Open image in browser">
                          <MaterialIcons name="open-in-new" size={16} color="#2563EB" />
                          <Text style={styles.previewLinkText}>Open full preview</Text>
                        </Pressable>
                      </View>
                    ) : null}
                    {message.audioUrl ? (
                      <View style={styles.audioAttachmentRow}>
                        <AudioPlayButton
                          uri={message.audioUrl}
                          iconColor="#111827"
                          circleBackground="rgba(17,24,39,0.12)"
                        />
                        <Text style={styles.userAudioCaption}>Voice message</Text>
                      </View>
                    ) : message.audioMimeType ? (
                      <Text style={styles.userAudioText}>Voice message</Text>
                    ) : null}
                  </View>
                ) : (
                  <View style={styles.assistantMessageWrap}>
                    {showAssistantTyping ? (
                      <TypingIndicator dotColor="#94A3B8" />
                    ) : (
                      <>
                        <View style={styles.assistantMarkdownOuter} collapsable={false}>
                          <Markdown style={markdownStyles}>{message.content || '...'}</Markdown>
                        </View>
                        {message.imageUrl ? (
                          <View style={styles.imageAttachmentBlockAssistant}>
                            <Image
                              source={{ uri: message.imageUrl }}
                              style={styles.chatImagePreviewAssistant}
                              contentFit="cover"
                              accessibilityLabel="Image attachment preview"
                            />
                            <Pressable
                              onPress={() => void openChatImagePreview(message.imageUrl!)}
                              style={styles.previewLinkPressableAssistant}
                              accessibilityRole="link"
                              accessibilityLabel="Open image in browser">
                              <MaterialIcons name="open-in-new" size={16} color="#93C5FD" />
                              <Text style={styles.previewLinkTextAssistant}>Open full preview</Text>
                            </Pressable>
                          </View>
                        ) : null}
                        {message.audioUrl ? (
                          <View style={styles.audioAttachmentRowAssistant}>
                            <AudioPlayButton
                              uri={message.audioUrl}
                              iconColor="#FCD34D"
                              circleBackground="rgba(252,211,77,0.12)"
                            />
                            <Text style={styles.assistantAudioCaption}>Voice attachment</Text>
                          </View>
                        ) : null}
                      </>
                    )}
                  </View>
                )}
                </View>
              </View>
            );
          })}

          {clarifications.length === 0 && quickReplies.length > 0 ? (
            <View style={styles.suggestionWrap}>
              <Text style={styles.suggestionTitle}>Quick Replies</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickReplyRow}>
                {quickReplies.map((reply, replyIdx) => (
                  <Pressable key={`qr-${replyIdx}-${reply}`} style={styles.quickReplyChip} onPress={() => setDraft(reply)}>
                    <Text style={styles.quickReplyText}>{reply}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          ) : null}

          {clarifications.length > 0 ? (
            <View style={styles.suggestionWrap}>
              <Text style={styles.suggestionTitle}>Clarifications</Text>
              {clarifications.map((prompt, promptIdx) => (
                <View key={`clar-${promptIdx}-${prompt.question}`} style={styles.clarificationBlock}>
                  <Text style={styles.clarificationQuestion}>{prompt.question}</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickReplyRow}>
                    {prompt.options.map((option) => (
                      <Pressable
                        key={`${prompt.question}-${option}`}
                        style={[
                          styles.quickReplyChip,
                          selectedClarificationAnswers[prompt.question] === option && styles.quickReplyChipActive,
                        ]}
                        onPress={() => handleClarificationOptionSelect(prompt.question, option)}>
                        <Text style={styles.quickReplyText}>{option}</Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                </View>
              ))}
            </View>
          ) : null}

          {taskSuggestions.length > 0 ? (
            <View style={styles.suggestionWrap}>
              <Text style={styles.suggestionTitle}>Suggested Tasks</Text>
              {taskSuggestions.map((task, taskIdx) => (
                <Text key={`ts-${taskIdx}-${task}`} style={styles.taskSuggestionItem}>
                  - {task}
                </Text>
              ))}
            </View>
          ) : null}

          {recommendations.length > 0 ? (
            <View style={styles.suggestionWrap}>
              <Text style={styles.suggestionTitle}>Recommendations</Text>
              {recommendations.map((rec) => {
                const recommendationKey = recommendationMessageId ? `${recommendationMessageId}:${rec.index}` : null;
                const isAccepted = Boolean(recommendationKey && acceptedRecommendationMap[recommendationKey]);
                const isMealPlanRec = rec.entityType === 'meal_plan';
                return (
                  <View
                    key={`rec-${rec.index}`}
                    style={[
                      styles.recommendationRow,
                      isMealPlanRec && styles.recommendationRowMealPlan,
                      isAccepted && styles.recommendationRowDone,
                    ]}>
                    <View style={styles.recommendationTextWrap}>
                      <Text style={[styles.recommendationLabel, isAccepted && styles.recommendationLabelDone]}>{rec.label}</Text>
                      <Text style={styles.recommendationMeta}>
                        {`${rec.action.charAt(0).toUpperCase()}${rec.action.slice(1)} · ${entityLabel(rec.entityType)}`}
                      </Text>
                      {rec.detail ? (
                        <Text
                          style={isMealPlanRec ? styles.recommendationDetailMealPlan : styles.recommendationDetail}
                          numberOfLines={isMealPlanRec ? undefined : 4}>
                          {rec.detail}
                        </Text>
                      ) : null}
                    </View>
                    <Pressable
                      disabled={!recommendationMessageId || acceptingRecommendationIndex !== null || isAccepted}
                      onPress={() => void handleAcceptRecommendation(rec)}
                      style={[
                        styles.recommendationAction,
                        isMealPlanRec && styles.recommendationActionMealPlan,
                        (!recommendationMessageId || acceptingRecommendationIndex !== null || isAccepted) &&
                          styles.recommendationActionDisabled,
                      ]}>
                      <Text style={styles.recommendationActionText}>
                        {isAccepted
                          ? recommendationAppliedLabel(rec)
                          : acceptingRecommendationIndex === rec.index
                            ? 'Applying...'
                            : recommendationPrimaryButtonLabel(rec)}
                      </Text>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          ) : null}

          {pendingVoiceDraft ? (
            <View style={styles.pendingVoiceCard}>
              <Text style={styles.pendingVoiceLabel}>Voice draft</Text>
              <Text style={styles.pendingVoiceDuration}>{formatRecordingSeconds(pendingVoiceDraft.durationSeconds)}</Text>
              <View style={styles.pendingVoiceRow}>
                <AudioPlayButton
                  uri={pendingVoiceDraft.uri}
                  iconColor="#111827"
                  circleBackground="rgba(253,224,71,0.45)"
                />
                <Text style={styles.pendingVoiceHint}>Preview</Text>
                <View style={styles.pendingVoiceSpacer} />
                <Pressable
                  onPress={() => setPendingVoiceDraft(null)}
                  disabled={isSending || sendingVoice}
                  style={[styles.pendingVoiceIconBtn, (isSending || sendingVoice) && styles.pendingVoiceIconBtnDisabled]}
                  hitSlop={8}>
                  <MaterialIcons name="delete-outline" size={22} color="#FCA5A5" />
                </Pressable>
                <Pressable
                  onPress={() => void sendVoiceDraft()}
                  disabled={isSending || sendingVoice}
                  style={[
                    styles.pendingVoiceSendBtn,
                    (isSending || sendingVoice) && styles.pendingVoiceSendBtnDisabled,
                  ]}>
                  {sendingVoice ? (
                    <ActivityIndicator size="small" color="#111827" />
                  ) : (
                    <MaterialIcons name="send" size={16} color="#111827" />
                  )}
                  <Text style={styles.pendingVoiceSendText}>{sendingVoice ? 'Uploading…' : 'Send'}</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {voiceSendRetry ? (
            <View style={styles.voiceRetryCard}>
              <Text style={styles.voiceRetryTitle}>Voice message</Text>
              <Text style={styles.voiceRetryBody}>
                We couldn&apos;t transcribe your audio. Try again with the same recording, or type your message below.
              </Text>
              {voiceSendRetry.failureDetail ? (
                <Text style={styles.voiceRetryDetail}>{voiceSendRetry.failureDetail}</Text>
              ) : null}
              <View style={styles.voiceRetryRow}>
                <Pressable
                  onPress={() => setVoiceSendRetry(null)}
                  disabled={isSending || sendingVoice}
                  style={[
                    styles.voiceRetryDismissBtn,
                    (isSending || sendingVoice) && styles.voiceRetryBtnDisabled,
                  ]}
                  hitSlop={8}>
                  <Text style={styles.voiceRetryDismissText}>Dismiss</Text>
                </Pressable>
                <Pressable
                  onPress={() => void retryVoiceSend()}
                  disabled={isSending || sendingVoice}
                  style={[styles.voiceRetryTryBtn, (isSending || sendingVoice) && styles.voiceRetryBtnDisabled]}
                  hitSlop={8}>
                  {isSending ? (
                    <ActivityIndicator size="small" color="#111827" />
                  ) : (
                    <MaterialIcons name="replay" size={16} color="#111827" />
                  )}
                  <Text style={styles.voiceRetryTryText}>{isSending ? 'Sending…' : 'Try again'}</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </ScrollView>

        {recorderState.isRecording ? (
          <View style={styles.recordingBanner}>
            <MaterialIcons name="fiber-manual-record" size={12} color="#FCA5A5" />
            <Text style={styles.recordingBannerText}>
              Recording... {formatRecordingSeconds(Math.floor(recorderState.durationMillis / 1000))} /{' '}
              {formatRecordingSeconds(MAX_RECORDING_SECONDS)}
            </Text>
          </View>
        ) : null}
        <View style={styles.inputRow}>
          <TextInput
            placeholder={`Ask ${APP_DISPLAY_NAME}...`}
            placeholderTextColor="#6F7B9A"
            style={styles.inputField}
            value={draft}
            onChangeText={setDraft}
            editable={!isSending && !sendingVoice && !recorderState.isRecording}
            onFocus={scrollToBottom}
            onSubmitEditing={() => void handleSendMessage()}
            returnKeyType="send"
          />
          <View style={styles.inputActions}>
            <Pressable
              onPress={() => void handleCameraPress()}
              disabled={isSending || sendingVoice || recorderState.isRecording}
              style={[
                styles.inputDot,
                styles.docDot,
                (isSending || sendingVoice || recorderState.isRecording) && styles.inputDotDisabled,
              ]}>
              <MaterialIcons name="photo-camera" size={14} color="#FCD34D" />
            </Pressable>
            <Pressable
              onPress={() => void handleRecordPress()}
              disabled={isSending || sendingVoice}
              style={[
                styles.inputDot,
                styles.micDot,
                recorderState.isRecording && styles.micDotRecording,
                (isSending || sendingVoice) && styles.inputDotDisabled,
              ]}>
              <MaterialIcons name={recorderState.isRecording ? 'stop' : 'mic'} size={14} color="#34D399" />
            </Pressable>
            <Pressable
              onPress={() => void handleSendMessage()}
              disabled={isSending || sendingVoice || recorderState.isRecording}
              style={[
                styles.inputDot,
                styles.sendDot,
                (isSending || sendingVoice || recorderState.isRecording) && styles.inputDotDisabled,
              ]}>
              <MaterialIcons name={isSending ? 'hourglass-empty' : 'send'} size={14} color="#111827" />
            </Pressable>
          </View>
        </View>
        <View
          style={[
            styles.keyboardSpacer,
            {
              height:
                Platform.OS === 'ios'
                  ? Math.max(0, keyboardHeight - insets.bottom - 72)
                  : 0,
            },
          ]}
        />
      </View>
    </SafeAreaView>
  );
}

function makeMarkdownStyles(theme: ReturnType<typeof useAppTheme>) {
  return {
    body: {
      color: theme.textPrimary,
      fontSize: 16,
      lineHeight: 22,
      width: '100%',
      alignSelf: 'stretch',
    },
    /** Row+wrap paragraphs overlap lines in RN; stack block children vertically (inline is usually one textgroup). */
    paragraph: {
      marginTop: 0,
      marginBottom: 8,
      flexDirection: 'column',
      alignItems: 'stretch',
      width: '100%',
    },
    heading1: { width: '100%', flexWrap: 'wrap' },
    heading2: { width: '100%', flexWrap: 'wrap' },
    heading3: { width: '100%', flexWrap: 'wrap' },
    heading4: { width: '100%', flexWrap: 'wrap' },
    heading5: { width: '100%', flexWrap: 'wrap' },
    heading6: { width: '100%', flexWrap: 'wrap' },
    text: {
      color: theme.textPrimary,
      fontSize: 16,
      lineHeight: 22,
      flexShrink: 1,
      maxWidth: '100%',
    },
    textgroup: {
      color: theme.textPrimary,
      fontSize: 16,
      lineHeight: 22,
      flexShrink: 1,
      maxWidth: '100%',
    },
    list_item: {
      alignItems: 'flex-start',
      color: theme.textPrimary,
    },
    bullet_list_content: {
      flexShrink: 1,
      minWidth: 0,
    },
    ordered_list_content: {
      flexShrink: 1,
      minWidth: 0,
    },
    strong: {
      color: '#F8FAFC',
      fontWeight: '700' as const,
    },
    bullet_list: {
      marginTop: 4,
      marginBottom: 8,
      alignSelf: 'stretch',
    },
    ordered_list: {
      marginTop: 4,
      marginBottom: 8,
      alignSelf: 'stretch',
    },
    link: {
      color: '#93C5FD',
      flexShrink: 1,
      maxWidth: '100%',
    },
    code_inline: {
      backgroundColor: '#0F1527',
      color: '#E2E8F0',
      borderRadius: 4,
      paddingHorizontal: 4,
      paddingVertical: 2,
    },
    code_block: {
      backgroundColor: '#0F1527',
      color: '#E2E8F0',
      borderRadius: 8,
      padding: 8,
    },
  };
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: '#060A13' },
    content: {
      flex: 1,
      padding: spacing.md,
      backgroundColor: '#0C1324',
      margin: spacing.sm,
      borderRadius: 30,
      borderWidth: 1,
      borderColor: '#1A2440',
      gap: spacing.sm,
    },
    keyboardSpacer: {
      width: '100%',
    },
    messagesScroll: {
      flex: 1,
    },
    messagesContent: {
      gap: spacing.sm,
      paddingBottom: spacing.sm,
    },
    headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm },
    mealPlanBackBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 12,
      paddingHorizontal: 14,
      borderRadius: 12,
      backgroundColor: '#FCD34D',
      marginBottom: spacing.xs,
    },
    mealPlanBackBarText: {
      flex: 1,
      color: '#111827',
      fontSize: 15,
      fontWeight: '800',
    },
    headerRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    title: { color: theme.textPrimary, fontSize: 39, fontWeight: '700' },
    subtitle: { color: '#4ADE80', fontSize: 13, textTransform: 'lowercase' },
    newChatButton: {
      height: 30,
      borderRadius: radius.full,
      backgroundColor: '#FCD34D',
      paddingHorizontal: 10,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    newChatText: {
      color: '#111827',
      fontSize: 11,
      fontWeight: '800',
    },
    avatar: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: '#5B4A0A',
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarLabel: { color: '#FCD34D', fontWeight: '700' },
    bubble: {
      borderRadius: 14,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      maxWidth: '88%',
    },
    userBubble: {
      alignSelf: 'flex-end',
      backgroundColor: '#FCD34D',
    },
    assistantBubble: {
      alignSelf: 'flex-start',
      backgroundColor: '#1A233B',
      borderWidth: 1,
      borderColor: '#273459',
    },
    userText: { color: '#111827', fontSize: 18, fontWeight: '600' },
    userMessageWrap: {
      gap: 4,
    },
    userAudioText: {
      color: '#1E293B',
      fontSize: 12,
      fontWeight: '700',
    },
    assistantMessageWrap: {
      gap: 4,
      minWidth: 0,
    },
    assistantMarkdownOuter: {
      minWidth: 0,
      width: '100%',
      alignSelf: 'stretch',
    },
    messageRow: {
      alignSelf: 'stretch',
    },
    audioAttachmentRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginTop: 8,
    },
    audioAttachmentRowAssistant: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginTop: 10,
    },
    userAudioCaption: {
      color: '#1E293B',
      fontSize: 13,
      fontWeight: '600',
      flex: 1,
    },
    assistantAudioCaption: {
      color: '#94A3B8',
      fontSize: 12,
      fontWeight: '600',
      flex: 1,
    },
    imageAttachmentBlock: {
      marginTop: 8,
      gap: 6,
      maxWidth: 240,
    },
    imageAttachmentBlockAssistant: {
      marginTop: 10,
      gap: 6,
      maxWidth: 240,
    },
    chatImagePreview: {
      width: 220,
      height: 160,
      borderRadius: 10,
      backgroundColor: 'rgba(17,24,39,0.12)',
    },
    chatImagePreviewAssistant: {
      width: 220,
      height: 160,
      borderRadius: 10,
      backgroundColor: 'rgba(15,23,42,0.85)',
    },
    previewLinkPressable: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      alignSelf: 'flex-start',
      paddingVertical: 4,
    },
    previewLinkPressableAssistant: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      alignSelf: 'flex-start',
      paddingVertical: 4,
    },
    previewLinkText: {
      color: '#2563EB',
      fontSize: 13,
      fontWeight: '700',
    },
    previewLinkTextAssistant: {
      color: '#93C5FD',
      fontSize: 13,
      fontWeight: '700',
    },
    pendingVoiceCard: {
      alignSelf: 'stretch',
      maxWidth: '100%',
      backgroundColor: '#2A2208',
      borderWidth: 1,
      borderColor: '#B45309',
      borderRadius: 14,
      padding: spacing.sm,
      gap: 6,
      marginTop: spacing.md,
    },
    pendingVoiceLabel: {
      color: '#FCD34D',
      fontSize: 11,
      fontWeight: '700',
      textTransform: 'uppercase',
    },
    pendingVoiceDuration: {
      color: '#FDE68A',
      fontSize: 16,
      fontWeight: '700',
    },
    pendingVoiceRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 4,
    },
    pendingVoiceHint: {
      color: '#D97706',
      fontSize: 12,
      fontWeight: '600',
    },
    pendingVoiceSpacer: {
      flex: 1,
    },
    pendingVoiceIconBtn: {
      padding: 4,
    },
    pendingVoiceIconBtnDisabled: {
      opacity: 0.35,
    },
    pendingVoiceSendBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: '#FCD34D',
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
    },
    pendingVoiceSendBtnDisabled: {
      opacity: 0.5,
    },
    pendingVoiceSendText: {
      color: '#111827',
      fontSize: 12,
      fontWeight: '800',
    },
    voiceRetryCard: {
      alignSelf: 'stretch',
      maxWidth: '100%',
      backgroundColor: '#2B1014',
      borderWidth: 1,
      borderColor: '#7F1D1D',
      borderRadius: 14,
      padding: spacing.sm,
      gap: 8,
      marginTop: spacing.md,
    },
    voiceRetryTitle: {
      color: '#FCA5A5',
      fontSize: 11,
      fontWeight: '700',
      textTransform: 'uppercase',
    },
    voiceRetryBody: {
      color: '#FECACA',
      fontSize: 13,
      lineHeight: 18,
      fontWeight: '600',
    },
    voiceRetryDetail: {
      color: '#F87171',
      fontSize: 12,
      lineHeight: 16,
    },
    voiceRetryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 10,
      marginTop: 4,
    },
    voiceRetryDismissBtn: {
      paddingVertical: 8,
      paddingHorizontal: 10,
    },
    voiceRetryDismissText: {
      color: '#94A3B8',
      fontSize: 13,
      fontWeight: '600',
    },
    voiceRetryTryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: '#FCD34D',
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 8,
    },
    voiceRetryBtnDisabled: {
      opacity: 0.5,
    },
    voiceRetryTryText: {
      color: '#111827',
      fontSize: 12,
      fontWeight: '800',
    },
    assistantTag: { color: '#FCD34D', fontSize: 11, fontWeight: '700', marginBottom: 2 },
    assistantText: { color: theme.textPrimary, fontSize: 16, lineHeight: 20 },
    metaText: {
      color: '#8E95B0',
      fontSize: 12,
    },
    errorText: {
      color: theme.danger,
      fontSize: 12,
    },
    suggestionWrap: {
      marginTop: spacing.xs,
      gap: spacing.xs,
    },
    suggestionTitle: {
      color: '#8E95B0',
      fontSize: 11,
      fontWeight: '700',
      textTransform: 'uppercase',
    },
    quickReplyRow: {
      flexDirection: 'row',
      gap: spacing.xs,
    },
    quickReplyChip: {
      borderRadius: radius.full,
      borderWidth: 1,
      borderColor: '#2A3552',
      backgroundColor: '#141C33',
      paddingHorizontal: 10,
      paddingVertical: 6,
      maxWidth: 280,
      flexShrink: 1,
    },
    quickReplyChipActive: {
      borderColor: '#FCD34D',
      backgroundColor: '#2A2208',
    },
    quickReplyText: {
      color: '#CBD5E1',
      fontSize: 12,
      fontWeight: '600',
      flexShrink: 1,
    },
    taskSuggestionItem: {
      color: '#9FB0D6',
      fontSize: 13,
      lineHeight: 18,
    },
    recommendationRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: spacing.sm,
      borderWidth: 1,
      borderColor: '#2A3552',
      borderRadius: 10,
      backgroundColor: '#111A31',
      padding: spacing.sm,
    },
    recommendationRowMealPlan: {
      flexDirection: 'column',
      alignItems: 'stretch',
    },
    recommendationRowDone: {
      opacity: 0.72,
    },
    recommendationTextWrap: {
      flex: 1,
      gap: 2,
      minWidth: 0,
    },
    recommendationLabel: {
      color: '#E2E8F0',
      fontSize: 13,
      fontWeight: '600',
    },
    recommendationLabelDone: {
      textDecorationLine: 'line-through',
      color: '#94A3B8',
    },
    recommendationMeta: {
      color: '#8E95B0',
      fontSize: 11,
    },
    recommendationDetail: {
      color: '#9FB0D6',
      fontSize: 12,
      lineHeight: 16,
      marginTop: 4,
    },
    recommendationDetailMealPlan: {
      color: '#CBD5E1',
      fontSize: 13,
      lineHeight: 21,
      marginTop: 8,
    },
    recommendationAction: {
      minHeight: 32,
      borderRadius: 8,
      backgroundColor: '#FCD34D',
      paddingHorizontal: 12,
      paddingVertical: 8,
      alignItems: 'center',
      justifyContent: 'center',
      alignSelf: 'flex-start',
      flexShrink: 0,
    },
    recommendationActionMealPlan: {
      alignSelf: 'stretch',
      marginTop: spacing.sm,
    },
    recommendationActionDisabled: {
      opacity: 0.5,
    },
    recommendationActionText: {
      color: '#111827',
      fontSize: 11,
      fontWeight: '800',
    },
    clarificationBlock: {
      gap: 6,
    },
    clarificationQuestion: {
      color: '#CBD5E1',
      fontSize: 13,
      fontWeight: '600',
    },
    inputRow: {
      marginTop: spacing.xs,
      borderRadius: radius.full,
      borderWidth: 1,
      borderColor: '#1A2440',
      backgroundColor: '#151E36',
      minHeight: 42,
      paddingHorizontal: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    recordingBanner: {
      marginTop: spacing.xs,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: '#7F1D1D',
      backgroundColor: '#2B1014',
      paddingVertical: 7,
      paddingHorizontal: 12,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    recordingBannerText: {
      color: '#FCA5A5',
      fontSize: 12,
      fontWeight: '700',
    },
    inputField: {
      color: '#CBD5E1',
      fontSize: 14,
      flex: 1,
      paddingVertical: 0,
      marginRight: spacing.sm,
    },
    inputActions: { flexDirection: 'row', gap: spacing.sm },
    inputDot: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    inputDotDisabled: {
      opacity: 0.55,
    },
    docDot: { backgroundColor: '#5B4A0A' },
    micDot: { backgroundColor: '#0B3E3B' },
    micDotRecording: {
      backgroundColor: '#3F151C',
    },
    sendDot: { backgroundColor: '#FCD34D' },
  });
