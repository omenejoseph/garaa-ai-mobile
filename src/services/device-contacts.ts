import * as Contacts from 'expo-contacts';

export type DeviceContactPick = {
  deviceId: string;
  name: string;
  phone: string | null;
  email: string | null;
};

function displayName(c: Contacts.ExistingContact): string {
  const n = c.name?.trim();
  if (n) return n;
  const parts = [c.firstName, c.lastName].filter((x) => typeof x === 'string' && x.trim());
  if (parts.length > 0) return parts.join(' ').trim();
  return '';
}

function pickPhone(phoneNumbers: Contacts.PhoneNumber[] | undefined): string | null {
  if (!phoneNumbers?.length) return null;
  const sorted = [...phoneNumbers].sort((a, b) => (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0));
  for (const p of sorted) {
    const raw = p.number?.trim();
    if (raw) return raw;
    const d = p.digits?.trim();
    if (d) return d;
  }
  return null;
}

function pickEmail(emails: Contacts.Email[] | undefined): string | null {
  if (!emails?.length) return null;
  const sorted = [...emails].sort((a, b) => (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0));
  for (const e of sorted) {
    const addr = e.email?.trim();
    if (addr) return addr;
  }
  return null;
}

export function normalizePhoneKey(phone: string | null | undefined): string | null {
  if (!phone?.trim()) return null;
  const digits = phone.replace(/\D/g, '');
  return digits.length > 0 ? digits : null;
}

export function normalizeEmailKey(email: string | null | undefined): string | null {
  if (!email?.trim()) return null;
  return email.trim().toLowerCase();
}

/** Load all device contacts (paginated). Requires permission already granted. */
export async function loadDeviceContactsForImport(): Promise<DeviceContactPick[]> {
  const fields: Contacts.FieldType[] = [
    Contacts.Fields.Name,
    Contacts.Fields.FirstName,
    Contacts.Fields.LastName,
    Contacts.Fields.PhoneNumbers,
    Contacts.Fields.Emails,
  ];

  const out: DeviceContactPick[] = [];
  let pageOffset = 0;
  const pageSize = 250;
  let hasNext = true;

  while (hasNext) {
    const res = await Contacts.getContactsAsync({
      fields,
      pageSize,
      pageOffset,
      sort: Contacts.SortTypes.FirstName,
    });

    for (const c of res.data) {
      const name = displayName(c);
      const phone = pickPhone(c.phoneNumbers);
      const email = pickEmail(c.emails);
      if (!name && !phone && !email) continue;
      const finalName = name || phone || email || 'Contact';
      out.push({
        deviceId: c.id,
        name: finalName,
        phone,
        email,
      });
    }

    hasNext = res.hasNextPage;
    pageOffset += pageSize;
  }

  return out;
}
