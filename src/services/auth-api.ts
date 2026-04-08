import { APP_USER_FALLBACK } from '@/src/design-system/branding';
import { ApiError, api, getUserFriendlyApiMessage } from '@/src/services/api';

export type AuthApiPayload = {
  data?: {
    token?: string;
    /** Firebase custom JWT for `signInWithCustomToken` (same user as `user.id`). */
    firebase_token?: string;
    firebaseToken?: string;
    user?: {
      id?: string;
      households?: {
        household_id?: string;
        role?: 'owner' | 'partner' | 'delegate';
      }[];
      name?: string;
      username?: string | null;
      email?: string | null;
      phone?: string | null;
      email_verified_at?: string | null;
      default_household_id?: string | null;
      profile_picture_url?: string | null;
    };
    message?: string;
  };
  message?: string;
  errors?: Record<string, string[]>;
};

export type AuthSessionUser = {
  id?: string;
  name: string;
  /** May be empty for phone-only accounts. */
  email: string;
  phone?: string | null;
  /** ISO timestamp from API when verified; `null` if not verified; omit on older stored sessions. */
  emailVerifiedAt?: string | null;
  username?: string | null;
  profilePictureUrl?: string | null;
};

export type AuthResult = {
  token: string;
  householdId: string;
  user: AuthSessionUser;
  /** From `data.firebase_token` on login/register/social/reset/invite accept. */
  firebaseToken?: string | null;
};

const API_PREFIX = normalizePrefix(process.env.EXPO_PUBLIC_API_PREFIX ?? '/api/v1');

function normalizePrefix(prefix: string): string {
  const withLeadingSlash = prefix.startsWith('/') ? prefix : `/${prefix}`;
  return withLeadingSlash.replace(/\/+$/, '');
}

function authPath(
  path:
    | '/auth/login'
    | '/auth/register'
    | '/auth/social'
    | '/auth/email/resend'
    | '/auth/forgot-password'
    | '/auth/reset-password'
): string {
  return `${API_PREFIX}${path}`;
}

/** Re-export for existing imports; prefer `@/src/design-system/branding`. */
export { TERMS_OF_SERVICE_URL } from '@/src/design-system/branding';

function extractToken(payload: AuthApiPayload): string | null {
  return payload.data?.token ?? null;
}

function extractFirebaseToken(payload: AuthApiPayload): string | null {
  const d = payload.data;
  if (!d) return null;
  const raw = d.firebase_token ?? d.firebaseToken;
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  return null;
}

export function extractUser(payload: AuthApiPayload, fallbackEmail: string, fallbackName?: string): AuthSessionUser {
  const user = payload.data?.user;
  const email = user?.email?.trim() || (fallbackEmail.includes('@') ? fallbackEmail.trim() : '') || '';
  const nameHint = fallbackName?.trim() || (fallbackEmail.includes('@') ? fallbackEmail.split('@')[0] : '') || '';

  let emailVerifiedAt: string | null | undefined;
  if (!user) {
    emailVerifiedAt = undefined;
  } else {
    const raw = user.email_verified_at;
    emailVerifiedAt = raw != null && String(raw).trim() !== '' ? String(raw) : null;
  }

  return {
    id: user?.id,
    name: user?.name?.trim() || nameHint || APP_USER_FALLBACK,
    email,
    phone: user?.phone?.trim() ?? null,
    emailVerifiedAt,
    username: user?.username ?? null,
    profilePictureUrl: user?.profile_picture_url ?? null,
  };
}

export function extractHouseholdId(payload: AuthApiPayload): string | null {
  const user = payload.data?.user;
  if (user?.default_household_id) return user.default_household_id;
  const firstHousehold = user?.households?.[0];
  return firstHousehold?.household_id ?? null;
}

