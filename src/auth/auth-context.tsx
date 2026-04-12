import { createContext, PropsWithChildren, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { getStoredValue, removeStoredValue, setStoredValue } from '@/src/auth/session-storage';
import { AUTH_LAST_EMAIL_KEY, AUTH_SESSION_KEY } from '@/src/storage/app-storage-keys';
import { unregisterStoredPushTokenFromBackend } from '@/src/notifications/push-token-sync';
import { setApiAuthToken, setApiHouseholdId } from '@/src/services/api';
import { useFirebaseAuthSync } from '@/src/hooks/use-firebase-auth-sync';
import {
  AuthResult,
  AuthSessionUser,
  loginWithApi,
  registerWithApi,
  resendEmailVerificationWithApi,
  socialLoginWithApi,
} from '@/src/services/auth-api';
import { getUserProfile } from '@/src/services/user-settings-api';

type StoredSession = {
  user: AuthSessionUser;
  token: string;
  householdId: string;
  firebaseToken?: string | null;
};

function toStoredSession(result: AuthResult): StoredSession {
  return {
    user: result.user,
    token: result.token,
    householdId: result.householdId,
    firebaseToken: result.firebaseToken ?? null,
  };
}

type AuthContextValue = {
  user: AuthSessionUser | null;
  householdId: string | null;
  /** Firebase custom token from last auth response; persisted for RTDB. */
  firebaseToken: string | null;
  lastUsedEmail: string;
  isAuthenticated: boolean;
  isHydrating: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithSocial: (provider: 'google' | 'apple', token: string) => Promise<void>;
  register: (
    name: string,
    email: string,
    password: string,
    options: { acceptTerms: boolean; phone?: string | null }
  ) => Promise<void>;
  resendVerificationEmail: () => Promise<string>;
  /** Persist session after e.g. token-based invitation accept (same shape as login). */
  establishSession: (result: AuthResult) => Promise<void>;
  /** Update X-Household-Id after joining a household while logged in. */
  setActiveHouseholdId: (householdId: string) => Promise<void>;
  signOut: () => Promise<void>;
  patchSessionUser: (updates: Partial<AuthSessionUser>) => Promise<void>;
  /** GET /user/profile; returns true if `email_verified_at` is set. */
  refreshUserFromProfile: () => Promise<boolean>;
  /** Persist token from POST /auth/firebase-token so the next cold start uses a valid JWT. */
  saveRefreshedFirebaseToken: (token: string) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function FirebaseAuthBridge() {
  const { isHydrating, user, isAuthenticated, firebaseToken, saveRefreshedFirebaseToken } = useAuth();
  useFirebaseAuthSync({
    isHydrating,
    isAuthenticated,
    userId: user?.id ?? null,
    firebaseToken,
    onFirebaseTokenRefreshed: saveRefreshedFirebaseToken,
  });
  return null;
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<AuthSessionUser | null>(null);
  const [householdId, setHouseholdId] = useState<string | null>(null);
  const [firebaseToken, setFirebaseToken] = useState<string | null>(null);
  const [lastUsedEmail, setLastUsedEmail] = useState('');
  const [isHydrating, setIsHydrating] = useState(true);

  useEffect(() => {
    let mounted = true;

    async function hydrateSession() {
      try {
        const [rawSession, rawLastEmail] = await Promise.all([
          getStoredValue(AUTH_SESSION_KEY),
          getStoredValue(AUTH_LAST_EMAIL_KEY),
        ]);
        if (!mounted) return;
        if (rawSession) {
          const parsed = JSON.parse(rawSession) as StoredSession;
          setUser(parsed.user);
          setHouseholdId(parsed.householdId);
          setFirebaseToken(parsed.firebaseToken ?? null);
          setApiAuthToken(parsed.token);
          setApiHouseholdId(parsed.householdId ?? null);
        } else {
          setHouseholdId(null);
          setFirebaseToken(null);
          setApiAuthToken(null);
          setApiHouseholdId(null);
        }
        if (rawLastEmail) {
          setLastUsedEmail(rawLastEmail);
        }
      } finally {
        if (mounted) setIsHydrating(false);
      }
    }

    hydrateSession();
    return () => {
      mounted = false;
    };
  }, []);

  const patchSessionUser = useCallback(async (updates: Partial<AuthSessionUser>) => {
    const rawSession = await getStoredValue(AUTH_SESSION_KEY);
    if (!rawSession) return;
    const parsed = JSON.parse(rawSession) as StoredSession;
    const next: AuthSessionUser = { ...parsed.user };
    (Object.keys(updates) as (keyof AuthSessionUser)[]).forEach((key) => {
      const v = updates[key];
      if (v !== undefined) {
        (next as Record<string, unknown>)[key] = v;
      }
    });
    parsed.user = next;
    await setStoredValue(AUTH_SESSION_KEY, JSON.stringify(parsed));
    setUser(next);
  }, []);

  const refreshUserFromProfile = useCallback(async (): Promise<boolean> => {
    const profile = await getUserProfile();
    const rawEv = profile.email_verified_at;
    const emailVerifiedAt =
      rawEv != null && String(rawEv).trim() !== '' ? String(rawEv) : null;

    const updates: Partial<AuthSessionUser> = {
      name: profile.name,
      email: profile.email,
      username: profile.username,
      profilePictureUrl: profile.profile_picture_url ?? null,
      emailVerifiedAt,
    };
    if (Object.prototype.hasOwnProperty.call(profile, 'phone')) {
      updates.phone = profile.phone ?? null;
    }
    await patchSessionUser(updates);
    return emailVerifiedAt != null;
  }, [patchSessionUser]);

  const saveRefreshedFirebaseToken = useCallback(async (token: string) => {
    const trimmed = token.trim();
    if (!trimmed) return;
    const rawSession = await getStoredValue(AUTH_SESSION_KEY);
    if (!rawSession) return;
    const parsed = JSON.parse(rawSession) as StoredSession;
    parsed.firebaseToken = trimmed;
    await setStoredValue(AUTH_SESSION_KEY, JSON.stringify(parsed));
    setFirebaseToken(trimmed);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      householdId,
      firebaseToken,
      lastUsedEmail,
      isAuthenticated: Boolean(user),
      isHydrating,
      async signIn(email: string, password: string) {
        if (!email.trim() || !password.trim()) {
          throw new Error('Email and password are required.');
        }

        const result = await loginWithApi(email, password);

        const persistEmail = result.user.email.trim() ? result.user.email : '';
        await setStoredValue(AUTH_SESSION_KEY, JSON.stringify(toStoredSession(result)));
        if (persistEmail) await setStoredValue(AUTH_LAST_EMAIL_KEY, persistEmail);
        setApiAuthToken(result.token);
        setApiHouseholdId(result.householdId);
        setHouseholdId(result.householdId);
        setFirebaseToken(result.firebaseToken ?? null);
        setLastUsedEmail(persistEmail);
        setUser(result.user);
      },
      async signInWithSocial(provider: 'google' | 'apple', token: string) {
        if (!token.trim()) {
          throw new Error('Social authentication token is required.');
        }

        const result = await socialLoginWithApi({ provider, token });

        const persistEmail = result.user.email.trim() ? result.user.email : '';
        await setStoredValue(AUTH_SESSION_KEY, JSON.stringify(toStoredSession(result)));
        if (persistEmail) await setStoredValue(AUTH_LAST_EMAIL_KEY, persistEmail);
        setApiAuthToken(result.token);
        setApiHouseholdId(result.householdId);
        setHouseholdId(result.householdId);
        setFirebaseToken(result.firebaseToken ?? null);
        setLastUsedEmail(persistEmail);
        setUser(result.user);
      },
      async register(
        name: string,
        email: string,
        password: string,
        options: { acceptTerms: boolean; phone?: string | null }
      ) {
        if (!name.trim() || !email.trim() || !password.trim()) {
          throw new Error('Name, email, and password are required.');
        }
        if (!options.acceptTerms) {
          throw new Error('Please accept the Terms of Service to create an account.');
        }

        const result = await registerWithApi({
          name,
          email,
          password,
          acceptTerms: options.acceptTerms,
          phone: options.phone?.trim() ? options.phone : undefined,
        });

        const persistEmail = result.user.email.trim() ? result.user.email : '';
        await setStoredValue(AUTH_SESSION_KEY, JSON.stringify(toStoredSession(result)));
        if (persistEmail) await setStoredValue(AUTH_LAST_EMAIL_KEY, persistEmail);
        setApiAuthToken(result.token);
        setApiHouseholdId(result.householdId);
        setHouseholdId(result.householdId);
        setFirebaseToken(result.firebaseToken ?? null);
        setLastUsedEmail(persistEmail);
        setUser(result.user);
      },
      async resendVerificationEmail() {
        return resendEmailVerificationWithApi();
      },
      async establishSession(result: AuthResult) {
        const persistEmail = result.user.email.trim() ? result.user.email : '';
        await setStoredValue(AUTH_SESSION_KEY, JSON.stringify(toStoredSession(result)));
        if (persistEmail) await setStoredValue(AUTH_LAST_EMAIL_KEY, persistEmail);
        setApiAuthToken(result.token);
        setApiHouseholdId(result.householdId);
        setHouseholdId(result.householdId);
        setFirebaseToken(result.firebaseToken ?? null);
        setLastUsedEmail(persistEmail);
        setUser(result.user);
      },
      async setActiveHouseholdId(nextHouseholdId: string) {
        const rawSession = await getStoredValue(AUTH_SESSION_KEY);
        if (!rawSession) return;
        const parsed = JSON.parse(rawSession) as StoredSession;
        parsed.householdId = nextHouseholdId;
        await setStoredValue(AUTH_SESSION_KEY, JSON.stringify(parsed));
        setApiHouseholdId(nextHouseholdId);
        setHouseholdId(nextHouseholdId);
      },
      async signOut() {
        await unregisterStoredPushTokenFromBackend();
        await removeStoredValue(AUTH_SESSION_KEY);
        setApiAuthToken(null);
        setApiHouseholdId(null);
        setHouseholdId(null);
        setFirebaseToken(null);
        setUser(null);
      },
      patchSessionUser,
      refreshUserFromProfile,
      saveRefreshedFirebaseToken,
    }),
    [
      firebaseToken,
      householdId,
      isHydrating,
      lastUsedEmail,
      patchSessionUser,
      refreshUserFromProfile,
      saveRefreshedFirebaseToken,
      user,
    ]
  );

  return (
    <AuthContext.Provider value={value}>
      <FirebaseAuthBridge />
      {children}
    </AuthContext.Provider>
  );
}

/** Prefer `useAuth` in screens; use this when a component may render outside `AuthProvider` during fast refresh. */
export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider.');
  }
  return context;
}
