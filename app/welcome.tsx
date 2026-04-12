import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  Easing,
  Extrapolation,
  FadeIn,
  FadeInDown,
  cancelAnimation,
  interpolate,
  interpolateColor,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { APP_DISPLAY_NAME } from '@/src/design-system/branding';
import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import { initAmplitude, isAmplitudeConfigured, trackEvent } from '@/src/analytics/amplitude';
import { usePreAuthOnboarding } from '@/src/onboarding/pre-auth-onboarding-context';
import { WELCOME_SLIDES } from '@/src/onboarding/welcome-slides';

const LAST_INDEX = WELCOME_SLIDES.length - 1;

type PageProps = {
  slide: (typeof WELCOME_SLIDES)[number];
  pageIndex: number;
  width: number;
  scrollX: SharedValue<number>;
  brandColor: string;
  mutedColor: string;
  activePageIndex: number;
};

function WelcomeSlidePage({ slide, pageIndex, width, scrollX, brandColor, mutedColor, activePageIndex }: PageProps) {
  const theme = useAppTheme();
  const pageStyle = pageStyles(theme);
  const bob = useSharedValue(0);
  const pulse = useSharedValue(0);
  const focusProgress = useSharedValue(0);
  const isActive = activePageIndex === pageIndex;
  const n = slide.paragraphs.length;

  useEffect(() => {
    if (!isActive) {
      cancelAnimation(bob);
      cancelAnimation(pulse);
      bob.value = 0;
      pulse.value = 0;
      focusProgress.value = withTiming(0, { duration: 180 });
      return;
    }
    focusProgress.value = withTiming(1, { duration: Math.min(520, 280 + n * 90), easing: Easing.out(Easing.cubic) });
    bob.value = withRepeat(
      withSequence(withTiming(-7, { duration: 950, easing: Easing.inOut(Easing.sin) }), withTiming(0, { duration: 950, easing: Easing.inOut(Easing.sin) })),
      -1,
      true
    );
    pulse.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 1600, easing: Easing.out(Easing.quad) }),
        withTiming(0, { duration: 0 })
      ),
      -1,
      false
    );
  }, [activePageIndex, bob, focusProgress, isActive, n, pageIndex, pulse]);

  const iconAnimatedStyle = useAnimatedStyle(() => {
    const inputRange = [(pageIndex - 1) * width, pageIndex * width, (pageIndex + 1) * width];
    const scale = interpolate(scrollX.value, inputRange, [0.82, 1, 0.82], Extrapolation.CLAMP);
    const rotate = interpolate(scrollX.value, inputRange, [10, 0, -10], Extrapolation.CLAMP);
    const scrollFade = interpolate(scrollX.value, inputRange, [0.5, 1, 0.5], Extrapolation.CLAMP);
    return {
      opacity: scrollFade,
      transform: [{ translateY: bob.value }, { scale }, { rotate: `${rotate}deg` }],
    };
  });

  const circleStyle = useAnimatedStyle(() => {
    const inputRange = [(pageIndex - 1) * width, pageIndex * width, (pageIndex + 1) * width];
    return {
      backgroundColor: interpolateColor(scrollX.value, inputRange, [mutedColor, brandColor, mutedColor]),
    };
  });

  const textScrollFadeStyle = useAnimatedStyle(() => {
    const inputRange = [(pageIndex - 1) * width, pageIndex * width, (pageIndex + 1) * width];
    const translateY = interpolate(scrollX.value, inputRange, [20, 0, 20], Extrapolation.CLAMP);
    const opacity = interpolate(scrollX.value, inputRange, [0.35, 1, 0.35], Extrapolation.CLAMP);
    return {
      opacity,
      transform: [{ translateY }],
    };
  });

  const titleRevealStyle = useAnimatedStyle(() => ({
    opacity: interpolate(focusProgress.value, [0, 0.12], [0, 1], Extrapolation.CLAMP),
    transform: [
      {
        translateY: interpolate(focusProgress.value, [0, 0.2], [14, 0], Extrapolation.CLAMP),
      },
    ],
  }));

  const pulseRingOuterStyle = useAnimatedStyle(() => {
    const delay = 0;
    const t = Math.max(0, Math.min(1, pulse.value * 1.15 - delay));
    return {
      opacity: (1 - t) * 0.42,
      transform: [{ scale: 1 + t * 0.55 }],
    };
  });

  const pulseRingInnerStyle = useAnimatedStyle(() => {
    const delay = 0.45 * 0.35;
    const t = Math.max(0, Math.min(1, pulse.value * 1.15 - delay));
    return {
      opacity: (1 - t) * 0.42,
      transform: [{ scale: 1 + t * 0.55 }],
    };
  });

  return (
    <View style={[pageStyle.page, { width }]}>
      <View style={pageStyle.hero}>
        <Animated.View style={[pageStyle.pulseRing, pulseRingOuterStyle]} />
        <Animated.View style={[pageStyle.pulseRing, pulseRingInnerStyle]} />
        <Animated.View style={[pageStyle.iconCircle, circleStyle, iconAnimatedStyle]}>
          <MaterialIcons name={slide.icon} size={40} color="#111827" />
        </Animated.View>
      </View>

      <Animated.View style={[pageStyle.copyColumn, textScrollFadeStyle]}>
        <ScrollView showsVerticalScrollIndicator={false} nestedScrollEnabled contentContainerStyle={pageStyle.copyScroll}>
          <Animated.View style={titleRevealStyle}>
            <Text style={pageStyle.title}>{slide.title}</Text>
          </Animated.View>
          {slide.paragraphs.map((paragraph, i) => (
            <ParagraphBlock key={i} index={i} total={n} focusProgress={focusProgress} text={paragraph} style={pageStyle} />
          ))}
        </ScrollView>
      </Animated.View>
    </View>
  );
}

