import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  Coins,
  Download,
  Eye,
  ExternalLink,
  Image as ImageIcon,
  Layers,
  Megaphone,
  Pause,
  Play,
  Receipt,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Webhook,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { adminApi } from '../lib/adminApi';
import {
  canAccessRoute,
  getVisibleAdvertiserTabs,
  hasPermission,
  type AdvertiserTabId,
} from '../lib/rbac';
import {
  buildCsvContent,
  formatCoins,
  formatDateTime,
  formatNumber,
  formatUsd,
  getAdvertiserWalletMetrics,
  getFraudFlagCount,
  isImageUrl,
  isSafeHttpUrl,
  triggerCsvDownload,
  truncateMiddle,
  usdToCoins,
} from '../lib/formatters';
import { AccessDenied } from '../components/ui/AccessDenied';
import { AdvertiserDepositGatewaysCard } from '../components/advertisers/AdvertiserDepositGatewaysCard';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Pagination } from '../components/ui/Pagination';
import { Modal } from '../components/ui/Modal';
import { TableSkeleton } from '../components/ui/Skeletons';
import type {
  AdvertiserAnalytics,
  AdvertiserCampaignRecord,
  AdvertiserCampaignStatus,
  AdvertiserDetailsResponse,
  AdvertiserRecord,
  AdvertiserReviewLog,
  AdvertiserStatus,
  AdvertiserSubmissionRecord,
  DepositInvoice,
  PaymentReconciliationLog,
  PaymentWebhookLog,
} from '../types/admin';

type AdvertiserDetailTab = 'overview' | 'ledger' | 'invoices' | 'campaigns' | 'notifications';

const TAB_LABELS: Record<AdvertiserTabId, string> = {
  advertisers: 'Advertisers',
  campaigns: 'Campaigns',
  deposits: 'Deposits & Reconciliations',
  submissions: 'Submission Oversight',
  webhooks: 'Payment Webhooks',
};

