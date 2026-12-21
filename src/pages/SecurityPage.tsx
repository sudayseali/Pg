import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  DatabaseZap,
  Download,
  ExternalLink,
  FileWarning,
  Globe,
  Link2Off,
  PauseCircle,
  Radar,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Snowflake,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { adminApi } from '../lib/adminApi';
import { hasPermission } from '../lib/rbac';
import {
  buildCsvContent,
  formatCoins,
  formatDateTime,
  formatNumber,
  formatPercent,
  formatServerReportToCsv,
  formatUsd,
  formatUsdAsCoins,
  getFraudFlagCount,
  getTaskRewardCoins,
  isSafeHttpUrl,
  triggerCsvDownload,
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
  SuspiciousWorkUrlRecord,
  VpnBlockEvent,
} from '../types/admin';

type SecurityTab = 'vpn_policy' | 'fraud_radar';
type RadarInvestigationTab = 'clusters' | 'advertisers' | 'workers' | 'urls_ip';

interface ClusterSuspendTarget {
  label: string;
  userIds: string[];
  users: FraudClusterUser[];
  contextSummary: string;
}

interface CascadeFreezeTarget {
  advertiserId: string;
  label: string;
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
  sharedIpUsers: [],
  advertiserWorkerCollusion: [],
  highRejectionAdvertisers: [],
  suspiciousWorkers: [],
  suspiciousWorkUrls: [],
  reusedProofs: [],
  flaggedAdvertisers: [],
  flaggedIpCache: [],
};

function getClusterUserSearchQuery(u: FraudClusterUser): string {
  if (u.username) return u.username;
  if (u.telegram_id !== null && u.telegram_id !== undefined) return String(u.telegram_id);
  return u.id;
}

function getEntitySearchQuery(
  username?: string | null,
  telegramId?: string | number | null,
  fallbackId?: string,
): string {
  if (username) return username;
  if (telegramId !== null && telegramId !== undefined) return String(telegramId);
  return fallbackId || '';
}