function ParagraphBlock({
  index,
  total,
  focusProgress,
  text,
  style,
}: {
  index: number;
  total: number;
  focusProgress: SharedValue<number>;
  text: string;
  style: ReturnType<typeof pageStyles>;
}) {
  const animated = useAnimatedStyle(() => {
    const start = index / (total + 0.85);
    const end = start + 0.22;
    return {
      opacity: interpolate(focusProgress.value, [start, end], [0, 1], Extrapolation.CLAMP),
      transform: [
        {
          translateY: interpolate(focusProgress.value, [start, end], [12, 0], Extrapolation.CLAMP),
        },
      ],
    };
  });

  return (
    <Animated.View style={[style.paragraphWrap, animated]}>
      <View style={style.accentRule} />
      <Text style={style.body}>{text}</Text>
    </Animated.View>
  );
}

function AnimatedDot({
  active,
  brand,
  border,
}: {
  active: boolean;
  brand: string;
  border: string;
}) {
  const progress = useSharedValue(active ? 1 : 0);

  useEffect(() => {
    progress.value = withSpring(active ? 1 : 0, { damping: 16, stiffness: 200 });
  }, [active, progress]);

  const dotStyle = useAnimatedStyle(() => ({
    width: interpolate(progress.value, [0, 1], [8, 22]),
    opacity: interpolate(progress.value, [0, 1], [0.45, 1]),
    backgroundColor: interpolateColor(progress.value, [0, 1], [border, brand]),
  }));

  return <Animated.View style={[{ height: 8, borderRadius: 4 }, dotStyle]} />;
}

