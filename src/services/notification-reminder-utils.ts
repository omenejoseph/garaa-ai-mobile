export type ReminderUnit = 'minutes' | 'hours' | 'days';

export type ReminderIntervalRow = {
  id: string;
  amount: string;
  unit: ReminderUnit;
};

export const MIN_REMINDER_MINUTES = 5;
export const MAX_REMINDER_MINUTES = 10080;
/** Per-appointment overrides (API): up to 10 intervals, each up to 4 weeks before start. */
export const APPOINTMENT_REMINDER_MAX_INTERVALS = 10;
export const APPOINTMENT_REMINDER_MAX_MINUTES = 40320;

export function hhmmFromDate(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function dateFromHhmm(hhmm: string): Date {
  const [hRaw, mRaw] = hhmm.split(':');
  const h = Math.min(23, Math.max(0, parseInt(hRaw ?? '0', 10) || 0));
  const m = Math.min(59, Math.max(0, parseInt(mRaw ?? '0', 10) || 0));
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d;
}

export function newReminderRowId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function minutesFromRow(amountStr: string, unit: ReminderUnit): number {
  const raw = parseInt(amountStr.trim(), 10);
  if (!Number.isFinite(raw) || raw < 1) return NaN;
  switch (unit) {
    case 'minutes':
      return raw;
    case 'hours':
      return raw * 60;
    case 'days':
      return raw * 1440;
    default:
      return NaN;
  }
}

export function minutesToRowParts(totalMinutes: number): { amount: string; unit: ReminderUnit } {
  if (totalMinutes >= 1440 && totalMinutes % 1440 === 0) {
    return { amount: String(totalMinutes / 1440), unit: 'days' };
  }
  if (totalMinutes >= 60 && totalMinutes % 60 === 0) {
    return { amount: String(totalMinutes / 60), unit: 'hours' };
  }
  return { amount: String(totalMinutes), unit: 'minutes' };
}

export function formatReadableMinutes(totalMinutes: number): string {
  if (!Number.isFinite(totalMinutes) || totalMinutes < 1) return '—';
  const d = Math.floor(totalMinutes / 1440);
  const h = Math.floor((totalMinutes % 1440) / 60);
  const m = totalMinutes % 60;
  const parts: string[] = [];
  if (d > 0) parts.push(`${d} ${d === 1 ? 'day' : 'days'}`);
  if (h > 0) parts.push(`${h} ${h === 1 ? 'hr' : 'hrs'}`);
  if (m > 0) parts.push(`${m} ${m === 1 ? 'min' : 'mins'}`);
  return parts.join(' ') || '0 mins';
}

function validateMinuteIntervals(intervals: number[]): string | null {
  if (intervals.length < 1 || intervals.length > 5) {
    return 'Add 1 to 5 reminder times.';
  }
  const uniq = new Set(intervals);
  if (uniq.size !== intervals.length) {
    return 'Each reminder must be a different length of time.';
  }
  for (const n of intervals) {
    if (n < MIN_REMINDER_MINUTES || n > MAX_REMINDER_MINUTES) {
      return `Each reminder must be between ${MIN_REMINDER_MINUTES} minutes and 7 days.`;
    }
  }
  return null;
}

export function reminderRowsToSortedMinutes(
  rows: ReminderIntervalRow[]
): { ok: true; minutes: number[] } | { ok: false; message: string } {
  const minutesList: number[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const m = minutesFromRow(rows[i].amount, rows[i].unit);
    if (!Number.isFinite(m) || Number.isNaN(m)) {
      return { ok: false, message: `Reminder ${i + 1}: enter a valid positive number.` };
    }
    minutesList.push(m);
  }
  const err = validateMinuteIntervals(minutesList);
  if (err) return { ok: false, message: err };
  return { ok: true, minutes: [...minutesList].sort((a, b) => a - b) };
}

function validatePerAppointmentMinuteIntervals(intervals: number[]): string | null {
  if (intervals.length < 1 || intervals.length > APPOINTMENT_REMINDER_MAX_INTERVALS) {
    return `Add 1 to ${APPOINTMENT_REMINDER_MAX_INTERVALS} reminder times.`;
  }
  const uniq = new Set(intervals);
  if (uniq.size !== intervals.length) {
    return 'Each reminder must be a different length of time.';
  }
  for (const n of intervals) {
    if (n < MIN_REMINDER_MINUTES || n > APPOINTMENT_REMINDER_MAX_MINUTES) {
      return `Each reminder must be between ${MIN_REMINDER_MINUTES} minutes and 4 weeks.`;
    }
  }
  return null;
}

/** Validates rows for PUT /appointments/:id/reminder-settings or create with custom intervals. */
export function reminderRowsToSortedMinutesForAppointment(
  rows: ReminderIntervalRow[]
): { ok: true; minutes: number[] } | { ok: false; message: string } {
  const minutesList: number[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const m = minutesFromRow(rows[i].amount, rows[i].unit);
    if (!Number.isFinite(m) || Number.isNaN(m)) {
      return { ok: false, message: `Reminder ${i + 1}: enter a valid positive number.` };
    }
    minutesList.push(m);
  }
  const err = validatePerAppointmentMinuteIntervals(minutesList);
  if (err) return { ok: false, message: err };
  return { ok: true, minutes: [...minutesList].sort((a, b) => a - b) };
}

export function getDeviceTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (typeof tz === 'string' && tz.trim().length > 0) return tz.trim();
  } catch {
    // no-op
  }
  return 'UTC';
}
