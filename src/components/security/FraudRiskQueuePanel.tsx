import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Clock,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Snowflake,
  Unlock,
} from 'lucide-react';
import { adminApi } from '../../lib/adminApi';
import { useToast } from '../../context/ToastContext';
import {
  formatDateTime,
  formatNumber,
  formatUsd,
  isFutureTimestamp,
  truncateMiddle,
} from '../../lib/formatters';
import { getCountryFlag, getCountryName } from '../../lib/countries';
import { RiskScoreBadge } from '../ui/RiskScoreBadge';
import { StatusBadge } from '../ui/StatusBadge';
import { TableSkeleton } from '../ui/Skeletons';
import {
  FraudUserActionModals,
  type FreezeWithdrawalsModalTarget,
  type WhitelistModalTarget,
} from './FraudUserActionModals';
import type { FraudRiskQueueSummary, FraudRiskQueueUser } from '../../types/admin';

const EMPTY_SUMMARY: FraudRiskQueueSummary = {
  vpnBlocks24h: 0,
  autoEscalated24h: 0,
  activeCooldowns: 0,
  frozenWithdrawalsUsers: 0,
  highRiskUsersCount: 0,
};

function getQueueUserLabel(u: FraudRiskQueueUser): string {
  if (u.username) return `@${u.username}`;
  if (u.first_name) return u.first_name;
  if (u.telegram_id !== null && u.telegram_id !== undefined) return `TG:${u.telegram_id}`;
  return truncateMiddle(u.user_id, 8, 4);
}

function getQueueUserSearchQuery(u: FraudRiskQueueUser): string {
  if (u.username) return u.username;
  if (u.telegram_id !== null && u.telegram_id !== undefined) return String(u.telegram_id);
  return u.user_id;
}

