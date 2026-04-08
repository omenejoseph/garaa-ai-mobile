/**
 * Auto-renewable subscription product IDs (App Store–style).
 * Use these strings when requesting products / starting purchases (e.g. expo-iap, RevenueCat).
 *
 * Google Play: create matching subscriptions in Play Console. IDs can match these or differ;
 * if they differ, map by platform in your purchase layer.
 */
export const IAP_SUBSCRIPTION_PRODUCT_IDS = ['com.garaaai.weekly', 'com.garaaai.yearly'] as const;

export type IapSubscriptionProductId = (typeof IAP_SUBSCRIPTION_PRODUCT_IDS)[number];
