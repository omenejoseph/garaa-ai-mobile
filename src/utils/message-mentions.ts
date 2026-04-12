import type { AppointmentParticipantRecord } from '@/src/services/appointment-collaboration-api';
import type { HouseholdMember } from '@/src/services/members-api';

export type MentionCandidate = {
  userId: string;
  /** Inserted token after @ (no @ prefix). Alphanumeric / . _ - */
  handle: string;
  /** List row label */
  displayName: string;
};

function safeHandleSegment(raw: string): string {
  const t = raw.trim();
  if (!t) return 'member';
  const cleaned = t.replace(/[^a-zA-Z0-9._-]/g, '');
  return cleaned || 'member';
}

/** @-mention token that appears in the message body (before dedupe). */
export function buildHandleForUser(input: {
  name: string;
  username?: string | null;
  email?: string | null;
}): string {
  const un = input.username?.trim().replace(/^@/, '') ?? '';
  if (un && /^[a-zA-Z0-9._-]+$/.test(un)) return un;
  const email = input.email?.trim() ?? '';
  if (email.includes('@')) {
    const local = email.split('@')[0] ?? '';
    if (local && /^[a-zA-Z0-9._-]+$/.test(local)) return local;
  }
  const first = input.name.trim().split(/\s+/)[0] ?? '';
  return safeHandleSegment(first);
}

function dedupeHandles(candidates: MentionCandidate[]): MentionCandidate[] {
  const counts = new Map<string, number>();
  return candidates.map((c) => {
    const key = c.handle.toLowerCase();
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    if (n === 1) return c;
    return { ...c, handle: `${c.handle}${n}` };
  });
}

export function buildMentionCandidatesFromHouseholdMembers(
  members: HouseholdMember[],
  excludeUserId?: string | null
): MentionCandidate[] {
  const raw: MentionCandidate[] = [];
  for (const m of members) {
    const userId = m.user.id?.trim();
    if (!userId || userId === excludeUserId) continue;
    const displayName = m.user.name?.trim() || m.user.email?.trim() || 'Member';
    const handle = buildHandleForUser({
      name: m.user.name ?? '',
      email: m.user.email,
    });
    raw.push({ userId, handle, displayName });
  }
  return dedupeHandles(raw);
}

export function buildMentionCandidatesFromParticipants(
  participants: AppointmentParticipantRecord[],
  excludeUserId?: string | null
): MentionCandidate[] {
  const raw: MentionCandidate[] = [];
  for (const p of participants) {
    if (p.status === 'declined') continue;
    const u = p.user;
    if (!u?.id?.trim()) continue;
    const userId = u.id.trim();
    if (userId === excludeUserId) continue;
    const displayName = u.name?.trim() || u.email?.trim() || u.username?.trim() || 'Member';
    const handle = buildHandleForUser({
      name: u.name ?? '',
      username: u.username,
      email: u.email,
    });
    raw.push({ userId, handle, displayName });
  }
  return dedupeHandles(raw);
}

/**
 * Active @mention: cursor is immediately after `@` with no whitespace in the token.
 * Returns start index of `@` and the lowercased query after it.
 */
export function getActiveMentionQuery(
  text: string,
  cursor: number
): { atIndex: number; query: string } | null {
  const safeCursor = Math.max(0, Math.min(cursor, text.length));
  const before = text.slice(0, safeCursor);
  const at = before.lastIndexOf('@');
  if (at < 0) return null;
  const afterAt = before.slice(at + 1);
  if (/\s/.test(afterAt)) return null;
  return { atIndex: at, query: afterAt.toLowerCase() };
}

/**
 * Map @handles in `body` to user UUIDs using candidate handles (case-insensitive).
 */
export function extractMentionUserIds(body: string, candidates: MentionCandidate[]): string[] {
  const byLower = new Map<string, string>();
  for (const c of candidates) {
    byLower.set(c.handle.toLowerCase(), c.userId);
  }
  const seen = new Set<string>();
  const re = /@([a-zA-Z0-9._-]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    const key = m[1].toLowerCase();
    const uid = byLower.get(key);
    if (uid) seen.add(uid);
  }
  return [...seen];
}

export function insertMentionAtCursor(
  text: string,
  cursor: number,
  atIndex: number,
  handle: string
): { nextText: string; nextCursor: number } {
  const before = text.slice(0, atIndex);
  const after = text.slice(cursor);
  const insert = `@${handle} `;
  const nextText = before + insert + after;
  const nextCursor = before.length + insert.length;
  return { nextText, nextCursor };
}
