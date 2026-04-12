/** Uppercase first character only (PHP `ucfirst`); rest of the string is unchanged. */
export function ucfirst(input: string | null | undefined): string {
  const s = String(input ?? '').trim();
  if (s.length === 0) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Uppercase the first character of each whitespace-separated word (PHP `ucwords`). */
export function ucwords(input: string | null | undefined): string {
  const s = String(input ?? '').trim();
  if (s.length === 0) return '';
  return s.split(/\s+/).map((w) => ucfirst(w)).join(' ');
}
