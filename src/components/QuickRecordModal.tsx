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
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  applyAudioAutomation,
  createAudioMessage,
  hasSuggestionPayload,
  previewAudioAutomationWhenReady,
  suggestionKeyToApplyType,
  waitForAudioExtraction,
  type AudioAutomationPreview,
  type AudioAutomationType,
} from '@/src/services/audio-messages-api';
import { createUploadUrl, uploadFileToPresignedUrl } from '@/src/services/storage-api';
import { countSuggestionItems, extractSuggestionDetailRows } from '@/src/utils/suggestion-details';

const MAX_RECORDING_SECONDS = 120;

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60)
    .toString()
    .padStart(2, '0');
  const secs = (seconds % 60).toString().padStart(2, '0');
  return `${mins}:${secs}`;
}

function LocalAudioPreview({ uri }: { uri: string }) {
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
    <Pressable onPress={toggle} style={previewStyles.playBtn}>
      <MaterialIcons name={status.playing ? 'pause' : 'play-arrow'} size={22} color="#111827" />
    </Pressable>
  );
}

const previewStyles = StyleSheet.create({
  playBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(253,224,71,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});

type Step = 'record' | 'review' | 'processing' | 'results';

type Props = {
  visible: boolean;
  onClose: () => void;
  onApplied?: () => void;
};

export function QuickRecordModal({ visible, onClose, onApplied }: Props) {
  const [step, setStep] = useState<Step>('record');
  const [localDraft, setLocalDraft] = useState<{ uri: string; durationSeconds: number; filename: string } | null>(
    null
  );
  const [preview, setPreview] = useState<AudioAutomationPreview | null>(null);
  const [transcription, setTranscription] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [applyingTypes, setApplyingTypes] = useState<Record<string, boolean>>({});
  const [appliedTypes, setAppliedTypes] = useState<Record<string, boolean>>({});

  const recordingLimitIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopRecordingInFlightRef = useRef(false);

  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(audioRecorder, 250);

  const clearRecordingLimitInterval = useCallback(() => {
    if (!recordingLimitIntervalRef.current) return;
    clearInterval(recordingLimitIntervalRef.current);
    recordingLimitIntervalRef.current = null;
  }, []);

  const resetFlow = useCallback(() => {
    clearRecordingLimitInterval();
    setStep('record');
    setLocalDraft(null);
    setPreview(null);
    setTranscription(null);
    setErrorText(null);
    setApplyingTypes({});
    setAppliedTypes({});
  }, [clearRecordingLimitInterval]);

  useEffect(() => {
    if (!visible) {
      resetFlow();
      if (audioRecorder.isRecording) {
        void audioRecorder.stop();
      }
      clearRecordingLimitInterval();
    }
  }, [visible, audioRecorder, clearRecordingLimitInterval, resetFlow]);

  const finishRecording = useCallback(async () => {
    if (stopRecordingInFlightRef.current || !audioRecorder.isRecording) return;
    stopRecordingInFlightRef.current = true;
    clearRecordingLimitInterval();
    try {
      const statusBefore = audioRecorder.getStatus();
      await audioRecorder.stop();
      const uri = audioRecorder.uri;
      const durationMillis = statusBefore.durationMillis > 0 ? statusBefore.durationMillis : 500;
      const durationSeconds = Math.max(1, Math.ceil(durationMillis / 1000));
      if (!uri) throw new Error('Recording file missing.');
      const filename = `quick-voice-${Date.now()}.m4a`;
      setLocalDraft({ uri, durationSeconds, filename });
      setStep('review');
    } catch (e) {
      setErrorText(e instanceof Error ? e.message : 'Could not save recording.');
    } finally {
      stopRecordingInFlightRef.current = false;
      try {
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      } catch {
        // no-op
      }
    }
  }, [audioRecorder, clearRecordingLimitInterval]);

  const startRecording = useCallback(async () => {
    if (audioRecorder.isRecording) return;
    try {
      setErrorText(null);
      const current = await getRecordingPermissionsAsync();
      const permission = current.granted ? current : await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Microphone', 'Allow microphone access to record.');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      clearRecordingLimitInterval();
      recordingLimitIntervalRef.current = setInterval(() => {
        const s = audioRecorder.getStatus();
        if (s.isRecording && s.durationMillis >= MAX_RECORDING_SECONDS * 1000) {
          void finishRecording();
        }
      }, 400);
    } catch (e) {
      setErrorText(e instanceof Error ? e.message : 'Could not start recording.');
      clearRecordingLimitInterval();
    }
  }, [audioRecorder, clearRecordingLimitInterval, finishRecording]);

  const handleMicPress = useCallback(async () => {
    if (recorderState.isRecording) {
      await finishRecording();
      return;
    }
    await startRecording();
  }, [recorderState.isRecording, finishRecording, startRecording]);

  const processRecording = useCallback(async () => {
    if (!localDraft) return;
    setErrorText(null);
    setStep('processing');
    try {
      const mimeType = 'audio/m4a';
      const uploadPath = `audio/${localDraft.filename}`;
      const upload = await createUploadUrl({ path: uploadPath, contentType: mimeType });
      await uploadFileToPresignedUrl({
        url: upload.url,
        headers: upload.headers,
        fileUri: localDraft.uri,
        contentType: mimeType,
      });

      const created = await createAudioMessage({
        storagePath: upload.path,
        originalFilename: localDraft.filename,
        mimeType,
      });

      const ready = await waitForAudioExtraction(created.id);
      setTranscription(ready.transcription);

      const automations = await previewAudioAutomationWhenReady(created.id);
      setPreview(automations);
      setStep('results');
    } catch (e) {
      setStep('review');
      setErrorText(e instanceof Error ? e.message : 'Processing failed.');
    }
  }, [localDraft]);

  const applyType = useCallback(
    (type: AudioAutomationType, label: string) => {
      if (!preview) return;
      const busyKey = type;
      if (applyingTypes[busyKey] || appliedTypes[busyKey]) return;

      Alert.alert(`Apply ${label}?`, 'This will create items in your household from the recording.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Apply',
          onPress: async () => {
            try {
              setApplyingTypes((prev) => ({ ...prev, [busyKey]: true }));
              await applyAudioAutomation({ audioMessageId: preview.audioMessageId, types: [type] });
              setAppliedTypes((prev) => ({ ...prev, [busyKey]: true }));
              onApplied?.();
            } catch (err) {
              Alert.alert('Apply failed', err instanceof Error ? err.message : 'Unknown error');
            } finally {
              setApplyingTypes((prev) => ({ ...prev, [busyKey]: false }));
            }
          },
        },
      ]);
    },
    [appliedTypes, applyingTypes, onApplied, preview]
  );

  const openChatWithTranscript = useCallback(() => {
    const t = transcription?.trim() ?? '';
    onClose();
    router.push({
      pathname: '/(tabs)/assistant',
      params: t ? { transcript: t } : {},
    });
  }, [onClose, transcription]);

  const suggestionEntries = preview ? Object.entries(preview.suggestions).filter(([, v]) => hasSuggestionPayload(v)) : [];

  return (
    <Modal animationType="fade" transparent visible={visible} onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={() => (step === 'processing' ? null : Keyboard.dismiss())}>
        <Pressable style={styles.card} onPress={() => {}}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scroll}>
            <Text style={styles.title}>Quick record</Text>
            <Text style={styles.sub}>
              Capture a voice note. We will extract tasks and other actions you can apply, or continue in chat.
            </Text>

            {errorText ? <Text style={styles.error}>{errorText}</Text> : null}

            {step === 'record' || step === 'review' ? (
              <>
                {recorderState.isRecording ? (
                  <View style={styles.recBanner}>
                    <MaterialIcons name="fiber-manual-record" size={12} color="#FCA5A5" />
                    <Text style={styles.recBannerText}>
                      Recording {formatDuration(Math.floor(recorderState.durationMillis / 1000))} /{' '}
                      {formatDuration(MAX_RECORDING_SECONDS)}
                    </Text>
                  </View>
                ) : null}

                {step === 'review' && localDraft ? (
                  <View style={styles.reviewBox}>
                    <Text style={styles.reviewLabel}>Preview ({formatDuration(localDraft.durationSeconds)})</Text>
                    <View style={styles.reviewRow}>
                      <LocalAudioPreview uri={localDraft.uri} />
                      <Pressable
                        onPress={() => {
                          setLocalDraft(null);
                          setStep('record');
                          setErrorText(null);
                        }}
                        style={styles.discardBtn}>
                        <MaterialIcons name="delete-outline" size={22} color="#FCA5A5" />
                        <Text style={styles.discardText}>Discard</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : null}

                <View style={styles.actions}>
                  <Pressable onPress={onClose} style={styles.btnSecondary}>
                    <Text style={styles.btnSecondaryText}>Close</Text>
                  </Pressable>
                  {step === 'record' ? (
                    <Pressable onPress={() => void handleMicPress()} style={styles.btnMic}>
                      <MaterialIcons name={recorderState.isRecording ? 'stop' : 'mic'} size={20} color="#111827" />
                      <Text style={styles.btnMicText}>{recorderState.isRecording ? 'Stop' : 'Record'}</Text>
                    </Pressable>
                  ) : null}
                  {step === 'review' && localDraft ? (
                    <Pressable onPress={() => void processRecording()} style={styles.btnPrimary}>
                      <Text style={styles.btnPrimaryText}>Process voice</Text>
                    </Pressable>
                  ) : null}
                </View>
              </>
            ) : null}

            {step === 'processing' ? (
              <View style={styles.centerBlock}>
                <ActivityIndicator size="large" color="#FCD34D" />
                <Text style={styles.processingText}>Processing your recording…</Text>
              </View>
            ) : null}

            {step === 'results' && preview ? (
              <>
                {transcription ? (
                  <View style={styles.transcriptionBox}>
                    <Text style={styles.sectionTitle}>Transcript</Text>
                    <Text style={styles.transcriptionBody}>{transcription}</Text>
                  </View>
                ) : null}

                <Text style={styles.sectionTitle}>Suggestions</Text>
                {suggestionEntries.length === 0 ? (
                  <Text style={styles.emptySuggestions}>No structured suggestions. Open chat to go deeper.</Text>
                ) : (
                  suggestionEntries.map(([key, value]) => {
                    const applyT = suggestionKeyToApplyType(key);
                    const total = countSuggestionItems(value);
                    const detailRows = extractSuggestionDetailRows(value);
                    const summary =
                      total > 1
                        ? `${total} items — review below`
                        : total === 1
                          ? '1 item'
                          : typeof value === 'object' && value !== null && !Array.isArray(value)
                            ? `${Object.keys(value as object).length} field(s)`
                            : String(value).slice(0, 80);
                    const labelMap: Record<AudioAutomationType, string> = {
                      tasks: 'tasks',
                      appointments: 'appointments',
                      reminders: 'reminders',
                      shopping_items: 'shopping items',
                    };
                    const applied = applyT ? appliedTypes[applyT] : false;
                    const busy = applyT ? applyingTypes[applyT] : false;

                    return (
                      <View key={key} style={styles.suggestionCard}>
                        <Text style={styles.suggestionKey}>{key.replace(/_/g, ' ')}</Text>
                        <Text style={styles.suggestionMeta}>{summary}</Text>
                        {detailRows.length > 0 ? (
                          <View style={styles.detailList}>
                            {detailRows.map((row, idx) => (
                              <View key={`${key}-row-${idx}`} style={styles.detailRow}>
                                <Text style={styles.detailPrimary}>{row.primary}</Text>
                                {row.secondary ? <Text style={styles.detailSecondary}>{row.secondary}</Text> : null}
                              </View>
                            ))}
                          </View>
                        ) : null}
                        {applyT ? (
                          <Pressable
                            disabled={busy || applied}
                            onPress={() => applyType(applyT, labelMap[applyT])}
                            style={[styles.applyBtn, (busy || applied) && styles.applyBtnDisabled]}>
                            <Text style={styles.applyBtnText}>
                              {applied ? 'Applied' : busy ? 'Applying…' : `Create ${labelMap[applyT]}`}
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    );
                  })
                )}

                <Pressable onPress={openChatWithTranscript} style={styles.chatBtn}>
                  <MaterialIcons name="chat" size={18} color="#111827" />
                  <Text style={styles.chatBtnText}>Continue in chat</Text>
                </Pressable>

                <Pressable onPress={onClose} style={styles.btnSecondary}>
                  <Text style={styles.btnSecondaryText}>Done</Text>
                </Pressable>
              </>
            ) : null}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    padding: 16,
  },
  card: {
    backgroundColor: '#0C1324',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#1A2440',
    maxHeight: Platform.OS === 'ios' ? '88%' : '90%',
  },
  scroll: {
    padding: 18,
    gap: 12,
  },
  title: {
    color: '#F8FAFC',
    fontSize: 22,
    fontWeight: '700',
  },
  sub: {
    color: '#94A3B8',
    fontSize: 13,
    lineHeight: 18,
  },
  error: {
    color: '#F87171',
    fontSize: 13,
  },
  recBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#7F1D1D',
    backgroundColor: '#2B1014',
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  recBannerText: {
    color: '#FCA5A5',
    fontSize: 12,
    fontWeight: '700',
  },
  reviewBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#2A3552',
    padding: 12,
    gap: 8,
  },
  reviewLabel: {
    color: '#CBD5E1',
    fontSize: 13,
    fontWeight: '600',
  },
  reviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  discardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  discardText: {
    color: '#FCA5A5',
    fontSize: 13,
    fontWeight: '600',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 8,
  },
  btnSecondary: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#334155',
    backgroundColor: '#111A31',
  },
  btnSecondaryText: {
    color: '#CBD5E1',
    fontSize: 13,
    fontWeight: '700',
  },
  btnMic: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#34D399',
  },
  btnMicText: {
    color: '#111827',
    fontSize: 13,
    fontWeight: '800',
  },
  btnPrimary: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#FCD34D',
  },
  btnPrimaryText: {
    color: '#111827',
    fontSize: 13,
    fontWeight: '800',
  },
  centerBlock: {
    alignItems: 'center',
    paddingVertical: 24,
    gap: 12,
  },
  processingText: {
    color: '#94A3B8',
    fontSize: 14,
  },
  transcriptionBox: {
    gap: 6,
  },
  sectionTitle: {
    color: '#FCD34D',
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  transcriptionBody: {
    color: '#E2E8F0',
    fontSize: 15,
    lineHeight: 22,
  },
  emptySuggestions: {
    color: '#64748B',
    fontSize: 13,
  },
  suggestionCard: {
    borderWidth: 1,
    borderColor: '#2A3552',
    borderRadius: 12,
    padding: 12,
    gap: 8,
    backgroundColor: '#111A31',
  },
  suggestionKey: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  suggestionMeta: {
    color: '#94A3B8',
    fontSize: 12,
  },
  detailList: {
    marginTop: 6,
    gap: 10,
    paddingVertical: 4,
  },
  detailRow: {
    borderLeftWidth: 3,
    borderLeftColor: '#334155',
    paddingLeft: 10,
    gap: 4,
  },
  detailPrimary: {
    color: '#E2E8F0',
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
  },
  detailSecondary: {
    color: '#94A3B8',
    fontSize: 12,
    lineHeight: 17,
  },
  applyBtn: {
    alignSelf: 'flex-start',
    backgroundColor: '#FCD34D',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  applyBtnDisabled: {
    opacity: 0.55,
  },
  applyBtnText: {
    color: '#111827',
    fontSize: 12,
    fontWeight: '800',
  },
  chatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 8,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#FCD34D',
  },
  chatBtnText: {
    color: '#111827',
    fontSize: 14,
    fontWeight: '800',
  },
});