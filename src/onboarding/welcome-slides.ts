import type { ComponentProps } from 'react';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';

export type WelcomeSlide = {
  icon: ComponentProps<typeof MaterialIcons>['name'];
  title: string;
  /** Short sections—each gets its own block on screen (easier to read + animate). */
  paragraphs: string[];
};

/** Pre–sign-in carousel (replaces the old post-registration feature tour). */
export const WELCOME_SLIDES: WelcomeSlide[] = [
  {
    icon: 'home',
    title: 'Home base, finally',
    paragraphs: [
      'Sticky notes, three group chats, and someone still misses pickup—we get it.',
      'Garaa pulls tasks, shopping, appointments, and meal ideas into one shared hub. Fewer “wait, where did we put that?” moments, more actually being present.',
    ],
  },
  {
    icon: 'link',
    title: 'Linkups beat the group-chat ping-pong',
    paragraphs: [
      'Coordinating dinner with friends, a playdate, or a weekend hang shouldn’t feel like negotiating a peace treaty in WhatsApp.',
      'You offer a few dates that work. Your connected household picks what fits. You confirm—and everyone lands a real appointment on their calendar.',
      'That event keeps its own chat for “who’s bringing dessert?” plus shared tasks across households so logistics stay in one place, not twelve.',
    ],
  },
  {
    icon: 'contacts',
    title: 'Keeping in touch—without the guilt spiral',
    paragraphs: [
      'Life gets loud and suddenly it’s been a month since you called your favorite cousin.',
      'Pick a rhythm that fits you, tie people to real contacts, and get gentle nudges when it’s time to reach out—so staying close feels like a friendly tap, not a shame alarm.',
    ],
  },
  {
    icon: 'groups',
    title: 'Household connections (boundaries included)',
    paragraphs: [
      'Some planning spans households—co-parents, cousins, your best friends two streets over.',
      'Connect homes safely, share what makes sense, and stop screenshotting the same date for the fifth time.',
    ],
  },
  {
    icon: 'folder',
    title: 'A document vault you can actually find',
    paragraphs: [
      'Insurance PDFs, school forms, lease scans… usually buried in someone’s Downloads folder named “final_FINAL_v3.”',
      'Drop them in one vault the whole home can open. Shared, searchable, and not lost when someone upgrades their phone.',
    ],
  },
  {
    icon: 'sync',
    title: 'Calendars that don’t gaslight you',
    paragraphs: [
      'If it only lives on one phone, it isn’t real—every household knows that.',
      'Add your plans to Apple or Google Calendar, share feeds, or export good old ICS so soccer, dentists, and trips show up where people actually look.',
    ],
  },
  {
    icon: 'summarize',
    title: 'Morning & evening briefings',
    paragraphs: [
      'Start and end the day with a tight readout: due today, coming up soon, and what might bite you tomorrow.',
      'Less “what did we forget?” More “we’ve got this.”',
    ],
  },
  {
    icon: 'restaurant',
    title: 'Meal plans that survive Wednesday',
    paragraphs: [
      '“What’s for dinner?” shouldn’t feel like a personality quiz at 6 p.m.',
      'Sketch the week, pin ideas, loop in groceries, and make Thursday a little less feral.',
    ],
  },
  {
    icon: 'notifications-active',
    title: 'Reminders that fit the moment',
    paragraphs: [
      'Soccer practice, Grandma’s flight, the dentist—the same nudge for everything never works.',
      'Set reminders per event so the right people get pinged at the right time.',
    ],
  },
  {
    icon: 'auto-awesome',
    title: 'AI that speaks fluent “busy household”',
    paragraphs: [
      'Ramble a voice note, snap a receipt, or ask a plain-English question—help lands where you already work in the app.',
      'Less typing, more doing.',
    ],
  },
  {
    icon: 'login',
    title: 'Your turn',
    paragraphs: [
      'Create an account or sign in—we’ll take you to your household next.',
      'Let’s make home life a little more human and a lot less chaotic.',
    ],
  },
];
