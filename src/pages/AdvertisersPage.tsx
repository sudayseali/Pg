import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  Coins,
  DollarSign,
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
  Scale,
  Search,
  ShieldAlert,
  Snowflake,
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
  formatLedgerEntryLabel,
  formatMicroUsd,
  formatNumber,
  formatServerReportToCsv,
  formatUsd,
  generateIdempotencyKey,
  getAdvertiserWalletMetrics,
  getFraudFlagCount,
  isImageUrl,
  isSafeHttpUrl,
  triggerCsvDownload,
  truncateMiddle,
  usdToCoins,
  validateAdvertiserBalanceAdjustment,
} from '../lib/formatters';
import { AccessDenied } from '../components/ui/AccessDenied';
import { AdvertiserDepositGatewaysCard } from '../components/advertisers/AdvertiserDepositGatewaysCard';
import { EntityTimelinePanel } from '../components/traceability/EntityTimelinePanel';
import { AdminNotesPanel } from '../components/traceability/AdminNotesPanel';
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
  AdvertiserReferralAnalyticsSummary,
  AdvertiserReferralCommissionRecord,
  AdvertiserReviewLog,
  AdvertiserStatus,
  AdvertiserSubmissionRecord,
  DepositInvoice,
  PaymentReconciliationLog,
  PaymentWebhookLog,
} from '../types/admin';

type AdvertiserDetailTab =
  | 'overview'
  | 'ledger'
  | 'invoices'
  | 'campaigns'
  | 'referrals'
  | 'notifications'
  | 'timeline'
  | 'notes';

type CampaignDetailTab = 'overview' | 'timeline' | 'notes';

const TAB_LABELS: Record<AdvertiserTabId, string> = {
  advertisers: 'Advertisers',
  campaigns: 'Campaigns',
  deposits: 'Deposits & Reconciliations',
  submissions: 'Submission Oversight',
  webhooks: 'Payment Webhooks',
  referrals: 'Referral Analytics',
};

