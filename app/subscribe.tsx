import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import type { ProductSubscription } from 'expo-iap';
import * as Linking from 'expo-linking';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { initAmplitude, isAmplitudeConfigured, trackEvent } from '@/src/analytics/amplitude';
import { useAuth } from '@/src/auth/auth-context';
import { setStoredValue } from '@/src/auth/session-storage';
import { Screen } from '@/src/design-system/components';
import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import type { IapSubscriptionProductId } from '@/src/constants/iap-products';
import { updateUserOnboarding } from '@/src/services/user-settings-api';
import type { SubscriptionPlanCatalogItem } from '@/src/services/subscriptions-api';
import { useOnboardingGate } from '@/src/onboarding/use-onboarding-gate';
import { SUBSCRIBE_INITIAL_PITCH_SHOWN_USER_ID_KEY } from '@/src/storage/app-storage-keys';
import { APP_HOME_HREF, navigateBackOrReplace } from '@/src/navigation/navigate-back-or-replace';
import { ORDERED_PLAN_SKUS, PLAN_COPY, planTierLabel } from '@/src/subscription/plan-catalog';
import { getSubscribeFeaturePitch, type SubscribeFeaturePitch } from '@/src/subscription/subscribe-feature-pitches';
import { SubscribeExploreFirstCta } from '@/src/subscription/subscribe-explore-first-cta';
import { describeSubscriptionIntroOffer } from '@/src/subscription/subscription-promo-line';
import { useSubscription } from '@/src/subscription/subscription-context';

const TERMS_URL = 'https://garaa.ai/terms';
const PRIVACY_URL = 'https://garaa.ai/privacy';

type PlanRow = {
  sku: string;
  sub: ProductSubscription | undefined;
  meta?: SubscriptionPlanCatalogItem;
};

function isYearlyPlan(row: PlanRow): boolean {
  if (row.meta?.plan === 'yearly') return true;
  return row.sku.toLowerCase().includes('year');
}

function formatMoneyMajorUnits(amount: number, currencyCode?: string | null): string {
  const code = currencyCode?.trim() || 'USD';
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: code, maximumFractionDigits: 2 }).format(
      amount
    );
  } catch {
    return amount.toFixed(2);
  }
}

function dailyPriceLine(row: PlanRow): string | null {
  const { sub } = row;
  if (!sub?.price || sub.price <= 0) return null;
  const currency = 'currency' in sub && sub.currency ? sub.currency : 'USD';
  const days = isYearlyPlan(row) ? 365 : 7;
  const perDay = sub.price / days;
  return `${formatMoneyMajorUnits(perDay, currency)} per day`;
}

function savingsBadgePercent(rows: PlanRow[]): number | null {
  const yearly = rows.find(isYearlyPlan);
  const weekly = rows.find((r) => !isYearlyPlan(r));
  const yp = yearly?.sub?.price;
  const wp = weekly?.sub?.price;
  if (typeof yp !== 'number' || typeof wp !== 'number' || yp <= 0 || wp <= 0) return null;
  const ifWeeklyForYear = wp * 52;
  if (ifWeeklyForYear <= yp) return null;
  return Math.round(((ifWeeklyForYear - yp) / ifWeeklyForYear) * 100);
}

function SubscribeFeaturePitchCard({
  pitch,
  styles,
}: {
  pitch: SubscribeFeaturePitch;
  styles: ReturnType<typeof makeStyles>;
}) {
  return (
    <View style={styles.pitchCard}>
      <View style={styles.pitchAccentBar} />
      <Text style={styles.pitchEyebrow}>Included with Garaa+</Text>
      <Text style={styles.pitchTitle}>{pitch.title}</Text>
      {pitch.paragraphs.map((paragraph, i) => (
        <Text key={i} style={[styles.pitchParagraph, i > 0 && styles.pitchParagraphGap]}>
          {paragraph}
        </Text>
      ))}
    </View>
  );
}