export function parseAuthSuccessPayload(payload: AuthApiPayload, creds: { email: string; name?: string }): AuthResult {
  const token = extractToken(payload);
  if (!token) {
    throw new Error('Auth response is missing token.');
  }
  const householdId = extractHouseholdId(payload);
  if (!householdId) {
    throw new Error('Auth response is missing household ID.');
  }
  return {
    token,
    householdId,
    user: extractUser(payload, creds.email, creds.name),
    firebaseToken: extractFirebaseToken(payload),
  };
}

export function extractApiErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const payload = error.payload as AuthApiPayload | null;
    const nested = payload?.data?.message;
    if (typeof nested === 'string' && nested.trim()) {
      return nested.trim();
    }
  }
  return getUserFriendlyApiMessage(error);
}

export async function loginWithApi(email: string, password: string): Promise<AuthResult> {
  try {
    const payload = await api.post<AuthApiPayload>(authPath('/auth/login'), {
      email: email.trim(),
      password,
    });
    return parseAuthSuccessPayload(payload, { email });
  } catch (error) {
    throw new Error(extractApiErrorMessage(error));
  }
}

export async function socialLoginWithApi(input: {
  provider: 'google' | 'apple';
  token: string;
}): Promise<AuthResult> {
  try {
    const payload = await api.post<AuthApiPayload>(authPath('/auth/social'), {
      provider: input.provider,
      token: input.token.trim(),
    });
    return parseAuthSuccessPayload(payload, { email: '' });
  } catch (error) {
    throw new Error(extractApiErrorMessage(error));
  }
}

export type RegisterWithApiInput = {
  name: string;
  email: string;
  password: string;
  /** Required by API; user checked the Terms box in the app. */
  acceptTerms: boolean;
  phone?: string | null;
};

export async function registerWithApi(input: RegisterWithApiInput): Promise<AuthResult> {
  const { name, email, password, acceptTerms, phone } = input;
  if (!acceptTerms) {
    throw new Error('You must accept the Terms of Service to register.');
  }
  try {
    const payload = await api.post<AuthApiPayload>(authPath('/auth/register'), {
      name: name.trim(),
      email: email.trim(),
      password,
      password_confirmation: password,
      accept_terms: true,
      ...(phone?.trim() ? { phone: phone.trim() } : {}),
    });
    return parseAuthSuccessPayload(payload, { email, name });
  } catch (error) {
    throw new Error(extractApiErrorMessage(error));
  }
}

type ResendVerificationPayload = {
  data?: { message?: string };
  message?: string;
};

export async function resendEmailVerificationWithApi(): Promise<string> {
  try {
    const payload = await api.post<ResendVerificationPayload>(authPath('/auth/email/resend'), {});
    const msg = payload?.data?.message ?? payload?.message ?? 'Verification email sent.';
    return typeof msg === 'string' ? msg : 'Verification email sent.';
  } catch (error) {
    throw new Error(extractApiErrorMessage(error));
  }
}

type MessageResponse = {
  data?: { message?: string };
  message?: string;
};

export async function forgotPasswordWithApi(email: string): Promise<string> {
  try {
    const payload = await api.post<MessageResponse>(authPath('/auth/forgot-password'), {
      email: email.trim().toLowerCase(),
    });
    const msg =
      payload?.data?.message ??
      payload?.message ??
      'If an account exists for that email, you will receive reset instructions shortly.';
    return typeof msg === 'string' ? msg : 'If an account exists for that email, you will receive reset instructions shortly.';
  } catch (error) {
    throw new Error(extractApiErrorMessage(error));
  }
}

export async function resetPasswordWithApi(input: {
  token: string;
  password: string;
  passwordConfirmation: string;
}): Promise<AuthResult> {
  try {
    const payload = await api.post<AuthApiPayload>(authPath('/auth/reset-password'), {
      token: input.token.trim(),
      password: input.password,
      password_confirmation: input.passwordConfirmation,
    });
    return parseAuthSuccessPayload(payload, { email: '' });
  } catch (error) {
    throw new Error(extractApiErrorMessage(error));
  }
}
