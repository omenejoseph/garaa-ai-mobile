import type { ActiveSubscription, ProductSubscription, Purchase } from 'expo-iap';
import { getAvailablePurchases, useIAP } from 'expo-iap';
import { getUserFriendlyErrorMessage, isUserCancelledError } from 'expo-iap/build/utils/errorMapping';
import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform } from 'react-native';

import { useAuth } from '@/src/auth/auth-context';
import { IAP_SUBSCRIPTION_PRODUCT_IDS } from '@/src/constants/iap-products';
import { getUserFriendlyApiMessage } from '@/src/services/api-errors-core';
import {
  getHouseholdSubscription,
  getSubscriptionPlans,
  verifyHouseholdSubscriptionPurchase,
  type HouseholdSubscription,
  type SubscriptionPlanCatalogItem,
} from '@/src/services/subscriptions-api';
import { getAndroidSubscriptionOfferInputs } from '@/src/subscription/android-offers';
import { describeSubscriptionIntroOffer } from '@/src/subscription/subscription-promo-line';
import { mergeSubscriptionProductIds } from '@/src/subscription/subscription-skus';

type SubscriptionContextValue = {
  isIapAvailable: boolean;
  connected: boolean;
  subscriptions: ProductSubscription[];
  activeSubscriptions: ActiveSubscription[];
  /** Entitlement: backend when loaded, otherwise store on native only. */
  isSubscribed: boolean;
  backendSubscription: HouseholdSubscription | null;
  backendLoaded: boolean;
  /** Server-defined plans (credits, description, product_id). */
  planCatalog: SubscriptionPlanCatalogItem[];
  planCatalogLoaded: boolean;
  loading: boolean;
  restoring: boolean;
  purchasingSku: string | null;
  lastError: string | null;
  refresh: () => Promise<void>;
  purchase: (sku: string) => Promise<void>;
  restore: () => Promise<void>;
  clearError: () => void;
};

const SubscriptionContext = createContext<SubscriptionContextValue | null>(null);

function isTrackedSubscriptionPurchase(purchase: Purchase, catalog: SubscriptionPlanCatalogItem[]): boolean {
  return mergeSubscriptionProductIds(catalog).includes(purchase.productId);
}

function verifyPlatformFromPurchase(purchase: Purchase): 'apple' | 'google' {
  return purchase.store === 'apple' ? 'apple' : 'google';
}

function SubscriptionProviderWeb({ children }: PropsWithChildren) {
  const { householdId } = useAuth();
  const [backendSub, setBackendSub] = useState<HouseholdSubscription | null>(null);
  const [backendLoaded, setBackendLoaded] = useState(false);
  const [planCatalog, setPlanCatalog] = useState<SubscriptionPlanCatalogItem[]>([]);
  const [planCatalogLoaded, setPlanCatalogLoaded] = useState(false);

  const fetchPlanCatalog = useCallback(async (): Promise<SubscriptionPlanCatalogItem[]> => {
    setPlanCatalogLoaded(false);
    try {
      const rows = await getSubscriptionPlans();
      setPlanCatalog(rows);
      return rows;
    } catch {
      setPlanCatalog([]);
      return [];
    } finally {
      setPlanCatalogLoaded(true);
    }
  }, []);

  const fetchBackendSub = useCallback(async () => {
    if (!householdId) {
      setBackendSub(null);
      setBackendLoaded(true);
      return;
    }
    try {
      const row = await getHouseholdSubscription(householdId);
      setBackendSub(row);
    } catch {
      setBackendSub(null);
    } finally {
      setBackendLoaded(true);
    }
  }, [householdId]);

  useEffect(() => {
    void fetchPlanCatalog();
  }, [fetchPlanCatalog]);

  useEffect(() => {
    setBackendLoaded(false);
    void fetchBackendSub();
  }, [fetchBackendSub]);

  const isSubscribed = backendSub?.status === 'active';

  const refreshAll = useCallback(async () => {
    await Promise.all([fetchPlanCatalog(), fetchBackendSub()]);
  }, [fetchPlanCatalog, fetchBackendSub]);

  const value = useMemo<SubscriptionContextValue>(
    () => ({
      isIapAvailable: false,
      connected: false,
      subscriptions: [],
      activeSubscriptions: [],
      isSubscribed,
      backendSubscription: backendSub,
      backendLoaded,
      planCatalog,
      planCatalogLoaded,
      loading: !backendLoaded || !planCatalogLoaded,
      restoring: false,
      purchasingSku: null,
      lastError: null,
      refresh: refreshAll,
      purchase: async () => {
        throw new Error('In-app purchases are only available in the iOS or Android app.');
      },
      restore: async () => {},
      clearError: () => {},
    }),
    [isSubscribed, backendSub, backendLoaded, planCatalog, planCatalogLoaded, refreshAll]
  );

  return <SubscriptionContext.Provider value={value}>{children}</SubscriptionContext.Provider>;
}

