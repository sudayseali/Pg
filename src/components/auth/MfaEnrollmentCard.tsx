import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { formatDateTime } from '../../lib/formatters';
import { useToast } from '../../context/ToastContext';
import { CopyButton } from '../ui/CopyButton';

interface TotpFactorSummary {
  id: string;
  friendly_name?: string;
  status: 'verified' | 'unverified' | string;
  created_at?: string;
}

interface PendingEnrollment {
  factorId: string;
  qrCode: string;
  secret: string;
  uri: string;
}

export function MfaEnrollmentCard() {
  const { pushToast } = useToast();
  const [factors, setFactors] = useState<TotpFactorSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [enrolling, setEnrolling] = useState(false);
  const [pending, setPending] = useState<PendingEnrollment | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [confirmUnenrollId, setConfirmUnenrollId] = useState<string | null>(null);
  const [unenrollCode, setUnenrollCode] = useState('');
  const [unenrollingId, setUnenrollingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadFactors = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) {
        setErrorMsg(error.message);
        return;
      }
      const totpList = (data?.totp ?? []) as TotpFactorSummary[];
      setFactors(totpList.filter((f) => f.status === 'verified'));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to check MFA status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFactors();
  }, [loadFactors]);

  async function handleStartEnroll() {
    if (enrolling) return;
    setEnrolling(true);
    setErrorMsg(null);
    setVerifyCode('');
    try {
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: `Payvora Admin (${new Date().toISOString().slice(0, 10)})`,
      });
      if (error || !data) {
        throw new Error(error?.message || 'Unable to start authenticator enrollment.');
      }
      setPending({
        factorId: data.id,
        qrCode: data.totp.qr_code,
        secret: data.totp.secret,
        uri: data.totp.uri,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Enrollment failed.';
      setErrorMsg(message);
      pushToast({ variant: 'error', title: '2FA enrollment failed', description: message });
    } finally {
      setEnrolling(false);
    }
  }

  async function handleCancelEnroll() {
    if (!pending) return;
    const factorToRemove = pending.factorId;
    setPending(null);
    setVerifyCode('');
    try {
      await supabase.auth.mfa.unenroll({ factorId: factorToRemove });
    } catch {
      // Ignore cleanup failures for unverified factors
    }
  }

  async function handleVerifyEnroll(e: React.FormEvent) {
    e.preventDefault();
    if (!pending || verifying) return;
    const cleanCode = verifyCode.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setErrorMsg('Enter the 6-digit verification code from your authenticator app.');
      return;
    }

    setVerifying(true);
    setErrorMsg(null);
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId: pending.factorId,
        code: cleanCode,
      });
      if (error) {
        throw new Error(error.message);
      }
      setPending(null);
      setVerifyCode('');
      pushToast({
        variant: 'success',
        title: 'Two-factor authentication enabled',
        description: 'TOTP verification will be required on future admin sign-ins.',
      });
      await loadFactors();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid verification code.';
      setErrorMsg(message);
      pushToast({ variant: 'error', title: 'Verification failed', description: message });
    } finally {
      setVerifying(false);
    }
  }

  async function handleUnenroll(factorId: string) {
    if (unenrollingId) return;
    if (factors.length <= 1) {
      setErrorMsg(
        'Cannot remove your last verified authenticator factor. Removing the only verified factor will lock out super_admin access. Enroll a backup authenticator first.',
      );
      return;
    }
    const cleanCode = unenrollCode.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setErrorMsg('Enter a fresh 6-digit code from your authenticator app to confirm removal.');
      return;
    }

    setUnenrollingId(factorId);
    setErrorMsg(null);
    try {
      const { data: latestFactors, error: listError } = await supabase.auth.mfa.listFactors();
      if (listError) {
        throw new Error(listError.message || 'Unable to verify remaining MFA factors.');
      }
      const verifiedCount = (latestFactors?.totp ?? []).filter(
        (f) => f.status === 'verified',
      ).length;
      if (verifiedCount <= 1) {
        setConfirmUnenrollId(null);
        setUnenrollCode('');
        throw new Error(
          'Cannot remove your last verified authenticator factor. Removing the only verified factor will lock out super_admin access. Enroll a backup authenticator first.',
        );
      }

      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
        factorId,
        code: cleanCode,
      });
      if (verifyError) {
        throw new Error(verifyError.message || 'Verification code could not be confirmed.');
      }

      const { error } = await supabase.auth.mfa.unenroll({ factorId });
      if (error) {
        const lower = (error.message || '').toLowerCase();
        if (lower.includes('aal2') || lower.includes('assurance')) {
          throw new Error(
            'Removing a verified authenticator requires an AAL2 session. Sign out, sign back in with your 6-digit code, and try again.',
          );
        }
        throw new Error(error.message);
      }
      setConfirmUnenrollId(null);
      setUnenrollCode('');
      pushToast({
        variant: 'info',
        title: 'Authenticator factor removed',
      });
      await loadFactors();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to remove 2FA factor.';
      setErrorMsg(message);
      pushToast({ variant: 'error', title: 'Unenroll failed', description: message });
    } finally {
      setUnenrollingId(null);
    }
  }

  return (
    <div className="fintech-card space-y-4 rounded-xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
            <KeyRound className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Two-Factor Authentication (TOTP MFA)
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Protect administrator sessions with an authenticator app (Google Authenticator, 1Password,
              or Authy).
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadFactors()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#060913] px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          {!pending ? (
            <button
              type="button"
              disabled={enrolling || loading}
              onClick={() => void handleStartEnroll()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{enrolling ? 'Preparing...' : 'Enroll Authenticator'}</span>
            </button>
          ) : null}
        </div>
      </div>

      {errorMsg ? (
        <div className="flex items-start gap-2 rounded-lg border border-red-500/35 bg-red-950/40 px-3 py-2 text-xs text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      {pending ? (
        <form
          onSubmit={(e) => void handleVerifyEnroll(e)}
          className="grid grid-cols-1 gap-5 rounded-xl border border-emerald-500/30 bg-[#060913] p-4 sm:grid-cols-12"
        >
          <div className="flex flex-col items-center justify-center sm:col-span-4">
            <img
              src={pending.qrCode}
              alt="Scan QR code in your authenticator app"
              className="h-40 w-40 rounded-lg border border-slate-700 bg-white p-2"
            />
            <span className="mt-2 text-[11px] text-slate-400">Scan with Authenticator App</span>
          </div>

          <div className="space-y-3 sm:col-span-8">
            <div>
              <p className="text-xs font-medium text-slate-300">Manual Setup Key</p>
              <div className="mt-1 flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0B1120] px-3 py-2">
                <span className="min-w-0 flex-1 break-all font-mono text-xs text-emerald-300">
                  {pending.secret}
                </span>
                <CopyButton value={pending.secret} label="Copy TOTP secret" />
              </div>
            </div>

            <div>
              <label
                htmlFor="mfa-enroll-code"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Enter 6-Digit Code to Confirm
              </label>
              <input
                id="mfa-enroll-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={verifyCode}
                onChange={(e) => {
                  setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="123456"
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-sm tracking-[0.25em] text-slate-100 placeholder:tracking-normal placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={verifying}
                onClick={() => void handleCancelEnroll()}
                className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={verifying || verifyCode.length !== 6}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {verifying ? 'Verifying...' : 'Verify & Activate 2FA'}
              </button>
            </div>
          </div>
        </form>
      ) : null}

      {loading ? (
        <div className="h-14 animate-pulse rounded-lg border border-slate-800 bg-[#060913]" />
      ) : factors.length === 0 ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/25 bg-amber-500/5 px-4 py-3 text-xs text-amber-200">
          <span>
            No verified TOTP authenticator is currently enrolled on your administrator account.
          </span>
          <span className="shrink-0 rounded border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-amber-300">
            AAL1 Only
          </span>
        </div>
      ) : (
        <div className="space-y-2">
          {factors.length === 1 ? (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <span>
                Removing the only verified factor will lock out{' '}
                <span className="font-mono font-semibold text-amber-100">super_admin</span> access.
                Enroll a backup authenticator before removing this one.
              </span>
            </div>
          ) : null}
          {factors.map((factor) => {
            const isLastVerifiedFactor = factors.length <= 1;
            return (
              <div
                key={factor.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#060913] px-4 py-3 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  <div>
                    <p className="font-semibold text-slate-100">
                      {factor.friendly_name || 'Authenticator App (TOTP)'}
                    </p>
                    <p className="font-mono text-[11px] text-slate-400">
                      ID: {factor.id.slice(0, 12)}
                      {factor.created_at ? ` · Enrolled ${formatDateTime(factor.created_at)}` : ''}
                    </p>
                  </div>
                </div>

                {confirmUnenrollId === factor.id && !isLastVerifiedFactor ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleUnenroll(factor.id);
                    }}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      autoFocus
                      aria-label="6-digit authenticator code to confirm removal"
                      value={unenrollCode}
                      onChange={(e) => {
                        setUnenrollCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                        if (errorMsg) setErrorMsg(null);
                      }}
                      placeholder="6-digit code"
                      className="h-7 w-28 rounded border border-slate-700 bg-[#0B1120] px-2 font-mono text-[11px] tracking-[0.15em] text-slate-100 placeholder:tracking-normal placeholder:text-slate-500 focus:border-red-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={unenrollingId === factor.id}
                      onClick={() => {
                        setConfirmUnenrollId(null);
                        setUnenrollCode('');
                        setErrorMsg(null);
                      }}
                      className="rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                    >
                      Keep
                    </button>
                    <button
                      type="submit"
                      disabled={unenrollingId === factor.id || unenrollCode.length !== 6}
                      className="rounded bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-500 disabled:opacity-50"
                    >
                      {unenrollingId === factor.id ? 'Removing...' : 'Confirm Remove'}
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    disabled={isLastVerifiedFactor}
                    title={
                      isLastVerifiedFactor
                        ? 'Cannot remove the only verified factor — this would lock out super_admin access. Enroll another authenticator first.'
                        : 'Remove authenticator factor'
                    }
                    onClick={() => {
                      if (isLastVerifiedFactor) {
                        setErrorMsg(
                          'Cannot remove your last verified authenticator factor. Removing the only verified factor will lock out super_admin access. Enroll a backup authenticator first.',
                        );
                        return;
                      }
                      setConfirmUnenrollId(factor.id);
                      setUnenrollCode('');
                      setErrorMsg(null);
                    }}
                    className="inline-flex items-center gap-1 rounded border border-red-500/35 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-300 hover:bg-red-500/20 disabled:cursor-not-allowed disabled:border-slate-700 disabled:bg-slate-800/60 disabled:text-slate-500 disabled:hover:bg-slate-800/60"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Remove</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
