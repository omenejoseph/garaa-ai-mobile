import { ApiError } from '@/src/services/api-errors-core';

export { ApiError, getUserFriendlyApiMessage } from '@/src/services/api-errors-core';

type Primitive = string | number | boolean;
type QueryValue = Primitive | null | undefined;
type QueryParams = Record<string, QueryValue>;
type ApiSSEEvent = {
  event: string;
  data: unknown;
};

const DEFAULT_BASE_URL = 'https://household-ai-86qm8865.on-forge.com';

const API_BASE_URL = (process.env.EXPO_PUBLIC_API_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
const API_LOGGING_ENABLED = isTruthy(process.env.EXPO_PUBLIC_API_LOGGING);
/** Sent on every JSON API request so the backend can negotiate JSON responses. */
const API_ACCEPT_JSON = 'application/json';
/** Streaming endpoints still request JSON where applicable; include SSE so the stream is not rejected. */
const API_ACCEPT_JSON_OR_SSE = 'application/json, text/event-stream';
let API_AUTH_TOKEN: string | null = null;
let API_HOUSEHOLD_ID: string | null = null;

function buildAuthHeaders(): Record<string, string> {
  return {
    ...(API_AUTH_TOKEN ? { Authorization: `Bearer ${API_AUTH_TOKEN}` } : {}),
    ...(API_HOUSEHOLD_ID ? { 'X-Household-Id': API_HOUSEHOLD_ID } : {}),
  };
}

function isTruthy(value?: string): boolean {
  if (!value) return false;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

function withQuery(path: string, query?: QueryParams): string {
  if (!query) return path;

  const urlParams = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value === null || value === undefined) return;
    urlParams.append(key, String(value));
  });

  const queryString = urlParams.toString();
  if (!queryString) return path;
  return `${path}?${queryString}`;
}

async function parseResponsePayload(response: Response): Promise<unknown> {
  const contentType = response.headers.get('content-type') ?? '';
  const rawText = await response.text();

  if (!rawText) return null;
  if (contentType.includes('application/json')) {
    try {
      return JSON.parse(rawText);
    } catch {
      return rawText;
    }
  }

  return rawText;
}

function logRequest(method: string, url: string, body: unknown, headers: Record<string, string>) {
  if (!API_LOGGING_ENABLED) return;
  console.log('[api][request]\n' + serializeForLog({ method, url, headers, body }));
}

function logResponse(method: string, url: string, status: number, payload: unknown) {
  if (!API_LOGGING_ENABLED) return;
  console.log('[api][response]\n' + serializeForLog({ method, url, status, payload }));
}

export function setApiAuthToken(token: string | null) {
  API_AUTH_TOKEN = token;
}

export function setApiHouseholdId(householdId: string | null) {
  API_HOUSEHOLD_ID = householdId;
}

function serializeForLog(value: unknown): string {
  try {
    return JSON.stringify(
      value,
      (_key, currentValue) => {
        if (currentValue instanceof Error) {
          return {
            name: currentValue.name,
            message: currentValue.message,
            stack: currentValue.stack,
          };
        }
        if (typeof currentValue === 'bigint') {
          return currentValue.toString();
        }
        return currentValue;
      },
      2
    );
  } catch {
    return String(value);
  }
}

async function request<TResponse>(params: {
  method: string;
  path: string;
  body?: unknown;
  query?: QueryParams;
  headers?: Record<string, string>;
}): Promise<TResponse> {
  const { method, path, body, query, headers } = params;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const requestPath = withQuery(normalizedPath, query);
  const url = `${API_BASE_URL}${requestPath}`;

  const isFormData = body instanceof FormData;
  const requestHeaders: Record<string, string> = {
    Accept: API_ACCEPT_JSON,
    ...buildAuthHeaders(),
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(headers ?? {}),
  };

  const requestBody = body === undefined ? undefined : isFormData ? body : JSON.stringify(body);

  logRequest(method, url, body, requestHeaders);

  const response = await fetch(url, {
    method,
    headers: requestHeaders,
    body: requestBody,
  });

  const payload = await parseResponsePayload(response);
  logResponse(method, url, response.status, payload);

  if (!response.ok) {
    throw new ApiError({
      status: response.status,
      method,
      url,
      payload,
    });
  }

  return payload as TResponse;
}

