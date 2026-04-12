import { getLocales } from 'expo-localization';
import { Linking } from 'react-native';
import {
  isSupportedCountry,
  parsePhoneNumberFromString,
  type CountryCode,
} from 'libphonenumber-js/min';

function deviceDefaultCountry(): CountryCode {
  try {
    const r = getLocales()[0]?.regionCode?.toUpperCase();
    if (r && isSupportedCountry(r)) {
      return r;
    }
  } catch {
    /* no locale (tests / rare) */
  }
  return 'US';
}

function addIfValid(set: Set<string>, parsed: ReturnType<typeof parsePhoneNumberFromString>) {
  if (!parsed?.isValid()) return;
  const e164 = parsed.format('E.164');
  const digits = e164.replace(/\D/g, '');
  if (digits.length >= 8) {
    set.add(digits);
  }
}

/**
 * E.164 digits only (no +) for WhatsApp URLs — includes interpretations of local/national numbers
 * using the device region (same idea as the Phone app).
 */
export function whatsappPhoneCandidates(phoneRaw: string): string[] {
  const trimmed = phoneRaw.trim();
  if (!trimmed) return [];

  const country = deviceDefaultCountry();
  const candidates = new Set<string>();

  const tryStr = (s: string) => addIfValid(candidates, parsePhoneNumberFromString(s, country));

  tryStr(trimmed);

  const digitsOnly = trimmed.replace(/\D/g, '');
  if (digitsOnly) {
    tryStr(digitsOnly);
    if (digitsOnly.startsWith('0') && digitsOnly.length > 2) {
      tryStr(digitsOnly.slice(1));
    }
    if (digitsOnly.length >= 11 && digitsOnly.length <= 15) {
      tryStr(`+${digitsOnly}`);
    }
  }

  return [...candidates];
}

async function tryOpenWhatsAppUrlsForDigits(d: string): Promise<boolean> {
  const urls = [
    `whatsapp://send?phone=${d}`,
    `whatsapp://send?text=&phone=${d}`,
    `https://wa.me/${d}`,
  ];

  for (const url of urls) {
    try {
      await Linking.openURL(url);
      return true;
    } catch {
      /* try next */
    }
  }
  return false;
}

/** Opens WhatsApp chat if any candidate works. Returns whether a URL opened. */
export async function openWhatsAppChat(phoneRaw: string): Promise<boolean> {
  const candidates = whatsappPhoneCandidates(phoneRaw);
  for (const d of candidates) {
    if (await tryOpenWhatsAppUrlsForDigits(d)) {
      return true;
    }
  }
  return false;
}
