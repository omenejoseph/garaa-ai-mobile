export type RecurrenceScope = 'this' | 'this_and_future' | 'all';

export type RecurrenceIntervalUnit = 'days' | 'weeks' | 'months';

const DAYS_PER_WEEK = 7;
/** Step used for “months” when converting to API `recurrence_days` (fixed 30-day month). */
const DAYS_PER_MONTH_STEP = 30;

/** Max count the user can enter per unit while keeping total days in [1, 365]. */
export function recurrenceIntervalMaxCount(unit: RecurrenceIntervalUnit): number {
  if (unit === 'days') return 365;
  if (unit === 'weeks') return Math.floor(365 / DAYS_PER_WEEK);
  return Math.floor(365 / DAYS_PER_MONTH_STEP);
}

/** Converts UI count + unit to API `recurrence_days`, or null if out of range. */
export function recurrenceIntervalToDays(count: number, unit: RecurrenceIntervalUnit): number | null {
  if (!Number.isFinite(count) || count < 1) return null;
  const maxCount = recurrenceIntervalMaxCount(unit);
  if (count > maxCount) return null;
  const days =
    unit === 'days' ? count : unit === 'weeks' ? count * DAYS_PER_WEEK : count * DAYS_PER_MONTH_STEP;
  if (days < 1 || days > 365) return null;
  return days;
}

/** Parses a positive integer from string and returns API day interval, or null. */
export function parseRecurrenceInterval(countStr: string, unit: RecurrenceIntervalUnit): number | null {
  const n = Number.parseInt(countStr.trim(), 10);
  if (!Number.isFinite(n)) return null;
  return recurrenceIntervalToDays(n, unit);
}

/** @deprecated Prefer parseRecurrenceInterval with an explicit unit. */
export function parseRecurrenceDaysInput(raw: string): number | null {
  return parseRecurrenceInterval(raw, 'days');
}

/** Human-readable label for recurrence interval (API: days between occurrences). */
export function formatRecurrenceDays(days: number | null | undefined): string | null {
  if (days == null || days < 1) return null;
  if (days === 1) return 'Daily';
  if (days % DAYS_PER_WEEK === 0 && days <= 364) {
    const w = days / DAYS_PER_WEEK;
    return w === 1 ? 'Weekly' : `Every ${w} weeks`;
  }
  if (days % DAYS_PER_MONTH_STEP === 0 && days <= 360) {
    const m = days / DAYS_PER_MONTH_STEP;
    return m === 1 ? 'Monthly' : `Every ${m} months`;
  }
  if (days >= 28 && days <= 31) return 'About monthly';
  return `Every ${days} days`;
}
