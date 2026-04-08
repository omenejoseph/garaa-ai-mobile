/**
 * Helpers for household invites (E.164-style numbers for API `phone` field).
 */

import type { PhoneNumber } from 'expo-contacts';

export type DialOption = { dial: string; iso: string; label: string };

/** UI picker options (dial without +). */
export const DIAL_OPTIONS: DialOption[] = [
  { dial: '1', iso: 'US', label: 'United States / Canada (+1)' },
  { dial: '44', iso: 'GB', label: 'United Kingdom (+44)' },
  { dial: '234', iso: 'NG', label: 'Nigeria (+234)' },
  { dial: '27', iso: 'ZA', label: 'South Africa (+27)' },
  { dial: '254', iso: 'KE', label: 'Kenya (+254)' },
  { dial: '256', iso: 'UG', label: 'Uganda (+256)' },
  { dial: '250', iso: 'RW', label: 'Rwanda (+250)' },
  { dial: '233', iso: 'GH', label: 'Ghana (+233)' },
  { dial: '225', iso: 'CI', label: "Côte d'Ivoire (+225)" },
  { dial: '212', iso: 'MA', label: 'Morocco (+212)' },
  { dial: '20', iso: 'EG', label: 'Egypt (+20)' },
  { dial: '91', iso: 'IN', label: 'India (+91)' },
  { dial: '86', iso: 'CN', label: 'China (+86)' },
  { dial: '81', iso: 'JP', label: 'Japan (+81)' },
  { dial: '49', iso: 'DE', label: 'Germany (+49)' },
  { dial: '33', iso: 'FR', label: 'France (+33)' },
  { dial: '39', iso: 'IT', label: 'Italy (+39)' },
  { dial: '34', iso: 'ES', label: 'Spain (+34)' },
  { dial: '31', iso: 'NL', label: 'Netherlands (+31)' },
  { dial: '32', iso: 'BE', label: 'Belgium (+32)' },
  { dial: '41', iso: 'CH', label: 'Switzerland (+41)' },
  { dial: '46', iso: 'SE', label: 'Sweden (+46)' },
  { dial: '47', iso: 'NO', label: 'Norway (+47)' },
  { dial: '45', iso: 'DK', label: 'Denmark (+45)' },
  { dial: '358', iso: 'FI', label: 'Finland (+358)' },
  { dial: '353', iso: 'IE', label: 'Ireland (+353)' },
  { dial: '351', iso: 'PT', label: 'Portugal (+351)' },
  { dial: '48', iso: 'PL', label: 'Poland (+48)' },
  { dial: '7', iso: 'RU', label: 'Russia / Kazakhstan (+7)' },
  { dial: '380', iso: 'UA', label: 'Ukraine (+380)' },
  { dial: '90', iso: 'TR', label: 'Turkey (+90)' },
  { dial: '971', iso: 'AE', label: 'United Arab Emirates (+971)' },
  { dial: '966', iso: 'SA', label: 'Saudi Arabia (+966)' },
  { dial: '61', iso: 'AU', label: 'Australia (+61)' },
  { dial: '64', iso: 'NZ', label: 'New Zealand (+64)' },
  { dial: '55', iso: 'BR', label: 'Brazil (+55)' },
  { dial: '52', iso: 'MX', label: 'Mexico (+52)' },
  { dial: '54', iso: 'AR', label: 'Argentina (+54)' },
  { dial: '57', iso: 'CO', label: 'Colombia (+57)' },
  { dial: '56', iso: 'CL', label: 'Chile (+56)' },
  { dial: '51', iso: 'PE', label: 'Peru (+51)' },
  { dial: '82', iso: 'KR', label: 'South Korea (+82)' },
  { dial: '65', iso: 'SG', label: 'Singapore (+65)' },
  { dial: '60', iso: 'MY', label: 'Malaysia (+60)' },
  { dial: '66', iso: 'TH', label: 'Thailand (+66)' },
  { dial: '63', iso: 'PH', label: 'Philippines (+63)' },
  { dial: '62', iso: 'ID', label: 'Indonesia (+62)' },
  { dial: '84', iso: 'VN', label: 'Vietnam (+84)' },
  { dial: '972', iso: 'IL', label: 'Israel (+972)' },
];

const ISO_TO_DIAL: Record<string, string> = Object.fromEntries(DIAL_OPTIONS.map((o) => [o.iso, o.dial]));

/** Longest dial first for prefix matching on full international digit string (no +). */
const DIAL_PREFIXES_SORTED = [...new Set(DIAL_OPTIONS.map((o) => o.dial))].sort((a, b) => b.length - a.length);

export function digitsOnly(input: string): string {
  return input.replace(/\D/g, '');
}

/** Full international string for API, e.g. +2348012345678 */
export function buildInternationalPhone(dialDigits: string, nationalDigits: string): string {
  const d = digitsOnly(dialDigits);
  const n = digitsOnly(nationalDigits);
  if (!d || !n) return '';
  return `+${d}${n}`;
}

/**
 * Validates invite phone pieces. Returns an error message or null if OK.
 */
export function validateInvitePhoneParts(dialDigits: string, nationalDigits: string): string | null {
  const d = digitsOnly(dialDigits);
  const n = digitsOnly(nationalDigits);
  if (!d) return 'Choose a country code for the phone number.';
  if (!n) return 'Enter the phone number (national digits).';
  if (n.length < 4) return 'Phone number looks too short.';
  const full = `+${d}${n}`;
  if (full.length > 20) return 'Phone number is too long (max 20 characters including +).';
  return null;
}

/**
 * Split leading country calling code from a full digit string (after stripping +).
 */
export function splitE164Digits(allDigits: string): { dial: string; national: string } | null {
  const d = allDigits;
  if (!d) return null;
  for (const prefix of DIAL_PREFIXES_SORTED) {
    if (d.startsWith(prefix) && d.length > prefix.length) {
      return { dial: prefix, national: d.slice(prefix.length) };
    }
  }
  return null;
}

/**
 * Map expo-contacts entry + optional manual dial into form fields.
 * If the number is already international (+), dial + national are inferred when possible.
 * Otherwise uses `countryCode` (ISO 2) when present.
 */
export function phoneNumberFromContact(pn: PhoneNumber): {
  dialDigits: string;
  nationalDigits: string;
} {
  const raw = (pn.number ?? '').trim();
  const dOnly = digitsOnly(raw);

  if (raw.startsWith('+') && dOnly.length > 0) {
    const split = splitE164Digits(dOnly);
    if (split) return { dialDigits: split.dial, nationalDigits: split.national };
  }

  const iso = pn.countryCode?.toUpperCase();
  if (iso && ISO_TO_DIAL[iso]) {
    const dial = ISO_TO_DIAL[iso];
    let national = pn.digits ? digitsOnly(pn.digits) : dOnly;
    if (national.startsWith(dial)) {
      national = national.slice(dial.length);
    }
    return { dialDigits: dial, nationalDigits: national };
  }

  return { dialDigits: '', nationalDigits: dOnly };
}
