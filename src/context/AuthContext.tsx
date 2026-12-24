import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  adminApi,
  registerMfaRequiredHandler,
  registerUnauthorizedHandler,
} from '../lib/adminApi';
import { isRejectedTelegramEmail, StructuredApiError } from '../lib/formatters';
import { hasPermission } from '../lib/rbac';
import type {
  AdminProfile,
  DailySeriesEntry,
  DashboardStats,
  RecentTransaction,
  TopEarnerRecord,
  UnitEconomics,
} from '../types/admin';

export type AdminDataDays = 7 | 14 | 30;

const IDLE_TIMEOUT_MS = 30 * 60 * 1000;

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
  refreshAdminData: (days?: AdminDataDays) => Promise<void>;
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
  const [selectedDays, setSelectedDays] = useState<AdminDataDays>(14);
  const [openDisputesCount, setOpenDisputesCount] = useState<number>(0);
  const [openSupportCount, setOpenSupportCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [signingIn, setSigningIn] = useState<boolean>(false);
  const [authError, setAuthError] = useState<AuthErrorState | null>(null);
  const [mfaChallenge, setMfaChallenge] = useState<MfaChallengeState | null>(null);
  const [verifyingMfa, setVerifyingMfa] = useState<boolean>(false);
  const lastActivityRef = useRef<number>(Date.now());
  const adminRef = useRef<AdminProfile | null>(null);
  const mfaRedirectInFlightRef = useRef<boolean>(false);

  useEffect(() => {
    adminRef.current = admin;
  }, [admin]);

  const clearConsoleState = useCallback(() => {
    adminRef.current = null;
    setAdmin(null);
    setStats(null);
    setRecentTransactions([]);
    setDailySeries([]);
    setUnitEconomics(null);
    setTopEarners([]);
    setOpenDisputesCount(0);
    setOpenSupportCount(0);
    setMfaChallenge(null);
  }, []);

  const handleUnauthorized = useCallback(() => {
    clearConsoleState();
    void supabase.auth.signOut();
    navigate('/login', { replace: true });
  }, [clearConsoleState, navigate]);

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
    return registerUnauthorizedHandler(handleUnauthorized);
  }, [handleUnauthorized]);

  useEffect(() => {
    return registerMfaRequiredHandler(() => {
      void handleMfaRequired();
    });
  }, [handleMfaRequired]);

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
    async (daysOverride?: AdminDataDays, accessTokenOverride?: string) => {
      setAuthError(null);
      const targetDays = daysOverride ?? selectedDays;
      try {
        const data = await adminApi.getAdminData({ days: targetDays }, accessTokenOverride);
        setAdmin(data.admin);
        setStats(data.stats);
        setRecentTransactions(data.recentTransactions ?? []);
        setDailySeries(data.dailySeries ?? []);
        setUnitEconomics(data.unitEconomics ?? null);
        setTopEarners(data.topEarners ?? []);
        if (daysOverride) {
          setSelectedDays(daysOverride);
        }
        setOpenDisputesCount(data.stats?.openDisputes ?? 0);
        setOpenSupportCount(
          hasPermission(data.admin?.role, 'manage_support')
            ? (data.stats?.openSupportMessages ?? 0)
            : 0,
        );
        lastActivityRef.current = Date.now();
        return true;
      } catch (err) {
        if (err instanceof StructuredApiError) {
          if (err.code === 'FORBIDDEN_MFA_REQUIRED') {
            await handleMfaRequired(err.message);
            return false;
          }
          if (err.code === 'FORBIDDEN_NOT_ADMIN' || err.code === 'FORBIDDEN_INACTIVE_ADMIN') {
            setAuthError({ code: err.code, message: err.message });
            clearConsoleState();
            await supabase.auth.signOut();
            return false;
          }
          if (err.code === 'INVALID_TOKEN' || err.status === 401) {
            setAuthError({ code: 'INVALID_TOKEN', message: err.message });
            handleUnauthorized();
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
    [clearConsoleState, handleMfaRequired, handleUnauthorized, selectedDays],
  );

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      if (!isSupabaseConfigured()) {
        if (active) setLoading(false);
        return;
      }
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        if (active) setLoading(false);
        return;
      }

      const mfaStatus = await checkMfaAssurance(session.user?.email);
      if (mfaStatus !== 'ok') {
        if (active) setLoading(false);
        return;
      }

      await hydrateAdminSession(14);
      if (active) setLoading(false);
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
      } else if ((event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') && adminRef.current) {
        void (async () => {
          try {
            const { data: aalData, error: aalError } =
              await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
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

        const hydrated = await hydrateAdminSession(selectedDays);
        if (hydrated) {
          navigate('/', { replace: true });
        }
        return hydrated;
      } finally {
        setSigningIn(false);
      }
    },
    [checkMfaAssurance, hydrateAdminSession, navigate, selectedDays],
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

        const { data: existingSessionData } = await supabase.auth.getSession();
        let storedAlreadyAal2 = false;
        if (existingSessionData.session?.access_token) {
          const { data: existingAal, error: existingAalError } =
            await supabase.auth.mfa.getAuthenticatorAssuranceLevel(
              existingSessionData.session.access_token,
            );
          storedAlreadyAal2 = !existingAalError && existingAal?.currentLevel === 'aal2';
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

        setMfaChallenge(null);
        const hydrated = await hydrateAdminSession(selectedDays, upgradedAccessToken);
        if (hydrated) {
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
        setVerifyingMfa(false);
      }
    },
    [hydrateAdminSession, mfaChallenge, navigate, selectedDays],
  );

  const signOut = useCallback(
    async (reason?: AuthErrorState) => {
      await supabase.auth.signOut();
      clearConsoleState();
      setAuthError(reason ?? null);
      navigate('/login', { replace: true });
    },
    [clearConsoleState, navigate],
  );

  const cancelMfaChallenge = useCallback(async () => {
    await signOut();
  }, [signOut]);

  useEffect(() => {
    if (!admin) return;
    lastActivityRef.current = Date.now();

    const recordActivity = () => {
      lastActivityRef.current = Date.now();
    };

    const checkIdle = () => {
      if (Date.now() - lastActivityRef.current >= IDLE_TIMEOUT_MS) {
        void signOut({
          code: 'SESSION_IDLE_TIMEOUT',
          message: 'Signed out after 30 minutes of inactivity. Please sign in again.',
        });
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkIdle();
      }
    };

    window.addEventListener('mousedown', recordActivity, { passive: true });
    window.addEventListener('keydown', recordActivity, { passive: true });
    window.addEventListener('touchstart', recordActivity, { passive: true });
    window.addEventListener('scroll', recordActivity, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const intervalId = window.setInterval(checkIdle, 15000);

    return () => {
      window.removeEventListener('mousedown', recordActivity);
      window.removeEventListener('keydown', recordActivity);
      window.removeEventListener('touchstart', recordActivity);
      window.removeEventListener('scroll', recordActivity);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.clearInterval(intervalId);
    };
  }, [admin, signOut]);

  const refreshAdminData = useCallback(
    async (days?: AdminDataDays) => {
      await hydrateAdminSession(days);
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
