import type { ComponentProps } from 'react';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';

/** Route slug (e.g. `linkups` from `/linkups`) passed as `feature` search param from the menu. */
export type SubscribeFeaturePitch = {
  icon: ComponentProps<typeof MaterialIcons>['name'];
  title: string;
  paragraphs: string[];
};

const PITCHES: Record<string, SubscribeFeaturePitch> = {
  assistant: {
    icon: 'smart-toy',
    title: 'An assistant for the full household',
    paragraphs: [
      'Ask in plain language, get plans, tasks, and updates that stay in sync with everyone.',
      'Garaa+ unlocks the AI assistant so your home can offload the mental load without losing the thread.',
    ],
  },
  'user-settings': {
    icon: 'settings',
    title: 'User settings that actually move the needle',
    paragraphs: [
      'Daily summaries, keep-in-touch rhythms, and appointment reminders—all tuned to how your home really runs.',
      'Garaa+ lets you shape what you hear about and when, so the app whispers instead of shouts.',
    ],
  },
  'meal-plans': {
    icon: 'restaurant',
    title: 'Meal plans that survive Wednesday',
    paragraphs: [
      '“What’s for dinner?” shouldn’t feel like a personality quiz at 6 p.m.',
      'Sketch the week, pin ideas, loop in groceries, and make Thursday a little less feral—with everyone seeing the same plan.',
    ],
  },
  'calendar-settings': {
    icon: 'sync',
    title: 'Calendars that don’t gaslight you',
    paragraphs: [
      'If it only lives on one phone, it isn’t real—every household knows that.',
      'With Garaa+ you can wire in ICS feeds, holidays, and exports so soccer, dentists, and trips show up where people actually look.',
    ],
  },
  documents: {
    icon: 'folder',
    title: 'A document vault you can actually find',
    paragraphs: [
      'Insurance PDFs, school forms, lease scans… usually buried in someone’s Downloads folder named “final_FINAL_v3.”',
      'Drop them in one vault the whole home can open—shared, searchable, and not lost when someone upgrades their phone.',
    ],
  },
  connections: {
    icon: 'groups',
    title: 'Household connections (boundaries included)',
    paragraphs: [
      'Some planning spans households—co-parents, cousins, your best friends two streets over.',
      'Connect homes safely, share what makes sense, and stop screenshotting the same date for the fifth time.',
    ],
  },
  linkups: {
    icon: 'event-available',
    title: 'Linkups beat the group-chat ping-pong',
    paragraphs: [
      'Coordinating dinner, playdates, or a weekend hang shouldn’t feel like negotiating a peace treaty in WhatsApp.',
      'Offer dates, confirm in one place, and keep chat and tasks on the event so logistics don’t sprawl across twelve threads.',
    ],
  },
  'user-summaries': {
    icon: 'auto-awesome',
    title: 'Morning & evening briefings',
    paragraphs: [
      'Start and end the day with a tight readout: due today, coming up soon, and what might bite you tomorrow.',
      'Less “what did we forget?” More “we’ve got this.”',
    ],
  },
  contacts: {
    icon: 'contact-page',
    title: 'Keeping in touch—without the guilt spiral',
    paragraphs: [
      'Life gets loud and suddenly it’s been a month since you called your favorite cousin.',
      'Tie people to real contacts and get gentle nudges when it’s time to reach out—like onboarding, but for the long haul.',
    ],
  },
};

function normalizeFeatureParam(feature: string | string[] | undefined): string | undefined {
  if (feature == null) return undefined;
  const raw = Array.isArray(feature) ? feature[0] : feature;
  const key = raw?.trim()?.toLowerCase();
  return key || undefined;
}

export function getSubscribeFeaturePitch(feature: string | string[] | undefined): SubscribeFeaturePitch | null {
  const key = normalizeFeatureParam(feature);
  if (!key || !PITCHES[key]) return null;
  return PITCHES[key];
}
