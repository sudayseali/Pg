import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Eye,
  EyeOff,
  RefreshCw,
  Save,
  XCircle,
} from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../lib/adminApi';
import { formatDateTime } from '../../lib/formatters';
import type {
  AdvertiserDepositConfig,
  AdvertiserDepositProvidersStatus,
} from '../../types/admin';

interface AdvertiserDepositGatewaysCardProps {
  onSaved?: (config: AdvertiserDepositConfig) => void;
}

function SecretBadge({ label, configured }: { label: string; configured: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium ${
        configured
          ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
          : 'border-red-500/25 bg-red-500/10 text-red-300'
      }`}
    >
      {configured ? (
        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
      ) : (
        <XCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
      )}
      <span>{label}</span>
    </span>
  );
}

export function AdvertiserDepositGatewaysCard({ onSaved }: AdvertiserDepositGatewaysCardProps) {
  const { pushToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [enableNowpayments, setEnableNowpayments] = useState(true);
  const [enableFaucetpay, setEnableFaucetpay] = useState(true);
  const [minDepositInput, setMinDepositInput] = useState('1');
  const [maxDepositInput, setMaxDepositInput] = useState('5000');

  const [savedSnapshot, setSavedSnapshot] = useState<{
    enableNowpayments: boolean;
    enableFaucetpay: boolean;
    minDeposit: string;
    maxDeposit: string;
  } | null>(null);

  const [providers, setProviders] = useState<AdvertiserDepositProvidersStatus | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await adminApi.getAdvertiserDepositSettings();
      const cfg = res.config;
      const nowEnabled = Boolean(
        cfg?.enable_nowpayments_deposit ?? res.providers?.nowpayments?.enabled ?? true,
      );
      const fpEnabled = Boolean(
        cfg?.enable_faucetpay_deposit ?? res.providers?.faucetpay?.enabled ?? true,
      );
      const minStr = String(cfg?.min_deposit_usd ?? 1);
      const maxStr = String(cfg?.max_deposit_usd ?? 5000);

      setEnableNowpayments(nowEnabled);
      setEnableFaucetpay(fpEnabled);
      setMinDepositInput(minStr);
      setMaxDepositInput(maxStr);
      setSavedSnapshot({
        enableNowpayments: nowEnabled,
        enableFaucetpay: fpEnabled,
        minDeposit: minStr,
        maxDeposit: maxStr,
      });
      setProviders(res.providers ?? null);
      setUpdatedAt(res.updatedAt ?? null);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to load advertiser deposit gateway settings.';
      setLoadError(msg);
      pushToast({
        variant: 'error',
        title: 'Failed to load deposit gateways',
        description: msg,
      });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const isDirty = Boolean(
    savedSnapshot &&
      (savedSnapshot.enableNowpayments !== enableNowpayments ||
        savedSnapshot.enableFaucetpay !== enableFaucetpay ||
        savedSnapshot.minDeposit !== minDepositInput ||
        savedSnapshot.maxDeposit !== maxDepositInput),
  );

  const bothHidden = !enableNowpayments && !enableFaucetpay;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (saving || loading) return;

    const minUsd = Number.parseFloat(minDepositInput);
    const maxUsd = Number.parseFloat(maxDepositInput);

    if (!Number.isFinite(minUsd) || minUsd < 0.5) {
      setSaveError('Min Deposit must be at least $0.50 USD.');
      return;
    }
    if (!Number.isFinite(maxUsd) || maxUsd < minUsd) {
      setSaveError('Max Deposit must be greater than or equal to Min Deposit.');
      return;
    }

    setSaveError(null);
    setSaving(true);
    try {
      const res = await adminApi.updateAdvertiserDepositSettings({
        enableNowpaymentsDeposit: enableNowpayments,
        enableFaucetpayDeposit: enableFaucetpay,
        minDepositUsd: minUsd,
        maxDepositUsd: maxUsd,
      });

      const updatedCfg = res.config;
      const nextNow = Boolean(updatedCfg?.enable_nowpayments_deposit ?? enableNowpayments);
      const nextFp = Boolean(updatedCfg?.enable_faucetpay_deposit ?? enableFaucetpay);
      const nextMinStr = String(updatedCfg?.min_deposit_usd ?? minUsd);
      const nextMaxStr = String(updatedCfg?.max_deposit_usd ?? maxUsd);

      setEnableNowpayments(nextNow);
      setEnableFaucetpay(nextFp);
      setMinDepositInput(nextMinStr);
      setMaxDepositInput(nextMaxStr);
      setSavedSnapshot({
        enableNowpayments: nextNow,
        enableFaucetpay: nextFp,
        minDeposit: nextMinStr,
        maxDeposit: nextMaxStr,
      });
      setProviders((prev) =>
        prev
          ? {
              nowpayments: { ...prev.nowpayments, enabled: nextNow },
              faucetpay: { ...prev.faucetpay, enabled: nextFp },
            }
          : prev,
      );
      setUpdatedAt(new Date().toISOString());

      pushToast({
        variant: 'success',
        title: 'Deposit gateway settings saved',
        description: res.message || 'Advertiser Telegram Bot deposit menu updated.',
      });

      if (onSaved && updatedCfg) {
        onSaved(updatedCfg);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to save advertiser deposit settings.';
      setSaveError(msg);
      pushToast({
        variant: 'error',
        title: 'Save failed',
        description: msg,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fintech-card space-y-5 rounded-xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-indigo-500/30 bg-indigo-500/15 text-indigo-300">
            <CreditCard className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-100">
                Advertiser Deposit Gateways
              </h2>
              {isDirty ? (
                <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                  Unsaved Changes
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Show or hide crypto deposit methods in the Advertiser Telegram Bot menu and adjust
              deposit USD limits.
              {updatedAt ? (
                <span className="ml-2 font-mono text-[11px] text-slate-500">
                  Updated {formatDateTime(updatedAt)}
                </span>
              ) : null}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={loading || saving}
          onClick={() => void loadSettings()}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-700 bg-[#060913] px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {loading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="h-36 animate-pulse rounded-xl border border-slate-800 bg-[#060913]" />
            <div className="h-36 animate-pulse rounded-xl border border-slate-800 bg-[#060913]" />
          </div>
          <div className="h-20 animate-pulse rounded-xl border border-slate-800 bg-[#060913]" />
        </div>
      ) : loadError ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/35 bg-red-950/40 p-4 text-xs text-red-200">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <div>
              <p className="font-semibold text-red-100">Failed to load deposit gateway settings</p>
              <p className="mt-0.5 text-red-200/80">{loadError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadSettings()}
            className="rounded-lg border border-red-400/40 bg-red-500/15 px-3 py-1.5 font-medium text-red-100 hover:bg-red-500/25"
          >
            Retry
          </button>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSave(e)} className="space-y-5">
          {bothHidden ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              <p>
                Both payment gateways are currently hidden. Advertisers cannot make new deposits
                until at least one provider is enabled.
              </p>
            </div>
          ) : null}

          {/* Two Provider Cards Side-by-Side */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* 1. NOWPayments Card */}
            <div
              className={`rounded-xl border p-4 transition-colors ${
                enableNowpayments
                  ? 'border-slate-700/90 bg-[#060913]'
                  : 'border-slate-800/80 bg-[#060913]/60'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-100">
                      NOWPayments (USDT / USDC)
                    </h3>
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${
                        enableNowpayments
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                          : 'border-slate-700 bg-slate-800/80 text-slate-400'
                      }`}
                    >
                      {enableNowpayments ? (
                        <>
                          <Eye className="h-3 w-3" />
                          <span>Visible to Advertisers</span>
                        </>
                      ) : (
                        <>
                          <EyeOff className="h-3 w-3" />
                          <span>Hidden in Bot</span>
                        </>
                      )}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    Direct multi-chain USDT/USDC invoice checkout in Advertiser Bot.
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={enableNowpayments}
                  aria-label="Toggle NOWPayments visibility for advertisers"
                  onClick={() => {
                    setEnableNowpayments((prev) => !prev);
                    if (saveError) setSaveError(null);
                  }}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/50 ${
                    enableNowpayments
                      ? 'border-emerald-500/60 bg-emerald-600'
                      : 'border-slate-700 bg-slate-800'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      enableNowpayments ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="mt-4 border-t border-slate-800/80 pt-3">
                <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-slate-500">
                  Server Secret Readiness
                </p>
                <div className="flex flex-wrap gap-2">
                  <SecretBadge
                    label="API Key"
                    configured={Boolean(providers?.nowpayments?.apiKeyConfigured)}
                  />
                  <SecretBadge
                    label="IPN Secret"
                    configured={Boolean(providers?.nowpayments?.ipnSecretConfigured)}
                  />
                  <SecretBadge
                    label="API URL"
                    configured={Boolean(providers?.nowpayments?.apiUrlConfigured)}
                  />
                </div>
              </div>
            </div>

            {/* 2. FaucetPay Merchant Card */}
            <div
              className={`rounded-xl border p-4 transition-colors ${
                enableFaucetpay
                  ? 'border-slate-700/90 bg-[#060913]'
                  : 'border-slate-800/80 bg-[#060913]/60'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-100">FaucetPay Merchant</h3>
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${
                        enableFaucetpay
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                          : 'border-slate-700 bg-slate-800/80 text-slate-400'
                      }`}
                    >
                      {enableFaucetpay ? (
                        <>
                          <Eye className="h-3 w-3" />
                          <span>Visible to Advertisers</span>
                        </>
                      ) : (
                        <>
                          <EyeOff className="h-3 w-3" />
                          <span>Hidden in Bot</span>
                        </>
                      )}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    Instant micro-wallet merchant deposits via FaucetPay SCI/IPN.
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={enableFaucetpay}
                  aria-label="Toggle FaucetPay Merchant visibility for advertisers"
                  onClick={() => {
                    setEnableFaucetpay((prev) => !prev);
                    if (saveError) setSaveError(null);
                  }}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/50 ${
                    enableFaucetpay
                      ? 'border-emerald-500/60 bg-emerald-600'
                      : 'border-slate-700 bg-slate-800'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      enableFaucetpay ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="mt-4 border-t border-slate-800/80 pt-3">
                <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-slate-500">
                  Server Secret Readiness
                </p>
                <div className="flex flex-wrap gap-2">
                  <SecretBadge
                    label="Merchant Username"
                    configured={Boolean(providers?.faucetpay?.merchantUsernameConfigured)}
                  />
                  <SecretBadge
                    label="Merchant API Key"
                    configured={Boolean(providers?.faucetpay?.merchantApiKeyConfigured)}
                  />
                  <SecretBadge
                    label="IPN Secret"
                    configured={Boolean(providers?.faucetpay?.ipnSecretConfigured)}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Numeric Deposit Bounds + Save Action */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-800 bg-[#060913] p-4 sm:grid-cols-3 sm:items-end">
            <div>
              <label
                htmlFor="adv-gateway-min-deposit"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Min Deposit ($ USD)
              </label>
              <input
                id="adv-gateway-min-deposit"
                type="number"
                min="0.5"
                step="0.01"
                required
                value={minDepositInput}
                onChange={(e) => {
                  setMinDepositInput(e.target.value);
                  if (saveError) setSaveError(null);
                }}
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-500">Minimum $0.50 USD</p>
            </div>

            <div>
              <label
                htmlFor="adv-gateway-max-deposit"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Max Deposit ($ USD)
              </label>
              <input
                id="adv-gateway-max-deposit"
                type="number"
                min="0.5"
                step="1"
                required
                value={maxDepositInput}
                onChange={(e) => {
                  setMaxDepositInput(e.target.value);
                  if (saveError) setSaveError(null);
                }}
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-500">Per-invoice ceiling</p>
            </div>

            <div className="flex sm:justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50 sm:w-auto"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{saving ? 'Saving Settings...' : 'Save Deposit Settings'}</span>
              </button>
            </div>
          </div>

          {saveError ? (
            <div
              role="alert"
              className="rounded-lg border border-red-500/40 bg-red-950/50 px-3.5 py-2.5 text-xs text-red-300"
            >
              {saveError}
            </div>
          ) : null}
        </form>
      )}
    </div>
  );
}