export function AdvertisersPage() {
  const { admin } = useAuth();
  const { pushToast } = useToast();
  const [searchParams] = useSearchParams();
  const initialQuery = searchParams.get('q') ?? '';

  const canAccessPage = canAccessRoute(admin?.role, '/advertisers');
  const canViewDashboard = hasPermission(admin?.role, 'view_dashboard');
  const canManageSettings = hasPermission(admin?.role, 'manage_settings');
  const canManageBalances = hasPermission(admin?.role, 'manage_balances');
  const canManageUsers = hasPermission(admin?.role, 'manage_users');
  const canReviewSubmissions = hasPermission(admin?.role, 'review_submissions');
  const canViewAuditLogs = hasPermission(admin?.role, 'view_audit_logs');
  const visibleTabs = useMemo(() => getVisibleAdvertiserTabs(admin?.role), [admin?.role]);
  const canAdvTab = visibleTabs.includes('advertisers');
  const canCampTab = visibleTabs.includes('campaigns');
  const canDepTab = visibleTabs.includes('deposits');
  const canSubTab = visibleTabs.includes('submissions');
  const canWebhookTab = visibleTabs.includes('webhooks');
  const canRefTab = visibleTabs.includes('referrals');
  const defaultTab: AdvertiserTabId = visibleTabs[0] ?? 'advertisers';

  const [activeTab, setActiveTab] = useState<AdvertiserTabId>(
    initialQuery && canAdvTab ? 'advertisers' : defaultTab,
  );

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.includes(activeTab)) {
      setActiveTab(visibleTabs[0]);
    }
  }, [visibleTabs, activeTab]);

  // Analytics KPIs
  const [analytics, setAnalytics] = useState<AdvertiserAnalytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);

  // 1. Advertisers list
  const [advSearchInput, setAdvSearchInput] = useState(initialQuery);
  const [advSearch, setAdvSearch] = useState(initialQuery);
  const [advStatusFilter, setAdvStatusFilter] = useState<'all' | AdvertiserStatus>('all');
  const [advPage, setAdvPage] = useState(1);
  const advLimit = 20;
  const [advertisers, setAdvertisers] = useState<AdvertiserRecord[]>([]);
  const [advTotal, setAdvTotal] = useState(0);
  const [advLoading, setAdvLoading] = useState(false);

  useEffect(() => {
    const qParam = searchParams.get('q') ?? '';
    setAdvSearchInput(qParam);
    setAdvSearch(qParam);
    setAdvPage(1);
    if (qParam && canAdvTab) {
      setActiveTab('advertisers');
    }
  }, [searchParams, canAdvTab]);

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

  // Advertiser balance adjustment modal
  const [advBalanceTarget, setAdvBalanceTarget] = useState<AdvertiserRecord | null>(null);
  const [advBalanceType, setAdvBalanceType] = useState<'credit' | 'deduct'>('credit');
  const [advBalanceAmount, setAdvBalanceAmount] = useState('');
  const [advBalanceReason, setAdvBalanceReason] = useState('');
  const [advBalanceIdemKey, setAdvBalanceIdemKey] = useState('');
  const [advBalanceConfirmStep, setAdvBalanceConfirmStep] = useState(false);
  const [advBalanceError, setAdvBalanceError] = useState<string | null>(null);
  const [adjustingAdvBalance, setAdjustingAdvBalance] = useState(false);

  // Advertiser cascade freeze / unfreeze modal
  const [advFreezeTarget, setAdvFreezeTarget] = useState<AdvertiserRecord | null>(null);
  const [advFreezeAction, setAdvFreezeAction] = useState<boolean>(true);
  const [advFreezeAlsoUser, setAdvFreezeAlsoUser] = useState<boolean>(false);
  const [advFreezeReason, setAdvFreezeReason] = useState('');
  const [advFreezeError, setAdvFreezeError] = useState<string | null>(null);
  const [freezingAdv, setFreezingAdv] = useState(false);
  const [exportingServerLedger, setExportingServerLedger] = useState(false);

  // 2. Campaigns
  const [campStatusFilter, setCampStatusFilter] = useState<'all' | AdvertiserCampaignStatus>('all');
  const [campaigns, setCampaigns] = useState<AdvertiserCampaignRecord[]>([]);
  const [campLoading, setCampLoading] = useState(false);
  const [detailCampaign, setDetailCampaign] = useState<AdvertiserCampaignRecord | null>(null);
  const [campDetailTab, setCampDetailTab] = useState<CampaignDetailTab>('overview');
  const [campModerationTarget, setCampModerationTarget] = useState<{
    campaign: AdvertiserCampaignRecord;
    nextStatus: 'active' | 'paused' | 'cancelled' | 'suspended';
  } | null>(null);
  const [campReason, setCampReason] = useState('');
  const [updatingCampaign, setUpdatingCampaign] = useState(false);

  // Campaign fee refund modal
  const [feeRefundTarget, setFeeRefundTarget] = useState<AdvertiserCampaignRecord | null>(null);
  const [feeRefundAmountUsd, setFeeRefundAmountUsd] = useState('');
  const [feeRefundReason, setFeeRefundReason] = useState('');
  const [feeRefundError, setFeeRefundError] = useState<string | null>(null);
  const [refundingFee, setRefundingFee] = useState(false);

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
  const [subStatusFilter, setSubStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [subSlaOverdueOnly, setSubSlaOverdueOnly] = useState(false);
  const [subAdvertiserFilter, setSubAdvertiserFilter] = useState('');
  const [subTaskFilter, setSubTaskFilter] = useState('');
  const [subPage, setSubPage] = useState(1);
  const subLimit = 20;
  const [subTotal, setSubTotal] = useState(0);
  const [slaHours, setSlaHours] = useState<number>(72);
  const [stalePendingCount, setStalePendingCount] = useState<number>(0);
  const [runningSlaCheck, setRunningSlaCheck] = useState(false);
  const [slaModalOpen, setSlaModalOpen] = useState(false);
  const [slaOverrideHours, setSlaOverrideHours] = useState('');
  const [slaOverrideLimit, setSlaOverrideLimit] = useState('');
  const [subOversightLoading, setSubOversightLoading] = useState(false);
  const [selectedAdvSub, setSelectedAdvSub] = useState<AdvertiserSubmissionRecord | null>(null);
  const [brokenProofImgs, setBrokenProofImgs] = useState<Record<string, boolean>>({});
  const [subOverrideTarget, setSubOverrideTarget] = useState<AdvertiserSubmissionRecord | null>(null);
  const [subOverrideDecision, setSubOverrideDecision] = useState<'approved' | 'rejected'>('rejected');
  const [subOverrideReason, setSubOverrideReason] = useState('');
  const [subOverrideError, setSubOverrideError] = useState<string | null>(null);
  const [overridingSub, setOverridingSub] = useState(false);

  // 5. Payment Webhooks
  const [webhookLogs, setWebhookLogs] = useState<PaymentWebhookLog[]>([]);
  const [webhookLoading, setWebhookLoading] = useState(false);

  // 6. Referral Analytics
  const [refStatusFilter, setRefStatusFilter] = useState<'all' | 'pending' | 'available' | 'reversed'>(
    'all',
  );
  const [refSummary, setRefSummary] = useState<AdvertiserReferralAnalyticsSummary | null>(null);
  const [refCommissions, setRefCommissions] = useState<AdvertiserReferralCommissionRecord[]>([]);
  const [refLoading, setRefLoading] = useState(false);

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
      const res = await adminApi.getAdvertiserSubmissions({
        status: subStatusFilter === 'all' ? undefined : subStatusFilter,
        slaOverdueOnly: subSlaOverdueOnly || undefined,
        advertiserId: subAdvertiserFilter.trim() || undefined,
        taskId: subTaskFilter.trim() || undefined,
        page: subPage,
        limit: subLimit,
      });
      const list = res.submissions ?? [];
      setAdvSubmissions(list);
      setAdvReviews(res.reviews ?? []);
      setSubTotal(typeof res.total === 'number' ? res.total : list.length);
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
  }, [
    canSubTab,
    subStatusFilter,
    subSlaOverdueOnly,
    subAdvertiserFilter,
    subTaskFilter,
    subPage,
    pushToast,
  ]);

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

  const loadReferralAnalytics = useCallback(async () => {
    if (!canRefTab) return;
    setRefLoading(true);
    try {
      const res = await adminApi.getAdvertiserReferralAnalytics({ status: refStatusFilter });
      setRefSummary(res.summary ?? null);
      setRefCommissions(res.commissions ?? []);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load referral analytics',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setRefLoading(false);
    }
  }, [canRefTab, refStatusFilter, pushToast]);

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
    else if (activeTab === 'referrals') void loadReferralAnalytics();
  }, [
    canAccessPage,
    activeTab,
    loadAdvertisers,
    loadCampaigns,
    loadDeposits,
    loadSubmissionOversight,
    loadWebhookLogs,
    loadReferralAnalytics,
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

  function openAdvBalanceModal(adv: AdvertiserRecord) {
    setAdvBalanceTarget(adv);
    setAdvBalanceType('credit');
    setAdvBalanceAmount('');
    setAdvBalanceReason('');
    setAdvBalanceError(null);
    setAdvBalanceConfirmStep(false);
    setAdvBalanceIdemKey(generateIdempotencyKey('adv_bal'));
  }

  async function handleConfirmAdvBalance() {
    if (!advBalanceTarget || adjustingAdvBalance || !canManageBalances) return;
    const check = validateAdvertiserBalanceAdjustment(advBalanceAmount, advBalanceReason);
    if (!check.valid || check.amount === undefined) {
      setAdvBalanceError(check.error ?? 'Invalid balance adjustment.');
      return;
    }
    if (!advBalanceConfirmStep) {
      setAdvBalanceError(null);
      setAdvBalanceConfirmStep(true);
      return;
    }

    setAdjustingAdvBalance(true);
    setAdvBalanceError(null);
    try {
      await adminApi.adjustAdvertiserBalance({
        advertiserId: advBalanceTarget.id,
        amount: check.amount,
        type: advBalanceType,
        reason: advBalanceReason.trim(),
        idempotencyKey: advBalanceIdemKey,
      });
      pushToast({
        variant: 'success',
        title: `Advertiser balance ${advBalanceType === 'credit' ? 'credited' : 'deducted'}`,
        description: `${formatUsd(check.amount)} (${formatCoins(usdToCoins(check.amount))})`,
      });
      const updatedId = advBalanceTarget.id;
      setAdvBalanceTarget(null);
      await Promise.all([
        loadAdvertisers(),
        loadAnalytics(),
        detailAdvertiser?.id === updatedId
          ? openAdvertiserDetails(detailAdvertiser)
          : Promise.resolve(),
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to adjust advertiser balance.';
      setAdvBalanceError(msg);
      pushToast({
        variant: 'error',
        title: 'Advertiser balance adjustment failed',
        description: msg,
      });
    } finally {
      setAdjustingAdvBalance(false);
    }
  }

  function openAdvFreezeModal(adv: AdvertiserRecord) {
    const isCurrentlyFrozen = adv.status === 'suspended';
    setAdvFreezeTarget(adv);
    setAdvFreezeAction(!isCurrentlyFrozen);
    setAdvFreezeAlsoUser(false);
    setAdvFreezeReason('');
    setAdvFreezeError(null);
  }

  async function handleConfirmAdvFreeze(e: React.FormEvent) {
    e.preventDefault();
    if (!advFreezeTarget || freezingAdv || !canManageUsers) return;
    if (advFreezeReason.trim().length < 3) {
      setAdvFreezeError('Audit reason must be at least 3 characters.');
      return;
    }

    setFreezingAdv(true);
    setAdvFreezeError(null);
    try {
      const res = await adminApi.cascadeFreezeAdvertiser({
        advertiserId: advFreezeTarget.id,
        reason: advFreezeReason.trim(),
        freeze: advFreezeAction,
        alsoSuspendLinkedUser: advFreezeAlsoUser,
      });
      pushToast({
        variant: 'success',
        title: advFreezeAction ? 'Advertiser cascade-frozen' : 'Advertiser unfrozen',
        description:
          res.message ||
          `${advFreezeTarget.username ? `@${advFreezeTarget.username}` : advFreezeTarget.id} updated.`,
      });
      const updatedId = advFreezeTarget.id;
      setAdvFreezeTarget(null);
      setAdvFreezeReason('');
      await Promise.all([
        loadAdvertisers(),
        canCampTab ? loadCampaigns() : Promise.resolve(),
        loadAnalytics(),
        detailAdvertiser?.id === updatedId
          ? openAdvertiserDetails(detailAdvertiser)
          : Promise.resolve(),
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to execute cascade freeze.';
      setAdvFreezeError(msg);
      pushToast({
        variant: 'error',
        title: 'Cascade freeze action failed',
        description: msg,
      });
    } finally {
      setFreezingAdv(false);
    }
  }

  async function handleExportServerAdvertiserLedger() {
    if (exportingServerLedger) return;
    setExportingServerLedger(true);
    try {
      const res = await adminApi.exportAdminReport({
        reportType: 'advertiser_ledger',
        limit: 2000,
      });
      const { csv, rowCount } = formatServerReportToCsv(res);
      triggerCsvDownload(
        `advertiser-ledger-${new Date().toISOString().slice(0, 10)}.csv`,
        csv,
      );
      pushToast({
        variant: 'success',
        title: 'Server ledger report exported',
        description: `Downloaded ${formatNumber(res.count ?? rowCount)} ledger row(s).`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to export server report',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setExportingServerLedger(false);
    }
  }

  function openSubOverrideModal(sub: AdvertiserSubmissionRecord) {
    setSubOverrideTarget(sub);
    setSubOverrideDecision(canManageBalances && sub.status === 'rejected' ? 'approved' : 'rejected');
    setSubOverrideReason('');
    setSubOverrideError(null);
  }

  async function handleConfirmSubOverride(e: React.FormEvent) {
    e.preventDefault();
    if (!subOverrideTarget || overridingSub || !canReviewSubmissions) return;
    if (subOverrideDecision === 'approved' && !canManageBalances) {
      setSubOverrideError('Approving an escrow payout requires manage_balances permission.');
      return;
    }
    if (subOverrideReason.trim().length < 3) {
      setSubOverrideError('Dispute resolution reason must be at least 3 characters.');
      return;
    }

    setOverridingSub(true);
    setSubOverrideError(null);
    try {
      const res = await adminApi.overrideAdvertiserSubmission({
        submissionId: subOverrideTarget.id,
        decision: subOverrideDecision,
        reason: subOverrideReason.trim(),
      });
      pushToast({
        variant: 'success',
        title: `Submission dispute overridden (${subOverrideDecision})`,
        description: res.message || `Submission ${subOverrideTarget.id.slice(0, 10)} resolved.`,
      });
      setSubOverrideTarget(null);
      setSubOverrideReason('');
      await Promise.all([loadSubmissionOversight(), loadAnalytics()]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to override submission.';
      setSubOverrideError(msg);
      pushToast({
        variant: 'error',
        title: 'Dispute override failed',
        description: msg,
      });
    } finally {
      setOverridingSub(false);
    }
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

  async function handleConfirmFeeRefund(e: React.FormEvent) {
    e.preventDefault();
    if (!feeRefundTarget || refundingFee || !canManageBalances) return;

    const feeCharged = Number(
      feeRefundTarget.platform_fee_amount ?? feeRefundTarget.platform_fee_usd ?? 0,
    );
    const alreadyRefunded = Number(feeRefundTarget.refunded_fee_amount ?? 0);
    const maxRefundable = Math.max(0, Number((feeCharged - alreadyRefunded).toFixed(8)));

    let parsedAmount: number | undefined;
    const rawAmt = feeRefundAmountUsd.trim();
    if (rawAmt !== '') {
      const num = Number.parseFloat(rawAmt);
      if (!Number.isFinite(num) || num <= 0) {
        setFeeRefundError('Partial fee refund amount must be greater than $0.00.');
        return;
      }
      if (num > maxRefundable + 1e-8) {
        setFeeRefundError(
          `Refund amount cannot exceed remaining refundable fee (${formatMicroUsd(maxRefundable, 8)}).`,
        );
        return;
      }
      parsedAmount = Number(num.toFixed(8));
    }

    if (feeRefundReason.trim().length < 3) {
      setFeeRefundError('Audit reason must be at least 3 characters.');
      return;
    }

    setFeeRefundError(null);
    setRefundingFee(true);
    try {
      const res = await adminApi.refundAdvertiserCampaignFee({
        campaignId: feeRefundTarget.id,
        ...(parsedAmount !== undefined ? { refundFeeUsd: parsedAmount } : {}),
        reason: feeRefundReason.trim(),
      });
      const clawbackText =
        res.reversed_referral_commission > 0
          ? ` Reversed ${formatMicroUsd(res.reversed_referral_commission, 8)} referrer commission.`
          : '';
      pushToast({
        variant: 'success',
        title: 'Campaign platform fee refunded',
        description: `Refunded ${formatMicroUsd(res.refunded_fee_usd, 8)} to advertiser available balance.${clawbackText}`,
      });
      setFeeRefundTarget(null);
      setFeeRefundAmountUsd('');
      setFeeRefundReason('');
      await Promise.all([
        loadCampaigns(),
        loadAnalytics(),
        canRefTab ? loadReferralAnalytics() : Promise.resolve(),
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to refund campaign fee.';
      setFeeRefundError(msg);
      pushToast({
        variant: 'error',
        title: 'Fee refund failed',
        description: msg,
      });
    } finally {
      setRefundingFee(false);
    }
  }

  function handleExportReferralCsv() {
    if (refCommissions.length === 0) {
      pushToast({
        variant: 'info',
        title: 'Nothing to export',
        description: 'No referral commission rows are currently loaded.',
      });
      return;
    }
    const headers = [
      'id',
      'campaign_id',
      'campaign_title',
      'advertiser_username',
      'referrer_username',
      'commission_rate_percent',
      'commission_amount_usd',
      'payvora_net_revenue_usd',
      'reversed_amount_usd',
      'status',
      'reversal_reason',
      'created_at',
      'released_at',
      'reversed_at',
    ];
    const rows = refCommissions.map((rc) => [
      rc.id,
      rc.campaign_id ?? rc.campaign?.id ?? '',
      rc.campaign?.title ?? '',
      rc.advertiser?.username ? `@${rc.advertiser.username}` : rc.advertiser_id ?? '',
      rc.referrer?.username ? `@${rc.referrer.username}` : rc.referrer_user_id,
      rc.commission_rate,
      rc.commission_amount,
      rc.payvora_net_revenue,
      rc.reversed_amount,
      rc.status,
      rc.reversal_reason ?? '',
      rc.created_at,
      rc.released_at ?? '',
      rc.reversed_at ?? '',
    ]);
    triggerCsvDownload('advertiser-referral-commissions.csv', buildCsvContent(headers, rows));
  }

  function openSlaCheckModal() {
    setSlaOverrideHours(String(slaHours || 72));
    setSlaOverrideLimit('');
    setSlaModalOpen(true);
  }

  async function handleRunSlaCheck(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!canRunSlaCheck || runningSlaCheck) return;

    const trimmedHours = slaOverrideHours.trim();
    const trimmedLimit = slaOverrideLimit.trim();
    const parsedHours = trimmedHours === '' ? undefined : Number(trimmedHours);
    const parsedLimit = trimmedLimit === '' ? undefined : Number.parseInt(trimmedLimit, 10);

    if (
      parsedHours !== undefined &&
      (!Number.isFinite(parsedHours) || parsedHours < 1 || parsedHours > 720)
    ) {
      pushToast({
        variant: 'error',
        title: 'Invalid SLA hours',
        description: 'Enter a value between 1 and 720 hours (default 72h).',
      });
      return;
    }

    if (
      parsedLimit !== undefined &&
      (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 500)
    ) {
      pushToast({
        variant: 'error',
        title: 'Invalid batch limit',
        description: 'Enter a whole number between 1 and 500.',
      });
      return;
    }

    setRunningSlaCheck(true);
    try {
      const res = await adminApi.runAdvertiserSlaAutoApprove({
        ...(parsedHours !== undefined ? { slaHours: parsedHours } : {}),
        ...(parsedLimit !== undefined ? { limit: parsedLimit } : {}),
      });
      const count = res.processedCount ?? 0;
      pushToast({
        variant: 'success',
        title: `${parsedHours ?? slaHours}h Auto-SLA Check Complete`,
        description:
          res.message ||
          `Processed ${formatNumber(count)} overdue pending submission${count === 1 ? '' : 's'}.`,
      });
      setSlaModalOpen(false);
      await Promise.all([loadSubmissionOversight(), loadAnalytics()]);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to run Auto-SLA check',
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
            else if (activeTab === 'referrals') void loadReferralAnalytics();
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
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-800/50" />
            ))}
          </div>
        ) : analytics ? (
          (() => {
            const grossFee = analytics.advertiserFeeRevenueUsd ?? 0;
            const refundedFee = analytics.advertiserFeeRefundedUsd ?? 0;
            const refTotal = analytics.advertiserReferralTotalUsd ?? 0;
            const refPending = analytics.advertiserReferralPendingUsd ?? 0;
            const refAvail = analytics.advertiserReferralAvailableUsd ?? 0;
            const refRev = analytics.advertiserReferralReversedUsd ?? 0;
            const netFee =
              analytics.advertiserNetFeeRevenueUsd ??
              Math.max(0, grossFee - refundedFee - refTotal);

            return (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
                  <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-400">
                    Avail: {formatUsd(analytics.totalAvailableUsd)} · Spent:{' '}
                    {formatUsd(analytics.totalSpentUsd)}
                  </p>
                </div>

                <div className="fintech-card rounded-xl p-4">
                  <p className="text-xs text-slate-400">Gross Platform Fees</p>
                  <p className="mt-2 font-mono text-xl font-bold tabular-nums text-sky-300">
                    {formatMicroUsd(grossFee, 8)}
                  </p>
                  <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-400">
                    Refunded: {formatMicroUsd(refundedFee, 8)}
                  </p>
                </div>

                <div className="fintech-card rounded-xl p-4">
                  <p className="text-xs text-slate-400">Referral Commissions</p>
                  <p className="mt-2 font-mono text-xl font-bold tabular-nums text-amber-300">
                    {formatMicroUsd(refTotal, 8)}
                  </p>
                  <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-400">
                    Pend: {formatMicroUsd(refPending, 6)} · Avail: {formatMicroUsd(refAvail, 6)}
                    {refRev > 0 ? ` · Rev: ${formatMicroUsd(refRev, 6)}` : ''}
                  </p>
                </div>

                <div className="fintech-card rounded-xl p-4">
                  <p className="text-xs text-slate-400">Payvora Net Fee Revenue</p>
                  <p className="mt-2 font-mono text-xl font-bold tabular-nums text-emerald-400">
                    {formatMicroUsd(netFee, 8)}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    After fee refunds &amp; referrer share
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
            );
          })()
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

              <button
                type="button"
                disabled={exportingServerLedger}
                onClick={() => void handleExportServerAdvertiserLedger()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 px-3 text-xs font-medium text-sky-300 hover:bg-blue-500/20 disabled:opacity-50 whitespace-nowrap"
              >
                <Download className={`h-3.5 w-3.5 ${exportingServerLedger ? 'animate-pulse' : ''}`} />
                <span>
                  {exportingServerLedger ? 'Exporting...' : 'Export Full Report (Server)'}
                </span>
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
                              {canManageBalances ? (
                                <button
                                  type="button"
                                  onClick={() => openAdvBalanceModal(adv)}
                                  className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800"
                                >
                                  <DollarSign className="h-3 w-3" />
                                  <span>Adjust</span>
                                </button>
                              ) : null}
                              {canManageUsers ? (
                                <button
                                  type="button"
                                  onClick={() => openAdvFreezeModal(adv)}
                                  className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-medium ${
                                    adv.status === 'suspended'
                                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                                      : 'border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20'
                                  }`}
                                >
                                  <Snowflake className="h-3 w-3" />
                                  <span>{adv.status === 'suspended' ? 'Unfreeze' : 'Freeze'}</span>
                                </button>
                              ) : null}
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
                      <th className="px-5 py-3">Campaign / Billing</th>
                      <th className="px-5 py-3">Advertiser</th>
                      <th className="px-5 py-3 text-right">Reward / Slot</th>
                      <th className="px-5 py-3 text-right">Pool / Fee / Escrow</th>
                      <th className="px-5 py-3 text-right">Referral &amp; Net Fee</th>
                      <th className="px-5 py-3">Completions</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Actions</th>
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
                      const billingModel = camp.billing_model ?? 'upfront_fee';
                      const grossBudget = camp.gross_budget ?? camp.total_budget_usd ?? 0;
                      const workerPool =
                        camp.worker_pool_amount ?? Number((rewardUsd * maxSlots).toFixed(8));
                      const platformFee =
                        camp.platform_fee_amount ?? camp.platform_fee_usd ?? 0;
                      const refundedFee = camp.refunded_fee_amount ?? 0;
                      const remainingRefundableFee = Math.max(
                        0,
                        Number((platformFee - refundedFee).toFixed(8)),
                      );
                      const reservedRemaining =
                        camp.reserved_remaining ?? camp.reserved_usd ?? 0;
                      const spentAmount = camp.spent_amount ?? camp.spent_usd ?? 0;
                      const refComm = camp.referral_commission;
                      const refCommAmount =
                        refComm?.commission_amount ?? camp.referral_commission_amount ?? 0;
                      const payvoraNet =
                        refComm?.payvora_net_revenue ??
                        camp.payvora_net_revenue ??
                        Math.max(0, remainingRefundableFee - refCommAmount);
                      const canRefundFee =
                        canManageBalances &&
                        billingModel === 'upfront_fee' &&
                        remainingRefundableFee > 0;

                      return (
                        <tr key={camp.id} className="hover:bg-slate-800/30">
                          <td className="px-5 py-3.5">
                            <p className="font-medium text-slate-100">
                              {camp.title || camp.task?.title || 'Advertiser Campaign'}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <StatusBadge status={billingModel} />
                              <span className="font-mono text-[11px] text-slate-400">
                                {camp.id.slice(0, 10)}
                                {campCategory ? ` · ${campCategory}` : ''}
                              </span>
                            </div>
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
                            {camp.advertiser?.referred_by_user_id ? (
                              <span className="mt-1 inline-flex items-center rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                                Referred Sponsor
                              </span>
                            ) : null}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono tabular-nums">
                            <p className="font-semibold text-amber-300">
                              {formatCoins(rewardCoins)}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {formatMicroUsd(rewardUsd, 6)}
                            </p>
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums">
                            <p className="text-slate-100">
                              Pool: {formatMicroUsd(workerPool, 6)} · Total:{' '}
                              {formatMicroUsd(grossBudget, 6)}
                            </p>
                            <p className="text-sky-300">
                              Fee: {formatMicroUsd(platformFee, 8)}
                              {refundedFee > 0 ? (
                                <span className="text-amber-300">
                                  {' '}
                                  (Ref: {formatMicroUsd(refundedFee, 8)})
                                </span>
                              ) : null}
                            </p>
                            <p className="text-indigo-300">
                              Res: {formatMicroUsd(reservedRemaining, 6)} · Spent:{' '}
                              <span className="text-emerald-400">
                                {formatMicroUsd(spentAmount, 6)}
                              </span>
                            </p>
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums">
                            {refComm || refCommAmount > 0 ? (
                              <div className="space-y-1">
                                <p className="text-amber-300">
                                  Ref: {formatMicroUsd(refCommAmount, 8)}
                                </p>
                                {refComm?.status ? (
                                  <div className="flex justify-end">
                                    <StatusBadge status={refComm.status} />
                                  </div>
                                ) : null}
                                <p className="text-[11px] text-emerald-400">
                                  Net: {formatMicroUsd(payvoraNet, 8)}
                                </p>
                              </div>
                            ) : (
                              <div>
                                <p className="text-[11px] text-slate-500">No Referrer</p>
                                <p className="text-emerald-400">
                                  Net: {formatMicroUsd(payvoraNet, 8)}
                                </p>
                              </div>
                            )}
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="w-28">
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
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setDetailCampaign(camp);
                                  setCampDetailTab('overview');
                                }}
                                className="inline-flex items-center gap-1 rounded border border-blue-500/35 bg-blue-500/10 px-2 py-1 text-xs font-medium text-blue-300 hover:bg-blue-500/20"
                              >
                                <Eye className="h-3 w-3" />
                                <span>Inspect</span>
                              </button>
                              {canModerate ? (
                                <>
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
                                    <span>Cancel &amp; Refund</span>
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
                                </>
                              ) : (
                                <span className="text-xs text-slate-500">Finalized</span>
                              )}

                              {canRefundFee ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setFeeRefundTarget(camp);
                                    setFeeRefundAmountUsd('');
                                    setFeeRefundReason('');
                                    setFeeRefundError(null);
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs font-medium text-amber-300 hover:bg-amber-500/20 whitespace-nowrap"
                                >
                                  <Receipt className="h-3 w-3" />
                                  <span>Refund Fee</span>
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
                onClick={openSlaCheckModal}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3.5 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25 disabled:opacity-50 whitespace-nowrap"
              >
                <Clock className={`h-3.5 w-3.5 ${runningSlaCheck ? 'animate-spin' : ''}`} />
                <span>
                  {runningSlaCheck ? 'Running Auto-SLA...' : `Run ${slaHours}h Auto-Approve Check`}
                </span>
              </button>
            ) : null}
          </div>

          <div className="fintech-card flex flex-wrap items-center gap-3 rounded-xl p-3.5">
            <select
              aria-label="Filter advertiser submissions by status"
              value={subStatusFilter}
              onChange={(e) => {
                setSubStatusFilter(e.target.value as 'all' | 'pending' | 'approved' | 'rejected');
                setSubPage(1);
              }}
              className="h-9 rounded-lg border border-slate-800 bg-[#060913] px-3 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>

            <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-slate-800 bg-[#060913] px-3 text-xs font-medium text-slate-200 hover:border-slate-700">
              <input
                type="checkbox"
                checked={subSlaOverdueOnly}
                onChange={(e) => {
                  setSubSlaOverdueOnly(e.target.checked);
                  setSubPage(1);
                }}
                className="h-3.5 w-3.5 accent-amber-500"
              />
              <span>SLA Overdue Only</span>
            </label>

            <input
              type="text"
              value={subAdvertiserFilter}
              onChange={(e) => {
                setSubAdvertiserFilter(e.target.value);
                setSubPage(1);
              }}
              placeholder="Filter by Advertiser ID..."
              aria-label="Filter by advertiser ID"
              className="h-9 w-48 rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />

            <input
              type="text"
              value={subTaskFilter}
              onChange={(e) => {
                setSubTaskFilter(e.target.value);
                setSubPage(1);
              }}
              placeholder="Filter by Task ID..."
              aria-label="Filter by task ID"
              className="h-9 w-48 rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />

            {(subStatusFilter !== 'all' ||
              subSlaOverdueOnly ||
              subAdvertiserFilter ||
              subTaskFilter) ? (
              <button
                type="button"
                onClick={() => {
                  setSubStatusFilter('all');
                  setSubSlaOverdueOnly(false);
                  setSubAdvertiserFilter('');
                  setSubTaskFilter('');
                  setSubPage(1);
                }}
                className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-700 px-3 text-xs text-slate-300 hover:bg-slate-800"
              >
                Reset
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
              <Pagination
                page={subPage}
                limit={subLimit}
                total={subTotal}
                onPageChange={setSubPage}
                disabled={subOversightLoading}
              />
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

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#060913] px-3.5 py-2.5 text-xs text-slate-300">
                    <span>
                      Managed by Advertiser Bot review queue (auto-approved after {slaHours}h if
                      unreviewed).
                    </span>
                    {canReviewSubmissions ? (
                      <button
                        type="button"
                        onClick={() => openSubOverrideModal(selectedAdvSub)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/20 whitespace-nowrap"
                      >
                        <Scale className="h-3.5 w-3.5" />
                        <span>Override / Resolve Dispute</span>
                      </button>
                    ) : null}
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

      {/* TAB 6: REFERRAL ANALYTICS */}
      {activeTab === 'referrals' && visibleTabs.includes('referrals') ? (
        <div className="space-y-5">
          {refSummary ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
              <div className="fintech-card rounded-xl p-4">
                <p className="text-xs text-slate-400">Total Commissions</p>
                <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-slate-100">
                  {formatMicroUsd(refSummary.totalCommissionsUsd, 8)}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-amber-300/90">
                  {formatCoins(usdToCoins(refSummary.totalCommissionsUsd))}
                </p>
              </div>
              <div className="fintech-card rounded-xl p-4">
                <p className="text-xs text-slate-400">Pending Escrow</p>
                <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-amber-300">
                  {formatMicroUsd(refSummary.pendingCommissionsUsd, 8)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">Held until campaign completes</p>
              </div>
              <div className="fintech-card rounded-xl p-4">
                <p className="text-xs text-slate-400">Available / Released</p>
                <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-emerald-400">
                  {formatMicroUsd(refSummary.availableCommissionsUsd, 8)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">Credited to worker wallets</p>
              </div>
              <div className="fintech-card rounded-xl p-4">
                <p className="text-xs text-slate-400">Reversed / Clawback</p>
                <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-rose-400">
                  {formatMicroUsd(refSummary.reversedCommissionsUsd, 8)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">Cancelled or fee-refunded</p>
              </div>
              <div className="fintech-card rounded-xl p-4">
                <p className="text-xs text-slate-400">Gross Platform Fees</p>
                <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-sky-300">
                  {formatMicroUsd(refSummary.grossPlatformFeeUsd, 8)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">Referred sponsor fees</p>
              </div>
              <div className="fintech-card rounded-xl p-4">
                <p className="text-xs text-slate-400">Payvora Net Revenue</p>
                <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-emerald-300">
                  {formatMicroUsd(refSummary.payvoraNetFeeRevenueUsd, 8)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">Net retained after 10% share</p>
              </div>
            </div>
          ) : null}

          <div className="fintech-card flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5">
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#060913] p-1">
              {(['all', 'pending', 'available', 'reversed'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setRefStatusFilter(st)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                    refStatusFilter === st
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-3">
              <p className="text-xs text-slate-400">
                10% of upfront platform fee held <span className="font-mono">pending</span> and
                released when campaign finishes.
              </p>
              <button
                type="button"
                disabled={refLoading || refCommissions.length === 0}
                onClick={handleExportReferralCsv}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-700 bg-[#060913] px-3 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          <div className="overflow-hidden fintech-card rounded-xl">
            <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-semibold text-slate-100">
                  Advertiser Referral Commissions Ledger
                </h2>
              </div>
              <span className="font-mono text-xs text-slate-400">
                {formatNumber(refCommissions.length)} records
              </span>
            </div>

            {refLoading ? (
              <TableSkeleton rows={5} cols={7} />
            ) : refCommissions.length === 0 ? (
              <div className="px-6 py-12 text-center text-xs text-slate-400">
                No {refStatusFilter === 'all' ? '' : refStatusFilter} advertiser referral commissions
                found.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                    <tr>
                      <th className="px-5 py-3">Campaign</th>
                      <th className="px-5 py-3">Advertiser</th>
                      <th className="px-5 py-3">Referrer (Worker)</th>
                      <th className="px-5 py-3 text-right">Fee / Rate</th>
                      <th className="px-5 py-3 text-right">Commission</th>
                      <th className="px-5 py-3 text-right">Payvora Net</th>
                      <th className="px-5 py-3">Status &amp; Reversal</th>
                      <th className="px-5 py-3 text-right">Created / Released</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {refCommissions.map((rc) => {
                      const advName = rc.advertiser?.username
                        ? `@${rc.advertiser.username}`
                        : rc.advertiser?.first_name ||
                          rc.advertiser_id?.slice(0, 10) ||
                          '—';
                      const refName = rc.referrer?.username
                        ? `@${rc.referrer.username}`
                        : rc.referrer?.first_name || rc.referrer_user_id.slice(0, 10);
                      const campFee = rc.campaign?.platform_fee_amount;

                      return (
                        <tr key={rc.id} className="hover:bg-slate-800/30">
                          <td className="px-5 py-3">
                            <p className="font-medium text-slate-100">
                              {rc.campaign?.title || rc.campaign_id?.slice(0, 12) || 'Campaign'}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              {rc.campaign?.status ? (
                                <StatusBadge status={rc.campaign.status} />
                              ) : null}
                            </div>
                          </td>
                          <td className="px-5 py-3 text-slate-300">
                            <p className="font-medium">{advName}</p>
                            {rc.advertiser?.telegram_id ? (
                              <p className="font-mono text-[11px] text-slate-500">
                                TG: {rc.advertiser.telegram_id}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-5 py-3 text-slate-200">
                            <p className="font-medium">{refName}</p>
                            <p className="font-mono text-[11px] text-slate-500">
                              {rc.referrer?.telegram_id
                                ? `TG: ${rc.referrer.telegram_id}`
                                : rc.referrer_user_id.slice(0, 10)}
                            </p>
                          </td>
                          <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-300">
                            <p>{typeof campFee === 'number' ? formatMicroUsd(campFee, 8) : '—'}</p>
                            <p className="text-[11px] text-slate-500">{rc.commission_rate}% share</p>
                          </td>
                          <td className="px-5 py-3 text-right font-mono tabular-nums">
                            <p className="font-semibold text-amber-300">
                              {formatMicroUsd(rc.commission_amount, 8)}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {formatCoins(usdToCoins(rc.commission_amount))}
                            </p>
                          </td>
                          <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums text-emerald-400">
                            {formatMicroUsd(rc.payvora_net_revenue, 8)}
                          </td>
                          <td className="px-5 py-3">
                            <StatusBadge status={rc.status} />
                            {rc.reversed_amount > 0 ? (
                              <p className="mt-1 font-mono text-[11px] text-rose-300">
                                Rev: {formatMicroUsd(rc.reversed_amount, 8)}
                              </p>
                            ) : null}
                            {rc.reversal_reason ? (
                              <p className="mt-0.5 max-w-xs text-[11px] text-slate-400">
                                {rc.reversal_reason}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-400">
                            <p>{formatDateTime(rc.created_at)}</p>
                            {rc.released_at ? (
                              <p className="text-[11px] text-emerald-400/90">
                                Rel: {formatDateTime(rc.released_at)}
                              </p>
                            ) : rc.reversed_at ? (
                              <p className="text-[11px] text-rose-400/90">
                                Rev: {formatDateTime(rc.reversed_at)}
                              </p>
                            ) : null}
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
                    id: 'referrals',
                    label: `Referrals (${detailData.referralCommissions?.length ?? 0})`,
                  },
                  {
                    id: 'notifications',
                    label: `Bot Alerts (${detailData.notifications?.length ?? 0})`,
                  },
                  ...(canViewAuditLogs ? [{ id: 'timeline' as const, label: 'Timeline' }] : []),
                  { id: 'notes', label: 'Admin Notes' },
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
                  <div>
                    <span className="text-slate-400">Referred By Worker: </span>
                    {profileAdv.referred_by_user_id ? (
                      <span className="font-mono text-emerald-300">
                        {profileAdv.referred_by_user_id}
                      </span>
                    ) : (
                      <span className="text-slate-500">Direct Sign-up</span>
                    )}
                  </div>
                  <div>
                    <span className="text-slate-400">Last Active: </span>
                    <span className="font-mono text-slate-200">
                      {formatDateTime(profileAdv.last_active_at)}
                    </span>
                  </div>
                  {profileAdv.suspicion_note ? (
                    <div className="sm:col-span-2">
                      <span className="text-amber-300">Suspicion Note: </span>
                      <span className="text-slate-200">{profileAdv.suspicion_note}</span>
                    </div>
                  ) : null}
                </div>

                {canManageBalances || canManageUsers ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {canManageBalances ? (
                      <button
                        type="button"
                        onClick={() => openAdvBalanceModal(profileAdv)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
                      >
                        <DollarSign className="h-3.5 w-3.5" />
                        <span>Adjust Advertiser Balance</span>
                      </button>
                    ) : null}
                    {canManageUsers ? (
                      <button
                        type="button"
                        onClick={() => openAdvFreezeModal(profileAdv)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                          profileAdv.status === 'suspended'
                            ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                            : 'border-red-500/35 bg-red-500/10 text-red-300 hover:bg-red-500/20'
                        }`}
                      >
                        <Snowflake className="h-3.5 w-3.5" />
                        <span>
                          {profileAdv.status === 'suspended'
                            ? 'Unfreeze Advertiser'
                            : 'Cascade Freeze Advertiser'}
                        </span>
                      </button>
                    ) : null}
                  </div>
                ) : null}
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
                      {detailData.ledger.map((entry) => {
                        const rawType = entry.entry_type ?? entry.type ?? '';
                        const isNeg = entry.amount < 0;
                        return (
                          <tr key={entry.id}>
                            <td className="px-4 py-2.5 text-slate-200">
                              <span className="font-medium">{formatLedgerEntryLabel(rawType)}</span>
                            </td>
                            <td className="max-w-xs truncate px-4 py-2.5 text-slate-300">
                              {entry.description || entry.reference_id || '—'}
                            </td>
                            <td
                              className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums ${
                                isNeg ? 'text-rose-400' : 'text-emerald-400'
                              }`}
                            >
                              {isNeg
                                ? `-${formatMicroUsd(Math.abs(entry.amount), 8)}`
                                : `+${formatMicroUsd(entry.amount, 8)}`}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-slate-400">
                              {formatDateTime(entry.created_at)}
                            </td>
                          </tr>
                        );
                      })}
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
                        <th className="px-4 py-2.5">Billing</th>
                        <th className="px-4 py-2.5 text-right">Budget</th>
                        <th className="px-4 py-2.5 text-right">Platform Fee</th>
                        <th className="px-4 py-2.5 text-right">Spent</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">Created</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {detailData.campaigns.map((c) => {
                        const feeAmt = c.platform_fee_amount ?? c.platform_fee_usd ?? 0;
                        const refFee = c.refunded_fee_amount ?? 0;
                        return (
                          <tr key={c.id}>
                            <td className="px-4 py-2.5 text-slate-200">
                              {c.title || c.task?.title || c.id.slice(0, 12)}
                            </td>
                            <td className="px-4 py-2.5">
                              <StatusBadge status={c.billing_model ?? 'upfront_fee'} />
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-slate-200">
                              {formatMicroUsd(c.gross_budget ?? c.total_budget_usd ?? 0, 6)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-sky-300">
                              {formatMicroUsd(feeAmt, 8)}
                              {refFee > 0 ? (
                                <span className="block text-[10px] text-amber-300">
                                  Ref: {formatMicroUsd(refFee, 8)}
                                </span>
                              ) : null}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-emerald-400">
                              {formatMicroUsd(c.spent_amount ?? c.spent_usd ?? 0, 6)}
                            </td>
                            <td className="px-4 py-2.5">
                              <StatusBadge status={c.status} />
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-slate-400">
                              {formatDateTime(c.created_at)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="py-8 text-center text-xs text-slate-400">
                  No campaigns created by this advertiser yet.
                </p>
              )
            ) : null}

            {detailTab === 'referrals' ? (
              detailData.referralCommissions?.length ? (
                <div className="overflow-x-auto rounded-lg border border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 bg-[#060913] text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5">Campaign</th>
                        <th className="px-4 py-2.5">Referrer</th>
                        <th className="px-4 py-2.5 text-right">Commission</th>
                        <th className="px-4 py-2.5 text-right">Payvora Net</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {detailData.referralCommissions.map((rc) => (
                        <tr key={rc.id}>
                          <td className="px-4 py-2.5 text-slate-200">
                            {rc.campaign?.title || rc.campaign_id?.slice(0, 12) || '—'}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-300">
                            {rc.referrer?.username
                              ? `@${rc.referrer.username}`
                              : rc.referrer_user_id.slice(0, 10)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold text-amber-300">
                            {formatMicroUsd(rc.commission_amount, 8)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-emerald-400">
                            {formatMicroUsd(rc.payvora_net_revenue, 8)}
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge status={rc.status} />
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-400">
                            {formatDateTime(rc.created_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="py-8 text-center text-xs text-slate-400">
                  No advertiser referral commissions associated with this account.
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

            {detailTab === 'timeline' && canViewAuditLogs ? (
              <EntityTimelinePanel targetType="advertiser" targetId={profileAdv.id} />
            ) : null}

            {detailTab === 'notes' ? (
              <AdminNotesPanel targetType="advertiser" targetId={profileAdv.id} />
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Campaign Details & Traceability Modal */}
      <Modal
        open={Boolean(detailCampaign)}
        title={
          detailCampaign?.title || detailCampaign?.task?.title || 'Campaign Details & Traceability'
        }
        subtitle={detailCampaign ? `Campaign ID: ${detailCampaign.id}` : undefined}
        onClose={() => setDetailCampaign(null)}
        maxWidthClass="max-w-4xl"
      >
        {detailCampaign ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#060913] p-1">
              {(
                [
                  { id: 'overview', label: 'Campaign Overview' },
                  ...(canViewAuditLogs ? [{ id: 'timeline' as const, label: 'Timeline' }] : []),
                  { id: 'notes', label: 'Admin Notes' },
                ] as { id: CampaignDetailTab; label: string }[]
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setCampDetailTab(t.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    campDetailTab === t.id
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {campDetailTab === 'overview' ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                    <p className="text-[11px] text-slate-400">Reward / Slot</p>
                    <p className="mt-1 font-mono text-base font-bold text-amber-300">
                      {formatCoins(
                        detailCampaign.reward_per_completion_coins ??
                          detailCampaign.task?.reward_coins ??
                          usdToCoins(
                            detailCampaign.reward_per_worker ??
                              detailCampaign.reward_per_completion_usd ??
                              detailCampaign.task?.reward ??
                              0,
                          ),
                      )}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                      {formatMicroUsd(
                        detailCampaign.reward_per_worker ??
                          detailCampaign.reward_per_completion_usd ??
                          detailCampaign.task?.reward ??
                          0,
                        6,
                      )}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                    <p className="text-[11px] text-slate-400">Gross Budget</p>
                    <p className="mt-1 font-mono text-base font-bold text-slate-100">
                      {formatMicroUsd(
                        detailCampaign.gross_budget ?? detailCampaign.total_budget_usd ?? 0,
                        6,
                      )}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                    <p className="text-[11px] text-slate-400">Reserved Escrow</p>
                    <p className="mt-1 font-mono text-base font-bold text-indigo-300">
                      {formatMicroUsd(
                        detailCampaign.reserved_remaining ?? detailCampaign.reserved_usd ?? 0,
                        6,
                      )}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                    <p className="text-[11px] text-slate-400">Platform Fee</p>
                    <p className="mt-1 font-mono text-base font-bold text-sky-300">
                      {formatMicroUsd(
                        detailCampaign.platform_fee_amount ?? detailCampaign.platform_fee_usd ?? 0,
                        8,
                      )}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-800 bg-[#060913] p-4 text-xs sm:grid-cols-2">
                  <div>
                    <span className="text-slate-400">Status: </span>
                    <StatusBadge status={detailCampaign.status} />
                  </div>
                  <div>
                    <span className="text-slate-400">Billing Model: </span>
                    <StatusBadge status={detailCampaign.billing_model ?? 'upfront_fee'} />
                  </div>
                  <div>
                    <span className="text-slate-400">Advertiser: </span>
                    <span className="font-mono text-slate-200">
                      {detailCampaign.advertiser?.username
                        ? `@${detailCampaign.advertiser.username}`
                        : detailCampaign.advertiser_id}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">Linked Task ID: </span>
                    <span className="font-mono text-slate-200">
                      {detailCampaign.task_id || detailCampaign.task?.id || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">Completions: </span>
                    <span className="font-mono text-slate-200">
                      {formatNumber(
                        detailCampaign.current_completions ??
                          detailCampaign.task?.current_completions ??
                          0,
                      )}{' '}
                      /{' '}
                      {formatNumber(
                        detailCampaign.total_slots ??
                          detailCampaign.max_completions ??
                          detailCampaign.task?.max_completions ??
                          0,
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">Created: </span>
                    <span className="font-mono text-slate-200">
                      {formatDateTime(detailCampaign.created_at)}
                    </span>
                  </div>
                  {detailCampaign.flag_reason ? (
                    <div className="sm:col-span-2">
                      <span className="text-amber-300">Flag Reason: </span>
                      <span className="text-slate-200">{detailCampaign.flag_reason}</span>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}

            {campDetailTab === 'timeline' && canViewAuditLogs ? (
              <EntityTimelinePanel targetType="campaign" targetId={detailCampaign.id} />
            ) : null}

            {campDetailTab === 'notes' ? (
              <AdminNotesPanel targetType="campaign" targetId={detailCampaign.id} />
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

      {/* Refund Campaign Platform Fee Modal */}
      <Modal
        open={Boolean(feeRefundTarget)}
        title="Refund Campaign Platform Fee"
        subtitle={
          feeRefundTarget
            ? `${feeRefundTarget.title || feeRefundTarget.task?.title || feeRefundTarget.id}`
            : undefined
        }
        onClose={() => {
          if (!refundingFee) {
            setFeeRefundTarget(null);
            setFeeRefundError(null);
          }
        }}
        busy={refundingFee}
      >
        {feeRefundTarget ? (
          (() => {
            const totalFee = Number(
              feeRefundTarget.platform_fee_amount ?? feeRefundTarget.platform_fee_usd ?? 0,
            );
            const alreadyRefunded = Number(feeRefundTarget.refunded_fee_amount ?? 0);
            const maxRefundable = Math.max(0, Number((totalFee - alreadyRefunded).toFixed(8)));
            const linkedRefAmt =
              feeRefundTarget.referral_commission?.commission_amount ??
              feeRefundTarget.referral_commission_amount ??
              0;

            return (
              <form onSubmit={(e) => void handleConfirmFeeRefund(e)} className="space-y-4">
                <div className="grid grid-cols-3 gap-3 rounded-lg border border-slate-800 bg-[#060913] p-3.5 text-xs">
                  <div>
                    <p className="text-slate-400">Fee Charged</p>
                    <p className="mt-1 font-mono font-semibold text-sky-300">
                      {formatMicroUsd(totalFee, 8)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Already Refunded</p>
                    <p className="mt-1 font-mono font-semibold text-slate-300">
                      {formatMicroUsd(alreadyRefunded, 8)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Remaining Fee</p>
                    <p className="mt-1 font-mono font-semibold text-emerald-400">
                      {formatMicroUsd(maxRefundable, 8)}
                    </p>
                  </div>
                </div>

                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-200">
                  Refunding platform fee credits the advertiser&apos;s{' '}
                  <span className="font-mono font-semibold">available_balance</span> and records a{' '}
                  <span className="font-mono">fee_refund</span> ledger entry.
                  {linkedRefAmt > 0 ? (
                    <span>
                      {' '}
                      Linked referrer commission (
                      <span className="font-mono font-semibold">
                        {formatMicroUsd(linkedRefAmt, 8)}
                      </span>
                      ) will be proportionally reversed/clawed back automatically.
                    </span>
                  ) : null}
                </div>

                <div>
                  <label
                    htmlFor="fee-refund-amount"
                    className="mb-1 block text-xs font-medium text-slate-300"
                  >
                    Partial Fee Refund USD (Optional — leave blank for full{' '}
                    {formatMicroUsd(maxRefundable, 8)})
                  </label>
                  <input
                    id="fee-refund-amount"
                    type="number"
                    min="0.000001"
                    max={maxRefundable}
                    step="0.000001"
                    value={feeRefundAmountUsd}
                    onChange={(e) => {
                      setFeeRefundAmountUsd(e.target.value);
                      if (feeRefundError) setFeeRefundError(null);
                    }}
                    placeholder={String(maxRefundable)}
                    className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="fee-refund-reason"
                    className="mb-1 block text-xs font-medium text-slate-300"
                  >
                    Mandatory Audit Reason <span className="text-red-400">*</span>
                  </label>
                  <textarea
                    id="fee-refund-reason"
                    rows={3}
                    required
                    value={feeRefundReason}
                    onChange={(e) => {
                      setFeeRefundReason(e.target.value);
                      if (feeRefundError) setFeeRefundError(null);
                    }}
                    placeholder="Goodwill platform fee waiver or billing discrepancy adjustment"
                    className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                  />
                </div>

                {feeRefundError ? (
                  <div className="rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-300">
                    {feeRefundError}
                  </div>
                ) : null}

                <div className="flex justify-end gap-3 pt-1">
                  <button
                    type="button"
                    disabled={refundingFee}
                    onClick={() => {
                      setFeeRefundTarget(null);
                      setFeeRefundError(null);
                    }}
                    className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={refundingFee}
                    className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
                  >
                    {refundingFee ? 'Processing Refund...' : 'Confirm Fee Refund'}
                  </button>
                </div>
              </form>
            );
          })()
        ) : null}
      </Modal>

      {/* Adjust Advertiser Balance Modal */}
      <Modal
        open={Boolean(advBalanceTarget)}
        title="Audited Advertiser Balance Adjustment"
        subtitle={
          advBalanceTarget
            ? `Available: ${formatUsd(getAdvertiserWalletMetrics(advBalanceTarget.wallet).available_balance)} · ${
                advBalanceTarget.username ? `@${advBalanceTarget.username}` : advBalanceTarget.id
              }`
            : undefined
        }
        onClose={() => {
          if (!adjustingAdvBalance) setAdvBalanceTarget(null);
        }}
        busy={adjustingAdvBalance}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={advBalanceConfirmStep}
              onClick={() => setAdvBalanceType('credit')}
              className={`h-10 rounded-lg border text-xs font-semibold transition-colors ${
                advBalanceType === 'credit'
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-800 bg-[#060913] text-slate-400'
              }`}
            >
              Credit (+ USD)
            </button>
            <button
              type="button"
              disabled={advBalanceConfirmStep}
              onClick={() => setAdvBalanceType('deduct')}
              className={`h-10 rounded-lg border text-xs font-semibold transition-colors ${
                advBalanceType === 'deduct'
                  ? 'border-red-500/50 bg-red-500/15 text-red-300'
                  : 'border-slate-800 bg-[#060913] text-slate-400'
              }`}
            >
              Deduct (- USD)
            </button>
          </div>

          <div>
            <label htmlFor="adv-bal-amount" className="mb-1 block text-xs font-medium text-slate-300">
              Amount (USD · $0.001 to $10,000)
            </label>
            <input
              id="adv-bal-amount"
              type="number"
              min="0.001"
              max="10000"
              step="0.001"
              disabled={advBalanceConfirmStep}
              value={advBalanceAmount}
              onChange={(e) => {
                setAdvBalanceAmount(e.target.value);
                setAdvBalanceError(null);
              }}
              placeholder="10.00"
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-sm text-slate-100 disabled:opacity-60"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              1 USD = 1,000 Coins
              {advBalanceAmount.trim() !== '' && Number.parseFloat(advBalanceAmount) > 0
                ? ` · Eq: ${formatCoins(usdToCoins(advBalanceAmount))}`
                : ''}
            </p>
          </div>

          <div>
            <label htmlFor="adv-bal-reason" className="mb-1 block text-xs font-medium text-slate-300">
              Mandatory Audit Reason (min 3 chars) <span className="text-red-400">*</span>
            </label>
            <textarea
              id="adv-bal-reason"
              rows={2}
              disabled={advBalanceConfirmStep}
              value={advBalanceReason}
              onChange={(e) => {
                setAdvBalanceReason(e.target.value);
                setAdvBalanceError(null);
              }}
              placeholder="Manual deposit settlement or escrow correction"
              className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 disabled:opacity-60"
            />
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#060913] px-3 py-2 font-mono text-[11px] text-slate-400">
            Idempotency Key: {advBalanceIdemKey}
          </div>

          {advBalanceError ? <p className="text-xs text-red-400">{advBalanceError}</p> : null}

          {advBalanceConfirmStep ? (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              Confirm {advBalanceType === 'credit' ? 'crediting' : 'deducting'}{' '}
              <span className="font-mono font-semibold">
                {formatUsd(advBalanceAmount)} ({formatCoins(usdToCoins(advBalanceAmount))})
              </span>{' '}
              on this advertiser wallet?
            </div>
          ) : null}

          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              disabled={adjustingAdvBalance}
              onClick={() => {
                if (advBalanceConfirmStep) setAdvBalanceConfirmStep(false);
                else setAdvBalanceTarget(null);
              }}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              {advBalanceConfirmStep ? 'Back' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={adjustingAdvBalance}
              onClick={() => void handleConfirmAdvBalance()}
              className={`rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                advBalanceType === 'credit'
                  ? 'bg-emerald-600 hover:bg-emerald-500'
                  : 'bg-red-600 hover:bg-red-500'
              }`}
            >
              {adjustingAdvBalance
                ? 'Executing...'
                : advBalanceConfirmStep
                  ? `Execute ${advBalanceType === 'credit' ? 'Credit' : 'Deduction'}`
                  : 'Review Adjustment'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Cascade Freeze / Unfreeze Advertiser Modal */}
      <Modal
        open={Boolean(advFreezeTarget)}
        title={advFreezeAction ? 'Cascade Freeze Advertiser' : 'Unfreeze Advertiser Account'}
        subtitle={
          advFreezeTarget?.username ? `@${advFreezeTarget.username}` : advFreezeTarget?.id
        }
        onClose={() => {
          if (!freezingAdv) {
            setAdvFreezeTarget(null);
            setAdvFreezeError(null);
          }
        }}
        busy={freezingAdv}
      >
        <form onSubmit={(e) => void handleConfirmAdvFreeze(e)} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setAdvFreezeAction(true)}
              className={`h-9 rounded-lg border text-xs font-semibold transition-colors ${
                advFreezeAction
                  ? 'border-red-500/60 bg-red-500/15 text-red-300'
                  : 'border-slate-800 bg-[#060913] text-slate-400'
              }`}
            >
              Freeze &amp; Pause Campaigns
            </button>
            <button
              type="button"
              onClick={() => setAdvFreezeAction(false)}
              className={`h-9 rounded-lg border text-xs font-semibold transition-colors ${
                !advFreezeAction
                  ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-800 bg-[#060913] text-slate-400'
              }`}
            >
              Unfreeze Account
            </button>
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-[#060913] px-3.5 py-2.5 text-xs">
            <div>
              <p className="font-medium text-slate-200">
                Also {advFreezeAction ? 'suspend' : 'restore'} linked worker user account
              </p>
              <p className="text-[11px] text-slate-400">
                Matches Telegram ID across worker &amp; advertiser profiles
              </p>
            </div>
            <input
              type="checkbox"
              checked={advFreezeAlsoUser}
              onChange={(e) => setAdvFreezeAlsoUser(e.target.checked)}
              className="h-4 w-4 accent-blue-600"
            />
          </label>

          <div>
            <label
              htmlFor="adv-cascade-freeze-reason"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              Mandatory Enforcement Reason (min 3 chars) <span className="text-red-400">*</span>
            </label>
            <textarea
              id="adv-cascade-freeze-reason"
              rows={3}
              required
              value={advFreezeReason}
              onChange={(e) => {
                setAdvFreezeReason(e.target.value);
                if (advFreezeError) setAdvFreezeError(null);
              }}
              placeholder="Explain fraud ring, chargeback risk, or compliance release..."
              className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {advFreezeError ? (
            <div className="rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-300">
              {advFreezeError}
            </div>
          ) : null}

          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              disabled={freezingAdv}
              onClick={() => {
                setAdvFreezeTarget(null);
                setAdvFreezeError(null);
              }}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={freezingAdv}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                advFreezeAction
                  ? 'bg-red-600 hover:bg-red-500'
                  : 'bg-emerald-600 hover:bg-emerald-500'
              }`}
            >
              <Snowflake className="h-3.5 w-3.5" />
              <span>
                {freezingAdv
                  ? 'Applying...'
                  : advFreezeAction
                    ? 'Confirm Cascade Freeze'
                    : 'Confirm Unfreeze'}
              </span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Override Advertiser Submission Dispute Modal */}
      <Modal
        open={Boolean(subOverrideTarget)}
        title="Override / Resolve Advertiser Submission"
        subtitle={
          subOverrideTarget
            ? `${subOverrideTarget.task?.title || subOverrideTarget.task_id} · Current: ${subOverrideTarget.status}`
            : undefined
        }
        onClose={() => {
          if (!overridingSub) {
            setSubOverrideTarget(null);
            setSubOverrideError(null);
          }
        }}
        busy={overridingSub}
      >
        {subOverrideTarget ? (
          <form onSubmit={(e) => void handleConfirmSubOverride(e)} className="space-y-4">
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              Admin overrides bypass the advertiser&apos;s bot queue and settle or reject the
              submission directly in the audit log.
              {!canManageBalances ? (
                <span className="mt-1 block text-amber-300">
                  Note: Approving a disputed payout requires <span className="font-mono">manage_balances</span> permission.
                </span>
              ) : null}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Override Decision
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!canManageBalances}
                  onClick={() => setSubOverrideDecision('approved')}
                  className={`h-9 rounded-lg border text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    subOverrideDecision === 'approved'
                      ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-800 bg-[#060913] text-slate-400'
                  }`}
                >
                  Approve &amp; Pay Worker
                </button>
                <button
                  type="button"
                  onClick={() => setSubOverrideDecision('rejected')}
                  className={`h-9 rounded-lg border text-xs font-semibold transition-colors ${
                    subOverrideDecision === 'rejected'
                      ? 'border-red-500/60 bg-red-500/15 text-red-300'
                      : 'border-slate-800 bg-[#060913] text-slate-400'
                  }`}
                >
                  Reject Submission
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="sub-override-reason"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Mandatory Dispute Resolution Reason (min 3 chars){' '}
                <span className="text-red-400">*</span>
              </label>
              <textarea
                id="sub-override-reason"
                rows={3}
                required
                value={subOverrideReason}
                onChange={(e) => {
                  setSubOverrideReason(e.target.value);
                  if (subOverrideError) setSubOverrideError(null);
                }}
                placeholder="Verified worker proof satisfies campaign instructions despite advertiser rejection"
                className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            {subOverrideError ? (
              <div className="rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-300">
                {subOverrideError}
              </div>
            ) : null}

            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                disabled={overridingSub}
                onClick={() => {
                  setSubOverrideTarget(null);
                  setSubOverrideError(null);
                }}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={overridingSub}
                className={`rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                  subOverrideDecision === 'approved'
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'bg-red-600 hover:bg-red-500'
                }`}
              >
                {overridingSub ? 'Submitting...' : `Confirm ${subOverrideDecision}`}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Run Advertiser SLA Auto-Approve Confirmation Modal */}
      <Modal
        open={slaModalOpen}
        title="Run SLA Auto-Approve Check"
        subtitle={`Auto-approve overdue pending advertiser submissions (default: ${slaHours}h SLA)`}
        onClose={() => {
          if (!runningSlaCheck) setSlaModalOpen(false);
        }}
        busy={runningSlaCheck}
      >
        <form onSubmit={(e) => void handleRunSlaCheck(e)} className="space-y-4">
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200">
            This will process unreviewed pending advertiser submissions that have exceeded the SLA
            window and credit workers from reserved campaign escrow. Default SLA policy is{' '}
            <span className="font-mono font-semibold">{slaHours || 72}h</span>.
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="sla-hours-input" className="mb-1 block text-xs font-medium text-slate-300">
                SLA Window (Hours, optional)
              </label>
              <input
                id="sla-hours-input"
                type="number"
                min="1"
                max="720"
                step="1"
                value={slaOverrideHours}
                onChange={(e) => setSlaOverrideHours(e.target.value)}
                placeholder="72"
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-400">Default: 72 hours</p>
            </div>
            <div>
              <label htmlFor="sla-limit-input" className="mb-1 block text-xs font-medium text-slate-300">
                Max Batch Limit (optional)
              </label>
              <input
                id="sla-limit-input"
                type="number"
                min="1"
                max="500"
                step="1"
                value={slaOverrideLimit}
                onChange={(e) => setSlaOverrideLimit(e.target.value)}
                placeholder="Server default"
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-400">Leave blank for default batch size</p>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              disabled={runningSlaCheck}
              onClick={() => setSlaModalOpen(false)}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={runningSlaCheck}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
            >
              <Clock className={`h-3.5 w-3.5 ${runningSlaCheck ? 'animate-spin' : ''}`} />
              <span>{runningSlaCheck ? 'Processing...' : 'Confirm & Run SLA Check'}</span>
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