export default function WelcomeScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { markCompleted } = usePreAuthOnboarding();
  const scrollRef = useRef<Animated.ScrollView>(null);
  const [index, setIndex] = useState(0);
  const scrollX = useSharedValue(0);
  const lastIndexRef = useRef(0);
  const sessionStartedAtRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isAmplitudeConfigured()) return;
    sessionStartedAtRef.current = Date.now();
    void initAmplitude().then(() => {
      trackEvent('pre_auth_onboarding_started', {
        slide_count: WELCOME_SLIDES.length,
      });
    });
  }, []);

  useEffect(() => {
    if (!isAmplitudeConfigured()) return;
    const slide = WELCOME_SLIDES[index];
    if (!slide) return;
    void initAmplitude().then(() => {
      trackEvent('pre_auth_onboarding_slide_viewed', {
        slide_index: index,
        slide_title: slide.title,
        slide_icon: String(slide.icon),
        slide_count: WELCOME_SLIDES.length,
      });
    });
  }, [index]);

  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollX.value = e.contentOffset.x;
    },
  });

  const onMomentumEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const x = e.nativeEvent.contentOffset.x;
      const next = Math.round(x / Math.max(width, 1));
      const clamped = Math.max(0, Math.min(next, LAST_INDEX));
      setIndex(clamped);
      if (clamped !== lastIndexRef.current) {
        lastIndexRef.current = clamped;
        if (Platform.OS === 'ios' || Platform.OS === 'android') {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        }
      }
    },
    [width]
  );

  const goNext = useCallback(() => {
    if (index < LAST_INDEX) {
      if (isAmplitudeConfigured()) {
        void initAmplitude().then(() => {
          trackEvent('pre_auth_onboarding_next_tap', {
            from_slide_index: index,
            slide_count: WELCOME_SLIDES.length,
          });
        });
      }
      const next = index + 1;
      setIndex(next);
      scrollRef.current?.scrollTo({ x: next * width, animated: true });
    }
  }, [index, width]);

  const trackPreAuthComplete = useCallback(
    (method: 'get_started' | 'skip' | 'create_account') => {
      if (!isAmplitudeConfigured()) return;
      const started = sessionStartedAtRef.current;
      void initAmplitude().then(() => {
        trackEvent('pre_auth_onboarding_completed', {
          method,
          last_slide_index: index,
          slide_count: WELCOME_SLIDES.length,
          duration_ms: started != null ? Date.now() - started : undefined,
        });
      });
    },
    [index]
  );

  const finish = useCallback(async () => {
    trackPreAuthComplete('get_started');
    await markCompleted();
    router.replace('/login');
  }, [markCompleted, router, trackPreAuthComplete]);

  const skipToSignIn = useCallback(async () => {
    trackPreAuthComplete('skip');
    await markCompleted();
    router.replace('/login');
  }, [markCompleted, router, trackPreAuthComplete]);

  const brand = theme.brand;
  const mutedCircle = theme.surfaceAlt;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <Animated.View entering={FadeIn.duration(480)} style={styles.topBar}>
        <Text style={styles.brand}>{APP_DISPLAY_NAME}</Text>
      </Animated.View>

      <View style={styles.pagerWrap}>
        <Animated.ScrollView
          ref={scrollRef}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onScroll={onScroll}
          onMomentumScrollEnd={onMomentumEnd}
          scrollEventThrottle={16}
          decelerationRate="fast"
          bounces={false}
          style={styles.hScroll}
          contentContainerStyle={styles.pager}>
          {WELCOME_SLIDES.map((slide, i) => (
            <WelcomeSlidePage
              key={i}
              slide={slide}
              pageIndex={i}
              width={width}
              scrollX={scrollX}
              brandColor={brand}
              mutedColor={mutedCircle}
              activePageIndex={index}
            />
          ))}
        </Animated.ScrollView>
      </View>

      <Animated.View entering={FadeInDown.delay(180).springify()} style={styles.dots}>
        {WELCOME_SLIDES.map((_, i) => (
          <AnimatedDot key={i} active={i === index} brand={theme.brand} border={theme.border} />
        ))}
      </Animated.View>

      <Animated.View key={index} entering={FadeInDown.duration(300).springify()} style={styles.footer}>
        {index < LAST_INDEX ? (
          <Pressable
            onPress={goNext}
            style={({ pressed }: { pressed: boolean }) => [styles.primaryBtn, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Next slide">
            <Text style={styles.primaryBtnText}>Next</Text>
            <MaterialIcons name="arrow-forward" size={20} color="#111827" />
          </Pressable>
        ) : (
          <Pressable
            onPress={() => void finish()}
            style={({ pressed }: { pressed: boolean }) => [styles.primaryBtn, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Continue to sign in">
            <Text style={styles.primaryBtnText}>Get started</Text>
            <MaterialIcons name="login" size={20} color="#111827" />
          </Pressable>
        )}
        {index < LAST_INDEX ? (
          <Pressable
            onPress={() => void skipToSignIn()}
            style={styles.skipBtn}
            accessibilityRole="button"
            accessibilityLabel="Skip to sign in">
            <Text style={styles.skipText}>Skip</Text>
          </Pressable>
        ) : (
          <Pressable
            onPress={() => {
              void (async () => {
                trackPreAuthComplete('create_account');
                await markCompleted();
                router.push('/register');
              })();
            }}
            style={styles.skipBtn}
            accessibilityRole="button"
            accessibilityLabel="Create account">
            <Text style={styles.skipText}>Create account</Text>
          </Pressable>
        )}
      </Animated.View>
    </SafeAreaView>
  );
}

function pageStyles(theme: ReturnType<typeof useAppTheme>) {
  return StyleSheet.create({
    page: {
      flex: 1,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
    },
    hero: {
      alignItems: 'center',
      justifyContent: 'center',
      height: 116,
      marginBottom: spacing.sm,
    },
    pulseRing: {
      position: 'absolute',
      width: 88,
      height: 88,
      borderRadius: 44,
      borderWidth: 2,
      borderColor: theme.brand,
    },
    iconCircle: {
      width: 80,
      height: 80,
      borderRadius: 40,
      alignItems: 'center',
      justifyContent: 'center',
    },
    copyColumn: {
      flex: 1,
      minHeight: 120,
    },
    copyScroll: {
      paddingBottom: spacing.xl,
      gap: spacing.md,
    },
    title: {
      fontSize: 24,
      fontWeight: '800',
      textAlign: 'center',
      lineHeight: 30,
      color: theme.textPrimary,
      marginBottom: spacing.sm,
    },
    paragraphWrap: {
      gap: spacing.sm,
    },
    accentRule: {
      alignSelf: 'center',
      width: 36,
      height: 3,
      borderRadius: 2,
      backgroundColor: theme.brand,
      opacity: 0.55,
      marginBottom: 2,
    },
    body: {
      fontSize: 15,
      lineHeight: 23,
      textAlign: 'center',
      color: theme.textSecondary,
    },
  });
}

function makeStyles(theme: ReturnType<typeof useAppTheme>) {
  return StyleSheet.create({
    safe: {
      flex: 1,
      backgroundColor: theme.background,
    },
    topBar: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      paddingBottom: spacing.xs,
    },
    brand: {
      color: theme.textSecondary,
      fontSize: 13,
      fontWeight: '700',
      letterSpacing: 0.5,
      textTransform: 'uppercase',
    },
    pagerWrap: {
      flex: 1,
    },
    hScroll: {
      flex: 1,
    },
    pager: {
      alignItems: 'stretch',
    },
    dots: {
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      gap: 8,
      paddingVertical: spacing.sm,
    },
    footer: {
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.lg,
      gap: spacing.sm,
    },
    primaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      backgroundColor: theme.brand,
      borderRadius: radius.md,
      paddingVertical: spacing.md,
      minHeight: 52,
    },
    pressed: { opacity: 0.9 },
    primaryBtnText: {
      color: '#111827',
      fontSize: 16,
      fontWeight: '900',
    },
    skipBtn: {
      alignItems: 'center',
      paddingVertical: spacing.sm,
    },
    skipText: {
      color: theme.textSecondary,
      fontSize: 14,
      fontWeight: '700',
    },
  });
}
