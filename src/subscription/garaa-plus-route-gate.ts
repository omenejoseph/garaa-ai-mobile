/**
 * Routes that require an active Garaa+ entitlement on the household (backend truth).
 * Returns a `feature` key for `/subscribe` pitches, or null when the route is allowed without a subscription.
 */
export function getPremiumSubscribeFeatureForRouteSegments(segments: string[]): string | null {
  if (segments.length === 0) return null;
  const top = segments[0];
  const second = segments[1];

  if (top === '(tabs)') {
    if (second === 'assistant') return 'assistant';
    return null;
  }

  if (top === 'invitations') return null;

  if (top === 'connections' && second === 'accept') return null;

  const byTop: Record<string, string> = {
    documents: 'documents',
    'calendar-settings': 'calendar-settings',
    'user-settings': 'user-settings',
    contacts: 'contacts',
    contact: 'contacts',
    connections: 'connections',
    linkups: 'linkups',
    'user-summaries': 'user-summaries',
    summaries: 'user-summaries',
    'meal-plans': 'meal-plans',
    'meal-plan': 'meal-plans',
    meal: 'meal-plans',
    stores: 'stores',
    notifications: 'user-settings',
  };

  return byTop[top] ?? null;
}
