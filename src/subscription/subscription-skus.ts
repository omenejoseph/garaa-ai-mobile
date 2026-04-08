import { IAP_SUBSCRIPTION_PRODUCT_IDS } from '@/src/constants/iap-products';
import type { SubscriptionPlanCatalogItem } from '@/src/services/subscriptions-api';

/** Store + server catalog IDs for expo-iap `fetchProducts`. */
export function mergeSubscriptionProductIds(catalog: SubscriptionPlanCatalogItem[]): string[] {
  const fromCatalog = catalog.map((p) => p.productId.trim()).filter(Boolean);
  const set = new Set<string>([...IAP_SUBSCRIPTION_PRODUCT_IDS, ...fromCatalog]);
  return Array.from(set);
}
