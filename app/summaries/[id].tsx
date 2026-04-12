import { HeaderBackButton } from '@react-navigation/elements';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import {
  createElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
} from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import { navigateBackOrReplace } from '@/src/navigation/navigate-back-or-replace';
import { getSummary, type SummaryRecord, type SummaryStructuredData } from '@/src/services/summaries-api';
import { useRequestGeneration } from '@/src/utils/request-generation';

function sectionTitle(key: string): string {
  return key
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function summarizeValue(key: string, value: unknown): string {
  if (Array.isArray(value)) return `${value.length} item${value.length === 1 ? '' : 's'}`;
  if (typeof value === 'number') return String(value);
  if (value === null || value === undefined) return '—';
  return String(value);
}

function formatAudioClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const s = Math.floor(seconds % 60);
  const m = Math.floor(seconds / 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function SummaryNarrationAudio({ url }: { url: string }) {
  const theme = useAppTheme();
  const styles = makeStyles(theme);

  useEffect(() => {
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
  }, []);

  const player = useAudioPlayer(url);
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

  const durationLabel =
    status.duration > 0
      ? `${formatAudioClock(status.currentTime)} / ${formatAudioClock(status.duration)}`
      : status.playing
        ? 'Loading…'
        : 'Tap to play';

  return (
    <View style={styles.audioCard}>
      <View style={styles.audioRow}>
        <Text style={styles.audioLabel}>Listen</Text>
        <Pressable
          onPress={toggle}
          style={styles.audioPlayBtn}
          accessibilityRole="button"
          accessibilityLabel={status.playing ? 'Pause summary audio' : 'Play summary audio'}>
          <MaterialIcons name={status.playing ? 'pause' : 'play-arrow'} size={26} color="#111827" />
        </Pressable>
      </View>
      <Text style={styles.audioTime}>{durationLabel}</Text>
    </View>
  );
}

function StructuredSummaryData({ data }: { data: SummaryStructuredData }) {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const entries = Object.entries(data).filter(([, v]) => v !== undefined && v !== null);
  if (entries.length === 0) return null;

  return (
    <View style={styles.structuredBlock}>
      <Text style={styles.structuredHeading}>Details</Text>
      {entries.map(([key, value]) => (
        <View key={key} style={styles.statRow}>
          <Text style={styles.statLabel}>{sectionTitle(key)}</Text>
          <Text style={styles.statValue}>{summarizeValue(key, value)}</Text>
        </View>
      ))}
    </View>
  );
}

const HeaderBackComponent = HeaderBackButton as unknown as ComponentType<Record<string, unknown>>;

export default function SummaryDetailScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const navigation = useNavigation();
  const { id, household_id } = useLocalSearchParams<{ id: string; household_id?: string }>();
  const summaryId = typeof id === 'string' ? id : '';

  const leaveSummary = useCallback(() => {
    navigateBackOrReplace(router, { navigation, fallback: '/user-summaries' });
  }, [router, navigation]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerLeft: (props: Record<string, unknown>) =>
        createElement(HeaderBackComponent, { ...props, onPress: leaveSummary }),
    });
  }, [navigation, leaveSummary]);

  const [summary, setSummary] = useState<SummaryRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const summaryIdRef = useRef(summaryId);
  summaryIdRef.current = summaryId;
  const householdIdRef = useRef(
    typeof household_id === 'string' && household_id.trim() ? household_id.trim() : undefined
  );
  householdIdRef.current =
    typeof household_id === 'string' && household_id.trim() ? household_id.trim() : undefined;
  const detailReq = useRequestGeneration();

  useEffect(() => {
    if (!summaryId) {
      setLoading(false);
      setError('Missing summary id.');
      return;
    }
    const targetId = summaryId;
    const gen = detailReq.next();
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const hid = householdIdRef.current;
        const row = await getSummary(targetId, hid ? { householdId: hid } : undefined);
        if (!detailReq.isCurrent(gen) || summaryIdRef.current !== targetId) return;
        setSummary(row);
      } catch (e) {
        if (!detailReq.isCurrent(gen) || summaryIdRef.current !== targetId) return;
        setError(e instanceof Error ? e.message : 'Could not load summary.');
        setSummary(null);
      } finally {
        if (detailReq.isCurrent(gen) && summaryIdRef.current === targetId) {
          setLoading(false);
        }
      }
    })();
  }, [summaryId, household_id, detailReq]);

  if (loading) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={theme.brand} />
        </View>
      </SafeAreaView>
    );
  }

  if (error || !summary) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <View style={styles.padded}>
          <Text style={styles.errorText}>{error ?? 'Summary not found.'}</Text>
        </View>
      </SafeAreaView>
    );
  }

  const typeLabel = summary.type === 'morning' ? 'Morning summary' : 'Evening summary';

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <Text style={styles.kicker}>{typeLabel}</Text>
        <Text style={styles.dateLine}>
          {new Date(summary.created_at).toLocaleString(undefined, {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
            year: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
          })}
        </Text>
        {summary.audio_url ? <SummaryNarrationAudio url={summary.audio_url} /> : null}
        <View style={styles.narrativeBlock}>
          <Text style={styles.narrative}>{summary.narrative}</Text>
        </View>
        <StructuredSummaryData data={summary.data} />
      </ScrollView>
    </SafeAreaView>
  );
}

function makeStyles(theme: ReturnType<typeof useAppTheme>) {
  return StyleSheet.create({
    safe: {
      flex: 1,
      backgroundColor: '#0B0F17',
    },
    scrollContent: {
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.xl,
    },
    padded: {
      padding: spacing.lg,
    },
    centered: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    kicker: {
      color: theme.brand,
      fontSize: 13,
      fontWeight: '700',
      letterSpacing: 0.5,
      textTransform: 'uppercase',
      marginTop: spacing.sm,
    },
    dateLine: {
      color: theme.textSecondary,
      fontSize: 14,
      marginTop: 6,
      marginBottom: spacing.md,
    },
    audioCard: {
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: '#141C33',
      padding: spacing.md,
      marginBottom: spacing.lg,
    },
    audioRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    audioLabel: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '700',
    },
    audioPlayBtn: {
      width: 48,
      height: 48,
      borderRadius: 24,
      backgroundColor: theme.brand,
      alignItems: 'center',
      justifyContent: 'center',
    },
    audioTime: {
      color: theme.textSecondary,
      fontSize: 12,
      marginTop: spacing.sm,
    },
    narrativeBlock: {
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: '#111A31',
      padding: spacing.md,
    },
    narrative: {
      color: theme.textPrimary,
      fontSize: 16,
      lineHeight: 24,
    },
    structuredBlock: {
      marginTop: spacing.lg,
    },
    structuredHeading: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '700',
      marginBottom: spacing.sm,
    },
    statRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    statLabel: {
      color: theme.textSecondary,
      fontSize: 14,
      flex: 1,
      paddingRight: spacing.md,
    },
    statValue: {
      color: theme.textPrimary,
      fontSize: 14,
      fontWeight: '600',
    },
    errorText: {
      color: '#F87171',
      fontSize: 15,
    },
  });
}