export function AdvertisersPage() {
  const { admin } = useAuth();
  const { pushToast } = useToast();

  const canAccessPage = canAccessRoute(admin?.role, '/advertisers');
  const canViewDashboard = hasPermission(admin?.role, 'view_dashboard');
  const canManageSettings = hasPermission(admin?.role, 'manage_settings');
  const canManageBalances = hasPermission(admin?.role, 'manage_balances');
  const visibleTabs = useMemo(() => getVisibleAdvertiserTabs(admin?.role), [admin?.role]);
  const canAdvTab = visibleTabs.includes('advertisers');
  const canCampTab = visibleTabs.includes('campaigns');
  const canDepTab = visibleTabs.includes('deposits');
  const canSubTab = visibleTabs.includes('submissions');
  const canWebhookTab = visibleTabs.includes('webhooks');
  const defaultTab: AdvertiserTabId = visibleTabs[0] ?? 'advertisers';

  const [activeTab, setActiveTab] = useState<AdvertiserTabId>(defaultTab);

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.includes(activeTab)) {
      setActiveTab(visibleTabs[0]);
    }
  }, [visibleTabs, activeTab]);

  // Analytics KPIs
  const [analytics, setAnalytics] = useState<AdvertiserAnalytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);

  // 1. Advertisers list
  const [advSearchInput, setAdvSearchInput] = useState('');
  const [advSearch, setAdvSearch] = useState('');
  const [advStatusFilter, setAdvStatusFilter] = useState<'all' | AdvertiserStatus>('all');
  const [advPage, setAdvPage] = useState(1);
  const advLimit = 20;
  const [advertisers, setAdvertisers] = useState<AdvertiserRecord[]>([]);
  const [advTotal, setAdvTotal] = useState(0);
  const [advLoading, setAdvLoading] = useState(false);

  // Advertiser status modal
  const [advStatusTarget, setAdvStatusTarget] = useState<{
    advertiser: AdvertiserRecord;
    nextStatus: AdvertiserStatus;
  } | null>(null);
  const [advStatusReason, setAdvStatusReason] = useState('');
  const [updatingAdvStatus, setUpdatingAdvStatus] = useState(false);

  // Advertiser details modal
  const [detailAdvertiser, setDetailAdvertiser] = useState<AdvertiserRecord | null>(null);
  const [detailData, setDetailData] = useState<AdvertiserDetailsResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<AdvertiserDetailTab>('overview');

  // 2. Campaigns
  const [campStatusFilter, setCampStatusFilter] = useState<'all' | AdvertiserCampaignStatus>('all');
  const [campaigns, setCampaigns] = useState<AdvertiserCampaignRecord[]>([]);
  const [campLoading, setCampLoading] = useState(false);
  const [campModerationTarget, setCampModerationTarget] = useState<{
    campaign: AdvertiserCampaignRecord;
    nextStatus: 'active' | 'paused' | 'cancelled' | 'suspended';
  } | null>(null);
  const [campReason, setCampReason] = useState('');
  const [updatingCampaign, setUpdatingCampaign] = useState(false);

  const canRunSlaCheck = hasPermission(admin?.role, 'manage_tasks');

  // 3. Deposits & Reconciliations
  const [depProviderFilter, setDepProviderFilter] = useState<'all' | 'nowpayments' | 'faucetpay'>(
    'all',
  );
  const [depStatusFilter, setDepStatusFilter] = useState<string>('all');
  const [invoices, setInvoices] = useState<DepositInvoice[]>([]);
  const [reconciliations, setReconciliations] = useState<PaymentReconciliationLog[]>([]);
  const [depLoading, setDepLoading] = useState(false);

  // Reconciliation resolve/dismiss modal
  const [recActionTarget, setRecActionTarget] = useState<{
    log: PaymentReconciliationLog;
    policyAction: 'credit_received' | 'dismiss';
  } | null>(null);
  const [recCreditUsd, setRecCreditUsd] = useState('');
  const [recNote, setRecNote] = useState('');
  const [resolvingRec, setResolvingRec] = useState(false);

  // 4. Submission Oversight
  const [advSubmissions, setAdvSubmissions] = useState<AdvertiserSubmissionRecord[]>([]);
  const [advReviews, setAdvReviews] = useState<AdvertiserReviewLog[]>([]);
  const [slaHours, setSlaHours] = useState<number>(72);
  const [stalePendingCount, setStalePendingCount] = useState<number>(0);
  const [runningSlaCheck, setRunningSlaCheck] = useState(false);
  const [subOversightLoading, setSubOversightLoading] = useState(false);
  const [selectedAdvSub, setSelectedAdvSub] = useState<AdvertiserSubmissionRecord | null>(null);
  const [brokenProofImgs, setBrokenProofImgs] = useState<Record<string, boolean>>({});

  // 5. Payment Webhooks
  const [webhookLogs, setWebhookLogs] = useState<PaymentWebhookLog[]>([]);
  const [webhookLoading, setWebhookLoading] = useState(false);

  const loadAnalytics = useCallback(async () => {
    if (!canViewDashboard) return;
    setAnalyticsLoading(true);
    try {
      const res = await adminApi.getAdvertiserAnalytics();
      setAnalytics(res.analytics);
    } catch {
      // Soft fallback if KPI endpoint fails independently
    } finally {
      setAnalyticsLoading(false);
    }
  }, [canViewDashboard]);

  const loadAdvertisers = useCallback(async () => {
    if (!canAdvTab) return;
    setAdvLoading(true);
    try {
      const res = await adminApi.getAdvertisers({
        page: advPage,
        limit: advLimit,
        status: advStatusFilter,
        search: advSearch || undefined,
      });
      setAdvertisers(res.advertisers ?? []);
      setAdvTotal(res.total ?? 0);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load advertisers',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setAdvLoading(false);
    }
  }, [canAdvTab, advPage, advStatusFilter, advSearch, pushToast]);

  const loadCampaigns = useCallback(async () => {
    if (!canCampTab) return;
    setCampLoading(true);
    try {
      const res = await adminApi.getAdvertiserCampaigns({ status: campStatusFilter });
      setCampaigns(res.campaigns ?? []);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load campaigns',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setCampLoading(false);
    }
  }, [canCampTab, campStatusFilter, pushToast]);

  const loadDeposits = useCallback(async () => {
    if (!canDepTab) return;
    setDepLoading(true);
    try {
      const res = await adminApi.getAdvertiserDeposits({
        provider: depProviderFilter,
        status: depStatusFilter === 'all' ? undefined : depStatusFilter,
      });
      setInvoices(res.invoices ?? []);
      setReconciliations(res.reconciliations ?? []);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load deposits',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDepLoading(false);
    }
  }, [canDepTab, depProviderFilter, depStatusFilter, pushToast]);

  const loadSubmissionOversight = useCallback(async () => {
    if (!canSubTab) return;
    setSubOversightLoading(true);
    try {
      const res = await adminApi.getAdvertiserSubmissions();
      const list = res.submissions ?? [];
      setAdvSubmissions(list);
      setAdvReviews(res.reviews ?? []);
      if (typeof res.slaHours === 'number' && res.slaHours > 0) {
        setSlaHours(res.slaHours);
      }
      if (typeof res.stalePendingSubmissions === 'number') {
        setStalePendingCount(res.stalePendingSubmissions);
      } else {
        setStalePendingCount(list.filter((s) => s.status === 'pending' && s.sla_overdue).length);
      }
      if (list.length > 0) {
        setSelectedAdvSub((prev) => list.find((item) => item.id === prev?.id) ?? list[0]);
      } else {
        setSelectedAdvSub(null);
      }
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load advertiser submissions',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubOversightLoading(false);
    }
  }, [canSubTab, pushToast]);

  const loadWebhookLogs = useCallback(async () => {
    if (!canWebhookTab) return;
    setWebhookLoading(true);
    try {
      const res = await adminApi.getPaymentWebhookLogs();
      setWebhookLogs(res.webhookLogs ?? []);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load webhook logs',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setWebhookLoading(false);
    }
  }, [canWebhookTab, pushToast]);

  useEffect(() => {
    if (canAccessPage) {
      void loadAnalytics();
    }
  }, [canAccessPage, loadAnalytics]);

  useEffect(() => {
    if (!canAccessPage) return;
    if (activeTab === 'advertisers') void loadAdvertisers();
    else if (activeTab === 'campaigns') void loadCampaigns();
    else if (activeTab === 'deposits') void loadDeposits();
    else if (activeTab === 'submissions') void loadSubmissionOversight();
    else if (activeTab === 'webhooks') void loadWebhookLogs();
  }, [
    canAccessPage,
    activeTab,
    loadAdvertisers,
    loadCampaigns,
    loadDeposits,
    loadSubmissionOversight,
    loadWebhookLogs,
  ]);

  if (!canAccessPage || visibleTabs.length === 0) {
    return <AccessDenied role={admin?.role} required="Advertiser Ecosystem Operations" />;
  }

  async function openAdvertiserDetails(adv: AdvertiserRecord) {
    setDetailAdvertiser(adv);
    setDetailData(null);
    setDetailError(null);
    setDetailTab('overview');
    setDetailLoading(true);
    try {
      const res = await adminApi.getAdvertiserDetails({ advertiserId: adv.id });
      setDetailData(res);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load advertiser details.';
      setDetailError(message);
      pushToast({
        variant: 'error',
        title: 'Failed to load advertiser details',
        description: message,
      });
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleConfirmAdvertiserStatus(e: React.FormEvent) {
    e.preventDefault();
    if (!advStatusTarget || updatingAdvStatus) return;
    const { advertiser, nextStatus } = advStatusTarget;
    if (nextStatus === 'suspended' && advStatusReason.trim().length < 3) {
      pushToast({
        variant: 'error',
        title: 'Audit reason required',
        description: 'Provide a clear reason when suspending an advertiser account.',
      });
      return;
    }

    setUpdatingAdvStatus(true);
    try {
      await adminApi.updateAdvertiserStatus({
        advertiserId: advertiser.id,
        status: nextStatus,
        reason: advStatusReason.trim() || undefined,
      });
      pushToast({
        variant: 'success',
        title: `Advertiser ${nextStatus.replace('_', ' ')}`,
        description: advertiser.username ? `@${advertiser.username}` : advertiser.id,
      });
      setAdvStatusTarget(null);
      setAdvStatusReason('');
      await Promise.all([loadAdvertisers(), loadAnalytics()]);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Status update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setUpdatingAdvStatus(false);
    }
  }

  async function handleConfirmCampaignStatus(e: React.FormEvent) {
    e.preventDefault();
    if (!campModerationTarget || updatingCampaign) return;
    const { campaign, nextStatus } = campModerationTarget;

    if ((nextStatus === 'cancelled' || nextStatus === 'suspended') && campReason.trim().length < 3) {
      pushToast({
        variant: 'error',
        title: 'Moderation reason required',
        description: 'Enter at least 3 characters explaining the cancellation or suspension.',
      });
      return;
    }

    setUpdatingCampaign(true);
    try {
      const res = await adminApi.updateAdvertiserCampaignStatus({
        campaignId: campaign.id,
        status: nextStatus,
        reason: campReason.trim() || undefined,
      });
      const refundedText =
        typeof res.refunded_amount === 'number' && res.refunded_amount > 0
          ? ` Refunded ${formatUsd(res.refunded_amount)} (${formatCoins(usdToCoins(res.refunded_amount))}) to advertiser wallet.`
          : '';
      pushToast({
        variant: 'success',
        title: `Campaign ${nextStatus}`,
        description: `${campaign.title || campaign.task?.title || campaign.id} updated.${refundedText}`,
      });
      setCampModerationTarget(null);
      setCampReason('');
      await Promise.all([loadCampaigns(), loadAnalytics()]);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Campaign moderation failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setUpdatingCampaign(false);
    }
  }

  function handleExportAdvertisersCsv() {
    if (advertisers.length === 0) {
      pushToast({
        variant: 'info',
        title: 'Nothing to export',
        description: 'No advertiser rows are currently loaded.',
      });
      return;
    }

    const headers = [
      'id',
      'telegram_id',
      'username',
      'first_name',
      'last_name',
      'status',
      'fraud_flags',
      'suspicion_note',
      'available_balance_usd',
      'reserved_balance_usd',
      'total_deposited_usd',
      'total_spent_usd',
      'created_at',
    ];

    const rows = advertisers.map((adv) => {
      const wallet = getAdvertiserWalletMetrics(adv.wallet);
      return [
        adv.id,
        adv.telegram_id ?? '',
        adv.username ? `@${adv.username}` : '',
        adv.first_name ?? '',
        adv.last_name ?? '',
        adv.status,
        getFraudFlagCount(adv.fraud_flags),
        adv.suspicion_note ?? '',
        wallet.available_balance,
        wallet.reserved_balance,
        wallet.total_deposited,
        wallet.total_spent,
        adv.created_at,
      ];
    });

    const csv = buildCsvContent(headers, rows);
    triggerCsvDownload('advertisers.csv', csv);
  }

  async function handleConfirmReconciliation(e: React.FormEvent) {
    e.preventDefault();
    if (!recActionTarget || resolvingRec) return;

    const { log, policyAction } = recActionTarget;
    let parsedCreditUsd: number | undefined;
    if (policyAction === 'credit_received') {
      const num = Number.parseFloat(recCreditUsd);
      if (!Number.isFinite(num) || num <= 0) {
        pushToast({
          variant: 'error',
          title: 'Invalid credit amount',
          description: 'Enter a confirmed USD amount greater than $0.00.',
        });
        return;
      }
      parsedCreditUsd = num;
    }

    setResolvingRec(true);
    try {
      await adminApi.resolveDepositDiscrepancy({
        logId: log.id,
        policyAction,
        ...(parsedCreditUsd !== undefined ? { creditUsd: parsedCreditUsd } : {}),
        note: recNote.trim() || undefined,
      });
      pushToast({
        variant: 'success',
        title:
          policyAction === 'credit_received'
            ? 'Deposit discrepancy credited & resolved'
            : 'Deposit discrepancy dismissed',
        description:
          policyAction === 'credit_received' && parsedCreditUsd !== undefined
            ? `Credited ${formatUsd(parsedCreditUsd)} to advertiser wallet.`
            : undefined,
      });
      setRecActionTarget(null);
      setRecCreditUsd('');
      setRecNote('');
      await Promise.all([loadDeposits(), loadAnalytics()]);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Reconciliation action failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setResolvingRec(false);
    }
  }

  async function handleRunSlaCheck() {
    if (!canRunSlaCheck || runningSlaCheck) return;
    setRunningSlaCheck(true);
    try {
      const res = await adminApi.runAdvertiserSlaAutoApprove();
      const count = res.processedCount ?? 0;
      pushToast({
        variant: 'success',
        title: '72h Auto-SLA Check Complete',
        description:
          res.message ||
          `Processed ${formatNumber(count)} overdue pending submission${count === 1 ? '' : 's'}.`,
      });
      await Promise.all([loadSubmissionOversight(), loadAnalytics()]);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to run 72h Auto-SLA check',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setRunningSlaCheck(false);
    }
  }

  const profileAdv = detailData?.advertiser ?? detailAdvertiser;
  const profileWallet = getAdvertiserWalletMetrics(detailData?.wallet ?? profileAdv?.wallet);

  const selectedProofRaw = selectedAdvSub?.proof_text || selectedAdvSub?.proof_data || '';
  const selectedProofSource =
    selectedAdvSub?.proof_signed_url || selectedAdvSub?.proof_url || selectedProofRaw;
  const showOversightImg =
    selectedAdvSub &&
    !brokenProofImgs[selectedAdvSub.id] &&
    (isImageUrl(selectedAdvSub.proof_signed_url) ||
      isImageUrl(selectedAdvSub.proof_url) ||
      isImageUrl(selectedProofRaw));
  const oversightImgUrl = isImageUrl(selectedAdvSub?.proof_signed_url)
    ? selectedAdvSub?.proof_signed_url
    : isImageUrl(selectedAdvSub?.proof_url)
      ? selectedAdvSub?.proof_url
      : isImageUrl(selectedProofRaw)
        ? selectedProofRaw
        : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-indigo-500/30 bg-indigo-500/15 text-indigo-300 shadow-[0_0_24px_rgba(99,102,241,0.18)]">
            <Megaphone className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-100">
              Advertiser Bot & Escrow Operations
            </h1>
            <p className="mt-0.5 text-sm text-slate-400">
              Oversee Telegram Advertiser Bot accounts, escrow-funded campaigns, crypto deposits,
              reconciliation alerts, and proof audit logs.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            void loadAnalytics();
            if (activeTab === 'advertisers') void loadAdvertisers();
            else if (activeTab === 'campaigns') void loadCampaigns();
            else if (activeTab === 'deposits') void loadDeposits();
            else if (activeTab === 'submissions') void loadSubmissionOversight();
            else if (activeTab === 'webhooks') void loadWebhookLogs();
          }}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-700 bg-[#0B1120] px-3.5 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh View</span>
        </button>
      </div>

      {/* Top KPI Cards */}
      {canViewDashboard ? (
        analyticsLoading && !analytics ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-800/50" />
            ))}
          </div>
        ) : analytics ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <div className="fintech-card rounded-xl p-4">
              <p className="text-xs text-slate-400">Total Advertisers</p>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-100">
                {formatNumber(analytics.totalAdvertisers)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">Registered bot sponsors</p>
            </div>

            <div className="fintech-card rounded-xl p-4">
              <p className="text-xs text-slate-400">Active Campaigns</p>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-sky-400">
                {formatNumber(analytics.activeCampaigns)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">Escrow-backed live jobs</p>
            </div>

            <div className="fintech-card rounded-xl p-4">
              <p className="text-xs text-slate-400">Total Deposited</p>
              <p className="mt-2 font-mono text-xl font-bold tabular-nums text-emerald-400">
                {formatUsd(analytics.totalDepositedUsd)}
              </p>
              <p className="mt-1 font-mono text-[11px] tabular-nums text-amber-300/90">
                {formatCoins(usdToCoins(analytics.totalDepositedUsd))}
              </p>
            </div>

            <div className="fintech-card rounded-xl p-4">
              <p className="text-xs text-slate-400">Escrow Reserved</p>
              <p className="mt-2 font-mono text-xl font-bold tabular-nums text-indigo-300">
                {formatUsd(analytics.totalReservedUsd)}
              </p>
              <p className="mt-1 font-mono text-[11px] tabular-nums text-amber-300/90">
                {formatCoins(usdToCoins(analytics.totalReservedUsd))}
              </p>
            </div>

            <div className="fintech-card rounded-xl p-4">
              <p className="text-xs text-slate-400">Available / Spent</p>
              <p className="mt-2 font-mono text-lg font-bold tabular-nums text-slate-100">
                {formatUsd(analytics.totalAvailableUsd)}
              </p>
              <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-400">
                Spent: {formatUsd(analytics.totalSpentUsd)} ({formatCoins(usdToCoins(analytics.totalSpentUsd))})
              </p>
            </div>

            <div
              className={`fintech-card rounded-xl p-4 ${
                analytics.unresolvedDiscrepancies > 0 ||
                (analytics.stalePendingSubmissions ?? stalePendingCount) > 0
                  ? 'border-amber-500/40 bg-amber-500/5'
                  : ''
              }`}
            >
              <p className="text-xs text-slate-400">Discrepancies / SLA</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <p
                  className={`font-mono text-2xl font-bold tabular-nums ${
                    analytics.unresolvedDiscrepancies > 0 ? 'text-amber-300' : 'text-emerald-400'
                  }`}
                >
                  {formatNumber(analytics.unresolvedDiscrepancies)}
                </p>
                {analytics.unresolvedDiscrepancies > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                    <AlertTriangle className="h-3 w-3" />
                    <span>Audit</span>
                  </span>
                ) : null}
                {(analytics.stalePendingSubmissions ?? stalePendingCount) > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/15 px-2 py-0.5 text-[10px] font-semibold text-red-300">
                    <Clock className="h-3 w-3" />
                    <span>
                      {formatNumber(analytics.stalePendingSubmissions ?? stalePendingCount)} Overdue ≥
                      {analytics.slaHours ?? slaHours}h
                    </span>
                  </span>
                ) : null}
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                Unresolved logs · {analytics.slaHours ?? slaHours}h SLA window
              </p>
            </div>
          </div>
        ) : null
      ) : null}

      {/* Tabbed Navigation */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#0B1120] p-1">
        {visibleTabs.map((tabId) => (
          <button
            key={tabId}
            type="button"
            onClick={() => setActiveTab(tabId)}
            className={`rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === tabId ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            {TAB_LABELS[tabId]}
          </button>
        ))}
      </div>

      {/* TAB 1: ADVERTISERS */}
      {activeTab === 'advertisers' && visibleTabs.includes('advertisers') ? (
        <div className="space-y-4">
          <div className="fintech-card flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5">
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#060913] p-1">
              {(['all', 'active', 'pending_review', 'suspended'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setAdvStatusFilter(st);
                    setAdvPage(1);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                    advStatusFilter === st
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {st.replace('_', ' ')}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setAdvPage(1);
                  setAdvSearch(advSearchInput.trim());
                }}
                className="flex items-center gap-2"
              >
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    aria-label="Search advertisers"
                    value={advSearchInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setAdvSearchInput(val);
                      if (!val.trim() && advSearch) {
                        setAdvSearch('');
                        setAdvPage(1);
                      }
                    }}
                    placeholder="Username, name, or TG ID"
                    className="h-9 w-60 rounded-lg border border-slate-800 bg-[#060913] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="h-9 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-500"
                >
                  Search
                </button>
              </form>

              <button
                type="button"
                disabled={advLoading || advertisers.length === 0}
                onClick={handleExportAdvertisersCsv}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-700 bg-[#060913] px-3 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          <div className="overflow-hidden fintech-card rounded-xl">
            {advLoading ? (
              <TableSkeleton rows={6} cols={6} />
            ) : advertisers.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-slate-400">
                No matching advertisers found.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-800/80 bg-[#060913] text-xs font-medium text-slate-400">
                    <tr>
                      <th className="px-5 py-3">Advertiser</th>
                      <th className="px-5 py-3">Telegram ID</th>
                      <th className="px-5 py-3 text-right">Available</th>
                      <th className="px-5 py-3 text-right">Escrow Reserved</th>
                      <th className="px-5 py-3 text-right">Deposited / Spent</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {advertisers.map((adv) => {
                      const wallet = getAdvertiserWalletMetrics(adv.wallet);
                      const flagCount = getFraudFlagCount(adv.fraud_flags);
                      return (
                        <tr key={adv.id} className="hover:bg-slate-800/30">
                          <td className="px-5 py-3.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-medium text-slate-100">
                                {adv.first_name || 'Advertiser'} {adv.last_name || ''}
                              </p>
                              {flagCount > 0 ? (
                                <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 whitespace-nowrap">
                                  ⚠ {formatNumber(flagCount)} {flagCount === 1 ? 'Flag' : 'Flags'}
                                </span>
                              ) : null}
                            </div>
                            <p className="text-xs text-slate-400">
                              {adv.username ? `@${adv.username}` : adv.id.slice(0, 12)}
                            </p>
                            {adv.suspicion_note ? (
                              <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-amber-300">
                                <AlertTriangle className="h-3 w-3 shrink-0" />
                                <span>{adv.suspicion_note}</span>
                              </p>
                            ) : null}
                          </td>
                          <td className="px-5 py-3.5 font-mono text-xs text-slate-300">
                            {adv.telegram_id ?? '—'}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono tabular-nums">
                            <p className="font-semibold text-emerald-400">
                              {formatUsd(wallet.available_balance)}
                            </p>
                            <p className="text-[11px] text-amber-300/90">
                              {formatCoins(usdToCoins(wallet.available_balance))}
                            </p>
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono tabular-nums">
                            <p className="font-semibold text-indigo-300">
                              {formatUsd(wallet.reserved_balance)}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {formatCoins(usdToCoins(wallet.reserved_balance))}
                            </p>
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono tabular-nums text-xs">
                            <p className="text-slate-200">
                              Dep: {formatUsd(wallet.total_deposited)}
                            </p>
                            <p className="text-slate-400">Spent: {formatUsd(wallet.total_spent)}</p>
                          </td>
                          <td className="px-5 py-3.5">
                            <StatusBadge status={adv.status} />
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => void openAdvertiserDetails(adv)}
                                className="inline-flex items-center gap-1 rounded border border-blue-500/35 bg-blue-500/10 px-2.5 py-1 text-xs font-medium text-blue-300 hover:bg-blue-500/20"
                              >
                                <Eye className="h-3 w-3" />
                                <span>Details</span>
                              </button>
                              {adv.status !== 'active' ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAdvStatusTarget({ advertiser: adv, nextStatus: 'active' });
                                    setAdvStatusReason('');
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
                                >
                                  <UserCheck className="h-3 w-3" />
                                  <span>Activate</span>
                                </button>
                              ) : null}
                              {adv.status !== 'pending_review' ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAdvStatusTarget({
                                      advertiser: adv,
                                      nextStatus: 'pending_review',
                                    });
                                    setAdvStatusReason('');
                                  }}
                                  className="rounded border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-300 hover:bg-amber-500/20"
                                >
                                  Review
                                </button>
                              ) : null}
                              {adv.status !== 'suspended' ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAdvStatusTarget({ advertiser: adv, nextStatus: 'suspended' });
                                    setAdvStatusReason('');
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-xs font-medium text-red-300 hover:bg-red-500/20"
                                >
                                  <ShieldAlert className="h-3 w-3" />
                                  <span>Suspend</span>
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
            <Pagination
              page={advPage}
              limit={advLimit}
              total={advTotal}
              onPageChange={setAdvPage}
              disabled={advLoading}
            />
          </div>
        </div>
      ) : null}

      {/* TAB 2: CAMPAIGNS */}
      {activeTab === 'campaigns' && visibleTabs.includes('campaigns') ? (
        <div className="space-y-4">
          <div className="fintech-card flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5">
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#060913] p-1">
              {(
                [
                  'all',
                  'active',
                  'paused',
                  'completed',
                  'cancelled',
                  'flagged',
                  'suspended',
                ] as const
              ).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setCampStatusFilter(st)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                    campStatusFilter === st
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-400">
              Cancelling a campaign atomically refunds unused reserved escrow to the advertiser.
            </p>
          </div>

          <div className="overflow-hidden fintech-card rounded-xl">
            {campLoading ? (
              <TableSkeleton rows={5} cols={6} />
            ) : campaigns.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-slate-400">
                No {campStatusFilter === 'all' ? '' : campStatusFilter} advertiser campaigns found.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-800/80 bg-[#060913] text-xs font-medium text-slate-400">
                    <tr>
                      <th className="px-5 py-3">Campaign / Task</th>
                      <th className="px-5 py-3">Advertiser</th>
                      <th className="px-5 py-3 text-right">Reward / Slot</th>
                      <th className="px-5 py-3 text-right">Budget / Reserved / Spent</th>
                      <th className="px-5 py-3">Completions</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Moderation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {campaigns.map((camp) => {
                      const rewardUsd =
                        camp.reward_per_worker ??
                        camp.reward_per_completion_usd ??
                        camp.task?.reward ??
                        0;
                      const rewardCoins =
                        camp.reward_per_completion_coins ??
                        camp.task?.reward_coins ??
                        usdToCoins(rewardUsd);
                      const completed =
                        camp.current_completions ?? camp.task?.current_completions ?? 0;
                      const maxSlots = Math.max(
                        1,
                        camp.total_slots ??
                          camp.max_completions ??
                          camp.task?.max_completions ??
                          1,
                      );
                      const pct = Math.min(100, Math.round((completed / maxSlots) * 100));
                      const canModerate =
                        camp.status !== 'completed' && camp.status !== 'cancelled';
                      const campCategory = camp.category ?? camp.task?.category;
                      const grossBudget = camp.gross_budget ?? camp.total_budget_usd ?? 0;
                      const reservedRemaining =
                        camp.reserved_remaining ?? camp.reserved_usd ?? 0;
                      const spentAmount = camp.spent_amount ?? camp.spent_usd ?? 0;

                      return (
                        <tr key={camp.id} className="hover:bg-slate-800/30">
                          <td className="px-5 py-3.5">
                            <p className="font-medium text-slate-100">
                              {camp.title || camp.task?.title || 'Advertiser Campaign'}
                            </p>
                            <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                              {camp.id.slice(0, 12)}
                              {campCategory ? ` · ${campCategory}` : ''}
                            </p>
                            {camp.flag_reason ? (
                              <p className="mt-1 text-[11px] text-amber-300">{camp.flag_reason}</p>
                            ) : null}
                          </td>
                          <td className="px-5 py-3.5 text-xs">
                            <p className="font-medium text-slate-200">
                              {camp.advertiser?.username
                                ? `@${camp.advertiser.username}`
                                : camp.advertiser?.first_name || camp.advertiser_id.slice(0, 10)}
                            </p>
                            {camp.advertiser?.telegram_id ? (
                              <p className="font-mono text-slate-500">
                                TG: {camp.advertiser.telegram_id}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono tabular-nums">
                            <p className="font-semibold text-amber-300">
                              {formatCoins(rewardCoins)}
                            </p>
                            <p className="text-[11px] text-slate-500">{formatUsd(rewardUsd)}</p>
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums">
                            <p className="text-slate-100">Budget: {formatUsd(grossBudget)}</p>
                            <p className="text-indigo-300">Res: {formatUsd(reservedRemaining)}</p>
                            <p className="text-emerald-400">Spent: {formatUsd(spentAmount)}</p>
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="w-32">
                              <div className="flex justify-between font-mono text-xs tabular-nums text-slate-300">
                                <span>
                                  {formatNumber(completed)}/{formatNumber(maxSlots)}
                                </span>
                                <span>{pct}%</span>
                              </div>
                              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                                <div
                                  className="h-full rounded-full bg-indigo-500"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          </td>
                          <td className="px-5 py-3.5">
                            <StatusBadge status={camp.status} />
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            {canModerate ? (
                              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                {camp.status === 'active' || camp.status === 'flagged' ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCampModerationTarget({
                                        campaign: camp,
                                        nextStatus: 'paused',
                                      });
                                      setCampReason('');
                                    }}
                                    className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:bg-slate-800"
                                  >
                                    <Pause className="h-3 w-3" />
                                    <span>Pause</span>
                                  </button>
                                ) : null}
                                {camp.status === 'paused' || camp.status === 'suspended' ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCampModerationTarget({
                                        campaign: camp,
                                        nextStatus: 'active',
                                      });
                                      setCampReason('');
                                    }}
                                    className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-xs text-emerald-300 hover:bg-emerald-500/20"
                                  >
                                    <Play className="h-3 w-3" />
                                    <span>Activate</span>
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCampModerationTarget({
                                      campaign: camp,
                                      nextStatus: 'cancelled',
                                    });
                                    setCampReason('');
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-blue-500/35 bg-blue-500/10 px-2 py-1 text-xs font-medium text-blue-300 hover:bg-blue-500/20"
                                >
                                  <Coins className="h-3 w-3" />
                                  <span>Cancel & Refund</span>
                                </button>
                                {camp.status !== 'suspended' ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCampModerationTarget({
                                        campaign: camp,
                                        nextStatus: 'suspended',
                                      });
                                      setCampReason('');
                                    }}
                                    className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/10 px-2 py-1 text-xs font-medium text-red-300 hover:bg-red-500/20"
                                  >
                                    <XCircle className="h-3 w-3" />
                                    <span>Suspend</span>
                                  </button>
                                ) : null}
                              </div>
                            ) : (
                              <span className="text-xs text-slate-500">Finalized</span>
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

      {/* TAB 3: DEPOSITS & RECONCILIATIONS */}
      {activeTab === 'deposits' && visibleTabs.includes('deposits') ? (
        <div className="space-y-6">
          {canManageSettings ? <AdvertiserDepositGatewaysCard /> : null}

          <div className="fintech-card flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5">
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#060913] p-1">
              {(['all', 'nowpayments', 'faucetpay'] as const).map((prov) => (
                <button
                  key={prov}
                  type="button"
                  onClick={() => setDepProviderFilter(prov)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    depProviderFilter === prov
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {prov === 'all'
                    ? 'All Providers'
                    : prov === 'nowpayments'
                      ? 'NOWPayments'
                      : 'FaucetPay'}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="dep-status-filter" className="text-xs text-slate-400">
                Invoice Status:
              </label>
              <select
                id="dep-status-filter"
                value={depStatusFilter}
                onChange={(e) => setDepStatusFilter(e.target.value)}
                className="h-9 rounded-lg border border-slate-800 bg-[#060913] px-3 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              >
                <option value="all">All Statuses</option>
                <option value="created">Created</option>
                <option value="waiting">Waiting</option>
                <option value="confirming">Confirming</option>
                <option value="confirmed">Confirmed</option>
                <option value="sending">Sending</option>
                <option value="partially_paid">Partially Paid</option>
                <option value="overpaid">Overpaid</option>
                <option value="finished">Finished (Credited)</option>
                <option value="expired">Expired</option>
                <option value="failed">Failed</option>
                <option value="refunded">Refunded</option>
                <option value="chargeback">Chargeback</option>
              </select>
            </div>
          </div>

          {/* Deposit Invoices Table */}
          <div className="overflow-hidden fintech-card rounded-xl">
            <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Receipt className="h-4 w-4 text-sky-400" />
                <h2 className="text-sm font-semibold text-slate-100">Advertiser Deposit Invoices</h2>
              </div>
              <span className="font-mono text-xs text-slate-400">
                {formatNumber(invoices.length)} invoices
              </span>
            </div>
            {depLoading ? (
              <TableSkeleton rows={5} cols={6} />
            ) : invoices.length === 0 ? (
              <div className="px-6 py-10 text-center text-xs text-slate-400">
                No deposit invoices match your current filters.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                    <tr>
                      <th className="px-5 py-3">Order / Provider</th>
                      <th className="px-5 py-3">Advertiser</th>
                      <th className="px-5 py-3">Asset / Network</th>
                      <th className="px-5 py-3 text-right">Expected USD</th>
                      <th className="px-5 py-3 text-right">Received USD</th>
                      <th className="px-5 py-3">Tx Hash</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Created</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {invoices.map((inv) => {
                      const orderRef =
                        inv.external_order_id ||
                        inv.external_payment_id ||
                        inv.external_invoice_id ||
                        inv.id.slice(0, 12);
                      const assetLabel = inv.expected_asset ?? inv.asset ?? '—';
                      const networkLabel = inv.expected_network ?? inv.network;
                      return (
                        <tr key={inv.id} className="hover:bg-slate-800/30">
                          <td className="px-5 py-3">
                            <p className="font-mono font-medium text-slate-100">{orderRef}</p>
                            <p className="font-mono uppercase text-[11px] text-slate-400">
                              {inv.provider}
                            </p>
                          </td>
                          <td className="px-5 py-3 text-slate-300">
                            {inv.advertiser?.username
                              ? `@${inv.advertiser.username}`
                              : inv.advertiser?.telegram_id
                                ? `TG: ${inv.advertiser.telegram_id}`
                                : inv.advertiser_id?.slice(0, 10) || '—'}
                          </td>
                          <td className="px-5 py-3 font-mono text-slate-200">
                            {assetLabel}
                            {networkLabel ? (
                              <span className="text-slate-400"> / {networkLabel}</span>
                            ) : null}
                          </td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-200">
                          {inv.expected_amount_usd !== null && inv.expected_amount_usd !== undefined
                            ? formatUsd(inv.expected_amount_usd)
                            : '—'}
                        </td>
                        <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums text-emerald-400">
                          {inv.received_amount_usd !== null && inv.received_amount_usd !== undefined
                            ? formatUsd(inv.received_amount_usd)
                            : '—'}
                        </td>
                        <td className="px-5 py-3 font-mono text-slate-400">
                          {truncateMiddle(inv.tx_hash, 10, 6)}
                        </td>
                        <td className="px-5 py-3">
                          <StatusBadge status={inv.status} />
                        </td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-400">
                          {formatDateTime(inv.created_at)}
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Payment Reconciliation Logs */}
          <div className="overflow-hidden fintech-card rounded-xl">
            <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-400" />
                <h2 className="text-sm font-semibold text-slate-100">
                  Payment Reconciliation Alerts
                </h2>
              </div>
              <span className="font-mono text-xs text-slate-400">
                {formatNumber(reconciliations.filter((r) => !r.resolved).length)} unresolved
              </span>
            </div>
            {depLoading ? (
              <TableSkeleton rows={4} cols={6} />
            ) : reconciliations.length === 0 ? (
              <div className="px-6 py-10 text-center text-xs text-slate-400">
                No payment discrepancies recorded.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                    <tr>
                      <th className="px-5 py-3">Discrepancy</th>
                      <th className="px-5 py-3">Provider / Invoice</th>
                      <th className="px-5 py-3 text-right">Expected vs Received</th>
                      <th className="px-5 py-3">Credited / Asset</th>
                      <th className="px-5 py-3">Resolution</th>
                      <th className="px-5 py-3 text-right">Timestamp</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {reconciliations.map((rec) => {
                      const recNoteText = rec.notes ?? rec.details;
                      const assetSummary = rec.received_asset || rec.expected_asset;
                      const networkSummary = rec.received_network || rec.expected_network;
                      return (
                        <tr key={rec.id} className="hover:bg-slate-800/30">
                          <td className="px-5 py-3">
                            <StatusBadge status={rec.discrepancy_type} />
                            {recNoteText ? (
                              <p className="mt-1 max-w-xs text-[11px] text-slate-400">
                                {recNoteText}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-5 py-3 font-mono text-slate-300">
                            <p className="uppercase">{rec.provider || '—'}</p>
                            <p className="text-[11px] text-slate-500">
                              {rec.invoice_id ? rec.invoice_id.slice(0, 12) : '—'}
                            </p>
                          </td>
                          <td className="px-5 py-3 text-right font-mono tabular-nums">
                            <p className="text-slate-300">
                              Exp:{' '}
                              {rec.expected_usd !== null && rec.expected_usd !== undefined
                                ? formatUsd(rec.expected_usd)
                                : '—'}
                            </p>
                            <p className="text-amber-300">
                              Rec:{' '}
                              {rec.received_usd !== null && rec.received_usd !== undefined
                                ? formatUsd(rec.received_usd)
                                : '—'}
                            </p>
                          </td>
                          <td className="px-5 py-3 font-mono text-[11px] text-slate-300">
                            <p className="font-semibold text-emerald-400">
                              {rec.credited_usd !== null && rec.credited_usd !== undefined
                                ? `Credited: ${formatUsd(rec.credited_usd)}`
                                : 'Credited: —'}
                            </p>
                            {assetSummary || networkSummary ? (
                              <p className="text-slate-400">
                                {assetSummary || '—'}
                                {networkSummary ? ` / ${networkSummary}` : ''}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-5 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <StatusBadge
                                status={
                                  rec.resolved ? rec.policy_action || 'resolved' : 'open'
                                }
                                labelOverride={
                                  rec.resolved
                                    ? rec.policy_action === 'admin_manual_credit' ||
                                      rec.policy_action === 'credit_received'
                                      ? 'Credited & Resolved'
                                      : rec.policy_action === 'admin_dismissed' ||
                                          rec.policy_action === 'dismiss'
                                        ? 'Dismissed'
                                        : 'Resolved'
                                    : 'Unresolved'
                                }
                              />
                            </div>
                            {rec.resolved_at ? (
                              <p className="mt-1 font-mono text-[10px] text-slate-500">
                                {formatDateTime(rec.resolved_at)}
                              </p>
                            ) : null}
                            {rec.resolution_note ? (
                              <p className="mt-1 max-w-xs text-[11px] text-slate-400">
                                {rec.resolution_note}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-400">
                            {formatDateTime(rec.created_at)}
                          </td>
                          <td className="px-5 py-3 text-right">
                            {!rec.resolved ? (
                              canManageBalances ? (
                                <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const prefill = rec.received_usd ?? rec.expected_usd ?? '';
                                      setRecCreditUsd(
                                        prefill !== '' && prefill !== null ? String(prefill) : '',
                                      );
                                      setRecNote('');
                                      setRecActionTarget({
                                        log: rec,
                                        policyAction: 'credit_received',
                                      });
                                    }}
                                    className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap"
                                  >
                                    <CheckCircle2 className="h-3 w-3" />
                                    <span>Manual Credit & Resolve</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRecCreditUsd('');
                                      setRecNote('');
                                      setRecActionTarget({
                                        log: rec,
                                        policyAction: 'dismiss',
                                      });
                                    }}
                                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-700 whitespace-nowrap"
                                  >
                                    <XCircle className="h-3 w-3" />
                                    <span>Dismiss</span>
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[11px] text-slate-500">View only</span>
                              )
                            ) : (
                              <span className="text-[11px] text-slate-500">Closed</span>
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

      {/* TAB 4: SUBMISSION OVERSIGHT (READ-ONLY) */}
      {activeTab === 'submissions' && visibleTabs.includes('submissions') ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 text-xs text-indigo-200">
            <div className="flex items-start gap-2.5">
              <Bot className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
              <div>
                <p>
                  <span className="font-semibold">Read-Only Oversight ({slaHours}h SLA):</span>{' '}
                  Advertiser-funded task proofs are reviewed exclusively by the owning advertiser in
                  the Advertiser Bot. Unreviewed pending submissions exceeding {slaHours}h are
                  auto-approved by the SLA cron.
                </p>
                {stalePendingCount > 0 ? (
                  <p className="mt-1 font-semibold text-amber-300">
                    ⚠ {formatNumber(stalePendingCount)} pending submission
                    {stalePendingCount === 1 ? ' has' : 's have'} exceeded the {slaHours}-hour SLA
                    window.
                  </p>
                ) : null}
              </div>
            </div>

            {canRunSlaCheck ? (
              <button
                type="button"
                disabled={runningSlaCheck}
                onClick={() => void handleRunSlaCheck()}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3.5 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25 disabled:opacity-50 whitespace-nowrap"
              >
                <Clock className={`h-3.5 w-3.5 ${runningSlaCheck ? 'animate-spin' : ''}`} />
                <span>
                  {runningSlaCheck ? 'Running Auto-SLA...' : `Run ${slaHours}h Auto-Approve Check`}
                </span>
              </button>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="overflow-hidden fintech-card rounded-xl lg:col-span-7">
              <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-3.5">
                <h2 className="text-sm font-semibold text-slate-100">
                  Worker Submissions on Advertiser Tasks
                </h2>
                <span className="font-mono text-xs text-slate-400">
                  {formatNumber(advSubmissions.length)} loaded
                </span>
              </div>
              {subOversightLoading ? (
                <TableSkeleton rows={5} cols={4} />
              ) : advSubmissions.length === 0 ? (
                <div className="px-6 py-12 text-center text-sm text-slate-400">
                  No advertiser task submissions recorded yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-800/60">
                  {advSubmissions.map((sub) => {
                    const isSelected = selectedAdvSub?.id === sub.id;
                    const rewardUsd = sub.task?.reward ?? 0;
                    const rewardCoins = sub.task?.reward_coins ?? usdToCoins(rewardUsd);
                    const workerLabel = sub.user?.username
                      ? `@${sub.user.username}`
                      : sub.user?.first_name || sub.user_id.slice(0, 10);

                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => setSelectedAdvSub(sub)}
                        className={`flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors ${
                          isSelected ? 'bg-blue-600/10' : 'hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-sm font-medium text-slate-100">
                              {sub.task?.title || sub.task_id}
                            </p>
                            {sub.is_duplicate_proof ? (
                              <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 whitespace-nowrap">
                                <AlertTriangle className="h-2.5 w-2.5" />
                                <span>Reused Proof ×{sub.duplicate_hash_count ?? 2}</span>
                              </span>
                            ) : null}
                            {sub.status === 'pending' && sub.sla_overdue ? (
                              <span className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-red-300 whitespace-nowrap">
                                <Clock className="h-2.5 w-2.5" />
                                <span>Overdue ≥{slaHours}h</span>
                              </span>
                            ) : sub.status === 'pending' &&
                              typeof sub.sla_remaining_hours === 'number' ? (
                              <span className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-300 whitespace-nowrap">
                                <Clock className="h-2.5 w-2.5" />
                                <span>{sub.sla_remaining_hours}h left</span>
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-400">
                            Worker: {workerLabel} ·{' '}
                            {formatDateTime(sub.submitted_at ?? sub.created_at)}
                            {sub.proof_hash ? (
                              <span className="ml-2 font-mono text-[10px] text-slate-500">
                                #{sub.proof_hash.slice(0, 12)}
                              </span>
                            ) : null}
                          </p>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="font-mono text-xs font-semibold tabular-nums text-amber-300">
                            {formatCoins(rewardCoins)}
                          </span>
                          <StatusBadge status={sub.status} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="fintech-card rounded-xl p-5 lg:col-span-5">
              {selectedAdvSub ? (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3 border-b border-slate-800/80 pb-4">
                    <div>
                      <h3 className="text-base font-semibold text-slate-100">
                        {selectedAdvSub.task?.title || 'Submission Proof'}
                      </h3>
                      <p className="mt-1 text-xs text-slate-400">
                        Submitted{' '}
                        {formatDateTime(
                          selectedAdvSub.submitted_at ?? selectedAdvSub.created_at,
                        )}{' '}
                        ·{' '}
                        <span className="font-mono font-semibold text-amber-300">
                          {formatCoins(
                            selectedAdvSub.task?.reward_coins ??
                              usdToCoins(selectedAdvSub.task?.reward ?? 0),
                          )}
                        </span>
                      </p>
                      {selectedAdvSub.status === 'pending' ? (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          {selectedAdvSub.sla_overdue ? (
                            <span className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/15 px-2 py-0.5 text-[11px] font-semibold text-red-300">
                              <Clock className="h-3 w-3" />
                              <span>
                                Overdue ≥{slaHours}h ({selectedAdvSub.hours_pending ?? slaHours}h
                                pending)
                              </span>
                            </span>
                          ) : typeof selectedAdvSub.sla_remaining_hours === 'number' ? (
                            <span className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                              <Clock className="h-3 w-3" />
                              <span>{selectedAdvSub.sla_remaining_hours}h left before SLA</span>
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                    <StatusBadge status={selectedAdvSub.status} />
                  </div>

                  {selectedAdvSub.is_duplicate_proof ? (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/15 p-3 text-xs text-amber-200">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          <span>
                            Reused Proof ×{selectedAdvSub.duplicate_hash_count ?? 2}
                          </span>
                        </span>
                        {selectedAdvSub.proof_hash ? (
                          <span className="rounded border border-amber-500/30 bg-black/30 px-2 py-0.5 font-mono text-[11px] text-amber-200">
                            #{selectedAdvSub.proof_hash.slice(0, 12)}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-4">
                    <p className="mb-2 text-xs font-medium text-slate-400">Submitted Proof</p>
                    {showOversightImg && oversightImgUrl ? (
                      <div className="space-y-3">
                        <img
                          src={oversightImgUrl}
                          alt="Worker proof screenshot"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setBrokenProofImgs((prev) => ({
                              ...prev,
                              [selectedAdvSub.id]: true,
                            }))
                          }
                          className="max-h-72 w-full rounded-lg border border-slate-800 bg-black/40 object-contain"
                        />
                        <a
                          href={oversightImgUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>Open Signed Proof Image</span>
                        </a>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {selectedProofRaw ? (
                          <p className="whitespace-pre-wrap break-words text-sm text-slate-200">
                            {selectedProofRaw}
                          </p>
                        ) : null}
                        {isSafeHttpUrl(selectedProofSource) ? (
                          <a
                            href={selectedProofSource}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300"
                          >
                            <ImageIcon className="h-3.5 w-3.5" />
                            <span>Open Proof Link</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : !selectedProofRaw ? (
                          <p className="text-xs text-slate-500">No proof payload provided.</p>
                        ) : null}
                      </div>
                    )}
                  </div>

                  <div className="rounded-lg border border-slate-800 bg-[#060913] px-3.5 py-2.5 text-xs text-slate-300">
                    Managed exclusively by Advertiser Bot review queue (auto-approved after{' '}
                    {slaHours}h if unreviewed).
                  </div>
                </div>
              ) : (
                <div className="py-16 text-center text-sm text-slate-500">
                  Select a submission to inspect worker proof details.
                </div>
              )}
            </div>
          </div>

          {/* Advertiser Review Audit Logs */}
          <div className="overflow-hidden fintech-card rounded-xl">
            <div className="border-b border-slate-800/80 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-slate-100">
                Advertiser Proof Review Log
              </h2>
            </div>
            {subOversightLoading ? (
              <TableSkeleton rows={4} cols={5} />
            ) : advReviews.length === 0 ? (
              <div className="px-6 py-8 text-center text-xs text-slate-400">
                No advertiser review decisions logged yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                    <tr>
                      <th className="px-5 py-3">Submission ID</th>
                      <th className="px-5 py-3">Advertiser ID</th>
                      <th className="px-5 py-3">Reviewer</th>
                      <th className="px-5 py-3">Decision</th>
                      <th className="px-5 py-3">Reason</th>
                      <th className="px-5 py-3 text-right">Reviewed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {advReviews.map((rev) => (
                      <tr key={rev.id} className="hover:bg-slate-800/30">
                        <td className="px-5 py-3 font-mono text-slate-200">
                          {rev.submission_id ? rev.submission_id.slice(0, 12) : '—'}
                        </td>
                        <td className="px-5 py-3 font-mono text-slate-400">
                          {rev.advertiser_id ? rev.advertiser_id.slice(0, 12) : '—'}
                        </td>
                        <td className="px-5 py-3">
                          {rev.reviewer_type === 'system_sla' ? (
                            <StatusBadge status="system_sla" labelOverride="72h Auto-SLA" />
                          ) : (
                            <span className="inline-flex items-center rounded border border-slate-700 bg-slate-800/70 px-2 py-0.5 text-[11px] font-medium text-slate-300">
                              Advertiser
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3">
                          <StatusBadge status={rev.decision} />
                        </td>
                        <td className="max-w-sm px-5 py-3 text-slate-300">
                          {rev.reason || '—'}
                        </td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-400">
                          {formatDateTime(rev.created_at)}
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

      {/* TAB 5: PAYMENT WEBHOOKS */}
      {activeTab === 'webhooks' && visibleTabs.includes('webhooks') ? (
        <div className="overflow-hidden fintech-card rounded-xl">
          <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Webhook className="h-4 w-4 text-sky-400" />
              <h2 className="text-sm font-semibold text-slate-100">
                Inbound Crypto Payment Webhook Logs
              </h2>
            </div>
            <span className="font-mono text-xs text-slate-400">
              {formatNumber(webhookLogs.length)} events
            </span>
          </div>
          {webhookLoading ? (
            <TableSkeleton rows={6} cols={6} />
          ) : webhookLogs.length === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-slate-400">
              No payment webhook logs recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                  <tr>
                    <th className="px-5 py-3">Provider</th>
                    <th className="px-5 py-3">Signature</th>
                    <th className="px-5 py-3">HTTP Status</th>
                    <th className="px-5 py-3">Verification Error</th>
                    <th className="px-5 py-3">IP Address</th>
                    <th className="px-5 py-3">Payload Hash</th>
                    <th className="px-5 py-3 text-right">Received</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {webhookLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-800/30">
                      <td className="px-5 py-3 font-mono font-semibold uppercase text-slate-200">
                        {log.provider}
                      </td>
                      <td className="px-5 py-3">
                        <StatusBadge
                          status={log.signature_valid === true ? 'valid' : 'failed'}
                          labelOverride={
                            log.signature_valid === true
                              ? 'Signature Valid'
                              : log.signature_valid === false
                                ? 'Invalid Sig'
                                : 'Unchecked'
                          }
                        />
                      </td>
                      <td className="px-5 py-3 font-mono text-slate-200">
                        {log.http_status ?? '—'}
                      </td>
                      <td className="max-w-xs truncate px-5 py-3 text-rose-300">
                        {log.verification_error || '—'}
                      </td>
                      <td className="px-5 py-3 font-mono text-slate-300">
                        {log.ip_address || '—'}
                      </td>
                      <td className="px-5 py-3 font-mono text-slate-400">
                        {truncateMiddle(log.payload_hash, 10, 8)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-400">
                        {formatDateTime(log.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {/* Advertiser Details Modal */}
      <Modal
        open={Boolean(detailAdvertiser)}
        title={
          profileAdv
            ? `${profileAdv.first_name || 'Advertiser'} ${profileAdv.last_name || ''}`.trim()
            : 'Advertiser Details'
        }
        subtitle={
          profileAdv
            ? `${profileAdv.username ? `@${profileAdv.username} · ` : ''}TG ID: ${profileAdv.telegram_id ?? '—'}`
            : undefined
        }
        onClose={() => {
          setDetailAdvertiser(null);
          setDetailData(null);
          setDetailError(null);
        }}
        maxWidthClass="max-w-4xl"
      >
        {detailLoading ? (
          <TableSkeleton rows={5} cols={4} />
        ) : detailError ? (
          <div className="rounded-lg border border-red-500/35 bg-red-500/10 p-4 text-xs text-red-300">
            {detailError}
          </div>
        ) : detailData && profileAdv ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#060913] p-1">
              {(
                [
                  { id: 'overview', label: 'Wallet & Profile' },
                  { id: 'ledger', label: `Ledger (${detailData.ledger?.length ?? 0})` },
                  { id: 'invoices', label: `Invoices (${detailData.invoices?.length ?? 0})` },
                  { id: 'campaigns', label: `Campaigns (${detailData.campaigns?.length ?? 0})` },
                  {
                    id: 'notifications',
                    label: `Bot Alerts (${detailData.notifications?.length ?? 0})`,
                  },
                ] as { id: AdvertiserDetailTab; label: string }[]
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDetailTab(t.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    detailTab === t.id
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {detailTab === 'overview' ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                    <p className="text-[11px] text-slate-400">Available</p>
                    <p className="mt-1 font-mono text-lg font-bold text-emerald-400">
                      {formatUsd(profileWallet.available_balance)}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-amber-300">
                      {formatCoins(usdToCoins(profileWallet.available_balance))}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                    <p className="text-[11px] text-slate-400">Escrow Reserved</p>
                    <p className="mt-1 font-mono text-lg font-bold text-indigo-300">
                      {formatUsd(profileWallet.reserved_balance)}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                      {formatCoins(usdToCoins(profileWallet.reserved_balance))}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                    <p className="text-[11px] text-slate-400">Total Deposited</p>
                    <p className="mt-1 font-mono text-lg font-bold text-slate-100">
                      {formatUsd(profileWallet.total_deposited)}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                      {formatCoins(usdToCoins(profileWallet.total_deposited))}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                    <p className="text-[11px] text-slate-400">Total Spent</p>
                    <p className="mt-1 font-mono text-lg font-bold text-slate-100">
                      {formatUsd(profileWallet.total_spent)}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                      {formatCoins(usdToCoins(profileWallet.total_spent))}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-800 bg-[#060913] p-4 text-xs sm:grid-cols-2">
                  <div>
                    <span className="text-slate-400">Advertiser ID: </span>
                    <span className="font-mono text-slate-200">{profileAdv.id}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Status: </span>
                    <StatusBadge status={profileAdv.status} />
                  </div>
                  <div>
                    <span className="text-slate-400">Language: </span>
                    <span className="font-mono uppercase text-slate-200">
                      {profileAdv.language_code || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">Joined: </span>
                    <span className="font-mono text-slate-200">
                      {formatDateTime(profileAdv.created_at)}
                    </span>
                  </div>
                  {profileAdv.suspicion_note ? (
                    <div className="sm:col-span-2">
                      <span className="text-amber-300">Suspicion Note: </span>
                      <span className="text-slate-200">{profileAdv.suspicion_note}</span>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}

            {detailTab === 'ledger' ? (
              detailData.ledger?.length ? (
                <div className="overflow-x-auto rounded-lg border border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 bg-[#060913] text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5">Type</th>
                        <th className="px-4 py-2.5">Description</th>
                        <th className="px-4 py-2.5 text-right">Amount</th>
                        <th className="px-4 py-2.5 text-right">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {detailData.ledger.map((entry) => (
                        <tr key={entry.id}>
                          <td className="px-4 py-2.5 font-mono text-slate-200">
                            {entry.entry_type ?? entry.type ?? '—'}
                          </td>
                          <td className="max-w-xs truncate px-4 py-2.5 text-slate-300">
                            {entry.description || entry.reference_id || '—'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold text-emerald-400">
                            {formatUsd(entry.amount)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-400">
                            {formatDateTime(entry.created_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="py-8 text-center text-xs text-slate-400">
                  No wallet ledger entries recorded yet.
                </p>
              )
            ) : null}

            {detailTab === 'invoices' ? (
              detailData.invoices?.length ? (
                <div className="overflow-x-auto rounded-lg border border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 bg-[#060913] text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5">Provider / Order</th>
                        <th className="px-4 py-2.5">Asset</th>
                        <th className="px-4 py-2.5 text-right">Expected</th>
                        <th className="px-4 py-2.5 text-right">Received</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">Created</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {detailData.invoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className="px-4 py-2.5 font-mono text-slate-200">
                            {inv.provider} ·{' '}
                            {inv.external_order_id ||
                              inv.external_payment_id ||
                              inv.external_invoice_id ||
                              inv.id.slice(0, 10)}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-300">
                            {inv.expected_asset ?? inv.asset ?? '—'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-300">
                            {formatUsd(inv.expected_amount_usd ?? 0)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-emerald-400">
                            {formatUsd(inv.received_amount_usd ?? 0)}
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge status={inv.status} />
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-400">
                            {formatDateTime(inv.created_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="py-8 text-center text-xs text-slate-400">
                  No deposit invoices found for this advertiser.
                </p>
              )
            ) : null}

            {detailTab === 'campaigns' ? (
              detailData.campaigns?.length ? (
                <div className="overflow-x-auto rounded-lg border border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 bg-[#060913] text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5">Campaign</th>
                        <th className="px-4 py-2.5 text-right">Budget</th>
                        <th className="px-4 py-2.5 text-right">Spent</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">Created</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {detailData.campaigns.map((c) => (
                        <tr key={c.id}>
                          <td className="px-4 py-2.5 text-slate-200">
                            {c.title || c.task?.title || c.id.slice(0, 12)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-200">
                            {formatUsd(c.gross_budget ?? c.total_budget_usd ?? 0)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-emerald-400">
                            {formatUsd(c.spent_amount ?? c.spent_usd ?? 0)}
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge status={c.status} />
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-400">
                            {formatDateTime(c.created_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="py-8 text-center text-xs text-slate-400">
                  No campaigns created by this advertiser yet.
                </p>
              )
            ) : null}

            {detailTab === 'notifications' ? (
              detailData.notifications?.length ? (
                <div className="space-y-2.5">
                  {detailData.notifications.map((n) => (
                    <div
                      key={n.id}
                      className="rounded-lg border border-slate-800 bg-[#060913] p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-200">
                            {n.event_key || n.title || n.type || 'Bot Notification'}
                          </span>
                          <StatusBadge
                            status={n.delivered === false ? 'failed' : 'success'}
                            labelOverride={n.delivered === false ? 'Failed' : 'Delivered'}
                          />
                        </div>
                        <span className="font-mono text-[11px] text-slate-400">
                          {formatDateTime(n.created_at)}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-300">
                        {n.message_preview ?? n.message ?? '—'}
                      </p>
                      {n.error_message ? (
                        <p className="mt-1 font-mono text-[11px] text-red-400">
                          Error: {n.error_message}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-8 text-center text-xs text-slate-400">
                  No bot notifications logged for this advertiser.
                </p>
              )
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Update Advertiser Status Modal */}
      <Modal
        open={Boolean(advStatusTarget)}
        title={`Set Advertiser Status: ${advStatusTarget?.nextStatus.replace('_', ' ')}`}
        subtitle={
          advStatusTarget?.advertiser.username
            ? `@${advStatusTarget.advertiser.username}`
            : advStatusTarget?.advertiser.id
        }
        onClose={() => {
          if (!updatingAdvStatus) setAdvStatusTarget(null);
        }}
        busy={updatingAdvStatus}
      >
        <form onSubmit={(e) => void handleConfirmAdvertiserStatus(e)} className="space-y-4">
          <div>
            <label htmlFor="adv-status-reason" className="mb-1 block text-xs font-medium text-slate-300">
              Audit Reason {advStatusTarget?.nextStatus === 'suspended' ? '(Required)' : '(Optional)'}
            </label>
            <textarea
              id="adv-status-reason"
              rows={3}
              required={advStatusTarget?.nextStatus === 'suspended'}
              value={advStatusReason}
              onChange={(e) => setAdvStatusReason(e.target.value)}
              placeholder="Policy compliance review or manual verification result"
              className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              disabled={updatingAdvStatus}
              onClick={() => setAdvStatusTarget(null)}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={updatingAdvStatus}
              className={`rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                advStatusTarget?.nextStatus === 'suspended'
                  ? 'bg-red-600 hover:bg-red-500'
                  : 'bg-blue-600 hover:bg-blue-500'
              }`}
            >
              {updatingAdvStatus ? 'Updating...' : 'Confirm Status Change'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Campaign Moderation Modal */}
      <Modal
        open={Boolean(campModerationTarget)}
        title={
          campModerationTarget?.nextStatus === 'cancelled'
            ? 'Cancel Campaign & Refund Escrow'
            : `Moderate Campaign: ${campModerationTarget?.nextStatus}`
        }
        subtitle={
          campModerationTarget?.campaign.title ||
          campModerationTarget?.campaign.task?.title ||
          campModerationTarget?.campaign.id
        }
        onClose={() => {
          if (!updatingCampaign) setCampModerationTarget(null);
        }}
        busy={updatingCampaign}
      >
        <form onSubmit={(e) => void handleConfirmCampaignStatus(e)} className="space-y-4">
          {campModerationTarget?.nextStatus === 'cancelled' ? (
            <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 p-3 text-xs text-blue-200">
              Remaining reserved escrow (
              <span className="font-mono font-semibold">
                {formatUsd(
                  campModerationTarget.campaign.reserved_remaining ??
                    campModerationTarget.campaign.reserved_usd ??
                    0,
                )}
              </span>
              ) will be atomically refunded to the advertiser&apos;s available wallet and a Telegram
              Bot notification will be sent automatically.
            </div>
          ) : null}

          <div>
            <label htmlFor="camp-mod-reason" className="mb-1 block text-xs font-medium text-slate-300">
              Moderation Reason{' '}
              {campModerationTarget?.nextStatus === 'cancelled' ||
              campModerationTarget?.nextStatus === 'suspended'
                ? '(Required)'
                : '(Optional)'}
            </label>
            <textarea
              id="camp-mod-reason"
              rows={3}
              required={
                campModerationTarget?.nextStatus === 'cancelled' ||
                campModerationTarget?.nextStatus === 'suspended'
              }
              value={campReason}
              onChange={(e) => setCampReason(e.target.value)}
              placeholder="Explain why this campaign status is being changed"
              className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              disabled={updatingCampaign}
              onClick={() => setCampModerationTarget(null)}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={updatingCampaign}
              className={`rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                campModerationTarget?.nextStatus === 'suspended'
                  ? 'bg-red-600 hover:bg-red-500'
                  : 'bg-blue-600 hover:bg-blue-500'
              }`}
            >
              {updatingCampaign ? 'Applying...' : 'Confirm Action'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Resolve / Dismiss Deposit Discrepancy Modal */}
      <Modal
        open={Boolean(recActionTarget)}
        title={
          recActionTarget?.policyAction === 'credit_received'
            ? 'Manual Credit & Resolve Discrepancy'
            : 'Dismiss Payment Discrepancy'
        }
        subtitle={
          recActionTarget
            ? `${(recActionTarget.log.provider || 'Provider').toUpperCase()} · ${recActionTarget.log.discrepancy_type}`
            : undefined
        }
        onClose={() => {
          if (!resolvingRec) setRecActionTarget(null);
        }}
        busy={resolvingRec}
      >
        {recActionTarget ? (
          <form onSubmit={(e) => void handleConfirmReconciliation(e)} className="space-y-4">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-800 bg-[#060913] p-3.5 text-xs">
              <div>
                <p className="text-slate-400">Expected USD</p>
                <p className="mt-1 font-mono font-semibold text-slate-100">
                  {recActionTarget.log.expected_usd !== null &&
                  recActionTarget.log.expected_usd !== undefined
                    ? formatUsd(recActionTarget.log.expected_usd)
                    : '—'}
                </p>
              </div>
              <div>
                <p className="text-slate-400">Received USD</p>
                <p className="mt-1 font-mono font-semibold text-amber-300">
                  {recActionTarget.log.received_usd !== null &&
                  recActionTarget.log.received_usd !== undefined
                    ? formatUsd(recActionTarget.log.received_usd)
                    : '—'}
                </p>
              </div>
            </div>

            {recActionTarget.policyAction === 'credit_received' ? (
              <div>
                <label
                  htmlFor="rec-credit-usd"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Confirmed Credit Amount (USD) <span className="text-red-400">*</span>
                </label>
                <input
                  id="rec-credit-usd"
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={recCreditUsd}
                  onChange={(e) => setRecCreditUsd(e.target.value)}
                  placeholder="10.00"
                  className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  Eq: {formatCoins(usdToCoins(recCreditUsd))} · Credits advertiser available wallet
                  and marks log resolved.
                </p>
              </div>
            ) : null}

            <div>
              <label htmlFor="rec-note" className="mb-1 block text-xs font-medium text-slate-300">
                Admin Resolution Note {recActionTarget.policyAction === 'dismiss' ? '(Optional)' : '(Optional)'}
              </label>
              <textarea
                id="rec-note"
                rows={3}
                value={recNote}
                onChange={(e) => setRecNote(e.target.value)}
                placeholder={
                  recActionTarget.policyAction === 'credit_received'
                    ? 'Verified on-chain settlement and credited confirmed USD amount'
                    : 'Duplicate webhook alert / no funds received on-chain'
                }
                className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                disabled={resolvingRec}
                onClick={() => setRecActionTarget(null)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resolvingRec}
                className={`rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                  recActionTarget.policyAction === 'credit_received'
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'bg-slate-700 hover:bg-slate-600'
                }`}
              >
                {resolvingRec
                  ? 'Saving...'
                  : recActionTarget.policyAction === 'credit_received'
                    ? 'Credit & Resolve'
                    : 'Confirm Dismiss'}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