function parseSSEEventBlock(block: string): ApiSSEEvent | null {
  const trimmed = block.trim();
  if (!trimmed) return null;

  let eventName = 'message';
  const dataLines: string[] = [];

  trimmed.split('\n').forEach((line) => {
    if (line.startsWith(':')) return;
    if (line.startsWith('event:')) {
      eventName = line.slice('event:'.length).trim() || 'message';
      return;
    }
    if (line.startsWith('data:')) {
      dataLines.push(line.slice('data:'.length).trim());
    }
  });

  const rawData = dataLines.join('\n');
  if (!rawData) return { event: eventName, data: null };
  try {
    return {
      event: eventName,
      data: JSON.parse(rawData),
    };
  } catch {
    return {
      event: eventName,
      data: rawData,
    };
  }
}

async function streamSSE(params: {
  path: string;
  body?: unknown;
  query?: QueryParams;
  headers?: Record<string, string>;
  onEvent: (event: ApiSSEEvent) => void;
}): Promise<void> {
  const { path, body, query, headers, onEvent } = params;
  const method = 'POST';
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const requestPath = withQuery(normalizedPath, query);
  const url = `${API_BASE_URL}${requestPath}`;

  const requestHeaders: Record<string, string> = {
    Accept: API_ACCEPT_JSON_OR_SSE,
    'Content-Type': 'application/json',
    ...buildAuthHeaders(),
    ...(headers ?? {}),
  };

  logRequest(method, url, body, requestHeaders);

  const response = await fetch(url, {
    method,
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (!response.ok) {
    const payload = await parseResponsePayload(response);
    logResponse(method, url, response.status, payload);
    throw new ApiError({
      status: response.status,
      method,
      url,
      payload,
    });
  }

  if (!response.body) {
    logResponse(method, url, response.status, '[stream completed: no body]');
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split('\n\n');
    buffer = chunks.pop() ?? '';

    chunks.forEach((chunk) => {
      const parsed = parseSSEEventBlock(chunk);
      if (!parsed) return;
      if (API_LOGGING_ENABLED) {
        console.log('[api][stream-event]\n' + serializeForLog({ method, url, event: parsed.event, data: parsed.data }));
      }
      onEvent(parsed);
    });
  }

  buffer += decoder.decode();
  const tail = parseSSEEventBlock(buffer);
  if (tail) {
    if (API_LOGGING_ENABLED) {
      console.log('[api][stream-event]\n' + serializeForLog({ method, url, event: tail.event, data: tail.data }));
    }
    onEvent(tail);
  }

  logResponse(method, url, response.status, '[stream completed]');
}

export const api = {
  get<TResponse>(path: string, options?: { query?: QueryParams; headers?: Record<string, string> }) {
    return request<TResponse>({
      method: 'GET',
      path,
      query: options?.query,
      headers: options?.headers,
    });
  },
  post<TResponse, TBody = unknown>(
    path: string,
    body?: TBody,
    options?: { query?: QueryParams; headers?: Record<string, string> }
  ) {
    return request<TResponse>({
      method: 'POST',
      path,
      body,
      query: options?.query,
      headers: options?.headers,
    });
  },
  put<TResponse, TBody = unknown>(
    path: string,
    body?: TBody,
    options?: { query?: QueryParams; headers?: Record<string, string> }
  ) {
    return request<TResponse>({
      method: 'PUT',
      path,
      body,
      query: options?.query,
      headers: options?.headers,
    });
  },
  patch<TResponse, TBody = unknown>(
    path: string,
    body?: TBody,
    options?: { query?: QueryParams; headers?: Record<string, string> }
  ) {
    return request<TResponse>({
      method: 'PATCH',
      path,
      body,
      query: options?.query,
      headers: options?.headers,
    });
  },
  delete<TResponse>(
    path: string,
    options?: { query?: QueryParams; headers?: Record<string, string>; body?: unknown }
  ) {
    return request<TResponse>({
      method: 'DELETE',
      path,
      body: options?.body,
      query: options?.query,
      headers: options?.headers,
    });
  },
  stream(path: string, options: { body?: unknown; query?: QueryParams; headers?: Record<string, string>; onEvent: (event: ApiSSEEvent) => void }) {
    return streamSSE({
      path,
      body: options.body,
      query: options.query,
      headers: options.headers,
      onEvent: options.onEvent,
    });
  },
};
