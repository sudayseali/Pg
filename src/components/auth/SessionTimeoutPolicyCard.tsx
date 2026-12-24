import React, { useEffect, useState } from 'react';
import { AlertTriangle, Clock, Save, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../lib/adminApi';
import {
  ADMIN_SESSION_OVERRIDE_ROLES,
  DEFAULT_IDLE_TIMEOUT_MINUTES,
  StructuredApiError,
  validateAdminSessionPolicy,
} from '../../lib/formatters';
import type { AdminSessionOverrideRole } from '../../types/admin';

const ROLE_LABELS: Record<AdminSessionOverrideRole, string> = {
  admin: 'Admin',
  finance_admin: 'Finance Admin',
  finance: 'Finance',
  moderator: 'Moderator',
  support: 'Support',
};

export function SessionTimeoutPolicyCard() {
  const { admin, sessionPolicy, idleTimeoutMinutes, refreshAdminData } = useAuth();
  const { pushToast } = useToast();

  const [superAdminTimeout, setSuperAdminTimeout] = useState<string>(
    String(DEFAULT_IDLE_TIMEOUT_MINUTES),
  );
  const [defaultAdminTimeout, setDefaultAdminTimeout] = useState<string>(
    String(DEFAULT_IDLE_TIMEOUT_MINUTES),
  );
  const [roleOverrides, setRoleOverrides] = useState<Record<AdminSessionOverrideRole, string>>({
    admin: '',
    finance_admin: '',
    finance: '',
    moderator: '',
    support: '',
  });
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionPolicy) return;
    setSuperAdminTimeout(
      String(sessionPolicy.super_admin_timeout_minutes ?? DEFAULT_IDLE_TIMEOUT_MINUTES),
    );
    setDefaultAdminTimeout(
      String(sessionPolicy.default_admin_timeout_minutes ?? DEFAULT_IDLE_TIMEOUT_MINUTES),
    );
    const overrides = sessionPolicy.role_overrides ?? {};
    setRoleOverrides({
      admin: overrides.admin !== undefined ? String(overrides.admin) : '',
      finance_admin: overrides.finance_admin !== undefined ? String(overrides.finance_admin) : '',
      finance: overrides.finance !== undefined ? String(overrides.finance) : '',
      moderator: overrides.moderator !== undefined ? String(overrides.moderator) : '',
      support: overrides.support !== undefined ? String(overrides.support) : '',
    });
  }, [sessionPolicy]);

  if (admin?.role !== 'super_admin') {
    return null;
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setErrorMsg(null);

    const validation = validateAdminSessionPolicy({
      super_admin_timeout_minutes: superAdminTimeout,
      default_admin_timeout_minutes: defaultAdminTimeout,
      role_overrides: roleOverrides,
    });

    if (!validation.valid || !validation.value) {
      const msg = validation.error ?? 'Invalid session idle timeout policy.';
      setErrorMsg(msg);
      pushToast({ variant: 'error', title: 'Invalid timeout policy', description: msg });
      return;
    }

    setSaving(true);
    try {
      await adminApi.updateSetting({
        key: 'admin_session_policy',
        value: validation.value,
      });
      await refreshAdminData();
      pushToast({
        variant: 'success',
        title: 'Admin session policy saved',
        description: `Super Admin timeout is now ${validation.value.super_admin_timeout_minutes} minutes.`,
      });
    } catch (err) {
      const message =
        err instanceof StructuredApiError && err.code
          ? `${err.code}: ${err.message}`
          : err instanceof Error
            ? err.message
            : 'Unable to save session timeout policy.';
      setErrorMsg(message);
      pushToast({
        variant: 'error',
        title: 'Failed to save session policy',
        description: message,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(e) => void handleSave(e)} className="fintech-card space-y-5 rounded-xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/80 pb-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-blue-500/30 bg-blue-500/15 text-blue-400">
            <Clock className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-100">Admin Session Idle Timeout</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Configure server-enforced inactivity timeouts separately for Super Admins and other
              administrator roles.
            </p>
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>Active for you: {idleTimeoutMinutes} min</span>
        </span>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-500/35 bg-red-950/40 px-3 py-2 text-xs text-red-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-lg border border-slate-800 bg-[#060913] p-4">
          <label
            htmlFor="session-policy-super-admin"
            className="mb-1 block text-xs font-medium text-slate-200"
          >
            Super Admin Timeout (minutes)
          </label>
          <input
            id="session-policy-super-admin"
            type="number"
            min={5}
            max={120}
            step={1}
            required
            value={superAdminTimeout}
            onChange={(e) => {
              setSuperAdminTimeout(e.target.value);
              if (errorMsg) setErrorMsg(null);
            }}
            className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
          />
          <p className="mt-1.5 text-[11px] text-slate-400">
            Whole number between 5 and 120 minutes (default 30).
          </p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#060913] p-4">
          <label
            htmlFor="session-policy-default-admin"
            className="mb-1 block text-xs font-medium text-slate-200"
          >
            Other Admins Default Timeout (minutes)
          </label>
          <input
            id="session-policy-default-admin"
            type="number"
            min={5}
            max={240}
            step={1}
            required
            value={defaultAdminTimeout}
            onChange={(e) => {
              setDefaultAdminTimeout(e.target.value);
              if (errorMsg) setErrorMsg(null);
            }}
            className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
          />
          <p className="mt-1.5 text-[11px] text-slate-400">
            Whole number between 5 and 240 minutes (default 30).
          </p>
        </div>
      </div>

      <div className="space-y-2.5 rounded-lg border border-slate-800 bg-[#060913] p-4">
        <div>
          <h3 className="text-xs font-semibold text-slate-200">
            Per-Role Overrides (Optional)
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-400">
            Leave blank to inherit the default timeout above. Allowed range: 5–240 minutes.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {ADMIN_SESSION_OVERRIDE_ROLES.map((role) => (
            <div key={role}>
              <label
                htmlFor={`session-policy-override-${role}`}
                className="mb-1 block text-[11px] font-medium text-slate-300"
              >
                {ROLE_LABELS[role]}
              </label>
              <input
                id={`session-policy-override-${role}`}
                type="number"
                min={5}
                max={240}
                step={1}
                placeholder={`Default (${defaultAdminTimeout || DEFAULT_IDLE_TIMEOUT_MINUTES})`}
                value={roleOverrides[role]}
                onChange={(e) => {
                  const val = e.target.value;
                  setRoleOverrides((prev) => ({ ...prev, [role]: val }));
                  if (errorMsg) setErrorMsg(null);
                }}
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
              />
            </div>
          ))}
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" />
          <span>{saving ? 'Saving Policy...' : 'Save Timeout Policy'}</span>
        </button>
      </div>
    </form>
  );
}
