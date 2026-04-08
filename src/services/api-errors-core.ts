/**
 * HTTP/API error surface with no dependency on fetch or `api.ts`.
 * Import from here in modules that also load early (e.g. subscription context) to avoid circular init.
 */

export class ApiError extends Error {
  status: number;
  method: string;
  url: string;
  payload: unknown;

  constructor(params: { status: number; method: string; url: string; payload: unknown }) {
    const quickMessage =
      params.status >= 500
        ? 'Something went wrong. Please try again.'
        : params.status === 401
          ? 'Authentication failed. Please try again.'
          : 'Request failed. Please try again.';
    super(quickMessage);
    this.name = 'ApiError';
    this.status = params.status;
    this.method = params.method;
    this.url = params.url;
    this.payload = params.payload;
  }
}

function looksLikeTechnicalErrorMessage(message: string): boolean {
  const m = message.toLowerCase();
  return (
    m.includes('/api/') ||
    m.includes('http://') ||
    m.includes('https://') ||
    m.includes('get ') ||
    m.includes('post ') ||
    m.includes('put ') ||
    m.includes('patch ') ||
    m.includes('delete ')
  );
}

export function getUserFriendlyApiMessage(error: unknown): string {
  const generic = 'Something went wrong. Please try again.';
  if (!(error instanceof ApiError)) {
    if (!(error instanceof Error) || !error.message.trim()) return generic;
    return looksLikeTechnicalErrorMessage(error.message) ? generic : error.message.trim();
  }

  if (error.status === 402) {
    return 'You are out of AI credits. Please top up and try again.';
  }
  if (error.status === 401) {
    return 'Authentication failed. Please try again.';
  }

  const payload = error.payload as Record<string, unknown> | null;
  const rawMessage = payload?.message;
  if (typeof rawMessage === 'string' && rawMessage.trim()) {
    const msg = rawMessage.trim();
    if (!looksLikeTechnicalErrorMessage(msg)) return msg;
  }

  const rawErrors = payload?.errors;
  if (rawErrors && typeof rawErrors === 'object' && !Array.isArray(rawErrors)) {
    for (const val of Object.values(rawErrors as Record<string, unknown>)) {
      if (typeof val === 'string' && val.trim()) return val.trim();
      if (Array.isArray(val)) {
        const first = val.find((x): x is string => typeof x === 'string' && x.trim().length > 0);
        if (first) return first.trim();
      }
    }
  }

  return generic;
}
