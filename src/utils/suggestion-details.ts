import { formatMealPlanDateRange } from '@/src/services/meal-plans-api';

export type SuggestionDetailRow = {
  primary: string;
  secondary?: string;
};

const NESTED_ARRAY_KEYS = ['items', 'data', 'rows', 'records', 'list', 'entries', 'values'];

function formatMaybeDate(s: string): string {
  if (/^\d{4}-\d{2}-\d{2}/.test(s) || (s.includes('T') && s.includes(':'))) {
    try {
      const d = new Date(s);
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
      }
    } catch {
      // ignore
    }
  }
  return s;
}

function summarizePlainObject(obj: Record<string, unknown>): string {
  const entries = Object.entries(obj).filter(([, v]) => v != null && `${v}`.length > 0);
  if (entries.length === 0) return 'Structured item';
  return entries
    .slice(0, 5)
    .map(([k, v]) => {
      if (typeof v === 'object') return `${k}: …`;
      const str = String(v);
      return `${k}: ${str.length > 48 ? `${str.slice(0, 48)}…` : str}`;
    })
    .join('; ');
}

function itemToDetailRow(item: unknown): SuggestionDetailRow | null {
  if (item == null) return null;
  if (typeof item === 'string') {
    const s = item.trim();
    return s ? { primary: s } : null;
  }
  if (typeof item !== 'object') {
    return { primary: String(item) };
  }

  const o = item as Record<string, unknown>;

  const primaryKeys = ['title', 'name', 'summary', 'text', 'content', 'label', 'description', 'item', 'question'];
  let primary = '';
  for (const k of primaryKeys) {
    const v = o[k];
    if (typeof v === 'string' && v.trim()) {
      primary = v.trim();
      break;
    }
  }

  const second: string[] = [];
  const dateKeys = ['starts_at', 'start_at', 'scheduled_at', 'datetime', 'due_at', 'due_date', 'due', 'remind_at', 'reminder_at', 'at'];
  const seenDates = new Set<string>();
  for (const k of dateKeys) {
    const v = o[k];
    if (typeof v === 'string' && v.trim() && seenDates.size < 2) {
      const formatted = formatMaybeDate(v.trim());
      if (!seenDates.has(formatted)) {
        seenDates.add(formatted);
        second.push(formatted);
      }
    }
  }

  for (const k of ['location', 'place', 'venue', 'address']) {
    const v = o[k];
    if (typeof v === 'string' && v.trim()) {
      second.push(`📍 ${v.trim()}`);
      break;
    }
  }

  if (typeof o.quantity === 'string' || typeof o.quantity === 'number') {
    second.push(`Qty: ${String(o.quantity)}`);
  }
  if (typeof o.priority === 'string' && o.priority.trim()) {
    second.push(`Priority: ${o.priority.trim()}`);
  }
  if (typeof o.status === 'string' && o.status.trim() && o.status.length < 40) {
    second.push(`Status: ${o.status.trim()}`);
  }

  const notesVal = o.notes;
  if (typeof notesVal === 'string' && notesVal.trim()) {
    const n = notesVal.trim();
    second.push(n.length > 90 ? `${n.slice(0, 90)}…` : n);
  }

  if (!primary) {
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === 'string' && v.trim()) {
        primary = `${k.replace(/_/g, ' ')}: ${v.trim()}`.slice(0, 140);
        break;
      }
    }
  }
  if (!primary) {
    primary = summarizePlainObject(o).slice(0, 140);
  }

  return {
    primary,
    secondary: second.length > 0 ? [...new Set(second)].join(' · ') : undefined,
  };
}

/** Turn API `suggestions` values into human-readable rows for UI (tasks, shopping items, etc.). */
export function extractSuggestionDetailRows(value: unknown, maxItems = 14): SuggestionDetailRow[] {
  if (value == null) return [];

  if (typeof value === 'string') {
    const s = value.trim();
    return s ? [{ primary: s }] : [];
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return [{ primary: String(value) }];
  }

  if (Array.isArray(value)) {
    const rows: SuggestionDetailRow[] = [];
    for (let i = 0; i < value.length && rows.length < maxItems; i++) {
      const row = itemToDetailRow(value[i]);
      if (row) rows.push(row);
    }
    return rows;
  }

  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    for (const nk of NESTED_ARRAY_KEYS) {
      const inner = obj[nk];
      if (Array.isArray(inner) && inner.length > 0) {
        return extractSuggestionDetailRows(inner, maxItems);
      }
    }
    const row = itemToDetailRow(obj);
    return row ? [row] : [{ primary: summarizePlainObject(obj) }];
  }

  return [];
}

