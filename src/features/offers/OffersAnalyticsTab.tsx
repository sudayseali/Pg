import React, { useCallback, useEffect, useState } from 'react';
import { PauseCircle, PlayCircle } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../lib/adminApi';
import {
  DEFAULT_OFFERWALL_COMMISSION_CONFIG,
  formatCoins,
  formatNumber,
  formatPercent,
  formatUsd,
  usdToCoins,
  validateOfferwallCommissionConfig,
} from '../../lib/formatters';
import { EntityRefLink } from '../../components/ui/EntityRefLink';
import { TableSkeleton } from '../../components/ui/Skeletons';
import type {
  OfferAnalytics,
  OfferCommissionConfig,
  OfferProvider,
  TopReversedOffer,
} from '../../types/admin';

const DEFAULT_COMMISSION_CONFIG: OfferCommissionConfig = {
  ...DEFAULT_OFFERWALL_COMMISSION_CONFIG,
  provider_user_share_overrides: {},
};

interface OffersAnalyticsTabProps {
  canManageSettings: boolean;
}

export function OffersAnalyticsTab({ canManageSettings }: OffersAnalyticsTabProps) {
  const { pushToast } = useToast();
  const [analytics, setAnalytics] = useState<OfferAnalytics | null>(null);
  const [commission, setCommission] = useState<OfferCommissionConfig>(DEFAULT_COMMISSION_CONFIG);
  const [providers, setProviders] = useState<OfferProvider[]>([]);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [savingCommission, setSavingCommission] = useState(false);
  const [togglingReversedOfferId, setTogglingReversedOfferId] = useState<string | null>(null);

  const loadAnalyticsAndCommission = useCallback(async () => {
    setAnalyticsLoading(true);
    try {
      const [analyticsRes, providersRes] = await Promise.all([
        adminApi.getOfferAnalytics(),
        adminApi.getOfferProviders(),
      ]);
      setAnalytics(analyticsRes.analytics);
      if (providersRes.commissionConfig) {
        setCommission({
          default_user_share_percent:
            providersRes.commissionConfig.default_user_share_percent ??
            DEFAULT_COMMISSION_CONFIG.default_user_share_percent,
          min_user_reward_usd:
            providersRes.commissionConfig.min_user_reward_usd ??
            DEFAULT_COMMISSION_CONFIG.min_user_reward_usd,
          max_user_reward_usd:
            providersRes.commissionConfig.max_user_reward_usd ??
            DEFAULT_COMMISSION_CONFIG.max_user_reward_usd,
          provider_user_share_overrides:
            providersRes.commissionConfig.provider_user_share_overrides ?? {},
        });
      }
      setProviders(providersRes.providers ?? []);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load offer analytics',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setAnalyticsLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadAnalyticsAndCommission();
  }, [loadAnalyticsAndCommission]);

  async function handleSaveCommission(e: React.FormEvent) {
    e.preventDefault();
    if (!canManageSettings || savingCommission) return;

    const validation = validateOfferwallCommissionConfig(commission);
    if (!validation.valid) {
      pushToast({
        variant: 'error',
        title: validation.title ?? 'Invalid commission configuration',
        description: validation.error,
      });
      return;
    }

    setSavingCommission(true);
    try {
      await adminApi.updateCommissionConfig(commission);
      pushToast({
        variant: 'success',
        title: 'Commission rules updated',
        description: 'Global user share and payout guardrails saved.',
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to update commission config',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingCommission(false);
    }
  }

  async function handleToggleReversedOfferStatus(item: TopReversedOffer) {
    if (!canManageSettings || togglingReversedOfferId) return;
    const nextActive = !item.is_active;
    setTogglingReversedOfferId(item.offer_id);
    try {
      await adminApi.updateAdminOffer({
        offerId: item.offer_id,
        isActive: nextActive,
      });
      setAnalytics((prev) =>
        prev
          ? {
              ...prev,
              topReversedOffers: (prev.topReversedOffers ?? []).map((row) =>
                row.offer_id === item.offer_id ? { ...row, is_active: nextActive } : row,
              ),
            }
          : prev,
      );
      pushToast({
        variant: 'success',
        title: nextActive ? 'Offer reactivated' : 'Offer paused',
        description: `"${item.title}" is now ${nextActive ? 'active' : 'paused'}.`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to update offer status',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setTogglingReversedOfferId(null);
    }
  }

  return (
    <div className="space-y-6">
      {analyticsLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-800/50" />
          ))}
        </div>
      ) : analytics ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="fintech-card rounded-xl p-5">
            <p className="text-xs text-slate-400">Total Provider Payout</p>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-100">
              {formatUsd(analytics.totalProviderPayout)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {formatNumber(analytics.totalConversions)} conversions /{' '}
              {formatNumber(analytics.totalClicks)} clicks
            </p>
          </div>
          <div className="fintech-card rounded-xl p-5">
            <p className="text-xs text-slate-400">Total User Rewards</p>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-amber-300">
              {formatCoins(usdToCoins(analytics.totalUserRewards))}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {formatUsd(analytics.totalUserRewards)} · {formatNumber(analytics.activeOffers)} active offers live
            </p>
          </div>
          <div className="fintech-card rounded-xl p-5">
            <p className="text-xs text-slate-400">Net Payvora Margin</p>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-emerald-400">
              {formatUsd(analytics.totalNetMargin)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Post-commission profit</p>
          </div>
          <div className="fintech-card rounded-xl p-5">
            <p className="text-xs text-slate-400">Reversal Rate & Disputes</p>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-100">
              {formatPercent(analytics.reversalRatePercent)}
            </p>
            <p className="mt-1 text-xs text-amber-300">
              {formatNumber(analytics.openDisputes)} open disputes
            </p>
          </div>
        </div>
      ) : null}

      {/* High Reversal / Auto-Paused Offers */}
      <div className="fintech-card overflow-hidden rounded-xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              High Reversal / Auto-Paused Offers
            </h2>
            <p className="text-xs text-slate-400">
              Offers monitored by the Group E reversal kill-switch; reactivate or pause directly.
            </p>
          </div>
          <span className="rounded border border-slate-700 bg-[#060913] px-2 py-0.5 font-mono text-[11px] text-slate-300">
            {(analytics?.topReversedOffers ?? []).length} flagged
          </span>
        </div>

        {analyticsLoading ? (
          <TableSkeleton rows={4} cols={5} />
        ) : (analytics?.topReversedOffers ?? []).length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-slate-400">
            No high-reversal or auto-paused offers detected.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                <tr>
                  <th className="px-5 py-3">Offer</th>
                  <th className="px-5 py-3 text-right">Conversions vs Reversals</th>
                  <th className="px-5 py-3 text-right">Reversal Rate</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Quick Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {(analytics?.topReversedOffers ?? []).map((item) => {
                  const isBusy = togglingReversedOfferId === item.offer_id;
                  return (
                    <tr key={item.offer_id} className="hover:bg-slate-800/30">
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-slate-100">{item.title}</p>
                        <div className="mt-1">
                          <EntityRefLink type="offer" id={item.offer_id} />
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono tabular-nums text-slate-200">
                        <span>{formatNumber(item.total_conversions)} conv</span>
                        <span className="text-slate-500"> / </span>
                        <span className="font-semibold text-red-300">
                          {formatNumber(item.reversed_count)} rev
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-amber-300">
                        {formatPercent(item.reversal_rate_percent)}
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                            item.is_active
                              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                              : 'border-red-500/35 bg-red-500/10 text-red-300'
                          }`}
                        >
                          {item.is_active ? 'Active' : 'Auto-Paused'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {canManageSettings ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleReversedOfferStatus(item)}
                            className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-medium disabled:opacity-50 ${
                              item.is_active
                                ? 'border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                                : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                            }`}
                          >
                            {item.is_active ? (
                              <>
                                <PauseCircle className="h-3 w-3" />
                                <span>{isBusy ? 'Updating...' : 'Pause'}</span>
                              </>
                            ) : (
                              <>
                                <PlayCircle className="h-3 w-3" />
                                <span>{isBusy ? 'Updating...' : 'Reactivate'}</span>
                              </>
                            )}
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-500">View only</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => void handleSaveCommission(e)}
        className="fintech-card rounded-xl p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Global Commission Configuration
            </h2>
            <p className="text-xs text-slate-400">
              Controls default user revenue share and per-offer USD reward bounds.
            </p>
          </div>
          {!canManageSettings ? (
            <span className="text-xs text-amber-300">Read-only (requires manage_settings)</span>
          ) : null}
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label
              htmlFor="comm-share"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Default User Share (%)
            </label>
            <input
              id="comm-share"
              type="number"
              min="10"
              max="100"
              step="0.5"
              disabled={!canManageSettings}
              value={
                Number.isFinite(commission.default_user_share_percent)
                  ? commission.default_user_share_percent
                  : ''
              }
              onChange={(e) => {
                const raw = e.target.value;
                setCommission((c) => ({
                  ...c,
                  default_user_share_percent: raw === '' ? Number.NaN : Number(raw),
                }));
              }}
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-sm text-slate-100 disabled:opacity-60"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              Minimum 10% (allowed range: 10% – 100%).
            </p>
          </div>
          <div>
            <label
              htmlFor="comm-min"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Min User Reward (USD)
            </label>
            <input
              id="comm-min"
              type="number"
              min="0.001"
              max="10"
              step="0.001"
              disabled={!canManageSettings}
              value={
                Number.isFinite(commission.min_user_reward_usd)
                  ? commission.min_user_reward_usd
                  : ''
              }
              onChange={(e) => {
                const raw = e.target.value;
                setCommission((c) => ({
                  ...c,
                  min_user_reward_usd: raw === '' ? Number.NaN : Number(raw),
                }));
              }}
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-sm text-slate-100 disabled:opacity-60"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              Allowed: $0.001 – $10.00 · Eq:{' '}
              {formatCoins(
                usdToCoins(
                  Number.isFinite(commission.min_user_reward_usd)
                    ? commission.min_user_reward_usd
                    : 0,
                ),
              )}
            </p>
          </div>
          <div>
            <label
              htmlFor="comm-max"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Max User Reward (USD)
            </label>
            <input
              id="comm-max"
              type="number"
              min="10"
              max="5000"
              step="1"
              disabled={!canManageSettings}
              value={
                Number.isFinite(commission.max_user_reward_usd)
                  ? commission.max_user_reward_usd
                  : ''
              }
              onChange={(e) => {
                const raw = e.target.value;
                setCommission((c) => ({
                  ...c,
                  max_user_reward_usd: raw === '' ? Number.NaN : Number(raw),
                }));
              }}
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-sm text-slate-100 disabled:opacity-60"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              Allowed: $10.00 – $5,000.00 · Eq:{' '}
              {formatCoins(
                usdToCoins(
                  Number.isFinite(commission.max_user_reward_usd)
                    ? commission.max_user_reward_usd
                    : 0,
                ),
              )}
            </p>
          </div>
        </div>

        {providers.length > 0 ? (
          <div className="mt-6 border-t border-slate-800/80 pt-5">
            <div className="mb-3">
              <p className="text-xs font-medium text-slate-300">
                Provider Share Overrides (%)
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Optional per-partner user share override (10% minimum, up to 100%). Leave blank
                to use global default.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {providers.map((p) => (
                <div key={p.provider_key}>
                  <label
                    htmlFor={`override-${p.provider_key}`}
                    className="mb-1 block text-xs text-slate-400"
                  >
                    {p.display_name}
                  </label>
                  <input
                    id={`override-${p.provider_key}`}
                    type="number"
                    min="10"
                    max="100"
                    step="0.5"
                    disabled={!canManageSettings}
                    placeholder={`${commission.default_user_share_percent}% (min 10%)`}
                    value={commission.provider_user_share_overrides[p.provider_key] ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setCommission((c) => {
                        const next = { ...c.provider_user_share_overrides };
                        if (raw === '') {
                          delete next[p.provider_key];
                        } else {
                          const parsed = Number(raw);
                          next[p.provider_key] = Number.isFinite(parsed) ? parsed : Number.NaN;
                        }
                        return { ...c, provider_user_share_overrides: next };
                      });
                    }}
                    className="h-9 w-full rounded-lg border border-slate-800 bg-[#060913] px-2.5 font-mono text-xs text-slate-100 disabled:opacity-60"
                  />
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {canManageSettings ? (
          <div className="mt-6 flex justify-end">
            <button
              type="submit"
              disabled={savingCommission}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
            >
              {savingCommission ? 'Saving...' : 'Save Commission Rules'}
            </button>
          </div>
        ) : null}
      </form>
    </div>
  );
}