function SubscribeHeroIcons({
  pitch,
  styles,
}: {
  pitch: SubscribeFeaturePitch | null;
  styles: ReturnType<typeof makeStyles>;
}) {
  if (pitch) {
    return (
      <View style={styles.heroIcons}>
        <View style={styles.heroCircleLarge}>
          <MaterialIcons name={pitch.icon} size={28} color="#111827" />
        </View>
      </View>
    );
  }
  return (
    <View style={styles.heroIcons}>
      <View style={styles.heroCircle}>
        <MaterialIcons name="groups" size={22} color="#111827" />
      </View>
      <View style={styles.heroCircle}>
        <MaterialIcons name="home" size={20} color="#111827" />
      </View>
      <View style={styles.heroCircle}>
        <MaterialIcons name="favorite" size={20} color="#111827" />
      </View>
    </View>
  );
}

const EXPLORE_BOTTOM_BAR_HEIGHT = 34;

export default function SubscribeScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const navigation = useNavigation();
  const { user } = useAuth();
  const onboardingGate = useOnboardingGate();
  const { feature: featureParam, fromInitialLogin: fromInitialLoginParam } = useLocalSearchParams<{
    feature?: string | string[];
    fromInitialLogin?: string | string[];
  }>();
  const isFromInitialLogin =
    fromInitialLoginParam === '1' ||
    (Array.isArray(fromInitialLoginParam) && fromInitialLoginParam[0] === '1');
  const featurePitch = useMemo(() => getSubscribeFeaturePitch(featureParam), [featureParam]);
  const featureKey = useMemo(() => {
    if (featureParam == null) return undefined;
    const raw = Array.isArray(featureParam) ? featureParam[0] : featureParam;
    const k = raw?.trim()?.toLowerCase();
    return k || undefined;
  }, [featureParam]);
  const paywallViewLoggedRef = useRef(false);
  const {
    isIapAvailable,
    connected,
    subscriptions,
    isSubscribed,
    backendSubscription,
    planCatalog,
    loading,
    restoring,
    purchasingSku,
    lastError,
    refresh,
    purchase,
    restore,
    clearError,
  } = useSubscription();

  useEffect(() => {
    if (!isAmplitudeConfigured() || paywallViewLoggedRef.current) return;
    paywallViewLoggedRef.current = true;
    void initAmplitude().then(() => {
      trackEvent('paywall_viewed', {
        feature_pitch_key: featureKey,
        iap_available: isIapAvailable,
      });
    });
  }, [featureKey, isIapAvailable]);

  useEffect(() => {
    if (!isFromInitialLogin || !user?.id) return;
    void setStoredValue(SUBSCRIBE_INITIAL_PITCH_SHOWN_USER_ID_KEY, user.id);
  }, [isFromInitialLogin, user?.id]);

  const showExploreFirst =
    !onboardingGate.loading &&
    !isSubscribed &&
    onboardingGate.profile != null &&
    onboardingGate.profile.onboarding_completed !== true;

  const exploreAppWithoutSubscribing = useCallback(async () => {
    try {
      await updateUserOnboarding({ onboarding_completed: true });
      await onboardingGate.refresh();
      router.replace('/(tabs)');
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not continue. Please try again.';
      Alert.alert('Something went wrong', message);
    }
  }, [onboardingGate.refresh, router]);

  const scrollBottomPadding = useMemo(() => {
    if (!showExploreFirst) return spacing.xl;
    return spacing.lg + EXPLORE_BOTTOM_BAR_HEIGHT + Math.max(insets.bottom, 8);
  }, [showExploreFirst, insets.bottom]);

  const rows = useMemo((): PlanRow[] => {
    const bySku = new Map<string, PlanRow>();

    if (planCatalog.length > 0) {
      for (const meta of planCatalog) {
        const sku = meta.productId.trim();
        if (!sku) continue;
        bySku.set(sku, {
          sku,
          sub: subscriptions.find((s) => s.id === sku),
          meta,
        });
      }
    } else {
      for (const sku of ORDERED_PLAN_SKUS) {
        bySku.set(sku, {
          sku,
          sub: subscriptions.find((s) => s.id === sku),
        });
      }
    }

    for (const sub of subscriptions) {
      const sku = sub.id;
      if (bySku.has(sku)) continue;
      bySku.set(sku, { sku, sub });
    }

    return Array.from(bySku.values());
  }, [planCatalog, subscriptions]);

  const sortedRows = useMemo(() => {
    const copy = [...rows];
    copy.sort((a, b) => {
      const ay = isYearlyPlan(a) ? 0 : 1;
      const by = isYearlyPlan(b) ? 0 : 1;
      return ay - by;
    });
    return copy;
  }, [rows]);

  const savePercent = useMemo(() => savingsBadgePercent(sortedRows), [sortedRows]);

  const catalogIntroLine = useMemo(() => {
    for (const r of sortedRows) {
      const line = describeSubscriptionIntroOffer(r.sub);
      if (line) return line;
    }
    return null;
  }, [sortedRows]);

  const defaultSku = sortedRows.find(isYearlyPlan)?.sku ?? sortedRows[0]?.sku ?? '';
  const [selectedSku, setSelectedSku] = useState(defaultSku);

  useEffect(() => {
    if (!defaultSku) return;
    if (!sortedRows.some((r) => r.sku === selectedSku)) {
      setSelectedSku(defaultSku);
    }
  }, [defaultSku, selectedSku, sortedRows]);

  if (!isIapAvailable) {
    return (
      <View style={styles.webSubscribeRoot}>
        <Screen
          title="Garaa+ subscription"
          subtitle="Unlock premium features on your phone."
          onRefresh={refresh}
          refreshing={loading}>
          {featurePitch ? <SubscribeFeaturePitchCard pitch={featurePitch} styles={styles} /> : null}
          <View style={styles.notice}>
            <MaterialIcons name="phone-iphone" size={40} color={theme.textSecondary} />
            <Text style={styles.noticeTitle}>Available on iOS and Android</Text>
            <Text style={styles.noticeBody}>
              Subscriptions are purchased through the App Store or Google Play. Open Garaa on your device to subscribe or
              restore a purchase.
            </Text>
          </View>
          {planCatalog.length > 0 ? (
            <View style={styles.plans}>
              <Text style={styles.webCatalogTitle}>Plans</Text>
              {planCatalog.map((meta) => (
                <View key={meta.productId} style={styles.planCardLegacy}>
                  <View style={styles.planHeaderLegacy}>
                    <Text style={styles.planLabelLegacy}>{planTierLabel(meta.plan)}</Text>
                    <View style={styles.creditsPill}>
                      <MaterialIcons name="bolt" size={16} color={theme.brand} />
                      <Text style={styles.creditsPillText}>
                        {meta.credits} credits / {meta.interval}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.planDescriptionLegacy}>{meta.description}</Text>
                </View>
              ))}
            </View>
          ) : null}
          <View style={styles.footerLinks}>
            <LegalLink label="Terms of Service" url={TERMS_URL} theme={theme} />
            <Text style={styles.footerDot}>·</Text>
            <LegalLink label="Privacy Policy" url={PRIVACY_URL} theme={theme} />
          </View>
          {showExploreFirst ? <View style={{ height: EXPLORE_BOTTOM_BAR_HEIGHT + 8 }} /> : null}
          <Pressable
            onPress={() => navigateBackOrReplace(router, { navigation, fallback: APP_HOME_HREF })}
            style={({ pressed }: { pressed: boolean }) => [styles.secondaryBtn, pressed && styles.btnPressed]}
            accessibilityRole="button"
            accessibilityLabel="Go back">
            <Text style={styles.secondaryBtnText}>Go back</Text>
          </Pressable>
        </Screen>
        {showExploreFirst ? (
          <View
            style={[
              styles.exploreBottomBar,
              {
                paddingBottom: Math.max(insets.bottom, 10),
                backgroundColor: theme.background,
                borderTopColor: theme.border,
              },
            ]}
            pointerEvents="box-none">
            <SubscribeExploreFirstCta onPress={() => void exploreAppWithoutSubscribing()} />
          </View>
        ) : null}
      </View>
    );
  }

  const selectedRow = sortedRows.find((r) => r.sku === selectedSku);
  const selectedSub = selectedRow?.sub;
  const introLine = describeSubscriptionIntroOffer(selectedSub);
  const primaryCta = isSubscribed
    ? 'Subscribed'
    : introLine
      ? 'START FREE TRIAL'
      : 'SUBSCRIBE';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.pagePad}>
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: scrollBottomPadding }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator>
          <View style={styles.heroBlock}>
            <SubscribeHeroIcons pitch={featurePitch} styles={styles} />
            <Text style={styles.heroTitle} numberOfLines={2}>
              Choose your household plan
            </Text>
            {featurePitch ? (
              <Text style={styles.heroSub} numberOfLines={2}>
                Here’s what you unlock when you subscribe—starting with what you just opened in the menu.
              </Text>
            ) : null}
          </View>

          {featurePitch ? <SubscribeFeaturePitchCard pitch={featurePitch} styles={styles} /> : null}

          {lastError ? (
            <View style={styles.errorBanner}>
              <MaterialIcons name="error-outline" size={18} color={theme.danger} />
              <Text style={styles.errorText} numberOfLines={2}>
                {lastError}
              </Text>
              <Pressable onPress={clearError} accessibilityRole="button" accessibilityLabel="Dismiss error">
                <MaterialIcons name="close" size={18} color={theme.textSecondary} />
              </Pressable>
            </View>
          ) : null}

          {isSubscribed ? (
            <View style={styles.successCard}>
              <MaterialIcons name="verified" size={24} color={theme.brand} />
              <Text style={styles.successTitle}>You are subscribed</Text>
              <Text style={styles.successBody} numberOfLines={3}>
                Manage or cancel in your {Platform.OS === 'ios' ? 'App Store' : 'Play Store'} account.
              </Text>
              {backendSubscription?.expiresAt ? (
                <Text style={styles.successMeta} numberOfLines={2}>
                  {backendSubscription.status === 'active' ? 'Renews or ends' : 'Ends'}:{' '}
                  {new Date(backendSubscription.expiresAt).toLocaleString()}
                </Text>
              ) : null}
            </View>
          ) : null}

          {!isSubscribed ? (
            <>
              {!connected && !loading ? (
                <View style={styles.hintRow}>
                  <Text style={styles.hintText} numberOfLines={1}>
                    Connecting to the store…
                  </Text>
                  <Pressable
                    onPress={() => void refresh()}
                    style={({ pressed }: { pressed: boolean }) => [styles.linkBtn, pressed && styles.btnPressed]}
                    accessibilityRole="button"
                    accessibilityLabel="Retry store">
                    <Text style={styles.linkBtnText}>Retry</Text>
                  </Pressable>
                </View>
              ) : null}

              <View style={styles.trialRow} accessibilityRole="text" accessibilityLabel="Free trial included when eligible">
                <Text style={styles.trialLabel}>
                  {trialLengthCopy(catalogIntroLine)} free trial included
                </Text>
                <View style={styles.trialCheckBadge}>
                  <MaterialIcons name="check" size={18} color="#111827" />
                </View>
              </View>

              <View style={styles.planList}>
                {sortedRows.map((row) => {
                  const { sku, sub, meta } = row;
                  const fallback = PLAN_COPY[sku as IapSubscriptionProductId];
                  const displayTitle = isYearlyPlan(row) ? 'Annual' : 'Weekly';
                  const price = sub?.displayPrice ?? '—';
                  const selected = sku === selectedSku;
                  const intro = describeSubscriptionIntroOffer(sub);
                  const daily = dailyPriceLine(row);
                  const subline = intro
                    ? 'Trial available'
                    : isYearlyPlan(row)
                      ? 'Billed yearly'
                      : 'Billed weekly';

                  return (
                    <Pressable
                      key={sku}
                      onPress={() => setSelectedSku(sku)}
                      style={({ pressed }: { pressed: boolean }) => [
                        styles.selectableCard,
                        selected && styles.selectableCardSelected,
                        pressed && styles.btnPressed,
                      ]}
                      accessibilityRole="radio"
                      accessibilityState={{ selected, checked: selected }}>
                      <View style={styles.cardTopRow}>
                        <View style={styles.cardTitleRow}>
                          <Text style={styles.cardTitle} numberOfLines={1}>
                            {displayTitle}
                          </Text>
                          {isYearlyPlan(row) && savePercent != null && savePercent > 0 ? (
                            <View style={styles.savePill}>
                              <Text style={styles.savePillText} numberOfLines={1}>
                                SAVE {savePercent}%
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        {selected ? (
                          <View style={styles.checkCircle}>
                            <MaterialIcons name="check" size={16} color="#FFFFFF" />
                          </View>
                        ) : (
                          <View style={styles.checkCircleEmpty} />
                        )}
                      </View>
                      <View style={styles.priceRow}>
                        <View style={styles.priceCol}>
                          <Text style={styles.priceMain} numberOfLines={1}>
                            {price}
                          </Text>
                          <Text style={styles.priceSub} numberOfLines={1}>
                            {subline}
                            {meta
                              ? ` · ${meta.credits} credits/${meta.interval === 'year' ? 'yr' : 'wk'}`
                              : fallback
                                ? ` · ${fallback.blurb}`
                                : ''}
                          </Text>
                        </View>
                        {daily ? (
                          <Text style={styles.perDay} numberOfLines={2}>
                            {daily}
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : null}

          <View style={styles.bottomBlock}>
            {!isSubscribed ? (
              <>
                <Pressable
                  onPress={() => {
                    if (!selectedSku || !selectedSub) return;
                    if (isAmplitudeConfigured()) {
                      void initAmplitude().then(() => {
                        trackEvent('subscription_purchase_tap', {
                          sku: selectedSku,
                          platform: Platform.OS,
                        });
                      });
                    }
                    void purchase(selectedSku);
                  }}
                  disabled={!selectedSub || Boolean(purchasingSku) || isSubscribed}
                  style={({ pressed }: { pressed: boolean }) => [
                    styles.ctaPrimary,
                    (!selectedSub || purchasingSku || isSubscribed) && styles.ctaPrimaryDisabled,
                    pressed && selectedSub && !purchasingSku && !isSubscribed && styles.btnPressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={primaryCta}>
                  {purchasingSku ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.ctaPrimaryText}>{isSubscribed ? 'Subscribed' : primaryCta}</Text>
                  )}
                </Pressable>
              </>
            ) : null}

            <View style={styles.secureRow}>
              <MaterialIcons name="verified-user" size={14} color={theme.textSecondary} />
              <Text style={styles.secureText} numberOfLines={1}>
                {Platform.OS === 'ios' ? 'App Store' : 'Google Play'} · Cancel anytime
              </Text>
            </View>

            <Pressable
              onPress={() => {
                if (isAmplitudeConfigured()) {
                  void initAmplitude().then(() => {
                    trackEvent('subscription_restore_tap', { platform: Platform.OS });
                  });
                }
                void restore();
              }}
              disabled={restoring || Boolean(purchasingSku)}
              style={({ pressed }: { pressed: boolean }) => [styles.restoreBtn, pressed && !restoring && styles.btnPressed]}
              accessibilityRole="button"
              accessibilityLabel="Restore purchases">
              {restoring ? (
                <ActivityIndicator color={theme.brand} size="small" />
              ) : (
                <Text style={styles.restoreBtnText}>Restore purchases</Text>
              )}
            </Pressable>

            <View style={styles.footerLinks}>
              <LegalLink label="Terms" url={TERMS_URL} theme={theme} />
              <Text style={styles.footerDot}>·</Text>
              <LegalLink label="Privacy" url={PRIVACY_URL} theme={theme} />
            </View>

            <Text style={styles.legal} numberOfLines={2}>
              Trial when eligible per store. Cancel 24h before renewal in account settings.
            </Text>
          </View>
        </ScrollView>
        {showExploreFirst ? (
          <View
            style={[
              styles.exploreBottomBar,
              {
                paddingBottom: Math.max(insets.bottom, 8),
                backgroundColor: theme.background,
                borderTopColor: theme.border,
              },
            ]}
            pointerEvents="box-none">
            <SubscribeExploreFirstCta
              onPress={() => void exploreAppWithoutSubscribing()}
              disabled={Boolean(purchasingSku)}
            />
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

function trialLengthCopy(introLine: string | null): string {
  const m = introLine?.match(/^(\d+)\s+(day|week|month|year)/i);
  if (m) {
    const n = m[1];
    const u = m[2].toLowerCase();
    if (u === 'day') return n === '1' ? '1-day' : `${n}-day`;
    if (u === 'week') return n === '1' ? '1-week' : `${n}-week`;
    if (u === 'month') return n === '1' ? '1-month' : `${n}-month`;
    if (u === 'year') return n === '1' ? '1-year' : `${n}-year`;
  }
  return '7-day';
}

function LegalLink({ label, url, theme }: { label: string; url: string; theme: ReturnType<typeof useAppTheme> }) {
  return (
    <Text
      onPress={() => void Linking.openURL(url)}
      style={{
        color: theme.textSecondary,
        fontSize: 13,
        fontWeight: '600',
        textDecorationLine: 'underline',
      }}
      accessibilityRole="link"
      accessibilityLabel={label}>
      {label}
    </Text>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: theme.background,
    },
    pagePad: {
      flex: 1,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.sm,
    },
    scrollView: {
      flex: 1,
    },
    scrollContent: {
      flexGrow: 1,
    },
    webSubscribeRoot: {
      flex: 1,
      backgroundColor: theme.background,
    },
    exploreBottomBar: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      paddingTop: 4,
      borderTopWidth: StyleSheet.hairlineWidth,
      alignItems: 'center',
    },
    heroBlock: {
      alignItems: 'center',
      marginTop: spacing.sm,
      marginBottom: spacing.xl,
    },
    heroIcons: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
    },
    heroCircle: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: theme.brand,
      alignItems: 'center',
      justifyContent: 'center',
    },
    heroCircleLarge: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: theme.brand,
      alignItems: 'center',
      justifyContent: 'center',
    },
    heroTitle: {
      color: theme.textPrimary,
      fontSize: 22,
      fontWeight: '800',
      textAlign: 'center',
      letterSpacing: -0.5,
      lineHeight: 26,
      marginTop: spacing.sm,
      paddingHorizontal: spacing.xs,
    },
    heroSub: {
      color: theme.textSecondary,
      fontSize: 14,
      fontWeight: '600',
      textAlign: 'center',
      lineHeight: 20,
      marginTop: spacing.xs,
      paddingHorizontal: spacing.sm,
    },
    pitchCard: {
      backgroundColor: theme.surface,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      padding: spacing.md,
      marginBottom: spacing.md,
      gap: spacing.sm,
    },
    pitchAccentBar: {
      alignSelf: 'center',
      width: 40,
      height: 3,
      borderRadius: 2,
      backgroundColor: theme.brand,
      opacity: 0.6,
      marginBottom: 4,
    },
    pitchEyebrow: {
      color: theme.brand,
      fontSize: 11,
      fontWeight: '800',
      letterSpacing: 0.8,
      textTransform: 'uppercase',
      textAlign: 'center',
    },
    pitchTitle: {
      color: theme.textPrimary,
      fontSize: 18,
      fontWeight: '800',
      textAlign: 'center',
      lineHeight: 24,
      marginBottom: spacing.xs,
    },
    pitchParagraph: {
      color: theme.textSecondary,
      fontSize: 14,
      lineHeight: 21,
      textAlign: 'center',
    },
    pitchParagraphGap: {
      marginTop: spacing.md,
    },
    trialRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      backgroundColor: theme.surface,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
      marginBottom: spacing.xs,
    },
    trialLabel: {
      flex: 1,
      color: theme.textPrimary,
      fontSize: 14,
      fontWeight: '700',
      lineHeight: 20,
    },
    trialCheckBadge: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: theme.brand,
      alignItems: 'center',
      justifyContent: 'center',
    },
    planList: {
      gap: spacing.sm,
      marginBottom: spacing.sm,
    },
    selectableCard: {
      backgroundColor: theme.surface,
      borderRadius: radius.md,
      borderWidth: 2,
      borderColor: theme.border,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
      gap: 6,
    },
    selectableCardSelected: {
      borderColor: theme.brand,
      backgroundColor: theme.surfaceAlt,
    },
    checkCircle: {
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: '#111827',
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkCircleEmpty: {
      width: 24,
      height: 24,
      borderRadius: 12,
      borderWidth: 2,
      borderColor: theme.border,
    },
    cardTopRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    cardTitleRow: {
      flex: 1,
      gap: 6,
    },
    cardTitle: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '800',
    },
    savePill: {
      alignSelf: 'flex-start',
      backgroundColor: '#FCD34D',
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.full,
    },
    savePillText: {
      color: '#111827',
      fontSize: 10,
      fontWeight: '800',
    },
    priceRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      gap: spacing.sm,
    },
    priceCol: {
      flex: 1,
      minWidth: 0,
    },
    priceMain: {
      color: theme.textPrimary,
      fontSize: 18,
      fontWeight: '800',
    },
    priceSub: {
      color: theme.textSecondary,
      fontSize: 11,
      marginTop: 2,
    },
    perDay: {
      color: theme.textPrimary,
      fontSize: 11,
      fontWeight: '700',
      textAlign: 'right',
      maxWidth: '42%',
    },
    bottomBlock: {
      flexShrink: 0,
      paddingTop: spacing.sm,
      gap: 4,
    },
    ctaPrimary: {
      backgroundColor: '#111827',
      borderRadius: radius.md,
      paddingVertical: spacing.sm + 2,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 44,
    },
    ctaPrimaryDisabled: {
      opacity: 0.45,
    },
    ctaPrimaryText: {
      color: '#FFFFFF',
      fontSize: 14,
      fontWeight: '900',
      letterSpacing: 0.6,
    },
    secureRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      justifyContent: 'center',
    },
    secureText: {
      color: theme.textSecondary,
      fontSize: 11,
      flex: 1,
    },
    restoreBtn: {
      alignItems: 'center',
      paddingVertical: 2,
    },
    restoreBtnText: {
      color: theme.brand,
      fontSize: 12,
      fontWeight: '700',
    },
    footerLinks: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    footerDot: {
      color: theme.textSecondary,
      fontSize: 11,
    },
    legal: {
      color: theme.textSecondary,
      fontSize: 10,
      lineHeight: 14,
      textAlign: 'center',
    },
    notice: {
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: spacing.xl,
      paddingHorizontal: spacing.md,
    },
    noticeTitle: {
      color: theme.textPrimary,
      fontSize: 18,
      fontWeight: '800',
      textAlign: 'center',
    },
    noticeBody: {
      color: theme.textSecondary,
      fontSize: 14,
      lineHeight: 20,
      textAlign: 'center',
    },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      backgroundColor: 'rgba(248, 113, 113, 0.12)',
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: theme.danger,
      paddingVertical: spacing.xs,
      paddingHorizontal: spacing.sm,
      marginBottom: spacing.xs,
    },
    errorText: {
      flex: 1,
      color: theme.textPrimary,
      fontSize: 12,
      lineHeight: 16,
    },
    successCard: {
      gap: spacing.xs,
      backgroundColor: theme.surface,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      padding: spacing.md,
    },
    successTitle: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '800',
    },
    successBody: {
      color: theme.textSecondary,
      fontSize: 12,
      lineHeight: 16,
    },
    successMeta: {
      color: theme.textSecondary,
      fontSize: 11,
      lineHeight: 14,
      marginTop: 2,
    },
    hintRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    hintText: {
      flex: 1,
      color: theme.textSecondary,
      fontSize: 14,
    },
    linkBtn: {
      paddingVertical: spacing.xs,
      paddingHorizontal: spacing.sm,
    },
    linkBtnText: {
      color: theme.brand,
      fontWeight: '800',
      fontSize: 14,
    },
    plans: {
      gap: spacing.md,
    },
    planCardLegacy: {
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.border,
      padding: spacing.lg,
      gap: spacing.sm,
    },
    planHeaderLegacy: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'baseline',
    },
    planLabelLegacy: {
      color: theme.textPrimary,
      fontSize: 20,
      fontWeight: '800',
    },
    planDescriptionLegacy: {
      color: theme.textSecondary,
      fontSize: 13,
      lineHeight: 18,
    },
    secondaryBtn: {
      marginTop: spacing.md,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.lg,
    },
    secondaryBtnText: {
      color: theme.textPrimary,
      fontWeight: '700',
      fontSize: 15,
    },
    btnPressed: {
      opacity: 0.88,
    },
    webCatalogTitle: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '800',
      marginBottom: spacing.sm,
    },
    creditsPill: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 6,
      marginTop: spacing.xs,
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: radius.full,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceAlt,
    },
    creditsPillText: {
      color: theme.textSecondary,
      fontSize: 13,
      fontWeight: '700',
    },
    planBlurb: {
      color: theme.textSecondary,
      fontSize: 14,
      lineHeight: 20,
    },
  });
