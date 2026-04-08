import type { ProductSubscription, ProductSubscriptionAndroid, ProductSubscriptionIOS } from 'expo-iap';

function phrasePeriod(count: number, unit: string): string {
  if (count < 1) return '';
  if (unit === 'day') return count === 1 ? '1 day' : `${count} days`;
  if (unit === 'week') return count === 1 ? '1 week' : `${count} weeks`;
  if (unit === 'month') return count === 1 ? '1 month' : `${count} months`;
  if (unit === 'year') return count === 1 ? '1 year' : `${count} years`;
  return '';
}

/**
 * Human-readable intro / free-trial line from store product metadata (App Store Connect / Play Console).
 * Returns null when the product has no introductory free trial in the loaded `ProductSubscription`.
 */
export function describeSubscriptionIntroOffer(sub: ProductSubscription | undefined): string | null {
  if (!sub) return null;

  if (sub.platform === 'ios') {
    const ios = sub as ProductSubscriptionIOS;
    if (ios.introductoryPricePaymentModeIOS === 'free-trial') {
      const count = Math.max(1, parseInt(ios.introductoryPriceNumberOfPeriodsIOS ?? '1', 10) || 1);
      const unit = ios.introductoryPriceSubscriptionPeriodIOS;
      if (unit && unit !== 'empty') {
        const periodLabel = phrasePeriod(count, unit);
        if (periodLabel) return `${periodLabel} free, then ${ios.displayPrice}`;
      }
    }
    for (const offer of ios.subscriptionOffers ?? []) {
      if (offer.type !== 'introductory' || offer.paymentMode !== 'free-trial') continue;
      const p = offer.period;
      if (!p?.value || p.unit === 'unknown') continue;
      const periods = offer.periodCount ?? 1;
      const label = phrasePeriod(p.value * periods, p.unit);
      if (label) return `${label} free, then ${ios.displayPrice}`;
    }
    return null;
  }

  const android = sub as ProductSubscriptionAndroid;
  for (const offer of android.subscriptionOffers ?? []) {
    if (offer.type === 'introductory' && offer.paymentMode === 'free-trial') {
      const p = offer.period;
      if (p?.value && p.unit !== 'unknown') {
        const periods = offer.periodCount ?? 1;
        const label = phrasePeriod(p.value * periods, p.unit);
        if (label) return `${label} free, then ${android.displayPrice}`;
      }
    }
    const phases = offer.pricingPhasesAndroid?.pricingPhaseList;
    const first = phases?.[0];
    if (first && first.priceAmountMicros === '0' && first.billingCycleCount > 0) {
      const parsed = parseIso8601DurationToPhrase(first.billingPeriod, first.billingCycleCount);
      if (parsed) return `${parsed} free, then ${android.displayPrice}`;
    }
  }

  return null;
}

/** Parse Play Billing ISO-8601 period (e.g. P1W) and cycle count into "1 week", "2 weeks", etc. */
function parseIso8601DurationToPhrase(iso: string | null | undefined, cycles: number): string | null {
  if (!iso || typeof iso !== 'string' || cycles < 1) return null;
  const m = /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?$/i.exec(iso.trim());
  if (!m) return null;
  const years = (parseInt(m[1] || '0', 10) || 0) * cycles;
  const months = (parseInt(m[2] || '0', 10) || 0) * cycles;
  const weeks = (parseInt(m[3] || '0', 10) || 0) * cycles;
  const days = (parseInt(m[4] || '0', 10) || 0) * cycles;
  if (years === 1 && !months && !weeks && !days) return '1 year';
  if (!years && months === 1 && !weeks && !days) return '1 month';
  if (!years && !months && weeks === 1 && !days) return '1 week';
  if (!years && !months && !weeks && days === 1) return '1 day';
  if (!years && !months && !weeks && days > 1) return `${days} days`;
  if (!years && !months && weeks > 1 && !days) return `${weeks} weeks`;
  return null;
}
