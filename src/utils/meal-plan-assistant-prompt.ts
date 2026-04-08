import { formatMealPlanDateRange, type MealPlanRecord, type MealRecord } from '@/src/services/meal-plans-api';

const MAX_PROMPT_CHARS = 1900;

function summarizeMealsForPrompt(meals: MealRecord[]): string {
  const order: Record<string, number> = { breakfast: 0, lunch: 1, dinner: 2, snack: 3 };
  const sorted = [...meals].sort(
    (a, b) => a.date.localeCompare(b.date) || (order[a.type] ?? 9) - (order[b.type] ?? 9)
  );
  const lines = sorted.map((m) => `${m.date} · ${m.type} · ${m.title}`);
  let body = lines.join('\n');
  if (body.length > 1200) {
    body = `${lines.slice(0, 40).join('\n')}\n… and ${Math.max(0, lines.length - 40)} more`;
  }
  return body;
}

/** Rich first message when opening the assistant from a meal plan screen. */
export function buildMealPlanAssistantPrompt(plan: MealPlanRecord): string {
  const range = formatMealPlanDateRange(plan.startsAt, plan.endsAt);
  const parts: string[] = [
    'I need help planning meals for my household meal plan.',
    '',
    `Meal plan ID (for your tools): ${plan.id}`,
    `Date range: ${range}.`,
  ];

  if (plan.name.trim()) {
    parts.push(`Label: ${plan.name.trim()}`);
  }
  if (plan.notes?.trim()) {
    parts.push(`Household notes: ${plan.notes.trim()}`);
  }

  parts.push('');
  if (plan.meals.length === 0) {
    parts.push('There are no meals on this plan yet.');
  } else {
    parts.push(`Current meals (${plan.meals.length}):`);
    parts.push(summarizeMealsForPrompt(plan.meals));
  }

  parts.push(
    '',
    'Please suggest meals that fit this date range (balance, variety, doable prep). When you have concrete meals for specific days, use meal plan recommendations so I can add them in one tap.',
  );

  let text = parts.join('\n');
  if (text.length > MAX_PROMPT_CHARS) {
    text = text.slice(0, MAX_PROMPT_CHARS - 1).trimEnd() + '…';
  }
  return text;
}