export function SecurityPage() {
  const { admin } = useAuth();
  const { pushToast } = useToast();

  const canManageSettings = hasPermission(admin?.role, 'manage_settings');
  const canManageUsers = hasPermission(admin?.role, 'manage_users');
  const canManageTasks = hasPermission(admin?.role, 'manage_tasks');
  const canAccessPage = canManageSettings || canManageUsers;

  const [activeTab, setActiveTab] = useState<SecurityTab>(
    canManageSettings ? 'vpn_policy' : 'fraud_radar',
  );
  const [radarTab, setRadarTab] = useState<RadarInvestigationTab>('clusters');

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
  const [exportingReport, setExportingReport] = useState<'csv' | 'json' | null>(null);
  const [clusterTarget, setClusterTarget] = useState<ClusterSuspendTarget | null>(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [clusterAppealAllowed, setClusterAppealAllowed] = useState(true);
  const [suspendError, setSuspendError] = useState<string | null>(null);
  const [suspendingCluster, setSuspendingCluster] = useState(false);

  const [freezeTarget, setFreezeTarget] = useState<CascadeFreezeTarget | null>(null);
  const [freezeReason, setFreezeReason] = useState('');
  const [freezeError, setFreezeError] = useState<string | null>(null);
  const [freezingAdvertiser, setFreezingAdvertiser] = useState(false);

  const [pausingTaskId, setPausingTaskId] = useState<string | null>(null);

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
        sharedIpUsers: res.sharedIpUsers ?? [],
        advertiserWorkerCollusion: res.advertiserWorkerCollusion ?? [],
        highRejectionAdvertisers: res.highRejectionAdvertisers ?? [],
        suspiciousWorkers: res.suspiciousWorkers ?? [],
        suspiciousWorkUrls: res.suspiciousWorkUrls ?? [],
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

  const clusterAlertCount =
    radar.sharedWallets.length + (radar.sharedIpUsers?.length ?? 0);
  const advertiserAlertCount =
    (radar.advertiserWorkerCollusion?.length ?? 0) +
    (radar.highRejectionAdvertisers?.length ?? 0) +
    radar.flaggedAdvertisers.length;
  const workerAlertCount =
    (radar.suspiciousWorkers?.length ?? 0) + radar.reusedProofs.length;
  const urlIpAlertCount =
    (radar.suspiciousWorkUrls?.length ?? 0) + radar.flaggedIpCache.length;

  const radarAlertCount = useMemo(() => {
    return (
      clusterAlertCount +
      advertiserAlertCount +
      workerAlertCount +
      urlIpAlertCount
    );
  }, [clusterAlertCount, advertiserAlertCount, workerAlertCount, urlIpAlertCount]);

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
    setClusterAppealAllowed(true);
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
        appealAllowed: clusterAppealAllowed,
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

  function openCascadeFreezeModal(target: CascadeFreezeTarget, defaultReason: string) {
    setFreezeTarget(target);
    setFreezeReason(defaultReason);
    setFreezeError(null);
  }

  async function handleCascadeFreezeConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (!canManageUsers || !freezeTarget || freezingAdvertiser) return;
    const trimmed = freezeReason.trim();
    if (trimmed.length < 3) {
      setFreezeError('Provide a freeze reason of at least 3 characters.');
      return;
    }

    setFreezeError(null);
    setFreezingAdvertiser(true);
    try {
      const res = await adminApi.cascadeFreezeAdvertiser({
        advertiserId: freezeTarget.advertiserId,
        reason: trimmed,
      });
      pushToast({
        variant: 'success',
        title: 'Advertiser cascade-frozen',
        description:
          res.message ||
          `${freezeTarget.label} frozen and linked active campaigns paused.`,
      });
      setFreezeTarget(null);
      await loadRadar();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to cascade freeze advertiser.';
      setFreezeError(msg);
      pushToast({
        variant: 'error',
        title: 'Cascade freeze failed',
        description: msg,
      });
    } finally {
      setFreezingAdvertiser(false);
    }
  }

  async function handlePauseSuspiciousTask(item: SuspiciousWorkUrlRecord) {
    if (!canManageTasks || pausingTaskId) return;
    setPausingTaskId(item.task_id);
    try {
      await adminApi.updateTaskStatus({ taskId: item.task_id, status: 'paused' });
      setRadar((prev) => ({
        ...prev,
        suspiciousWorkUrls: (prev.suspiciousWorkUrls ?? []).map((t) =>
          t.task_id === item.task_id ? { ...t, status: 'paused' } : t,
        ),
      }));
      pushToast({
        variant: 'success',
        title: 'Task paused',
        description: `"${item.title}" has been paused for URL review.`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to pause task',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setPausingTaskId(null);
    }
  }

  async function handleExportFraudReport(format: 'csv' | 'json') {
    if (exportingReport) return;
    setExportingReport(format);
    const stamp = new Date().toISOString().slice(0, 10);
    try {
      const res = await adminApi.exportAdminReport({
        reportType: 'fraud_intelligence',
      });

      if (format === 'json') {
        const payload = res.intelligence ?? res.rows ?? res.data ?? res;
        const blob = new Blob([JSON.stringify(payload, null, 2)], {
          type: 'application/json;charset=utf-8;',
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `payvora-fraud-intelligence-${stamp}.json`;
        a.click();
        URL.revokeObjectURL(url);
      } else if (
        res.intelligence ||
        (Array.isArray(res.rows) && res.rows.length > 0) ||
        (typeof res.csv === 'string' && res.csv.trim().length > 0)
      ) {
        const { csv } = formatServerReportToCsv(res);
        triggerCsvDownload(`payvora-fraud-intelligence-${stamp}.csv`, csv);
      } else {
        const rows: unknown[][] = [];
        radar.sharedWallets.forEach((w) =>
          rows.push([
            'shared_wallet',
            w.wallet_address,
            w.user_count,
            w.total_amount_usd,
            (w.users ?? []).map((u) => getClusterUserSearchQuery(u)).join('; '),
          ]),
        );
        (radar.sharedIpUsers ?? []).forEach((ip) =>
          rows.push([
            'shared_ip',
            ip.ip_hash,
            ip.user_count,
            ip.last_seen_at,
            (ip.users ?? []).map((u) => getClusterUserSearchQuery(u)).join('; '),
          ]),
        );
        (radar.advertiserWorkerCollusion ?? []).forEach((c) =>
          rows.push([
            'advertiser_worker_collusion',
            `${getEntitySearchQuery(c.advertiser_username, c.advertiser_telegram_id, c.advertiser_id)} -> ${getEntitySearchQuery(c.worker_username, c.worker_telegram_id, c.worker_id)}`,
            c.submission_count,
            c.total_earned_usd,
            c.collusion_type,
          ]),
        );
        (radar.highRejectionAdvertisers ?? []).forEach((a) =>
          rows.push([
            'high_rejection_advertiser',
            getEntitySearchQuery(a.username, a.telegram_id, a.advertiser_id),
            a.rejected_count,
            a.rejection_rate_percent,
            `reviewed=${a.total_reviewed}; flags=${a.fraud_flags}`,
          ]),
        );
        (radar.suspiciousWorkers ?? []).forEach((w) =>
          rows.push([
            'suspicious_worker',
            getEntitySearchQuery(w.username, w.telegram_id, w.user_id),
            w.submitted_24h,
            w.rejected_total,
            `vpn_blocks_7d=${w.vpn_blocks_7d}; status=${w.status ?? ''}`,
          ]),
        );
        (radar.suspiciousWorkUrls ?? []).forEach((u) =>
          rows.push([
            'suspicious_work_url',
            u.task_id,
            u.status,
            u.target_url,
            `${u.risk_reason}; ${u.title}`,
          ]),
        );
        radar.reusedProofs.forEach((p) =>
          rows.push([
            'reused_proof',
            p.proof_hash,
            p.user_count,
            p.submission_count,
            (p.users ?? []).map((u) => getClusterUserSearchQuery(u)).join('; '),
          ]),
        );
        const csvContent = buildCsvContent(
          ['Section', 'Identifier', 'Primary Metric', 'Secondary Metric / Value', 'Details'],
          rows,
        );
        triggerCsvDownload(`payvora-fraud-intelligence-${stamp}.csv`, csvContent);
      }

      pushToast({
        variant: 'success',
        title: `Fraud report exported (${format.toUpperCase()})`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Export failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setExportingReport(null);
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
                  max={50}
                  value={config.max_daily_withdrawals}
                  onChange={(e) => {
                    const parsed = Number.parseInt(e.target.value, 10);
                    const clamped = Number.isFinite(parsed)
                      ? Math.min(50, Math.max(1, parsed))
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
          {/* Radar Summary Bar + Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="fintech-card rounded-xl p-3.5">
                <p className="text-[11px] uppercase tracking-wider text-slate-400">
                  Multi-Account Clusters
                </p>
                <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-100">
                  {formatNumber(clusterAlertCount)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                  {formatNumber(radar.sharedWallets.length)} wallet ·{' '}
                  {formatNumber(radar.sharedIpUsers?.length ?? 0)} IP
                </p>
              </div>
              <div className="fintech-card rounded-xl p-3.5">
                <p className="text-[11px] uppercase tracking-wider text-slate-400">
                  Advertiser Abuse
                </p>
                <p className="mt-1 font-mono text-lg font-bold tabular-nums text-red-300">
                  {formatNumber(advertiserAlertCount)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                  {formatNumber(radar.advertiserWorkerCollusion?.length ?? 0)} collusion ·{' '}
                  {formatNumber(radar.highRejectionAdvertisers?.length ?? 0)} high reject
                </p>
              </div>
              <div className="fintech-card rounded-xl p-3.5">
                <p className="text-[11px] uppercase tracking-wider text-slate-400">
                  Worker Velocity & Proofs
                </p>
                <p className="mt-1 font-mono text-lg font-bold tabular-nums text-amber-300">
                  {formatNumber(workerAlertCount)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                  {formatNumber(radar.suspiciousWorkers?.length ?? 0)} workers ·{' '}
                  {formatNumber(radar.reusedProofs.length)} proofs
                </p>
              </div>
              <div className="fintech-card rounded-xl p-3.5">
                <p className="text-[11px] uppercase tracking-wider text-slate-400">
                  URLs & IP Cache
                </p>
                <p className="mt-1 font-mono text-lg font-bold tabular-nums text-sky-300">
                  {formatNumber(urlIpAlertCount)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                  {formatNumber(radar.suspiciousWorkUrls?.length ?? 0)} risky URLs ·{' '}
                  {formatNumber(radar.flaggedIpCache.length)} IPs
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={Boolean(exportingReport) || radarLoading}
                onClick={() => void handleExportFraudReport('csv')}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1120] px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{exportingReport === 'csv' ? 'Exporting...' : 'Export CSV'}</span>
              </button>
              <button
                type="button"
                disabled={Boolean(exportingReport) || radarLoading}
                onClick={() => void handleExportFraudReport('json')}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1120] px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{exportingReport === 'json' ? 'Exporting...' : 'Export JSON'}</span>
              </button>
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
          </div>

          {/* 4-Tab Investigation Switcher */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800/80 bg-[#0B1120] p-1.5">
            {(
              [
                {
                  id: 'clusters',
                  label: '1. Multi-Account Clusters',
                  count: clusterAlertCount,
                },
                {
                  id: 'advertisers',
                  label: '2. Advertiser Collusion & Abuse',
                  count: advertiserAlertCount,
                },
                {
                  id: 'workers',
                  label: '3. Worker Velocity & Proofs',
                  count: workerAlertCount,
                },
                {
                  id: 'urls_ip',
                  label: '4. Suspicious Work URLs & IP Cache',
                  count: urlIpAlertCount,
                },
              ] as const
            ).map((tab) => {
              const active = radarTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRadarTab(tab.id)}
                  className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? 'text-blue-100' : 'text-slate-500'
                    }`}
                  >
                    ({formatNumber(tab.count)})
                  </span>
                </button>
              );
            })}
          </div>

          {/* TAB 1: Multi-Account Clusters */}
          {radarTab === 'clusters' ? (
            <div className="space-y-6">
              {/* 1A. Shared Payout Wallets */}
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

              {/* 1B. Shared IP User Clusters */}
              <div className="fintech-card overflow-hidden rounded-xl">
                <div className="flex items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <Globe className="h-4 w-4 text-sky-400" />
                    <h2 className="text-sm font-semibold text-slate-100">
                      Shared IP Address Clusters
                    </h2>
                  </div>
                  <span className="text-xs text-slate-400">
                    Multiple worker accounts observed sharing the same hashed IP address
                  </span>
                </div>

                {radarLoading ? (
                  <TableSkeleton rows={4} cols={5} />
                ) : (radar.sharedIpUsers ?? []).length === 0 ? (
                  <div className="px-5 py-10 text-center text-xs text-slate-400">
                    No shared IP multi-account clusters detected.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                        <tr>
                          <th className="px-5 py-3">IP Hash</th>
                          <th className="px-5 py-3 text-right">Users</th>
                          <th className="px-5 py-3">Last Seen</th>
                          <th className="px-5 py-3">Linked Accounts</th>
                          <th className="px-5 py-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {(radar.sharedIpUsers ?? []).map((cluster) => {
                          const activeUserIds = (cluster.users ?? [])
                            .filter((u) => u.status !== 'suspended')
                            .map((u) => u.id);
                          const allUserIds = (cluster.users ?? []).map((u) => u.id);
                          const targetIds = activeUserIds.length > 0 ? activeUserIds : allUserIds;
                          return (
                            <tr key={cluster.ip_hash} className="hover:bg-slate-800/30">
                              <td className="px-5 py-3.5 font-mono text-slate-200">
                                <span title={cluster.ip_hash}>
                                  {truncateMiddle(cluster.ip_hash, 12, 8)}
                                </span>
                              </td>
                              <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-amber-300">
                                {formatNumber(cluster.user_count)}
                              </td>
                              <td className="px-5 py-3.5 font-mono tabular-nums text-slate-400">
                                {formatDateTime(cluster.last_seen_at)}
                              </td>
                              <td className="px-5 py-3.5">
                                <div className="flex flex-wrap gap-1.5">
                                  {(cluster.users ?? []).map((u) => (
                                    <Link
                                      key={u.id}
                                      to={`/users?q=${encodeURIComponent(getClusterUserSearchQuery(u))}`}
                                      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                                        u.status === 'suspended'
                                          ? 'border-red-500/30 bg-red-500/10 text-red-300'
                                          : 'border-slate-700 bg-[#060913] text-slate-200 hover:border-blue-500/50 hover:text-sky-300'
                                      }`}
                                    >
                                      <span>
                                        {u.username
                                          ? `@${u.username}`
                                          : u.first_name
                                            ? u.first_name
                                            : u.telegram_id
                                              ? `TG:${u.telegram_id}`
                                              : truncateMiddle(u.id, 6, 4)}
                                      </span>
                                      {u.last_country_code ? (
                                        <span className="text-[10px] text-slate-400">
                                          {u.last_country_code}
                                        </span>
                                      ) : null}
                                      {typeof u.wallet_balance === 'number' ? (
                                        <span className="text-[10px] text-emerald-300">
                                          {formatUsd(u.wallet_balance, 2)}
                                        </span>
                                      ) : null}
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
                                          label: `Shared IP (${truncateMiddle(cluster.ip_hash, 10, 6)})`,
                                          userIds: targetIds,
                                          users: cluster.users ?? [],
                                          contextSummary: `${cluster.user_count} accounts observed sharing IP hash ${truncateMiddle(cluster.ip_hash, 12, 8)}`,
                                        },
                                        `Multi-account clustering on shared IP ${truncateMiddle(cluster.ip_hash, 10, 6)}`,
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
            </div>
          ) : null}

          {/* TAB 2: Advertiser Collusion & Abuse */}
          {radarTab === 'advertisers' ? (
            <div className="space-y-6">
              {/* 2A. Advertiser-Worker Collusion */}
              <div className="fintech-card overflow-hidden rounded-xl">
                <div className="flex items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-red-400" />
                    <h2 className="text-sm font-semibold text-slate-100">
                      Advertiser–Worker Collusion Signals
                    </h2>
                  </div>
                  <span className="text-xs text-slate-400">
                    Self-tasking, referral loops, and concentrated submission payout rings
                  </span>
                </div>

                {radarLoading ? (
                  <TableSkeleton rows={4} cols={6} />
                ) : (radar.advertiserWorkerCollusion ?? []).length === 0 ? (
                  <div className="px-5 py-10 text-center text-xs text-slate-400">
                    No advertiser-worker collusion signals detected.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                        <tr>
                          <th className="px-5 py-3">Advertiser</th>
                          <th className="px-5 py-3">Worker</th>
                          <th className="px-5 py-3">Collusion Type</th>
                          <th className="px-5 py-3 text-right">Submissions</th>
                          <th className="px-5 py-3 text-right">Total Earned</th>
                          <th className="px-5 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {(radar.advertiserWorkerCollusion ?? []).map((item) => {
                          const advQuery = getEntitySearchQuery(
                            item.advertiser_username,
                            item.advertiser_telegram_id,
                            item.advertiser_id,
                          );
                          const workerQuery = getEntitySearchQuery(
                            item.worker_username,
                            item.worker_telegram_id,
                            item.worker_id,
                          );
                          const advLabel = item.advertiser_username
                            ? `@${item.advertiser_username}`
                            : item.advertiser_telegram_id
                              ? `TG:${item.advertiser_telegram_id}`
                              : truncateMiddle(item.advertiser_id, 6, 4);
                          return (
                            <tr
                              key={`${item.advertiser_id}-${item.worker_id}-${item.collusion_type}`}
                              className="hover:bg-slate-800/30"
                            >
                              <td className="px-5 py-3.5">
                                <Link
                                  to={`/advertisers?q=${encodeURIComponent(advQuery)}`}
                                  className="font-medium text-sky-300 hover:underline"
                                >
                                  {advLabel}
                                </Link>
                                {item.advertiser_telegram_id ? (
                                  <div className="font-mono text-[11px] text-slate-400">
                                    TG: {item.advertiser_telegram_id}
                                  </div>
                                ) : null}
                              </td>
                              <td className="px-5 py-3.5">
                                <Link
                                  to={`/users?q=${encodeURIComponent(workerQuery)}`}
                                  className="font-medium text-sky-300 hover:underline"
                                >
                                  {item.worker_username
                                    ? `@${item.worker_username}`
                                    : item.worker_telegram_id
                                      ? `TG:${item.worker_telegram_id}`
                                      : truncateMiddle(item.worker_id, 6, 4)}
                                </Link>
                                <div className="mt-0.5 flex items-center gap-2 font-mono text-[11px] text-slate-400">
                                  {item.worker_telegram_id ? (
                                    <span>TG: {item.worker_telegram_id}</span>
                                  ) : null}
                                  {item.worker_status ? (
                                    <span
                                      className={
                                        item.worker_status === 'suspended'
                                          ? 'text-red-400'
                                          : 'text-slate-400'
                                      }
                                    >
                                      ({item.worker_status})
                                    </span>
                                  ) : null}
                                </div>
                              </td>
                              <td className="px-5 py-3.5">
                                <StatusBadge status={item.collusion_type} />
                              </td>
                              <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-amber-300">
                                {formatNumber(item.submission_count)}
                              </td>
                              <td className="px-5 py-3.5 text-right">
                                <div className="font-mono font-semibold tabular-nums text-slate-100">
                                  {formatUsd(item.total_earned_usd)}
                                </div>
                                <div className="font-mono text-[10px] text-slate-400">
                                  {formatUsdAsCoins(item.total_earned_usd)}
                                </div>
                              </td>
                              <td className="px-5 py-3.5 text-right">
                                <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                  <Link
                                    to={`/advertisers?q=${encodeURIComponent(advQuery)}`}
                                    className="rounded-md border border-slate-700 bg-[#060913] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-blue-500/50 hover:text-sky-300"
                                  >
                                    Inspect Advertiser
                                  </Link>
                                  {canManageUsers ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openCascadeFreezeModal(
                                          {
                                            advertiserId: item.advertiser_id,
                                            label: advLabel,
                                            contextSummary: `Collusion signal (${item.collusion_type}) with worker ${workerQuery} across ${item.submission_count} submission(s) totaling ${formatUsd(item.total_earned_usd)}.`,
                                          },
                                          `Advertiser-worker collusion (${item.collusion_type}) detected on Fraud Radar`,
                                        )
                                      }
                                      className="inline-flex items-center gap-1 rounded-md border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-300 hover:bg-red-500/20"
                                    >
                                      <Snowflake className="h-3 w-3" />
                                      <span>Cascade Freeze</span>
                                    </button>
                                  ) : null}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* 2B. High Rejection Advertisers */}
              <div className="fintech-card overflow-hidden rounded-xl">
                <div className="flex items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-400" />
                    <h2 className="text-sm font-semibold text-slate-100">
                      High Rejection Rate Advertisers
                    </h2>
                  </div>
                  <span className="text-xs text-slate-400">
                    Advertisers rejecting an abnormally high share of worker submissions
                  </span>
                </div>

                {radarLoading ? (
                  <TableSkeleton rows={4} cols={6} />
                ) : (radar.highRejectionAdvertisers ?? []).length === 0 ? (
                  <div className="px-5 py-10 text-center text-xs text-slate-400">
                    No high-rejection advertisers detected.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                        <tr>
                          <th className="px-5 py-3">Advertiser</th>
                          <th className="px-5 py-3">Status</th>
                          <th className="px-5 py-3">Fraud Flags</th>
                          <th className="px-5 py-3 text-right">Rejected / Reviewed</th>
                          <th className="px-5 py-3 text-right">Rejection Rate</th>
                          <th className="px-5 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {(radar.highRejectionAdvertisers ?? []).map((adv) => {
                          const advQuery = getEntitySearchQuery(
                            adv.username,
                            adv.telegram_id,
                            adv.advertiser_id,
                          );
                          const advLabel = adv.username
                            ? `@${adv.username}`
                            : adv.first_name || `TG:${adv.telegram_id ?? adv.advertiser_id}`;
                          const flags = getFraudFlagCount(adv.fraud_flags);
                          return (
                            <tr key={adv.advertiser_id} className="hover:bg-slate-800/30">
                              <td className="px-5 py-3.5">
                                <Link
                                  to={`/advertisers?q=${encodeURIComponent(advQuery)}`}
                                  className="font-medium text-sky-300 hover:underline"
                                >
                                  {advLabel}
                                </Link>
                                <div className="font-mono text-[11px] text-slate-400">
                                  TG: {adv.telegram_id ?? '—'}
                                </div>
                              </td>
                              <td className="px-5 py-3.5">
                                <StatusBadge status={adv.status || 'active'} />
                              </td>
                              <td className="px-5 py-3.5 font-mono tabular-nums">
                                {flags > 0 ? (
                                  <span className="font-semibold text-amber-300">
                                    {flags} {flags === 1 ? 'Flag' : 'Flags'}
                                  </span>
                                ) : (
                                  <span className="text-slate-500">0</span>
                                )}
                              </td>
                              <td className="px-5 py-3.5 text-right font-mono tabular-nums text-slate-200">
                                {formatNumber(adv.rejected_count)} /{' '}
                                {formatNumber(adv.total_reviewed)}
                              </td>
                              <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-red-300">
                                {formatPercent(adv.rejection_rate_percent)}
                              </td>
                              <td className="px-5 py-3.5 text-right">
                                <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                  <Link
                                    to={`/advertisers?q=${encodeURIComponent(advQuery)}`}
                                    className="rounded-md border border-slate-700 bg-[#060913] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-blue-500/50 hover:text-sky-300"
                                  >
                                    Inspect Advertiser
                                  </Link>
                                  {canManageUsers && adv.status !== 'suspended' ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openCascadeFreezeModal(
                                          {
                                            advertiserId: adv.advertiser_id,
                                            label: advLabel,
                                            contextSummary: `${formatPercent(adv.rejection_rate_percent)} rejection rate (${adv.rejected_count}/${adv.total_reviewed} submissions rejected, ${flags} fraud flag(s)).`,
                                          },
                                          `Abusive rejection rate (${formatPercent(adv.rejection_rate_percent)}) on worker submissions`,
                                        )
                                      }
                                      className="inline-flex items-center gap-1 rounded-md border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-300 hover:bg-red-500/20"
                                    >
                                      <Snowflake className="h-3 w-3" />
                                      <span>Cascade Freeze</span>
                                    </button>
                                  ) : null}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* 2C. Flagged Advertisers */}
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
                  <TableSkeleton rows={3} cols={6} />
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
                          <th className="px-5 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {radar.flaggedAdvertisers.map((adv) => {
                          const flagCount = getFraudFlagCount(adv.fraud_flags);
                          const advQuery = getEntitySearchQuery(
                            adv.username,
                            adv.telegram_id,
                            adv.id,
                          );
                          const advLabel = adv.username
                            ? `@${adv.username}`
                            : adv.first_name || 'Advertiser';
                          return (
                            <tr key={adv.id} className="hover:bg-slate-800/30">
                              <td className="px-5 py-3.5">
                                <Link
                                  to={`/advertisers?q=${encodeURIComponent(advQuery)}`}
                                  className="font-medium text-sky-300 hover:underline"
                                >
                                  {advLabel}
                                </Link>
                                <div className="font-mono text-[11px] text-slate-400">
                                  TG: {adv.telegram_id}
                                </div>
                              </td>
                              <td className="px-5 py-3.5">
                                <StatusBadge status={adv.status} />
                              </td>
                              <td className="px-5 py-3.5">
                                {flagCount > 0 ? (
                                  <span className="font-mono text-xs font-semibold tabular-nums text-amber-300">
                                    {flagCount} {flagCount === 1 ? 'Flag' : 'Flags'}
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
                              <td className="px-5 py-3.5 text-right">
                                <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                  <Link
                                    to={`/advertisers?q=${encodeURIComponent(advQuery)}`}
                                    className="rounded-md border border-slate-700 bg-[#060913] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-blue-500/50 hover:text-sky-300"
                                  >
                                    Inspect Advertiser
                                  </Link>
                                  {canManageUsers && adv.status !== 'suspended' ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openCascadeFreezeModal(
                                          {
                                            advertiserId: adv.id,
                                            label: advLabel,
                                            contextSummary:
                                              adv.suspicion_note ||
                                              `${flagCount} fraud flag(s) recorded on advertiser account.`,
                                          },
                                          adv.suspicion_note ||
                                            'Flagged advertiser escalation — cascade freeze',
                                        )
                                      }
                                      className="inline-flex items-center gap-1 rounded-md border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-300 hover:bg-red-500/20"
                                    >
                                      <Snowflake className="h-3 w-3" />
                                      <span>Cascade Freeze</span>
                                    </button>
                                  ) : null}
                                </div>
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
          ) : null}

          {/* TAB 3: Worker Velocity & Proofs */}
          {radarTab === 'workers' ? (
            <div className="space-y-6">
              {/* 3A. Suspicious Workers */}
              <div className="fintech-card overflow-hidden rounded-xl">
                <div className="flex items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-amber-400" />
                    <h2 className="text-sm font-semibold text-slate-100">
                      Suspicious Workers (Velocity & VPN Blocks)
                    </h2>
                  </div>
                  <span className="text-xs text-slate-400">
                    High 24h submission velocity, cumulative rejections, or repeated VPN blocks
                  </span>
                </div>

                {radarLoading ? (
                  <TableSkeleton rows={4} cols={7} />
                ) : (radar.suspiciousWorkers ?? []).length === 0 ? (
                  <div className="px-5 py-10 text-center text-xs text-slate-400">
                    No suspicious worker velocity alerts detected.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                        <tr>
                          <th className="px-5 py-3">Worker</th>
                          <th className="px-5 py-3">Status</th>
                          <th className="px-5 py-3 text-right">Wallet Balance</th>
                          <th className="px-5 py-3 text-right">24h Submissions</th>
                          <th className="px-5 py-3 text-right">Rejected Total</th>
                          <th className="px-5 py-3 text-right">7d VPN Blocks</th>
                          <th className="px-5 py-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {(radar.suspiciousWorkers ?? []).map((w) => {
                          const query = getEntitySearchQuery(w.username, w.telegram_id, w.user_id);
                          return (
                            <tr key={w.user_id} className="hover:bg-slate-800/30">
                              <td className="px-5 py-3.5">
                                <Link
                                  to={`/users?q=${encodeURIComponent(query)}`}
                                  className="font-medium text-sky-300 hover:underline"
                                >
                                  {w.username
                                    ? `@${w.username}`
                                    : w.first_name || truncateMiddle(w.user_id, 6, 4)}
                                </Link>
                                <div className="font-mono text-[11px] text-slate-400">
                                  TG: {w.telegram_id ?? '—'}
                                </div>
                              </td>
                              <td className="px-5 py-3.5">
                                <StatusBadge status={w.status || 'active'} />
                              </td>
                              <td className="px-5 py-3.5 text-right">
                                <div className="font-mono font-semibold tabular-nums text-slate-100">
                                  {formatUsd(w.wallet_balance ?? 0, 2)}
                                </div>
                                <div className="font-mono text-[10px] text-slate-400">
                                  {formatUsdAsCoins(w.wallet_balance ?? 0)}
                                </div>
                              </td>
                              <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-amber-300">
                                {formatNumber(w.submitted_24h)}
                              </td>
                              <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-red-300">
                                {formatNumber(w.rejected_total)}
                              </td>
                              <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-sky-300">
                                {formatNumber(w.vpn_blocks_7d)}
                              </td>
                              <td className="px-5 py-3.5 text-right">
                                <Link
                                  to={`/users?q=${encodeURIComponent(query)}`}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#060913] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-blue-500/50 hover:text-sky-300"
                                >
                                  <span>Inspect User</span>
                                </Link>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* 3B. Reused Proof Hashes */}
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
            </div>
          ) : null}

          {/* TAB 4: Suspicious Work URLs & IP Cache */}
          {radarTab === 'urls_ip' ? (
            <div className="space-y-6">
              {/* 4A. Suspicious Work URLs */}
              <div className="fintech-card overflow-hidden rounded-xl">
                <div className="flex items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <Link2Off className="h-4 w-4 text-red-400" />
                    <h2 className="text-sm font-semibold text-slate-100">
                      Suspicious Task & Campaign Target URLs
                    </h2>
                  </div>
                  <span className="text-xs text-slate-400">
                    Raw IP links or obfuscated URL shorteners requiring review
                  </span>
                </div>

                {radarLoading ? (
                  <TableSkeleton rows={4} cols={7} />
                ) : (radar.suspiciousWorkUrls ?? []).length === 0 ? (
                  <div className="px-5 py-10 text-center text-xs text-slate-400">
                    No suspicious task target URLs flagged.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                        <tr>
                          <th className="px-5 py-3">Task</th>
                          <th className="px-5 py-3">Target URL</th>
                          <th className="px-5 py-3 text-right">Reward</th>
                          <th className="px-5 py-3">Risk Signal</th>
                          <th className="px-5 py-3">Status</th>
                          <th className="px-5 py-3">Created</th>
                          <th className="px-5 py-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {(radar.suspiciousWorkUrls ?? []).map((item) => {
                          const coins = getTaskRewardCoins({
                            reward_coins: item.reward_coins,
                            reward: item.reward,
                          });
                          return (
                            <tr key={item.task_id} className="hover:bg-slate-800/30">
                              <td className="px-5 py-3.5">
                                <div className="font-medium text-slate-100">{item.title}</div>
                                <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                                  {item.source_type || 'platform'} · {truncateMiddle(item.task_id, 8, 4)}
                                </div>
                              </td>
                              <td className="max-w-xs px-5 py-3.5">
                                {isSafeHttpUrl(item.target_url) ? (
                                  <a
                                    href={item.target_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex max-w-xs items-center gap-1 truncate font-mono text-[11px] text-sky-300 hover:underline"
                                    title={item.target_url}
                                  >
                                    <span className="truncate">{item.target_url}</span>
                                    <ExternalLink className="h-3 w-3 shrink-0" />
                                  </a>
                                ) : (
                                  <span className="font-mono text-[11px] text-slate-300">
                                    {item.target_url}
                                  </span>
                                )}
                              </td>
                              <td className="px-5 py-3.5 text-right">
                                <div className="font-mono font-semibold tabular-nums text-emerald-400">
                                  {formatCoins(coins)}
                                </div>
                                <div className="font-mono text-[10px] text-slate-400">
                                  {formatUsd(item.reward)}
                                </div>
                              </td>
                              <td className="px-5 py-3.5">
                                <StatusBadge status={item.risk_reason} />
                              </td>
                              <td className="px-5 py-3.5">
                                <StatusBadge status={item.status} />
                              </td>
                              <td className="px-5 py-3.5 font-mono tabular-nums text-slate-400">
                                {formatDateTime(item.created_at)}
                              </td>
                              <td className="px-5 py-3.5 text-right">
                                {canManageTasks ? (
                                  <button
                                    type="button"
                                    disabled={
                                      item.status === 'paused' ||
                                      item.status === 'archived' ||
                                      pausingTaskId === item.task_id
                                    }
                                    onClick={() => void handlePauseSuspiciousTask(item)}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300 transition-colors hover:bg-amber-500/20 disabled:opacity-40"
                                  >
                                    <PauseCircle className="h-3.5 w-3.5" />
                                    <span>
                                      {pausingTaskId === item.task_id
                                        ? 'Pausing...'
                                        : item.status === 'paused'
                                          ? 'Paused'
                                          : 'Pause Task'}
                                    </span>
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

              {/* 4B. Flagged IP Risk Cache */}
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
          ) : null}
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

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#060913] px-3.5 py-2.5 text-xs">
              <div>
                <p className="font-medium text-slate-200">Allow Appeal</p>
                <p className="text-[11px] text-slate-400">
                  Permit suspended users in this cluster to submit an appeal review request.
                </p>
              </div>
              <input
                type="checkbox"
                checked={clusterAppealAllowed}
                onChange={(e) => setClusterAppealAllowed(e.target.checked)}
                className="h-4 w-4 shrink-0 accent-blue-600"
              />
            </label>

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

      {/* Cascade Freeze Advertiser Confirmation Modal */}
      <Modal
        open={Boolean(freezeTarget)}
        title="Cascade Freeze Advertiser"
        subtitle={freezeTarget?.label}
        onClose={() => {
          if (!freezingAdvertiser) {
            setFreezeTarget(null);
            setFreezeError(null);
          }
        }}
        busy={freezingAdvertiser}
      >
        {freezeTarget ? (
          <form onSubmit={(e) => void handleCascadeFreezeConfirm(e)} className="space-y-4">
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-200">
              <div className="flex items-start gap-2.5">
                <Snowflake className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <div>
                  <p className="font-semibold text-red-100">
                    Freeze {freezeTarget.label} and cascade-pause all linked campaigns?
                  </p>
                  <p className="mt-1 text-red-200/90">{freezeTarget.contextSummary}</p>
                </div>
              </div>
            </div>

            <div>
              <label
                htmlFor="cascade-freeze-reason"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Enforcement Reason <span className="text-red-400">*</span>
              </label>
              <textarea
                id="cascade-freeze-reason"
                required
                rows={3}
                value={freezeReason}
                onChange={(e) => {
                  setFreezeReason(e.target.value);
                  if (freezeError) setFreezeError(null);
                }}
                placeholder="Explain the advertiser abuse or collusion evidence (min 3 chars)..."
                className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            {freezeError ? (
              <div className="rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-300">
                {freezeError}
              </div>
            ) : null}

            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                disabled={freezingAdvertiser}
                onClick={() => {
                  setFreezeTarget(null);
                  setFreezeError(null);
                }}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={freezingAdvertiser}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
              >
                <Snowflake className="h-3.5 w-3.5" />
                <span>{freezingAdvertiser ? 'Freezing...' : 'Confirm Cascade Freeze'}</span>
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

