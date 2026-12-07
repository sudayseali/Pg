import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  DatabaseZap,
  FileWarning,
  Radar,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { adminApi } from '../lib/adminApi';
import { hasPermission } from '../lib/rbac';
import {
  formatDateTime,
  formatNumber,
  formatUsd,
  formatUsdAsCoins,
  getFraudFlagCount,
  truncateMiddle,
} from '../lib/formatters';
import { AccessDenied } from '../components/ui/AccessDenied';
import { Modal } from '../components/ui/Modal';
import { StatusBadge } from '../components/ui/StatusBadge';
import { TableSkeleton } from '../components/ui/Skeletons';
import type {
  AntiFraudConfig,
  AntiFraudSecretsStatus,
  FlaggedIpCacheEntry,
  FraudClusterUser,
  FraudRadarResponse,
  VpnBlockEvent,
} from '../types/admin';

type SecurityTab = 'vpn_policy' | 'fraud_radar';

interface ClusterSuspendTarget {
  label: string;
  userIds: string[];
  users: FraudClusterUser[];
  contextSummary: string;
}

const DEFAULT_CONFIG: AntiFraudConfig = {
  vpn_detection_enabled: false,
  max_daily_withdrawals: 3,
  block_vpn_on_offers: true,
  block_vpn_on_tasks: true,
  block_vpn_on_checkin: false,
  block_vpn_on_withdraw: true,
  block_vpn_on_auth: false,
  block_hosting_ips: true,
  vpn_risk_threshold: 65,
  strict_fail_closed: false,
};

const EMPTY_RADAR: FraudRadarResponse = {
  sharedWallets: [],
  reusedProofs: [],
  flaggedAdvertisers: [],
  flaggedIpCache: [],
};

function getClusterUserSearchQuery(u: FraudClusterUser): string {
  if (u.username) return u.username;
  if (u.telegram_id !== null && u.telegram_id !== undefined) return String(u.telegram_id);
  return u.id;
}