export function countSuggestionItems(value: unknown): number {
  if (value == null) return 0;
  if (Array.isArray(value)) return value.length;
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    for (const nk of NESTED_ARRAY_KEYS) {
      const inner = obj[nk];
      if (Array.isArray(inner)) return inner.length;
    }
    return 1;
  }
  return 1;
}

function sliceYmd(raw: string): string {
  return raw.slice(0, 10);
}

function parseYmdLocal(ymd: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function formatMealPlanDayHeading(ymd: string): string {
  const d = parseYmdLocal(ymd);
  if (!d) return ymd;
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
}

function capitalizeMealType(s: string): string {
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Human-readable, multi-line meal plan summary for chat recommendation cards.
 * Uses friendly dates (no raw YYYY-MM-DD or midnight timestamps for plan bounds).
 */
export function buildMealPlanChatDetail(rec: Record<string, unknown>): string | undefined {
  const mealRows: { ymd: string; type: string; title: string; recipe?: string; notes?: string }[] = [];
  const meals = rec.meals;
  if (Array.isArray(meals)) {
    for (const m of meals) {
      if (!m || typeof m !== 'object') continue;
      const o = m as Record<string, unknown>;
      const ymd = typeof o.date === 'string' ? sliceYmd(o.date.trim()) : '';
      const typ = typeof o.type === 'string' ? o.type.trim() : '';
      const title = typeof o.title === 'string' ? o.title.trim() : '';
      if (!ymd || !title) continue;
      const recipe = typeof o.recipe === 'string' && o.recipe.trim() ? o.recipe.trim() : undefined;
      const notes = typeof o.notes === 'string' && o.notes.trim() ? o.notes.trim() : undefined;
      mealRows.push({ ymd, type: typ, title, recipe, notes });
    }
  }

  const startRaw =
    typeof rec.starts_at === 'string' ? sliceYmd(rec.starts_at) : typeof rec.start_at === 'string' ? sliceYmd(rec.start_at) : '';
  const endRaw =
    typeof rec.ends_at === 'string' ? sliceYmd(rec.ends_at) : typeof rec.end_at === 'string' ? sliceYmd(rec.end_at) : '';

  let rangeStart = startRaw;
  let rangeEnd = endRaw;
  if ((!rangeStart || !rangeEnd) && mealRows.length > 0) {
    const sorted = [...new Set(mealRows.map((r) => r.ymd))].sort();
    if (!rangeStart) rangeStart = sorted[0];
    if (!rangeEnd) rangeEnd = sorted[sorted.length - 1];
  }

  const lines: string[] = [];

  if (rangeStart && rangeEnd) {
    lines.push(formatMealPlanDateRange(rangeStart, rangeEnd));
  }

  const subtitle =
    (typeof rec.name === 'string' && rec.name.trim()) || (typeof rec.title === 'string' && rec.title.trim()) || '';
  if (subtitle) {
    const rangeLine = lines[0] ?? '';
    const redundant =
      subtitle === rangeLine ||
      (Boolean(rangeStart && rangeEnd) && subtitle.includes(rangeStart) && subtitle.includes(rangeEnd));
    if (!redundant) {
      lines.push(subtitle);
    }
  }

  if (mealRows.length === 0) {
    const notes = typeof rec.notes === 'string' && rec.notes.trim() ? rec.notes.trim() : undefined;
    if (notes) lines.push('', notes);
    return lines.length > 0 ? lines.join('\n').trim() : undefined;
  }

  const typeOrder: Record<string, number> = { breakfast: 0, lunch: 1, dinner: 2, snack: 3 };
  const byDay = new Map<string, typeof mealRows>();
  for (const row of mealRows) {
    if (!byDay.has(row.ymd)) byDay.set(row.ymd, []);
    byDay.get(row.ymd)!.push(row);
  }

  const sortedDays = [...byDay.keys()].sort();
  for (const ymd of sortedDays) {
    lines.push('', formatMealPlanDayHeading(ymd));
    const dayMeals = byDay.get(ymd)!;
    dayMeals.sort((a, b) => (typeOrder[a.type] ?? 9) - (typeOrder[b.type] ?? 9) || a.title.localeCompare(b.title));
    for (const m of dayMeals) {
      const typeBit = m.type ? `${capitalizeMealType(m.type)} — ` : '';
      lines.push(`• ${typeBit}${m.title}`);
      if (m.recipe) lines.push(`  ${m.recipe}`);
      if (m.notes) lines.push(`  ${m.notes}`);
    }
  }

  return lines.join('\n').trim();
}

/** Extra line for chat recommendation cards (due date, location, etc.). */
export function buildChatRecommendationDetail(rec: Record<string, unknown>): string | undefined {
  const skip = new Set([
    'action',
    'type',
    'entity_type',
    'kind',
    'title',
    'name',
    'text',
    'content',
    'summary',
    'description',
    'label',
    'index',
    'id',
    'message_id',
    'is_private',
    'meals',
    'meal_plan_id',
  ]);

  const parts: string[] = [];

  const addString = (val: string, max = 72) => {
    const s = val.trim();
    if (!s) return;
    parts.push(s.length > max ? `${s.slice(0, max)}…` : s);
  };

  const dateKeys = [
    'due_at',
    'due_date',
    'due',
    'starts_at',
    'start_at',
    'ends_at',
    'end_at',
    'scheduled_at',
    'datetime',
    'remind_at',
    'reminder_at',
  ];
  const seenDates = new Set<string>();
  for (const k of dateKeys) {
    const v = rec[k];
    if (typeof v === 'string' && v.trim() && seenDates.size < 2) {
      const f = formatMaybeDate(v.trim());
      if (!seenDates.has(f)) {
        seenDates.add(f);
        addString(f, 64);
      }
    }
  }

  for (const k of ['location', 'place', 'venue']) {
    const v = rec[k];
    if (typeof v === 'string' && v.trim()) {
      addString(`📍 ${v.trim()}`, 56);
      break;
    }
  }

  for (const k of ['priority', 'status']) {
    const v = rec[k];
    if (typeof v === 'string' && v.trim()) {
      addString(`${k}: ${v.trim()}`, 40);
    }
  }
  if (typeof rec.category === 'string' && rec.category.trim()) {
    addString(`category: ${rec.category.trim().replace(/_/g, ' ')}`, 48);
  }
  if (typeof rec.is_private === 'boolean') {
    parts.push(rec.is_private ? '🔒 Private' : 'Shared with household');
  }
  if (typeof rec.quantity === 'number' && !Number.isNaN(rec.quantity)) {
    parts.push(`quantity: ${rec.quantity}`);
  } else if (typeof rec.quantity === 'string' && rec.quantity.trim()) {
    addString(`quantity: ${rec.quantity.trim()}`, 24);
  }

  for (const [k, v] of Object.entries(rec)) {
    if (skip.has(k)) continue;
    if (dateKeys.includes(k)) continue;
    if (['location', 'place', 'venue', 'notes', 'description', 'priority', 'status', 'quantity', 'category'].includes(k))
      continue;
    if (parts.length >= 5) break;
    if (typeof v === 'string' && v.trim()) {
      const nice = `${k.replace(/_/g, ' ')}: ${v.trim()}`;
      addString(nice, 56);
    }
  }

  const notes = rec.notes ?? rec.description;
  if (typeof notes === 'string' && notes.trim() && parts.length < 5) {
    addString(notes.trim(), 100);
  }

  const mealLines: string[] = [];
  const meals = rec.meals;
  if (Array.isArray(meals) && meals.length > 0) {
    for (const m of meals.slice(0, 24)) {
      if (!m || typeof m !== 'object') continue;
      const o = m as Record<string, unknown>;
      const date = typeof o.date === 'string' ? o.date.trim() : '';
      const typ = typeof o.type === 'string' ? o.type.trim() : '';
      const title = typeof o.title === 'string' ? o.title.trim() : '';
      const recipe = typeof o.recipe === 'string' && o.recipe.trim() ? ` · ${o.recipe.trim().slice(0, 36)}` : '';
      const head = [date, typ, title].filter(Boolean).join(' · ');
      if (head) mealLines.push(`${head}${recipe}`);
    }
  }

  const joined = parts.filter(Boolean).join(' · ');
  if (mealLines.length === 0) {
    return joined || undefined;
  }
  const mealBlock = mealLines.join('\n');
  if (!joined) return mealBlock;
  return `${joined}\n${mealBlock}`;
}
