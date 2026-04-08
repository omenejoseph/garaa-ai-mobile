/** Approximate month length for converting to API `keep_in_touch_frequency_days` (1–365). */
export const REACH_OUT_DAYS_PER_MONTH = 30;

export type ReachFrequencyUnit = 'days' | 'weeks' | 'months';

/** Convert user-friendly amount + unit to days for the API (clamped 1–365). */
export function reachOutToApiDays(amount: number, unit: ReachFrequencyUnit): number {
  const n = Math.max(1, Math.floor(amount));
  let d: number;
  switch (unit) {
    case 'days':
      d = n;
      break;
    case 'weeks':
      d = n * 7;
      break;
    case 'months':
      d = n * REACH_OUT_DAYS_PER_MONTH;
      break;
    default:
      d = n;
  }
  return Math.min(365, Math.max(1, d));
}

/** Best-effort decode stored days back into amount + unit for editing. */
export function apiDaysToReachOut(
  days: number | null
): { amount: string; unit: ReachFrequencyUnit } | null {
  if (days == null || days < 1) return null;
  const clamped = Math.min(365, Math.round(days));

  if (
    clamped % REACH_OUT_DAYS_PER_MONTH === 0 &&
    clamped / REACH_OUT_DAYS_PER_MONTH >= 1 &&
    clamped / REACH_OUT_DAYS_PER_MONTH <= 12
  ) {
    return { amount: String(clamped / REACH_OUT_DAYS_PER_MONTH), unit: 'months' };
  }

  if (clamped % 7 === 0 && clamped / 7 >= 1 && clamped / 7 <= 52) {
    return { amount: String(clamped / 7), unit: 'weeks' };
  }

  return { amount: String(clamped), unit: 'days' };
}

/** Human-readable label for list/detail (based on how we’d encode the value). */
export function formatReachOutLabel(days: number | null): string | null {
  const decoded = apiDaysToReachOut(days);
  if (!decoded) return null;
  const n = parseInt(decoded.amount, 10);
  if (!Number.isFinite(n) || n < 1) return null;
  switch (decoded.unit) {
    case 'months':
      return n === 1 ? 'Every month' : `Every ${n} months`;
    case 'weeks':
      return n === 1 ? 'Every week' : `Every ${n} weeks`;
    default:
      return n === 1 ? 'Every day' : `Every ${n} days`;
  }
}
