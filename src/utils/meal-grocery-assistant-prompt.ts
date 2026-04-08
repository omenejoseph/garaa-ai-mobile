import type { MealPlanRecord, MealRecord } from '@/src/services/meal-plans-api';

const MAX_PROMPT_CHARS = 1900;

function mealTypeLabel(t: string): string {
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** First message when opening the assistant from a meal to build a grocery list. */
export function buildMealGroceryAssistantPrompt(meal: MealRecord, plan: MealPlanRecord): string {
  const dateObj = new Date(`${meal.date}T12:00:00`);
  const dateLabel = dateObj.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const parts: string[] = [
    'I need a grocery shopping list for this specific meal.',
    '',
    `Meal ID (for your tools): ${meal.id}`,
    `Meal plan ID: ${plan.id}`,
    `Meal: ${meal.title} (${mealTypeLabel(meal.type)}) on ${dateLabel} (${meal.date}).`,
  ];

  if (plan.name.trim()) {
    parts.push(`Plan label: ${plan.name.trim()}`);
  }

  if (meal.recipe?.trim()) {
    parts.push(`Recipe / link / method: ${meal.recipe.trim()}`);
  }
  if (meal.notes?.trim()) {
    parts.push(`Meal notes: ${meal.notes.trim()}`);
  }
  if (plan.notes?.trim()) {
    parts.push(`Plan notes: ${plan.notes.trim()}`);
  }

  parts.push(
    '',
    'Propose ingredients and pantry staples I might need. Use shopping_item recommendations so I can add items in one tap. Prefer grocery category and sensible quantities. Merge duplicates when possible.',
  );

  let text = parts.join('\n');
  if (text.length > MAX_PROMPT_CHARS) {
    text = text.slice(0, MAX_PROMPT_CHARS - 1).trimEnd() + '…';
  }
  return text;
}
