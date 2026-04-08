import { ApiError, getUserFriendlyApiMessage } from '@/src/services/api-errors-core';

export type ValidationErrorsMap = Record<string, string>;

function normalizeErrorEntry(val: unknown): string | null {
  if (typeof val === 'string' && val.trim()) return val.trim();
  if (Array.isArray(val)) {
    const parts = val
      .filter((x): x is string => typeof x === 'string' && Boolean(x.trim()))
      .map((x) => x.trim());
    if (parts.length) return parts.join(' ');
  }
  return null;
}

/**
 * User-facing summary from API error JSON (`message` or first validation line).
 * Avoids showing the generic `ApiError` URL line for 422 responses.
 */
export function getApiErrorDisplayMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 422) {
    return 'Please check the highlighted fields and try again.';
  }
  return getUserFriendlyApiMessage(error);
}

/** Laravel-style `errors` object: field key → string or string[] */
export function getApiValidationErrorsByField(error: unknown): ValidationErrorsMap {
  const out: ValidationErrorsMap = {};
  if (!(error instanceof ApiError)) return out;
  const p = error.payload as Record<string, unknown> | null;
  const errors = p?.errors;
  if (!errors || typeof errors !== 'object' || Array.isArray(errors)) return out;
  for (const [key, val] of Object.entries(errors)) {
    const line = normalizeErrorEntry(val);
    if (line) out[key] = line;
  }
  return out;
}