export function SecurityPage() {
  const { admin } = useAuth();
  const { pushToast } = useToast();

  const canManageSettings = hasPermission(admin?.role, 'manage_settings');
  const canManageUsers = hasPermission(admin?.role, 'manage_users');
  const canAccessPage = canManageSettings || canManageUsers;

  const [activeTab, setActiveTab] = useState<SecurityTab>(
    canManageSettings ? 'vpn_policy' : 'fraud_radar',
  );

  // Policy & VPN State
  const [config, setConfig] = useState<AntiFraudConfig>(DEFAULT_CONFIG);
  const [secretsStatus, setSecretsStatus] = useState<AntiFraudSecretsStatus>({
    proxycheckConfigured: false,
    ipapiConfigured: false,
    anyConfigured: false,
  });
  const [recentBlocks, setRecentBlocks] = useState<VpnBlockEvent[]>([]);
  const [loading, setLoading] = useState(canManageSettings);
  const [saving, setSaving] = useState(false);

  // Fraud Radar & IP Cache State
  const [radar, setRadar] = useState<FraudRadarResponse>(EMPTY_RADAR);
  const [radarLoading, setRadarLoading] = useState(false);
  const [clusterTarget, setClusterTarget] = useState<ClusterSuspendTarget | null>(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [suspendError, setSuspendError] = useState<string | null>(null);
  const [suspendingCluster, setSuspendingCluster] = useState(false);

  const [clearingIpHash, setClearingIpHash] = useState<string | null>(null);
  const [clearingExpired, setClearingExpired] = useState(false);
  const [flushModalOpen, setFlushModalOpen] = useState(false);
  const [flushingAll, setFlushingAll] = useState(false);

  useEffect(() => {
    if (!canManageSettings && canManageUsers && activeTab === 'vpn_policy') {
      setActiveTab('fraud_radar');
    }
  }, [canManageSettings, canManageUsers, activeTab]);

  const loadConfig = useCallback(async () => {
    if (!canManageSettings) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await adminApi.getAntiFraudConfig();
      if (res.config) setConfig(res.config);
      if (res.secretsStatus) setSecretsStatus(res.secretsStatus);
      setRecentBlocks(res.recentVpnBlocks ?? []);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load anti-fraud configuration',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [canManageSettings, pushToast]);

  const loadRadar = useCallback(async () => {
    if (!canManageUsers && !canManageSettings) return;
    setRadarLoading(true);
    try {
      const res = await adminApi.getFraudRadar();
      setRadar({
        sharedWallets: res.sharedWallets ?? [],
        reusedProofs: res.reusedProofs ?? [],
        flaggedAdvertisers: res.flaggedAdvertisers ?? [],
        flaggedIpCache: res.flaggedIpCache ?? [],
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load fraud radar',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setRadarLoading(false);
    }
  }, [canManageUsers, canManageSettings, pushToast]);

  useEffect(() => {
    void loadConfig();
    void loadRadar();
  }, [loadConfig, loadRadar]);

  const radarAlertCount = useMemo(() => {
    return (
      radar.sharedWallets.length +
      radar.reusedProofs.length +
      radar.flaggedAdvertisers.length +
      radar.flaggedIpCache.length
    );
  }, [radar]);

  if (!canAccessPage) {
    return <AccessDenied role={admin?.role} required="Anti-Fraud & VPN Controls" />;
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!canManageSettings || saving) return;
    setSaving(true);
    try {
      await adminApi.updateAntiFraudConfig(config);
      pushToast({
        variant: 'success',
        title: 'Anti-fraud rules saved',
        description: 'Live VPN and withdrawal guardrails updated.',
      });
      await loadConfig();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Save failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  }

  function openSuspendModal(target: ClusterSuspendTarget, defaultReason: string) {
    setClusterTarget(target);
    setSuspendReason(defaultReason);
    setSuspendError(null);
  }

  async function handleSuspendClusterConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (!canManageUsers || !clusterTarget || suspendingCluster) return;
    const trimmed = suspendReason.trim();
    if (trimmed.length < 3) {
      setSuspendError('Provide a suspension reason of at least 3 characters.');
      return;
    }
    if (clusterTarget.userIds.length === 0) {
      setSuspendError('No user IDs found in this cluster.');
      return;
    }

    setSuspendError(null);
    setSuspendingCluster(true);
    try {
      const res = await adminApi.suspendFraudCluster({
        userIds: clusterTarget.userIds,
        reason: trimmed,
      });
      pushToast({
        variant: 'success',
        title: 'Fraud cluster suspended',
        description:
          res.message ||
          `${formatNumber(res.suspendedCount ?? clusterTarget.userIds.length)} user account(s) suspended.`,
      });
      setClusterTarget(null);
      await loadRadar();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to suspend cluster.';
      setSuspendError(msg);
      pushToast({
        variant: 'error',
        title: 'Cluster suspension failed',
        description: msg,
      });
    } finally {
      setSuspendingCluster(false);
    }
  }

  async function handleClearSingleIp(entry: FlaggedIpCacheEntry) {
    if (!canManageSettings || clearingIpHash) return;
    setClearingIpHash(entry.ip_hash);
    try {
      await adminApi.clearIpRiskCache({ ipHash: entry.ip_hash });
      setRadar((prev) => ({
        ...prev,
        flaggedIpCache: prev.flaggedIpCache.filter((item) => item.ip_hash !== entry.ip_hash),
      }));
      pushToast({
        variant: 'success',
        title: 'IP cache entry removed',
        description: `Unblocked ${truncateMiddle(entry.ip_hash, 10, 8)}`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to unblock IP cache entry',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setClearingIpHash(null);
    }
  }

  async function handleClearExpiredCache() {
    if (!canManageSettings || clearingExpired) return;
    setClearingExpired(true);
    try {
      const res = await adminApi.clearIpRiskCache({ clearExpiredOnly: true });
      pushToast({
        variant: 'success',
        title: 'Expired IP cache cleared',
        description:
          res.message ||
          (typeof res.deletedCount === 'number'
            ? `Removed ${formatNumber(res.deletedCount)} expired entries.`
            : 'Expired risk cache entries purged.'),
      });
      await loadRadar();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to clear expired IP cache',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setClearingExpired(false);
    }
  }

  async function handleFlushAllCache() {
    if (!canManageSettings || flushingAll) return;
    setFlushingAll(true);
    try {
      const res = await adminApi.clearIpRiskCache({});
      setFlushModalOpen(false);
      pushToast({
        variant: 'success',
        title: 'Entire IP risk cache flushed',
        description:
          res.message ||
          (typeof res.deletedCount === 'number'
            ? `Cleared ${formatNumber(res.deletedCount)} cached IP entries.`
            : 'All cached IP risk records removed.'),
      });
      await loadRadar();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to flush IP risk cache',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setFlushingAll(false);
    }
  }

  const switches: { key: keyof AntiFraudConfig; label: string; desc: string }[] = [
    {
      key: 'vpn_detection_enabled',
      label: 'Master VPN Detection',
      desc: 'Enable IP intelligence checks across gated actions.',
    },
    {
      key: 'block_vpn_on_offers',
      label: 'Block VPN on Offerwall Clicks',
      desc: 'Reject offer redirects from proxy or VPN exit nodes.',
    },
    {
      key: 'block_vpn_on_tasks',
      label: 'Block VPN on Micro-Tasks',
      desc: 'Prevent task submissions from masked connections.',
    },
    {
      key: 'block_vpn_on_checkin',
      label: 'Block VPN on Daily Check-In',
      desc: 'Disallow daily streak claims behind VPNs.',
    },
    {
      key: 'block_vpn_on_withdraw',
      label: 'Block VPN on Withdrawals',
      desc: 'Require residential IP before requesting payouts.',
    },
    {
      key: 'block_vpn_on_auth',
      label: 'Block VPN on Authentication',
      desc: 'Block user session initialization over VPNs.',
    },
    {
      key: 'block_hosting_ips',
      label: 'Block Datacenter / Hosting ASNs',
      desc: 'Reject traffic from cloud servers (AWS, GCP, DigitalOcean).',
    },
    {
      key: 'strict_fail_closed',
      label: 'Strict Fail-Closed Mode',
      desc: 'Deny requests if upstream IP intelligence provider times out.',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100">
            Anti-Fraud & Security Center
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Configure VPN detection rules, inspect multi-account fraud clusters, and manage IP risk
            cache entries.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0B1120] p-1">
          {canManageSettings ? (
            <button
              type="button"
              onClick={() => setActiveTab('vpn_policy')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'vpn_policy'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>VPN & Policy Rules</span>
            </button>
          ) : null}
          {canManageUsers || canManageSettings ? (
            <button
              type="button"
              onClick={() => setActiveTab('fraud_radar')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'fraud_radar'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Radar className="h-3.5 w-3.5" />
              <span>Fraud Radar & IP Cache</span>
              {radarAlertCount > 0 ? (
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums ${
                    activeTab === 'fraud_radar'
                      ? 'bg-white/20 text-white'
                      : 'bg-amber-500/90 text-slate-950'
                  }`}
                >
                  {radarAlertCount}
                </span>
              ) : null}
            </button>
          ) : null}
        </div>
      </div>

      {activeTab === 'vpn_policy' && canManageSettings ? (
        <div className="space-y-6">
          {/* Secrets Status Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="fintech-card rounded-xl p-4">
              <p className="text-xs text-slate-400">PROXYCHECK_KEY</p>
              <div className="mt-2 flex items-center gap-2 text-sm font-medium">
                {secretsStatus.proxycheckConfigured ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    <span className="text-emerald-300">Configured</span>
                  </>
                ) : (
                  <>
                    <ShieldAlert className="h-4 w-4 text-amber-400" />
                    <span className="text-amber-300">Not Configured</span>
                  </>
                )}
              </div>
            </div>
            <div className="fintech-card rounded-xl p-4">
              <p className="text-xs text-slate-400">IPAPI_KEY</p>
              <div className="mt-2 flex items-center gap-2 text-sm font-medium">
                {secretsStatus.ipapiConfigured ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    <span className="text-emerald-300">Configured</span>
                  </>
                ) : (
                  <>
                    <ShieldAlert className="h-4 w-4 text-amber-400" />
                    <span className="text-amber-300">Not Configured</span>
                  </>
                )}
              </div>
            </div>
            <div className="fintech-card rounded-xl p-4">
              <p className="text-xs text-slate-400">Engine Readiness</p>
              <div className="mt-2 flex items-center gap-2 text-sm font-medium">
                {secretsStatus.anyConfigured ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    <span className="text-emerald-300">Provider Active</span>
                  </>
                ) : (
                  <>
                    <ShieldAlert className="h-4 w-4 text-red-400" />
                    <span className="text-red-300">No Provider Key Set</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Config Form */}
          <form onSubmit={(e) => void handleSave(e)} className="fintech-card rounded-xl p-6">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {switches.map((sw) => {
                const checked = Boolean(config[sw.key]);
                return (
                  <label
                    key={sw.key}
                    className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border border-slate-800 bg-[#060913] p-4 transition-colors hover:border-slate-700"
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-100">{sw.label}</p>
                      <p className="mt-0.5 text-xs text-slate-400">{sw.desc}</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setConfig((prev) => ({ ...prev, [sw.key]: e.target.checked }))
                      }
                      className="mt-1 h-4 w-4 shrink-0 accent-blue-600"
                    />
                  </label>
                );
              })}
            </div>

            <div className="mt-6 grid grid-cols-1 gap-6 border-t border-slate-800/80 pt-6 md:grid-cols-2">
              <div>
                <div className="mb-2 flex items-center justify-between text-xs font-medium">
                  <label htmlFor="vpn-threshold" className="text-slate-300">
                    VPN Risk Score Threshold
                  </label>
                  <span className="font-mono text-sm font-semibold tabular-nums text-blue-400">
                    {config.vpn_risk_threshold} / 100
                  </span>
                </div>
                <input
                  id="vpn-threshold"
                  type="range"
                  min={20}
                  max={100}
                  step={1}
                  value={config.vpn_risk_threshold}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      vpn_risk_threshold: Number.parseInt(e.target.value, 10) || 65,
                    }))
                  }
                  className="w-full accent-blue-600"
                />
                <div className="mt-1 flex justify-between font-mono text-[11px] text-slate-500">
                  <span>20 (Strictest)</span>
                  <span>100 (Lenient)</span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="max-daily-withdrawals"
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  Max Daily Withdrawals per User
                </label>
                <input
                  id="max-daily-withdrawals"
                  type="number"
                  min={1}
                  max={20}
                  value={config.max_daily_withdrawals}
                  onChange={(e) => {
                    const parsed = Number.parseInt(e.target.value, 10);
                    const clamped = Number.isFinite(parsed)
                      ? Math.min(20, Math.max(1, parsed))
                      : 1;
                    setConfig((prev) => ({
                      ...prev,
                      max_daily_withdrawals: clamped,
                    }));
                  }}
                  className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-sm text-slate-100"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="submit"
                disabled={saving || loading}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
              >
                {saving ? 'Saving Rules...' : 'Save Anti-Fraud Policy'}
              </button>
            </div>
          </form>

          {/* Recent VPN Blocks */}
          <div className="fintech-card overflow-hidden rounded-xl">
            <div className="border-b border-slate-800/80 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-slate-100">Recent VPN & Proxy Blocks</h2>
            </div>
            {loading ? (
              <TableSkeleton rows={5} cols={5} />
            ) : recentBlocks.length === 0 ? (
              <div className="px-5 py-10 text-center text-xs text-slate-400">
                No blocked VPN attempts recorded recently.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                    <tr>
                      <th className="px-5 py-3">User</th>
                      <th className="px-5 py-3">IP Address</th>
                      <th className="px-5 py-3">Action</th>
                      <th className="px-5 py-3 text-right">Risk Score</th>
                      <th className="px-5 py-3">Reason</th>
                      <th className="px-5 py-3 text-right">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {recentBlocks.map((b) => {
                      const details = b.details && typeof b.details === 'object' ? b.details : undefined;
                      const country = b.country ?? details?.countryCode ?? details?.country;
                      const actionContext = b.action_type ?? details?.context;
                      const riskScore = b.risk_score ?? details?.riskScore ?? details?.risk_score;
                      const reason = b.reason ?? details?.reason;
                      return (
                        <tr key={b.id} className="hover:bg-slate-800/30">
                          <td className="px-5 py-3 text-slate-200">
                            {b.username ? `@${b.username}` : b.user_id || 'Anonymous'}
                          </td>
                          <td className="px-5 py-3 font-mono text-slate-300">
                            {b.ip_address || '—'} {country ? `(${country})` : ''}
                          </td>
                          <td className="px-5 py-3 font-mono text-slate-300">
                            {actionContext || '—'}
                          </td>
                          <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums text-red-400">
                            {riskScore ?? '—'}
                          </td>
                          <td className="max-w-xs truncate px-5 py-3 text-slate-300">
                            {reason || 'VPN / Proxy detected'}
                          </td>
                          <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-400">
                            {formatDateTime(b.created_at)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Radar Summary Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="fintech-card rounded-xl p-3.5">
                <p className="text-[11px] uppercase tracking-wider text-slate-400">
                  Shared Wallets
                </p>
                <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-100">
                  {formatNumber(radar.sharedWallets.length)}
                </p>
              </div>
              <div className="fintech-card rounded-xl p-3.5">
                <p className="text-[11px] uppercase tracking-wider text-slate-400">
                  Reused Proof Hashes
                </p>
                <p className="mt-1 font-mono text-lg font-bold tabular-nums text-amber-300">
                  {formatNumber(radar.reusedProofs.length)}
                </p>
              </div>
              <div className="fintech-card rounded-xl p-3.5">
                <p className="text-[11px] uppercase tracking-wider text-slate-400">
                  Flagged Advertisers
                </p>
                <p className="mt-1 font-mono text-lg font-bold tabular-nums text-red-300">
                  {formatNumber(radar.flaggedAdvertisers.length)}
                </p>
              </div>
              <div className="fintech-card rounded-xl p-3.5">
                <p className="text-[11px] uppercase tracking-wider text-slate-400">
                  Cached Risky IPs
                </p>
                <p className="mt-1 font-mono text-lg font-bold tabular-nums text-sky-300">
                  {formatNumber(radar.flaggedIpCache.length)}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={radarLoading}
              onClick={() => void loadRadar()}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1120] px-3.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${radarLoading ? 'animate-spin' : ''}`} />
              <span>Refresh Radar</span>
            </button>
          </div>

          {/* 1. Shared Payout Wallets */}
          <div className="fintech-card overflow-hidden rounded-xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Wallet className="h-4 w-4 text-amber-400" />
                <h2 className="text-sm font-semibold text-slate-100">
                  Shared Payout Wallet Clusters
                </h2>
              </div>
              <span className="text-xs text-slate-400">
                Multiple user accounts withdrawing to the same wallet address
              </span>
            </div>

            {radarLoading ? (
              <TableSkeleton rows={4} cols={5} />
            ) : radar.sharedWallets.length === 0 ? (
              <div className="px-5 py-10 text-center text-xs text-slate-400">
                No shared payout wallet clusters detected.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                    <tr>
                      <th className="px-5 py-3">Wallet Address</th>
                      <th className="px-5 py-3 text-right">Users</th>
                      <th className="px-5 py-3 text-right">Total Volume</th>
                      <th className="px-5 py-3">Linked Accounts</th>
                      <th className="px-5 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {radar.sharedWallets.map((cluster) => {
                      const activeUserIds = (cluster.users ?? [])
                        .filter((u) => u.status !== 'suspended')
                        .map((u) => u.id);
                      const allUserIds = (cluster.users ?? []).map((u) => u.id);
                      const targetIds = activeUserIds.length > 0 ? activeUserIds : allUserIds;
                      return (
                        <tr key={cluster.wallet_address} className="hover:bg-slate-800/30">
                          <td className="px-5 py-3.5 font-mono text-slate-200">
                            <span title={cluster.wallet_address}>
                              {truncateMiddle(cluster.wallet_address, 12, 10)}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-amber-300">
                            {formatNumber(cluster.user_count)}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <div className="font-mono font-semibold tabular-nums text-slate-100">
                              {formatUsd(cluster.total_amount_usd)}
                            </div>
                            <div className="font-mono text-[10px] text-slate-400">
                              {formatUsdAsCoins(cluster.total_amount_usd)}
                            </div>
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="flex flex-wrap gap-1.5">
                              {(cluster.users ?? []).map((u) => (
                                <Link
                                  key={u.id}
                                  to={`/users?q=${encodeURIComponent(getClusterUserSearchQuery(u))}`}
                                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                                    u.status === 'suspended'
                                      ? 'border-red-500/30 bg-red-500/10 text-red-300'
                                      : 'border-slate-700 bg-[#060913] text-slate-200 hover:border-blue-500/50 hover:text-sky-300'
                                  }`}
                                >
                                  <span>
                                    {u.username
                                      ? `@${u.username}`
                                      : u.telegram_id
                                        ? `TG:${u.telegram_id}`
                                        : truncateMiddle(u.id, 6, 4)}
                                  </span>
                                  {u.status === 'suspended' ? (
                                    <span className="text-[9px] uppercase text-red-400">susp</span>
                                  ) : null}
                                </Link>
                              ))}
                            </div>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            {canManageUsers ? (
                              <button
                                type="button"
                                disabled={targetIds.length === 0}
                                onClick={() =>
                                  openSuspendModal(
                                    {
                                      label: `Shared Wallet (${truncateMiddle(cluster.wallet_address, 10, 6)})`,
                                      userIds: targetIds,
                                      users: cluster.users ?? [],
                                      contextSummary: `${cluster.user_count} accounts linked to wallet ${cluster.wallet_address} (${formatUsd(cluster.total_amount_usd)})`,
                                    },
                                    `Multi-account payout abuse on shared wallet ${truncateMiddle(cluster.wallet_address, 10, 6)}`,
                                  )
                                }
                                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/20 disabled:opacity-40"
                              >
                                <Ban className="h-3.5 w-3.5" />
                                <span>Suspend Cluster</span>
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

          {/* 2. Reused Proof Hashes */}
          <div className="fintech-card overflow-hidden rounded-xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <FileWarning className="h-4 w-4 text-red-400" />
                <h2 className="text-sm font-semibold text-slate-100">
                  Reused Screenshot Proof Clusters
                </h2>
              </div>
              <span className="text-xs text-slate-400">
                Identical proof image hashes submitted across multiple user accounts
              </span>
            </div>

            {radarLoading ? (
              <TableSkeleton rows={4} cols={5} />
            ) : radar.reusedProofs.length === 0 ? (
              <div className="px-5 py-10 text-center text-xs text-slate-400">
                No cross-account reused proof hashes detected.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                    <tr>
                      <th className="px-5 py-3">Proof Hash</th>
                      <th className="px-5 py-3 text-right">Distinct Users</th>
                      <th className="px-5 py-3 text-right">Submissions</th>
                      <th className="px-5 py-3">Linked Accounts</th>
                      <th className="px-5 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {radar.reusedProofs.map((cluster) => {
                      const activeUserIds = (cluster.users ?? [])
                        .filter((u) => u.status !== 'suspended')
                        .map((u) => u.id);
                      const allUserIds = (cluster.users ?? []).map((u) => u.id);
                      const targetIds = activeUserIds.length > 0 ? activeUserIds : allUserIds;
                      return (
                        <tr key={cluster.proof_hash} className="hover:bg-slate-800/30">
                          <td className="px-5 py-3.5 font-mono text-slate-200">
                            <span title={cluster.proof_hash}>
                              {truncateMiddle(cluster.proof_hash, 12, 8)}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-amber-300">
                            {formatNumber(cluster.user_count)}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-red-300">
                            {formatNumber(cluster.submission_count)}
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="flex flex-wrap gap-1.5">
                              {(cluster.users ?? []).map((u) => (
                                <Link
                                  key={u.id}
                                  to={`/users?q=${encodeURIComponent(getClusterUserSearchQuery(u))}`}
                                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                                    u.status === 'suspended'
                                      ? 'border-red-500/30 bg-red-500/10 text-red-300'
                                      : 'border-slate-700 bg-[#060913] text-slate-200 hover:border-blue-500/50 hover:text-sky-300'
                                  }`}
                                >
                                  <span>
                                    {u.username
                                      ? `@${u.username}`
                                      : u.telegram_id
                                        ? `TG:${u.telegram_id}`
                                        : truncateMiddle(u.id, 6, 4)}
                                  </span>
                                  {u.status === 'suspended' ? (
                                    <span className="text-[9px] uppercase text-red-400">susp</span>
                                  ) : null}
                                </Link>
                              ))}
                            </div>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            {canManageUsers ? (
                              <button
                                type="button"
                                disabled={targetIds.length === 0}
                                onClick={() =>
                                  openSuspendModal(
                                    {
                                      label: `Reused Proof (${cluster.proof_hash.slice(0, 12)})`,
                                      userIds: targetIds,
                                      users: cluster.users ?? [],
                                      contextSummary: `${cluster.user_count} accounts submitted identical proof hash ${cluster.proof_hash.slice(0, 16)} (${cluster.submission_count} total submissions)`,
                                    },
                                    `Multi-account duplicate proof submission (${cluster.proof_hash.slice(0, 12)})`,
                                  )
                                }
                                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/20 disabled:opacity-40"
                              >
                                <Ban className="h-3.5 w-3.5" />
                                <span>Suspend Cluster</span>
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

          {/* 3. Flagged Advertisers */}
          <div className="fintech-card overflow-hidden rounded-xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-amber-400" />
                <h2 className="text-sm font-semibold text-slate-100">Flagged Advertisers</h2>
              </div>
              <Link
                to="/advertisers"
                className="text-xs font-medium text-sky-400 hover:text-sky-300"
              >
                Open Advertiser Operations →
              </Link>
            </div>

            {radarLoading ? (
              <TableSkeleton rows={3} cols={4} />
            ) : radar.flaggedAdvertisers.length === 0 ? (
              <div className="px-5 py-10 text-center text-xs text-slate-400">
                No flagged or suspended advertisers.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                    <tr>
                      <th className="px-5 py-3">Advertiser</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3">Fraud Flags</th>
                      <th className="px-5 py-3">Suspicion Note</th>
                      <th className="px-5 py-3 text-right">Last Active</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {radar.flaggedAdvertisers.map((adv) => {
                      const flagCount = getFraudFlagCount(adv.fraud_flags);
                      return (
                        <tr key={adv.id} className="hover:bg-slate-800/30">
                          <td className="px-5 py-3.5">
                            <div className="font-medium text-slate-100">
                              {adv.username
                                ? `@${adv.username}`
                                : adv.first_name || 'Advertiser'}
                            </div>
                            <div className="font-mono text-[11px] text-slate-400">
                              TG: {adv.telegram_id}
                            </div>
                          </td>
                          <td className="px-5 py-3.5">
                            <StatusBadge status={adv.status} />
                          </td>
                          <td className="px-5 py-3.5">
                            {flagCount > 0 ? (
                              <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-300">
                                ⚠ {flagCount} {flagCount === 1 ? 'Flag' : 'Flags'}
                              </span>
                            ) : (
                              <span className="font-mono text-slate-500">0</span>
                            )}
                          </td>
                          <td className="max-w-md px-5 py-3.5 text-slate-300">
                            {adv.suspicion_note || '—'}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono tabular-nums text-slate-400">
                            {formatDateTime(adv.last_active_at ?? adv.created_at)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 4. Flagged IP Risk Cache */}
          <div className="fintech-card overflow-hidden rounded-xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <DatabaseZap className="h-4 w-4 text-sky-400" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">Flagged IP Risk Cache</h2>
                  <p className="text-[11px] text-slate-400">
                    Unblock false-positive hashed IPs immediately or clear stale cache entries.
                  </p>
                </div>
              </div>

              {canManageSettings ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={clearingExpired || radarLoading}
                    onClick={() => void handleClearExpiredCache()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#060913] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${clearingExpired ? 'animate-spin' : ''}`} />
                    <span>{clearingExpired ? 'Clearing...' : 'Clear Expired Cache'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={flushingAll || radarLoading || radar.flaggedIpCache.length === 0}
                    onClick={() => setFlushModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/20 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Flush Entire IP Cache</span>
                  </button>
                </div>
              ) : null}
            </div>

            {radarLoading ? (
              <TableSkeleton rows={5} cols={6} />
            ) : radar.flaggedIpCache.length === 0 ? (
              <div className="px-5 py-10 text-center text-xs text-slate-400">
                No cached risky IP hashes currently stored.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                    <tr>
                      <th className="px-5 py-3">IP Hash</th>
                      <th className="px-5 py-3 text-right">Risk Score</th>
                      <th className="px-5 py-3">Country</th>
                      <th className="px-5 py-3">Provider</th>
                      <th className="px-5 py-3">Reason</th>
                      <th className="px-5 py-3">Expires At</th>
                      <th className="px-5 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {radar.flaggedIpCache.map((entry) => (
                      <tr key={entry.ip_hash} className="hover:bg-slate-800/30">
                        <td className="px-5 py-3 font-mono text-slate-200">
                          <span title={entry.ip_hash}>{truncateMiddle(entry.ip_hash, 12, 8)}</span>
                        </td>
                        <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums text-red-400">
                          {entry.risk_score}
                        </td>
                        <td className="px-5 py-3 font-mono text-slate-300">
                          {entry.country_code || '—'}
                        </td>
                        <td className="px-5 py-3 text-slate-300">{entry.provider || '—'}</td>
                        <td className="max-w-xs truncate px-5 py-3 text-slate-300">
                          {entry.reason || '—'}
                        </td>
                        <td className="px-5 py-3 font-mono tabular-nums text-slate-400">
                          {formatDateTime(entry.expires_at)}
                        </td>
                        <td className="px-5 py-3 text-right">
                          {canManageSettings ? (
                            <button
                              type="button"
                              disabled={clearingIpHash === entry.ip_hash}
                              onClick={() => void handleClearSingleIp(entry)}
                              className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20 disabled:opacity-50"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>
                                {clearingIpHash === entry.ip_hash
                                  ? 'Removing...'
                                  : 'Unblock / Delete Entry'}
                              </span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-500">View only</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Suspend Cluster Confirmation Modal */}
      <Modal
        open={Boolean(clusterTarget)}
        title="Suspend Fraud Cluster"
        subtitle={clusterTarget?.label}
        onClose={() => {
          if (!suspendingCluster) {
            setClusterTarget(null);
            setSuspendError(null);
          }
        }}
        busy={suspendingCluster}
      >
        {clusterTarget ? (
          <form onSubmit={(e) => void handleSuspendClusterConfirm(e)} className="space-y-4">
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-200">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <div>
                  <p className="font-semibold text-red-100">
                    Suspend {formatNumber(clusterTarget.userIds.length)} user account(s)?
                  </p>
                  <p className="mt-1 text-red-200/90">{clusterTarget.contextSummary}</p>
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#060913] p-3">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Targeted Accounts
              </p>
              <div className="flex flex-wrap gap-1.5">
                {clusterTarget.users.map((u) => (
                  <span
                    key={u.id}
                    className="rounded border border-slate-700 bg-[#0B1120] px-2 py-0.5 font-mono text-[11px] text-slate-200"
                  >
                    {u.username ? `@${u.username}` : u.telegram_id ? `TG:${u.telegram_id}` : u.id}
                  </span>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="cluster-suspend-reason"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Suspension Reason <span className="text-red-400">*</span>
              </label>
              <textarea
                id="cluster-suspend-reason"
                required
                rows={3}
                value={suspendReason}
                onChange={(e) => {
                  setSuspendReason(e.target.value);
                  if (suspendError) setSuspendError(null);
                }}
                placeholder="Explain the multi-account fraud signal..."
                className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            {suspendError ? (
              <div className="rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-300">
                {suspendError}
              </div>
            ) : null}

            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                disabled={suspendingCluster}
                onClick={() => {
                  setClusterTarget(null);
                  setSuspendError(null);
                }}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={suspendingCluster}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
              >
                <Ban className="h-3.5 w-3.5" />
                <span>{suspendingCluster ? 'Suspending...' : 'Confirm Cluster Suspension'}</span>
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Flush Entire IP Cache Modal */}
      <Modal
        open={flushModalOpen}
        title="Flush Entire IP Risk Cache"
        subtitle="Removes all cached risky IP hashes"
        onClose={() => {
          if (!flushingAll) setFlushModalOpen(false);
        }}
        busy={flushingAll}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-100">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div>
                <p className="font-semibold">Clear all {formatNumber(radar.flaggedIpCache.length)} cached IP records?</p>
                <p className="mt-1 text-amber-200/80">
                  Subsequent requests from these IPs will re-query your upstream VPN intelligence
                  providers on their next sensitive action.
                </p>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              disabled={flushingAll}
              onClick={() => setFlushModalOpen(false)}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={flushingAll}
              onClick={() => void handleFlushAllCache()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{flushingAll ? 'Flushing...' : 'Flush Entire Cache'}</span>
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

