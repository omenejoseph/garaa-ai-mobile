/** Title for the in-app screen before the OS notification permission sheet. */
export const NOTIFICATION_PERMISSION_TITLE = 'Stay on top of your household';

export const NOTIFICATION_PERMISSION_INTRO =
  'Allow notifications and we’ll nudge you about the stuff your household actually cares about.';

export const NOTIFICATION_PERMISSION_ITEMS: readonly { title: string; body: string }[] = [
  { title: 'Appointments', body: 'Reminders before events and important updates' },
  { title: 'Tasks', body: 'When task status changes (started, completed, and similar)' },
  { title: 'Daily summaries', body: 'Morning and evening briefings for your home' },
];

export const NOTIFICATION_PERMISSION_FOOTNOTE =
  'You can change notifications anytime in Settings.';

/** Plain multi-line string for rare non-UI fallback (e.g. Alert). */
export const NOTIFICATION_PERMISSION_MESSAGE =
  `${NOTIFICATION_PERMISSION_INTRO}\n\n` +
  NOTIFICATION_PERMISSION_ITEMS.map((i) => `• ${i.title} — ${i.body}`).join('\n') +
  `\n\n${NOTIFICATION_PERMISSION_FOOTNOTE}`;
