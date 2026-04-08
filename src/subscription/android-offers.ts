import type { AndroidSubscriptionOfferInput, ProductSubscription } from 'expo-iap';

/** Build Play Billing offer payloads for subscription purchase. */
export function getAndroidSubscriptionOfferInputs(
  product: ProductSubscription
): AndroidSubscriptionOfferInput[] | null {
  if (product.platform !== 'android') return null;
  const out: AndroidSubscriptionOfferInput[] = [];
  for (const o of product.subscriptionOffers) {
    const token = o.offerTokenAndroid;
    if (token) out.push({ offerToken: token, sku: product.id });
  }
  if (out.length > 0) return out;
  for (const d of product.subscriptionOfferDetailsAndroid ?? []) {
    if (d.offerToken) out.push({ offerToken: d.offerToken, sku: product.id });
  }
  return out.length > 0 ? out : null;
}
