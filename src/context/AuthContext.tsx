import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  adminApi,
  registerIdleTimeoutHandler,
  registerMfaRequiredHandler,
  registerUnauthorizedHandler,
} from '../lib/adminApi';
import {
  DEFAULT_IDLE_TIMEOUT_MINUTES,
  isRejectedTelegramEmail,
  parseEffectiveIdleTimeoutMinutes,
  StructuredApiError,
} from '../lib/formatters';
import { hasPermission } from '../lib/rbac';
import type {
  AdminProfile,
  AdminSessionPolicyResponse,
  DailySeriesEntry,
  DashboardStats,
  RecentTransaction,
  TopEarnerRecord,
  UnitEconomics,
} from '../types/admin';

export type AdminDataDays = 7 | 14 | 30;
const DEFAULT_ADMIN_DATA_DAYS: AdminDataDays = 14;

const LAST_ACTIVITY_STORAGE_KEY = 'payvora_admin_last_activity_at';
const IDLE_TIMEOUT_MINUTES_STORAGE_KEY = 'payvora_admin_idle_timeout_minutes';
const ACTIVITY_WRITE_THROTTLE_MS = 5000;

function readStoredLastActivity(): number | null {
  try {
    const raw = window.localStorage.getItem(LAST_ACTIVITY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredLastActivity(timestamp: number): void {
  try {
    window.localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(timestamp));
  } catch {
    // Ignore storage errors (private mode / blocked storage)
  }
}

function clearStoredLastActivity(): void {
  try {
    window.localStorage.removeItem(LAST_ACTIVITY_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function readStoredIdleTimeoutMinutes(): number {
  try {
    const raw = window.localStorage.getItem(IDLE_TIMEOUT_MINUTES_STORAGE_KEY);
    return parseEffectiveIdleTimeoutMinutes(raw, DEFAULT_IDLE_TIMEOUT_MINUTES);
  } catch {
    return DEFAULT_IDLE_TIMEOUT_MINUTES;
  }
}

function writeStoredIdleTimeoutMinutes(minutes: number): void {
  try {
    window.localStorage.setItem(
      IDLE_TIMEOUT_MINUTES_STORAGE_KEY,
      String(parseEffectiveIdleTimeoutMinutes(minutes, DEFAULT_IDLE_TIMEOUT_MINUTES)),
    );
  } catch {
    // Ignore storage errors
  }
}

function buildIdleTimeoutError(minutes: number): AuthErrorState {
  const safeMinutes = parseEffectiveIdleTimeoutMinutes(minutes, DEFAULT_IDLE_TIMEOUT_MINUTES);
  return {
    code: 'SESSION_IDLE_TIMEOUT',
    message: `Signed out after ${safeMinutes} minutes of inactivity. Please sign in again.`,
  };
}

export interface AuthErrorState {
  code: string;
  message: string;
}

export interface MfaChallengeState {
  factorId: string;
  email?: string | null;
}

interface AuthContextValue {
  admin: AdminProfile | null;
  stats: DashboardStats | null;
  recentTransactions: RecentTransaction[];
  dailySeries: DailySeriesEntry[];
  unitEconomics: UnitEconomics | null;
  topEarners: TopEarnerRecord[];
  selectedDays: AdminDataDays;
  sessionPolicy: AdminSessionPolicyResponse | null;
  idleTimeoutMinutes: number;
  openDisputesCount: number;
  openSupportCount: number;
  setOpenSupportCount: (count: number) => void;
  loading: boolean;
  signingIn: boolean;
  authError: AuthErrorState | null;
  mfaChallenge: MfaChallengeState | null;
  verifyingMfa: boolean;
  signIn: (email: string, password: string) => Promise<boolean>;
  verifyMfaCode: (code: string) => Promise<boolean>;
  cancelMfaChallenge: () => Promise<void>;
  signOut: (reason?: AuthErrorState) => Promise<void>;
  refreshAdminData: (days?: AdminDataDays, options?: { passive?: boolean }) => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const [admin, setAdmin] = useState<AdminProfile | null>(null);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [recentTransactions, setRecentTransactions] = useState<RecentTransaction[]>([]);
  const [dailySeries, setDailySeries] = useState<DailySeriesEntry[]>([]);
  const [unitEconomics, setUnitEconomics] = useState<UnitEconomics | null>(null);
  const [topEarners, setTopEarners] = useState<TopEarnerRecord[]>([]);
  const [selectedDays, setSelectedDays] = useState<AdminDataDays>(DEFAULT_ADMIN_DATA_DAYS);
  const [sessionPolicy, setSessionPolicy] = useState<AdminSessionPolicyResponse | null>(null);
  const [openDisputesCount, setOpenDisputesCount] = useState<number>(0);
  const [openSupportCount, setOpenSupportCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [signingIn, setSigningIn] = useState<boolean>(false);
  const [authError, setAuthError] = useState<AuthErrorState | null>(null);
  const [mfaChallenge, setMfaChallenge] = useState<MfaChallengeState | null>(null);
  const [verifyingMfa, setVerifyingMfa] = useState<boolean>(false);

  const idleTimeoutMinutes = parseEffectiveIdleTimeoutMinutes(
    sessionPolicy?.effectiveIdleTimeoutMinutes,
    DEFAULT_IDLE_TIMEOUT_MINUTES,
  );
  const idleTimeoutMinutesRef = useRef<number>(readStoredIdleTimeoutMinutes());
  const lastActivityRef = useRef<number>(Date.now());
  const lastPersistedActivityRef = useRef<number>(0);
  const freshLoginRef = useRef<boolean>(false);
  const adminRef = useRef<AdminProfile | null>(null);
  const mfaRedirectInFlightRef = useRef<boolean>(false);
  const mfaUpgradeInFlightRef = useRef<boolean>(false);
  const idleLogoutInFlightRef = useRef<boolean>(false);
  const unauthorizedInFlightRef = useRef<boolean>(false);

  useEffect(() => {
    adminRef.current = admin;
  }, [admin]);

  useEffect(() => {
    if (!sessionPolicy) return;
    const mins = parseEffectiveIdleTimeoutMinutes(
      sessionPolicy.effectiveIdleTimeoutMinutes,
      DEFAULT_IDLE_TIMEOUT_MINUTES,
    );
    idleTimeoutMinutesRef.current = mins;
    writeStoredIdleTimeoutMinutes(mins);
  }, [sessionPolicy]);

  const recordFreshActivity = useCallback(() => {
    const now = Date.now();
    freshLoginRef.current = true;
    lastActivityRef.current = now;
    lastPersistedActivityRef.current = now;
    writeStoredLastActivity(now);
  }, []);

  const resetLocalActivityState = useCallback(() => {
    clearStoredLastActivity();
    freshLoginRef.current = false;
    lastPersistedActivityRef.current = 0;
    lastActivityRef.current = Date.now();
  }, []);

  const clearConsoleState = useCallback(() => {
    adminRef.current = null;
    setAdmin(null);
    setStats(null);
    setRecentTransactions([]);
    setDailySeries([]);
    setUnitEconomics(null);
    setTopEarners([]);
    setSessionPolicy(null);
    setOpenDisputesCount(0);
    setOpenSupportCount(0);
    setMfaChallenge(null);
  }, []);

  const handleIdleTimeout = useCallback(
    async (minutesOverride?: number) => {
      if (idleLogoutInFlightRef.current) return;
      idleLogoutInFlightRef.current = true;
      const mins = minutesOverride ?? idleTimeoutMinutesRef.current ?? readStoredIdleTimeoutMinutes();
      try {
        resetLocalActivityState();
        clearConsoleState();
        setAuthError(buildIdleTimeoutError(mins));
        try {
          await supabase.auth.signOut();
        } catch {
          // Ensure redirect proceeds even if remote sign-out fails
        }
        navigate('/login', { replace: true });
      } finally {
        idleLogoutInFlightRef.current = false;
      }
    },
    [clearConsoleState, navigate, resetLocalActivityState],
  );

  const handleUnauthorized = useCallback(
    async (reason?: AuthErrorState) => {
      if (unauthorizedInFlightRef.current) return;
      unauthorizedInFlightRef.current = true;
      try {
        resetLocalActivityState();
        clearConsoleState();
        if (reason) {
          setAuthError(reason);
        } else {
          setAuthError((prev) =>
            prev ?? {
              code: 'INVALID_TOKEN',
              message: 'Your administrator session has expired. Please sign in again.',
            },
          );
        }
        try {
          await supabase.auth.signOut();
        } catch {
          // Ensure redirect proceeds even if remote sign-out fails
        }
        navigate('/login', { replace: true });
      } finally {
        unauthorizedInFlightRef.current = false;
      }
    },
    [clearConsoleState, navigate, resetLocalActivityState],
  );

  const handleMfaRequired = useCallback(
    async (errorMessage?: string) => {
      if (mfaRedirectInFlightRef.current) return;
      mfaRedirectInFlightRef.current = true;
      const message =
        errorMessage ||
        'Access Denied: Two-factor authentication (AAL2) verification is required.';
      try {
        const [{ data: sessionData }, { data: factorsData, error: factorsError }] =
          await Promise.all([supabase.auth.getSession(), supabase.auth.mfa.listFactors()]);
        const verifiedTotp = !factorsError
          ? factorsData?.totp?.find((f) => f.status === 'verified')
          : undefined;

        clearConsoleState();
        if (verifiedTotp) {
          setMfaChallenge({
            factorId: verifiedTotp.id,
            email: sessionData.session?.user?.email ?? null,
          });
          setAuthError({ code: 'FORBIDDEN_MFA_REQUIRED', message });
          navigate('/login', { replace: true });
          return;
        }

        setAuthError({ code: 'FORBIDDEN_MFA_REQUIRED', message });
        await supabase.auth.signOut();
        navigate('/login', { replace: true });
      } catch {
        clearConsoleState();
        setAuthError({ code: 'FORBIDDEN_MFA_REQUIRED', message });
        await supabase.auth.signOut();
        navigate('/login', { replace: true });
      } finally {
        mfaRedirectInFlightRef.current = false;
      }
    },
    [clearConsoleState, navigate],
  );

  useEffect(() => {
    return registerUnauthorizedHandler(() => {
      void handleUnauthorized();
    });
  }, [handleUnauthorized]);

  useEffect(() => {
    return registerMfaRequiredHandler(() => {
      void handleMfaRequired();
    });
  }, [handleMfaRequired]);

  useEffect(() => {
    return registerIdleTimeoutHandler(() => {
      void handleIdleTimeout();
    });
  }, [handleIdleTimeout]);

  const checkMfaAssurance = useCallback(
    async (email?: string | null): Promise<'ok' | 'challenge' | 'error'> => {
      try {
        const { data: aalData, error: aalError } =
          await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        if (aalError || !aalData) {
          setMfaChallenge(null);
          setAuthError({
            code: 'MFA_CHECK_FAILED',
            message:
              aalError?.message ||
              'Unable to verify two-factor authentication status. Please try signing in again.',
          });
          return 'error';
        }
        if (aalData.currentLevel !== 'aal2' && aalData.nextLevel === 'aal2') {
          const { data: factorsData, error: factorsError } = await supabase.auth.mfa.listFactors();
          if (factorsError) {
            setMfaChallenge(null);
            setAuthError({
              code: 'MFA_CHECK_FAILED',
              message:
                factorsError.message ||
                'Unable to load enrolled authenticator factors. Please try signing in again.',
            });
            return 'error';
          }
          const verifiedTotp = factorsData?.totp?.find((f) => f.status === 'verified');
          if (!verifiedTotp) {
            setMfaChallenge(null);
            setAuthError({
              code: 'MFA_CHECK_FAILED',
              message:
                'Two-factor verification is required for this session, but no verified authenticator factor could be loaded. Please retry or contact a super admin.',
            });
            return 'error';
          }
          setMfaChallenge({ factorId: verifiedTotp.id, email: email ?? null });
          return 'challenge';
        }
        setMfaChallenge(null);
        return 'ok';
      } catch (err) {
        setMfaChallenge(null);
        setAuthError({
          code: 'MFA_CHECK_FAILED',
          message:
            err instanceof Error
              ? err.message
              : 'Unable to verify two-factor authentication status. Please try again.',
        });
        return 'error';
      }
    },
    [],
  );

  const hydrateAdminSession = useCallback(
    async (
      daysOverride?: AdminDataDays,
      accessTokenOverride?: string,
      options?: { passive?: boolean },
    ) => {
      setAuthError(null);
      const targetDays = daysOverride ?? selectedDays;
      const params: { days?: AdminDataDays; passive?: boolean } = { days: targetDays };
      if (options?.passive) {
        params.passive = true;
      }
      try {
        const data = await adminApi.getAdminData(params, accessTokenOverride);
        setAdmin(data.admin);
        setStats(data.stats);
        setRecentTransactions(data.recentTransactions ?? []);
        setDailySeries(data.dailySeries ?? []);
        setUnitEconomics(data.unitEconomics ?? null);
        setTopEarners(data.topEarners ?? []);
        if (data.sessionPolicy) {
          setSessionPolicy(data.sessionPolicy);
          const effectiveMins = parseEffectiveIdleTimeoutMinutes(
            data.sessionPolicy.effectiveIdleTimeoutMinutes,
            DEFAULT_IDLE_TIMEOUT_MINUTES,
          );
          idleTimeoutMinutesRef.current = effectiveMins;
          writeStoredIdleTimeoutMinutes(effectiveMins);
        }
        if (daysOverride) {
          setSelectedDays(daysOverride);
        }
        setOpenDisputesCount(data.stats?.openDisputes ?? 0);
        setOpenSupportCount(
          hasPermission(data.admin?.role, 'manage_support')
            ? (data.stats?.openSupportMessages ?? 0)
            : 0,
        );
        return true;
      } catch (err) {
        if (err instanceof StructuredApiError) {
          if (err.code === 'SESSION_IDLE_TIMEOUT') {
            await handleIdleTimeout();
            return false;
          }
          if (err.code === 'FORBIDDEN_MFA_REQUIRED') {
            await handleMfaRequired(err.message);
            return false;
          }
          if (err.code === 'FORBIDDEN_NOT_ADMIN' || err.code === 'FORBIDDEN_INACTIVE_ADMIN') {
            resetLocalActivityState();
            setAuthError({ code: err.code, message: err.message });
            clearConsoleState();
            try {
              await supabase.auth.signOut();
            } catch {
              // Ignore sign-out errors on revoked admin access
            }
            return false;
          }
          if (err.code === 'INVALID_TOKEN' || err.status === 401) {
            await handleUnauthorized({ code: 'INVALID_TOKEN', message: err.message });
            return false;
          }
          setAuthError({ code: err.code, message: err.message });
          return false;
        }
        setAuthError({
          code: 'NETWORK_ERROR',
          message: err instanceof Error ? err.message : 'Unable to reach Payvora Admin API.',
        });
        return false;
      }
    },
    [
      clearConsoleState,
      handleIdleTimeout,
      handleMfaRequired,
      handleUnauthorized,
      resetLocalActivityState,
      selectedDays,
    ],
  );

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      try {
        if (!isSupabaseConfigured()) {
          return;
        }
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!session) {
          resetLocalActivityState();
          return;
        }

        const storedLastActivity = readStoredLastActivity();
        const storedTimeoutMinutes = readStoredIdleTimeoutMinutes();
        const storedTimeoutMs = storedTimeoutMinutes * 60 * 1000;
        idleTimeoutMinutesRef.current = storedTimeoutMinutes;

        if (storedLastActivity !== null && Date.now() - storedLastActivity >= storedTimeoutMs) {
          await handleIdleTimeout(storedTimeoutMinutes);
          return;
        }

        if (storedLastActivity !== null) {
          lastActivityRef.current = storedLastActivity;
          lastPersistedActivityRef.current = storedLastActivity;
        }

        const mfaStatus = await checkMfaAssurance(session.user?.email);
        if (mfaStatus !== 'ok') {
          return;
        }

        await hydrateAdminSession(DEFAULT_ADMIN_DATA_DAYS, undefined, { passive: true });
      } catch (err) {
        clearConsoleState();
        if (active) {
          setAuthError({
            code: 'SESSION_BOOTSTRAP_FAILED',
            message:
              err instanceof Error && err.message.trim()
                ? err.message
                : 'Unable to verify your administrator session. Please sign in again.',
          });
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void bootstrap();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        clearConsoleState();
      } else if (event === 'MFA_CHALLENGE_VERIFIED') {
        setAuthError((prev) =>
          prev &&
          (prev.code === 'FORBIDDEN_MFA_REQUIRED' ||
            prev.code === 'MFA_ASSURANCE_NOT_UPGRADED' ||
            prev.code === 'MFA_VERIFICATION_FAILED' ||
            prev.code === 'MFA_INVALID_CODE' ||
            prev.code === 'MFA_CHECK_FAILED')
            ? null
            : prev,
        );
      } else if (
        (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') &&
        adminRef.current &&
        !mfaUpgradeInFlightRef.current
      ) {
        void (async () => {
          try {
            const { data: aalData, error: aalError } =
              await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
            if (mfaUpgradeInFlightRef.current) return;
            if (
              !aalError &&
              aalData &&
              aalData.currentLevel !== 'aal2' &&
              aalData.nextLevel === 'aal2' &&
              adminRef.current
            ) {
              await handleMfaRequired();
            }
          } catch {
            // Leave active session unchanged on transient assurance check failures
          }
        })();
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
    // Run initial session bootstrap once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const signIn = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      setAuthError(null);
      setMfaChallenge(null);
      const trimmedEmail = email.trim();
      if (!trimmedEmail || !password) {
        setAuthError({
          code: 'VALIDATION_ERROR',
          message: 'Email and password are both required.',
        });
        return false;
      }

      if (isRejectedTelegramEmail(trimmedEmail)) {
        setAuthError({
          code: 'FORBIDDEN_TELEGRAM_DOMAIN',
          message:
            'Accounts ending in @telegram.local cannot access the Admin Console. Sign in with an administrator email.',
        });
        return false;
      }

      if (!isSupabaseConfigured()) {
        setAuthError({
          code: 'MISSING_SUPABASE_CONFIG',
          message:
            'VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY must be configured before signing in.',
        });
        return false;
      }

      setSigningIn(true);
      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });

        if (error) {
          setAuthError({
            code: 'AUTH_INVALID_CREDENTIALS',
            message: error.message,
          });
          return false;
        }

        const mfaStatus = await checkMfaAssurance(data.user?.email ?? trimmedEmail);
        if (mfaStatus !== 'ok') {
          return false;
        }

        recordFreshActivity();
        const hydrated = await hydrateAdminSession(selectedDays);
        if (hydrated) {
          navigate('/', { replace: true });
        }
        return hydrated;
      } finally {
        setSigningIn(false);
      }
    },
    [checkMfaAssurance, hydrateAdminSession, navigate, recordFreshActivity, selectedDays],
  );

  const verifyMfaCode = useCallback(
    async (code: string): Promise<boolean> => {
      if (!mfaChallenge) return false;
      const cleanCode = code.replace(/\D/g, '');
      if (cleanCode.length !== 6) {
        setAuthError({
          code: 'MFA_INVALID_CODE',
          message: 'Enter the 6-digit verification code from your authenticator app.',
        });
        return false;
      }

      mfaUpgradeInFlightRef.current = true;
      setVerifyingMfa(true);
      setAuthError(null);
      try {
        const { data, error } = await supabase.auth.mfa.challengeAndVerify({
          factorId: mfaChallenge.factorId,
          code: cleanCode,
        });

        if (error) {
          setAuthError({
            code: 'MFA_VERIFICATION_FAILED',
            message: error.message,
          });
          return false;
        }

        if (!data?.access_token || !data?.refresh_token) {
          setAuthError({
            code: 'MFA_ASSURANCE_NOT_UPGRADED',
            message:
              'Verification succeeded, but no upgraded AAL2 session token was returned. Please try again.',
          });
          return false;
        }

        const { data: directAal, error: directAalError } =
          await supabase.auth.mfa.getAuthenticatorAssuranceLevel(data.access_token);
        if (directAalError || directAal?.currentLevel !== 'aal2') {
          setAuthError({
            code: 'MFA_ASSURANCE_NOT_UPGRADED',
            message:
              directAalError?.message ||
              'Your session assurance level was not upgraded to AAL2. Enter a fresh 6-digit code and try again.',
          });
          return false;
        }

        const { data: existingSessionData } = await supabase.auth.getSession();
        let storedAlreadyAal2 = false;
        if (existingSessionData.session?.access_token) {
          if (existingSessionData.session.access_token === data.access_token) {
            storedAlreadyAal2 = true;
          } else {
            const { data: existingAal, error: existingAalError } =
              await supabase.auth.mfa.getAuthenticatorAssuranceLevel(
                existingSessionData.session.access_token,
              );
            storedAlreadyAal2 = !existingAalError && existingAal?.currentLevel === 'aal2';
          }
        }

        if (!storedAlreadyAal2) {
          const { error: setSessionError } = await supabase.auth.setSession({
            access_token: data.access_token,
            refresh_token: data.refresh_token,
          });

          if (setSessionError) {
            setAuthError({
              code: 'MFA_ASSURANCE_NOT_UPGRADED',
              message:
                setSessionError.message ||
                'Unable to persist the upgraded AAL2 session. Please try again.',
            });
            return false;
          }
        }

        const { data: finalSessionData, error: finalSessionError } =
          await supabase.auth.getSession();
        const upgradedAccessToken = finalSessionData.session?.access_token;

        if (finalSessionError || !upgradedAccessToken) {
          setAuthError({
            code: 'MFA_ASSURANCE_NOT_UPGRADED',
            message:
              finalSessionError?.message ||
              'Unable to read the upgraded AAL2 session. Please try again.',
          });
          return false;
        }

        const { data: aalData, error: aalError } =
          await supabase.auth.mfa.getAuthenticatorAssuranceLevel(upgradedAccessToken);

        if (aalError || aalData?.currentLevel !== 'aal2') {
          setAuthError({
            code: 'MFA_ASSURANCE_NOT_UPGRADED',
            message:
              aalError?.message ||
              'Your session assurance level was not upgraded to AAL2. Enter a fresh 6-digit code and try again.',
          });
          return false;
        }

        recordFreshActivity();
        const hydrated = await hydrateAdminSession(selectedDays, upgradedAccessToken);
        if (hydrated) {
          setMfaChallenge(null);
          navigate('/', { replace: true });
        }
        return hydrated;
      } catch (err) {
        setAuthError({
          code: 'MFA_ASSURANCE_NOT_UPGRADED',
          message:
            err instanceof Error
              ? err.message
              : 'Unable to complete AAL2 session upgrade. Please try again.',
        });
        return false;
      } finally {
        mfaUpgradeInFlightRef.current = false;
        setVerifyingMfa(false);
      }
    },
    [hydrateAdminSession, mfaChallenge, navigate, recordFreshActivity, selectedDays],
  );

  const signOut = useCallback(
    async (reason?: AuthErrorState) => {
      resetLocalActivityState();
      try {
        await supabase.auth.signOut();
      } catch {
        // Ensure local sign-out completes even if network call fails
      }
      clearConsoleState();
      setAuthError(reason ?? null);
      navigate('/login', { replace: true });
    },
    [clearConsoleState, navigate, resetLocalActivityState],
  );

  const cancelMfaChallenge = useCallback(async () => {
    await signOut();
  }, [signOut]);

  useEffect(() => {
    if (!admin) return;

    if (freshLoginRef.current) {
      freshLoginRef.current = false;
      const now = Date.now();
      lastActivityRef.current = now;
      lastPersistedActivityRef.current = now;
      writeStoredLastActivity(now);
    } else {
      const existingStored = readStoredLastActivity();
      if (existingStored === null) {
        recordFreshActivity();
      } else {
        lastActivityRef.current = existingStored;
        lastPersistedActivityRef.current = existingStored;
      }
    }

    const checkIdle = (): boolean => {
      if (mfaUpgradeInFlightRef.current) return false;
      const storedActivity = readStoredLastActivity();
      const latestActivity =
        storedActivity !== null
          ? Math.max(lastActivityRef.current, storedActivity)
          : lastActivityRef.current;
      const mins = idleTimeoutMinutesRef.current || readStoredIdleTimeoutMinutes();
      const timeoutMs = mins * 60 * 1000;
      if (Date.now() - latestActivity >= timeoutMs) {
        void handleIdleTimeout(mins);
        return true;
      }
      return false;
    };

    const recordActivity = () => {
      if (checkIdle()) return;
      const now = Date.now();
      lastActivityRef.current = now;
      if (now - lastPersistedActivityRef.current >= ACTIVITY_WRITE_THROTTLE_MS) {
        lastPersistedActivityRef.current = now;
        writeStoredLastActivity(now);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkIdle();
      }
    };

    const handleFocusOrPageShow = () => {
      checkIdle();
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === IDLE_TIMEOUT_MINUTES_STORAGE_KEY && event.newValue) {
        idleTimeoutMinutesRef.current = parseEffectiveIdleTimeoutMinutes(
          event.newValue,
          DEFAULT_IDLE_TIMEOUT_MINUTES,
        );
        checkIdle();
      } else if (event.key === LAST_ACTIVITY_STORAGE_KEY) {
        if (event.newValue) {
          const synced = Number(event.newValue);
          if (Number.isFinite(synced) && synced > 0) {
            lastActivityRef.current = Math.max(lastActivityRef.current, synced);
            lastPersistedActivityRef.current = Math.max(lastPersistedActivityRef.current, synced);
          }
        }
        checkIdle();
      } else if (event.key === null) {
        checkIdle();
      }
    };

    window.addEventListener('pointerdown', recordActivity, { passive: true });
    window.addEventListener('keydown', recordActivity, { passive: true });
    window.addEventListener('touchstart', recordActivity, { passive: true });
    window.addEventListener('scroll', recordActivity, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocusOrPageShow);
    window.addEventListener('pageshow', handleFocusOrPageShow);
    window.addEventListener('storage', handleStorage);

    const intervalId = window.setInterval(checkIdle, 15000);

    return () => {
      window.removeEventListener('pointerdown', recordActivity);
      window.removeEventListener('keydown', recordActivity);
      window.removeEventListener('touchstart', recordActivity);
      window.removeEventListener('scroll', recordActivity);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocusOrPageShow);
      window.removeEventListener('pageshow', handleFocusOrPageShow);
      window.removeEventListener('storage', handleStorage);
      window.clearInterval(intervalId);
    };
  }, [admin, handleIdleTimeout, recordFreshActivity]);

  const refreshAdminData = useCallback(
    async (days?: AdminDataDays, options?: { passive?: boolean }) => {
      await hydrateAdminSession(days, undefined, options);
    },
    [hydrateAdminSession],
  );

  const clearAuthError = useCallback(() => setAuthError(null), []);

  return (
    <AuthContext.Provider
      value={{
        admin,
        stats,
        recentTransactions,
        dailySeries,
        unitEconomics,
        topEarners,
        selectedDays,
        sessionPolicy,
        idleTimeoutMinutes,
        openDisputesCount,
        openSupportCount,
        setOpenSupportCount,
        loading,
        signingIn,
        authError,
        mfaChallenge,
        verifyingMfa,
        signIn,
        verifyMfaCode,
        cancelMfaChallenge,
        signOut,
        refreshAdminData,
        clearAuthError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