function SubscriptionProviderNative({ children }: PropsWithChildren) {
  const { householdId } = useAuth();
  const householdIdRef = useRef<string | null>(null);
  householdIdRef.current = householdId;

  const finishRef = useRef<((purchase: Purchase) => Promise<void>) | null>(null);
  const fetchBackendRef = useRef<(() => Promise<void>) | null>(null);

  const [loading, setLoading] = useState(true);
  const [restoring, setRestoring] = useState(false);
  const [purchasingSku, setPurchasingSku] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [backendSub, setBackendSub] = useState<HouseholdSubscription | null>(null);
  const [backendLoaded, setBackendLoaded] = useState(false);
  const [planCatalog, setPlanCatalog] = useState<SubscriptionPlanCatalogItem[]>([]);
  const [planCatalogLoaded, setPlanCatalogLoaded] = useState(false);

  const planCatalogRef = useRef<SubscriptionPlanCatalogItem[]>([]);

  const fetchPlanCatalog = useCallback(async (): Promise<SubscriptionPlanCatalogItem[]> => {
    setPlanCatalogLoaded(false);
    try {
      const rows = await getSubscriptionPlans();
      setPlanCatalog(rows);
      planCatalogRef.current = rows;
      return rows;
    } catch {
      setPlanCatalog([]);
      planCatalogRef.current = [];
      return [];
    } finally {
      setPlanCatalogLoaded(true);
    }
  }, []);

  const storeSkus = useMemo(() => mergeSubscriptionProductIds(planCatalog), [planCatalog]);

  const fetchBackendSub = useCallback(async () => {
    const hid = householdIdRef.current;
    if (!hid) {
      setBackendSub(null);
      setBackendLoaded(true);
      return;
    }
    try {
      const row = await getHouseholdSubscription(hid);
      setBackendSub(row);
    } catch {
      setBackendSub(null);
    } finally {
      setBackendLoaded(true);
    }
  }, []);

  fetchBackendRef.current = fetchBackendSub;

  useEffect(() => {
    void fetchPlanCatalog();
  }, [fetchPlanCatalog]);

  useEffect(() => {
    planCatalogRef.current = planCatalog;
  }, [planCatalog]);

  useEffect(() => {
    setBackendLoaded(false);
    void fetchBackendSub();
  }, [householdId, fetchBackendSub]);

  const iap = useIAP({
    onPurchaseSuccess: async (purchase) => {
      if (!isTrackedSubscriptionPurchase(purchase, planCatalogRef.current)) return;
      try {
        await finishRef.current?.(purchase);
      } catch (e) {
        setLastError(e instanceof Error ? e.message : 'Could not finalize purchase.');
      }
    },
    onPurchaseError: (err) => {
      if (isUserCancelledError(err)) return;
      setLastError(getUserFriendlyErrorMessage(err));
    },
    onError: (err) => {
      setLastError(err.message);
    },
  });

  const {
    connected,
    subscriptions,
    activeSubscriptions,
    fetchProducts,
    getActiveSubscriptions,
    requestPurchase,
    restorePurchases,
    finishTransaction,
    reconnect,
  } = iap;

  const iapActive = useMemo(
    () => activeSubscriptions.some((s) => s.isActive && storeSkus.includes(s.productId)),
    [activeSubscriptions, storeSkus]
  );

  const isSubscribed = backendLoaded ? backendSub?.status === 'active' : iapActive;

  finishRef.current = async (purchase: Purchase) => {
    const hid = householdIdRef.current;
    const token = purchase.purchaseToken?.trim();
    if (hid && token) {
      try {
        await verifyHouseholdSubscriptionPurchase(hid, {
          signedTransactionInfo: token,
          platform: verifyPlatformFromPurchase(purchase),
        });
        await fetchBackendRef.current?.();
      } catch (e) {
        setLastError(getUserFriendlyApiMessage(e));
        throw e;
      }
    }
    await finishTransaction({ purchase, isConsumable: false });
  };

  const refresh = useCallback(async () => {
    setLastError(null);
    try {
      if (!connected) {
        const ok = await reconnect();
        if (!ok) throw new Error('Could not connect to the store.');
      }
      const catalogRows = await fetchPlanCatalog();
      const skus = mergeSubscriptionProductIds(catalogRows);
      await fetchProducts({ skus, type: 'subs' });
      await getActiveSubscriptions(skus);
      await fetchBackendSub();
    } catch (e) {
      setLastError(e instanceof Error ? e.message : 'Could not load subscription options.');
      throw e;
    }
  }, [connected, reconnect, fetchProducts, getActiveSubscriptions, fetchBackendSub, fetchPlanCatalog]);

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    const skus = storeSkus.length ? storeSkus : [...IAP_SUBSCRIPTION_PRODUCT_IDS];
    (async () => {
      setLoading(true);
      try {
        await fetchProducts({ skus, type: 'subs' });
        if (!cancelled) {
          await getActiveSubscriptions(skus);
        }
      } catch {
        /* onError / surface via lastError if set */
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [connected, storeSkus, fetchProducts, getActiveSubscriptions]);

  /** Log StoreKit / Play Billing subscription payload (intro / free trial fields). Set `EXPO_PUBLIC_IAP_LOG_SUBSCRIPTIONS=1` for TestFlight builds. */
  useEffect(() => {
    const logIap = __DEV__ || process.env.EXPO_PUBLIC_IAP_LOG_SUBSCRIPTIONS === '1';
    if (!logIap) return;
    if (subscriptions.length === 0) {
      console.log('[Garaa IAP] No subscription products in context yet. Check SKU list + store connection.');
      return;
    }
    console.log(`[Garaa IAP] ${subscriptions.length} subscription product(s) loaded`);
    for (const sub of subscriptions) {
      const introLine = describeSubscriptionIntroOffer(sub);
      if (sub.platform === 'ios') {
        console.log('[Garaa IAP][iOS]', sub.id, {
          displayPrice: sub.displayPrice,
          computedIntroLine: introLine,
          introductoryPricePaymentModeIOS: sub.introductoryPricePaymentModeIOS,
          introductoryPriceIOS: sub.introductoryPriceIOS,
          introductoryPriceAsAmountIOS: sub.introductoryPriceAsAmountIOS,
          introductoryPriceNumberOfPeriodsIOS: sub.introductoryPriceNumberOfPeriodsIOS,
          introductoryPriceSubscriptionPeriodIOS: sub.introductoryPriceSubscriptionPeriodIOS,
          subscriptionOffers: sub.subscriptionOffers,
        });
      } else {
        console.log('[Garaa IAP][Android]', sub.id, {
          displayPrice: sub.displayPrice,
          computedIntroLine: introLine,
          subscriptionOffers: sub.subscriptionOffers,
        });
      }
    }
  }, [subscriptions]);

  const purchase = useCallback(
    async (sku: string) => {
      setLastError(null);
      if (!householdId) {
        setLastError('Choose a household before subscribing.');
        return;
      }
      const product = subscriptions.find((s) => s.id === sku);
      if (!product) {
        setLastError('This plan is not available yet. Try again in a moment.');
        return;
      }
      if (Platform.OS === 'android') {
        const offers = getAndroidSubscriptionOfferInputs(product);
        if (!offers?.length) {
          setLastError(
            'No offers available for this subscription on this device. Check Play Console base plans and testing setup.'
          );
          return;
        }
      }
      setPurchasingSku(sku);
      try {
        const androidOffers =
          Platform.OS === 'android' ? getAndroidSubscriptionOfferInputs(product) ?? undefined : undefined;
        await requestPurchase({
          type: 'subs',
          request: {
            apple: { sku },
            google: { skus: [sku], subscriptionOffers: androidOffers },
          },
        });
        await getActiveSubscriptions(storeSkus.length ? storeSkus : [...IAP_SUBSCRIPTION_PRODUCT_IDS]);
        await fetchBackendSub();
      } catch (e) {
        if (!isUserCancelledError(e)) {
          setLastError(getUserFriendlyErrorMessage(e as Parameters<typeof getUserFriendlyErrorMessage>[0]));
        }
      } finally {
        setPurchasingSku(null);
      }
    },
    [householdId, subscriptions, requestPurchase, getActiveSubscriptions, fetchBackendSub, storeSkus]
  );

  const restore = useCallback(async () => {
    setRestoring(true);
    setLastError(null);
    try {
      await restorePurchases();
      if (householdId) {
        const purchases = await getAvailablePurchases({
          onlyIncludeActiveItemsIOS: true,
          includeSuspendedAndroid: false,
        });
        for (const p of purchases) {
          if (!isTrackedSubscriptionPurchase(p, planCatalogRef.current)) continue;
          const token = p.purchaseToken?.trim();
          if (!token) continue;
          try {
            await verifyHouseholdSubscriptionPurchase(householdId, {
              signedTransactionInfo: token,
              platform: verifyPlatformFromPurchase(p),
            });
          } catch {
            /* duplicate verify or invalid token — continue */
          }
        }
      }
      const skus = storeSkus.length ? storeSkus : [...IAP_SUBSCRIPTION_PRODUCT_IDS];
      await getActiveSubscriptions(skus);
      await fetchBackendSub();
    } catch (e) {
      setLastError(e instanceof Error ? e.message : 'Restore failed.');
    } finally {
      setRestoring(false);
    }
  }, [householdId, restorePurchases, getActiveSubscriptions, fetchBackendSub, storeSkus]);

  const clearError = useCallback(() => setLastError(null), []);

  const value = useMemo<SubscriptionContextValue>(
    () => ({
      isIapAvailable: true,
      connected,
      subscriptions,
      activeSubscriptions,
      isSubscribed: Boolean(isSubscribed),
      backendSubscription: backendSub,
      backendLoaded,
      planCatalog,
      planCatalogLoaded,
      loading: loading || !planCatalogLoaded,
      restoring,
      purchasingSku,
      lastError,
      refresh,
      purchase,
      restore,
      clearError,
    }),
    [
      connected,
      subscriptions,
      activeSubscriptions,
      isSubscribed,
      backendSub,
      backendLoaded,
      planCatalog,
      planCatalogLoaded,
      loading,
      restoring,
      purchasingSku,
      lastError,
      refresh,
      purchase,
      restore,
      clearError,
    ]
  );

  return <SubscriptionContext.Provider value={value}>{children}</SubscriptionContext.Provider>;
}

export function SubscriptionProvider({ children }: PropsWithChildren) {
  if (Platform.OS === 'web') {
    return <SubscriptionProviderWeb>{children}</SubscriptionProviderWeb>;
  }
  return <SubscriptionProviderNative>{children}</SubscriptionProviderNative>;
}

export function useSubscription(): SubscriptionContextValue {
  const ctx = useContext(SubscriptionContext);
  if (!ctx) {
    throw new Error('useSubscription must be used within SubscriptionProvider');
  }
  return ctx;
}
