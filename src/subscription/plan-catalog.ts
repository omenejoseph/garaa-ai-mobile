import type { IapSubscriptionProductId } from '@/src/constants/iap-products';
import type { SubscriptionPlanCatalogItem } from '@/src/services/subscriptions-api';

export const PLAN_COPY: Record<IapSubscriptionProductId, { label: string; blurb: string }> = {
  'com.garaaai.yearly': { label: 'Yearly', blurb: 'Best value — billed once per year.' },
  'com.garaaai.weekly': { label: 'Weekly', blurb: 'Flexible — renews each week.' },
};

/** Yearly first, then weekly. */
export const ORDERED_PLAN_SKUS: IapSubscriptionProductId[] = ['com.garaaai.yearly', 'com.garaaai.weekly'];

export function planTierLabel(plan: SubscriptionPlanCatalogItem['plan']): string {
  return plan === 'yearly' ? 'Yearly' : 'Weekly';
}

export function fallbackLabelForProductId(productId: string): string {
  const known = PLAN_COPY[productId as IapSubscriptionProductId];
  return known?.label ?? productId;
}