export function FraudRiskQueuePanel({
  canManageUsers,
  onSummaryChange,
}: {
  canManageUsers: boolean;
  onSummaryChange?: (highRiskCount: number) => void;
}) {
  const { pushToast } = useToast();

  const [minScore, setMinScore] = useState<number>(15);
  const [includeWhitelisted, setIncludeWhitelisted] = useState(false);
  const [summary, setSummary] = useState<FraudRiskQueueSummary>(EMPTY_SUMMARY);
  const [users, setUsers] = useState<FraudRiskQueueUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [whitelistTarget, setWhitelistTarget] = useState<WhitelistModalTarget | null>(null);
  const [freezeTarget, setFreezeTarget] = useState<FreezeWithdrawalsModalTarget | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [clearingCooldownUserId, setClearingCooldownUserId] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getFraudRiskQueue({
        limit: 50,
        minScore,
        includeWhitelisted,
      });
      const nextSummary = res.summary ?? EMPTY_SUMMARY;
      setSummary(nextSummary);
      setUsers(res.users ?? []);
      onSummaryChange?.(nextSummary.highRiskUsersCount ?? 0);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load fraud risk queue.';
      setError(msg);
      pushToast({
        variant: 'error',
        title: 'Failed to load fraud risk queue',
        description: msg,
      });
    } finally {
      setLoading(false);
    }
  }, [minScore, includeWhitelisted, onSummaryChange, pushToast]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  async function handleConfirmWhitelist(target: WhitelistModalTarget, note: string) {
    if (!canManageUsers || actionBusy) return;
    setActionBusy(true);
    try {
      const res = await adminApi.whitelistUserFraud({
        userId: target.userId,
        whitelisted: target.whitelisted,
        note: note || undefined,
      });
      pushToast({
        variant: 'success',
        title: target.whitelisted ? 'User whitelisted & cleared' : 'Whitelist removed',
        description:
          res.message ||
          (target.whitelisted
            ? `${target.label} marked safe; cooldowns & payout freezes cleared.`
            : `${target.label} returned to automated risk monitoring.`),
      });
      setWhitelistTarget(null);
      await loadQueue();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Whitelist update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleConfirmFreeze(target: FreezeWithdrawalsModalTarget, reason: string) {
    if (!canManageUsers || actionBusy) return;
    setActionBusy(true);
    try {
      const res = await adminApi.setUserWithdrawalsFrozen({
        userId: target.userId,
        frozen: target.frozen,
        reason,
      });
      pushToast({
        variant: 'success',
        title: target.frozen ? 'User withdrawals frozen' : 'User withdrawals unfrozen',
        description:
          res.message ||
          `${target.label} withdrawals ${target.frozen ? 'frozen' : 'restored'}.`,
      });
      setFreezeTarget(null);
      await loadQueue();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Withdrawal freeze update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleClearCooldown(u: FraudRiskQueueUser) {
    if (!canManageUsers || clearingCooldownUserId) return;
    setClearingCooldownUserId(u.user_id);
    try {
      const res = await adminApi.clearUserCooldown({ userId: u.user_id });
      pushToast({
        variant: 'success',
        title: 'Cooldown cleared',
        description: res.message || `Active cooldown lifted for ${getQueueUserLabel(u)}.`,
      });
      await loadQueue();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to clear cooldown',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setClearingCooldownUserId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* 5 KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div className="fintech-card rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">24h VPN Blocks</p>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-sky-300">
            {formatNumber(summary.vpnBlocks24h)}
          </p>
        </div>
        <div className="fintech-card rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">Auto-Escalated (24h)</p>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-amber-300">
            {formatNumber(summary.autoEscalated24h)}
          </p>
        </div>
        <div className="fintech-card rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">Active Cooldowns</p>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-orange-300">
            {formatNumber(summary.activeCooldowns)}
          </p>
        </div>
        <div className="fintech-card rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">Frozen Withdrawals</p>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-red-300">
            {formatNumber(summary.frozenWithdrawalsUsers)}
          </p>
        </div>
        <div className="fintech-card rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">High-Risk Users</p>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-rose-400">
            {formatNumber(summary.highRiskUsersCount)}
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="fintech-card flex flex-wrap items-center justify-between gap-4 rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <label htmlFor="risk-queue-min-score" className="text-xs font-medium text-slate-300">
              Minimum Risk Score
            </label>
            <select
              id="risk-queue-min-score"
              value={minScore}
              onChange={(e) => setMinScore(Number(e.target.value))}
              className="h-9 rounded-lg border border-slate-800 bg-[#060913] px-3 text-xs font-medium text-slate-100 focus:border-blue-500 focus:outline-none"
            >
              <option value={15}>All (&gt;= 15)</option>
              <option value={30}>Medium (&gt;= 30)</option>
              <option value={60}>High (&gt;= 60)</option>
              <option value={80}>Critical (&gt;= 80)</option>
            </select>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-800 bg-[#060913] px-3 py-2 text-xs text-slate-200">
            <input
              type="checkbox"
              checked={includeWhitelisted}
              onChange={(e) => setIncludeWhitelisted(e.target.checked)}
              className="h-3.5 w-3.5 accent-emerald-500"
            />
            <span>Include Whitelisted Users</span>
          </label>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void loadQueue()}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-700 bg-[#060913] px-3.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Queue</span>
        </button>
      </div>

      {error ? (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-300">
          {error}
        </div>
      ) : null}

      {/* Risk Queue Table */}
      <div className="fintech-card overflow-hidden rounded-xl">
        {loading ? (
          <TableSkeleton rows={6} cols={6} />
        ) : users.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-slate-400">
            No users match the selected risk score filter (&gt;= {minScore}).
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                <tr>
                  <th className="px-5 py-3">User &amp; Standing</th>
                  <th className="px-5 py-3">Risk Score</th>
                  <th className="px-5 py-3">Signals (7d / 30d / Clusters)</th>
                  <th className="px-5 py-3">Risk Reasons</th>
                  <th className="px-5 py-3 text-right">Balance</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {users.map((u) => {
                  const hasActiveCooldown = isFutureTimestamp(u.offer_cooldown_until);
                  const userLabel = getQueueUserLabel(u);
                  const query = getQueueUserSearchQuery(u);
                  const reasons = u.risk_reasons ?? [];
                  return (
                    <tr key={u.user_id} className="hover:bg-slate-800/30">
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link
                            to={`/users?q=${encodeURIComponent(query)}`}
                            className="font-semibold text-sky-300 hover:underline"
                          >
                            {userLabel}
                          </Link>
                          {u.last_country_code ? (
                            <span
                              title={getCountryName(u.last_country_code)}
                              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#060913] px-1.5 py-0.5 font-mono text-[10px] text-slate-200"
                            >
                              <span aria-hidden="true">{getCountryFlag(u.last_country_code)}</span>
                              <span>{u.last_country_code.toUpperCase()}</span>
                            </span>
                          ) : null}
                          <StatusBadge status={u.status} />
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-400">
                          <span>TG: {u.telegram_id ?? '—'}</span>
                          {u.fraud_whitelisted ? (
                            <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-300">
                              Whitelisted
                            </span>
                          ) : null}
                          {u.withdrawals_frozen ? (
                            <span
                              title={u.withdrawals_frozen_reason || 'Withdrawals frozen'}
                              className="rounded border border-red-500/35 bg-red-500/10 px-1.5 py-0.5 text-[10px] text-red-300"
                            >
                              Payouts Frozen
                            </span>
                          ) : null}
                          {hasActiveCooldown ? (
                            <span
                              title={`Cooldown until ${formatDateTime(u.offer_cooldown_until)}`}
                              className="inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300"
                            >
                              <Clock className="h-2.5 w-2.5" />
                              Cooldown
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="px-5 py-3.5">
                        <RiskScoreBadge
                          score={u.risk_score}
                          level={u.risk_level}
                          whitelisted={u.fraud_whitelisted}
                          reasons={reasons}
                        />
                      </td>

                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                          {(u.vpn_strikes_7d ?? 0) > 0 ? (
                            <span className="rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-sky-300">
                              VPN 7d: {u.vpn_strikes_7d}
                            </span>
                          ) : null}
                          {(u.country_hops_7d ?? 0) > 0 ? (
                            <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-amber-300">
                              Hops 7d: {u.country_hops_7d}
                            </span>
                          ) : null}
                          {(u.reversals_30d ?? 0) > 0 ? (
                            <span className="rounded border border-red-500/30 bg-red-500/10 px-1.5 py-0.5 text-red-300">
                              Rev 30d: {u.reversals_30d}
                            </span>
                          ) : null}
                          {(u.shared_wallet_count ?? 0) > 0 ? (
                            <span className="rounded border border-orange-500/30 bg-orange-500/10 px-1.5 py-0.5 text-orange-300">
                              Wallet: {u.shared_wallet_count}
                            </span>
                          ) : null}
                          {(u.shared_ip_count ?? 0) > 0 ? (
                            <span className="rounded border border-orange-500/30 bg-orange-500/10 px-1.5 py-0.5 text-orange-300">
                              IP: {u.shared_ip_count}
                            </span>
                          ) : null}
                          {(u.reused_proof_count ?? 0) > 0 ? (
                            <span className="rounded border border-red-500/30 bg-red-500/10 px-1.5 py-0.5 text-red-300">
                              Proofs: {u.reused_proof_count}
                            </span>
                          ) : null}
                          {!(
                            u.vpn_strikes_7d ||
                            u.country_hops_7d ||
                            u.reversals_30d ||
                            u.shared_wallet_count ||
                            u.shared_ip_count ||
                            u.reused_proof_count
                          ) ? (
                            <span className="text-slate-500">—</span>
                          ) : null}
                        </div>
                      </td>

                      <td className="max-w-xs px-5 py-3.5">
                        {reasons.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {reasons.map((r, idx) => (
                              <span
                                key={`${u.user_id}-r-${idx}`}
                                className="rounded border border-slate-700/80 bg-[#060913] px-2 py-0.5 text-[11px] text-slate-300"
                              >
                                {r}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>

                      <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-slate-100">
                        {formatUsd(u.wallet_balance ?? 0)}
                      </td>

                      <td className="px-5 py-3.5 text-right">
                        {canManageUsers ? (
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setWhitelistTarget({
                                  userId: u.user_id,
                                  label: userLabel,
                                  whitelisted: !u.fraud_whitelisted,
                                })
                              }
                              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                                u.fraud_whitelisted
                                  ? 'border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                                  : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                              }`}
                            >
                              {u.fraud_whitelisted ? (
                                <>
                                  <ShieldOff className="h-3 w-3" />
                                  <span>Unwhitelist</span>
                                </>
                              ) : (
                                <>
                                  <ShieldCheck className="h-3 w-3" />
                                  <span>Mark Safe</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                setFreezeTarget({
                                  userId: u.user_id,
                                  label: userLabel,
                                  frozen: !u.withdrawals_frozen,
                                  currentReason: u.withdrawals_frozen_reason,
                                })
                              }
                              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                                u.withdrawals_frozen
                                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                                  : 'border-red-500/35 bg-red-500/10 text-red-300 hover:bg-red-500/20'
                              }`}
                            >
                              {u.withdrawals_frozen ? (
                                <>
                                  <Unlock className="h-3 w-3" />
                                  <span>Unfreeze Payouts</span>
                                </>
                              ) : (
                                <>
                                  <Snowflake className="h-3 w-3" />
                                  <span>Freeze Payouts</span>
                                </>
                              )}
                            </button>

                            {hasActiveCooldown ? (
                              <button
                                type="button"
                                disabled={clearingCooldownUserId === u.user_id}
                                onClick={() => void handleClearCooldown(u)}
                                className="inline-flex items-center gap-1 rounded border border-sky-500/35 bg-sky-500/10 px-2 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/20 disabled:opacity-50 whitespace-nowrap"
                              >
                                <Clock className="h-3 w-3" />
                                <span>
                                  {clearingCooldownUserId === u.user_id
                                    ? 'Clearing...'
                                    : 'Clear Cooldown'}
                                </span>
                              </button>
                            ) : null}
                          </div>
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

      <FraudUserActionModals
        whitelistTarget={whitelistTarget}
        freezeTarget={freezeTarget}
        busy={actionBusy}
        onCloseWhitelist={() => setWhitelistTarget(null)}
        onCloseFreeze={() => setFreezeTarget(null)}
        onConfirmWhitelist={handleConfirmWhitelist}
        onConfirmFreeze={handleConfirmFreeze}
      />
    </div>
  );
}
