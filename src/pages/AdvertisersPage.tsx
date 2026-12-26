import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Clock, Megaphone, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { adminApi } from '../lib/adminApi';
import {
  canAccessRoute,
  getVisibleAdvertiserTabs,
  hasPermission,
  type AdvertiserTabId,
} from '../lib/rbac';
import { useUrlState } from '../hooks/useUrlState';
import {
  formatCoins,
  formatMicroUsd,
  formatNumber,
  formatUsd,
  usdToCoins,
} from '../lib/formatters';
import { AccessDenied } from '../components/ui/AccessDenied';
import { TabBar, type TabBarItem } from '../components/shared/TabBar';
import { AdvertisersListTab } from '../features/advertisers/AdvertisersListTab';
import { CampaignsTab } from '../features/advertisers/CampaignsTab';
import { DepositsReconciliationTab } from '../features/advertisers/DepositsReconciliationTab';
import { AdvertiserSubmissionsTab } from '../features/advertisers/AdvertiserSubmissionsTab';
import { WebhookLogsTab } from '../features/advertisers/WebhookLogsTab';
import { AdvertiserReferralsTab } from '../features/advertisers/AdvertiserReferralsTab';
import type {
  AdvertiserAnalytics,
  AdvertiserCampaignRecord,
  AdvertiserCampaignStatus,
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

const TAB_LABELS: Record<AdvertiserTabId, string> = {
  advertisers: 'Advertisers',
  campaigns: 'Campaigns',
  deposits: 'Deposits & Reconciliations',
  submissions: 'Submission Oversight',
  webhooks: 'Payment Webhooks',
  referrals: 'Referral Analytics',
};

const ADV_STATUSES: ('all' | AdvertiserStatus)[] = [
  'all',
  'active',
  'pending_review',
  'suspended',
];

const CAMP_STATUSES: ('all' | AdvertiserCampaignStatus)[] = [
  'all',
  'active',
  'paused',
  'completed',
  'cancelled',
  'flagged',
  'suspended',
];

const SUB_STATUSES: ('all' | 'pending' | 'approved' | 'rejected')[] = [
  'all',
  'pending',
  'approved',
  'rejected',
];

const REF_STATUSES: ('all' | 'pending' | 'available' | 'reversed')[] = [
  'all',
  'pending',
  'available',
  'reversed',
];

export function AdvertisersPage() {
  const { admin } = useAuth();
  const { pushToast } = useToast();
  const { tab, id, status, q, setTab, clearId, setStatus, setQuery } = useUrlState();

  const canAccessPage = canAccessRoute(admin?.role, '/advertisers');
  const canViewDashboard = hasPermission(admin?.role, 'view_dashboard');
  const canManageSettings = hasPermission(admin?.role, 'manage_settings');
  const canManageBalances = hasPermission(admin?.role, 'manage_balances');
  const canManageUsers = hasPermission(admin?.role, 'manage_users');
  const canReviewSubmissions = hasPermission(admin?.role, 'review_submissions');
  const canViewAuditLogs = hasPermission(admin?.role, 'view_audit_logs');
  const canRunSlaCheck = hasPermission(admin?.role, 'manage_tasks');

  const visibleTabs = useMemo(() => getVisibleAdvertiserTabs(admin?.role), [admin?.role]);
  const canAdvTab = visibleTabs.includes('advertisers');
  const canCampTab = visibleTabs.includes('campaigns');
  const canDepTab = visibleTabs.includes('deposits');
  const canSubTab = visibleTabs.includes('submissions');
  const canWebhookTab = visibleTabs.includes('webhooks');
  const canRefTab = visibleTabs.includes('referrals');

  const defaultTab: AdvertiserTabId =
    q && canAdvTab && !tab ? 'advertisers' : (visibleTabs[0] ?? 'advertisers');
  const activeTab: AdvertiserTabId = visibleTabs.includes(tab as AdvertiserTabId)
    ? (tab as AdvertiserTabId)
    : defaultTab;

  // Analytics KPIs
  const [analytics, setAnalytics] = useState<AdvertiserAnalytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);

  // 1. Advertisers list
  const advStatusFilter: 'all' | AdvertiserStatus = ADV_STATUSES.includes(
    status as 'all' | AdvertiserStatus,
  )
    ? (status as 'all' | AdvertiserStatus)
    : 'all';
  const [advPage, setAdvPage] = useState(1);
  const advLimit = 20;
  const [advertisers, setAdvertisers] = useState<AdvertiserRecord[]>([]);
  const [advTotal, setAdvTotal] = useState(0);
  const [advLoading, setAdvLoading] = useState(false);

  // 2. Campaigns
  const campStatusFilter: 'all' | AdvertiserCampaignStatus = CAMP_STATUSES.includes(
    status as 'all' | AdvertiserCampaignStatus,
  )
    ? (status as 'all' | AdvertiserCampaignStatus)
    : 'all';
  const [campaigns, setCampaigns] = useState<AdvertiserCampaignRecord[]>([]);
  const [campLoading, setCampLoading] = useState(false);

  // 3. Deposits & Reconciliations
  const [depProviderFilter, setDepProviderFilter] = useState<'all' | 'nowpayments' | 'faucetpay'>(
    'all',
  );
  const depStatusFilter = activeTab === 'deposits' && status ? status : 'all';
  const [invoices, setInvoices] = useState<DepositInvoice[]>([]);
  const [reconciliations, setReconciliations] = useState<PaymentReconciliationLog[]>([]);
  const [depLoading, setDepLoading] = useState(false);

  // 4. Submission Oversight
  const subStatusFilter: 'all' | 'pending' | 'approved' | 'rejected' = SUB_STATUSES.includes(
    status as 'all' | 'pending' | 'approved' | 'rejected',
  )
    ? (status as 'all' | 'pending' | 'approved' | 'rejected')
    : 'all';
  const [subSlaOverdueOnly, setSubSlaOverdueOnly] = useState(false);
  const [subAdvertiserFilter, setSubAdvertiserFilter] = useState('');
  const [subTaskFilter, setSubTaskFilter] = useState('');
  const [subPage, setSubPage] = useState(1);
  const subLimit = 20;
  const [advSubmissions, setAdvSubmissions] = useState<AdvertiserSubmissionRecord[]>([]);
  const [advReviews, setAdvReviews] = useState<AdvertiserReviewLog[]>([]);
  const [subTotal, setSubTotal] = useState(0);
  const [slaHours, setSlaHours] = useState<number>(72);
  const [stalePendingCount, setStalePendingCount] = useState<number>(0);
  const [subOversightLoading, setSubOversightLoading] = useState(false);

  // 5. Webhooks
  const [webhookLogs, setWebhookLogs] = useState<PaymentWebhookLog[]>([]);
  const [webhookLoading, setWebhookLoading] = useState(false);

  // 6. Referrals
  const refStatusFilter: 'all' | 'pending' | 'available' | 'reversed' = REF_STATUSES.includes(
    status as 'all' | 'pending' | 'available' | 'reversed',
  )
    ? (status as 'all' | 'pending' | 'available' | 'reversed')
    : 'all';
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
        search: q || undefined,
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
  }, [canAdvTab, advPage, advStatusFilter, q, pushToast]);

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
      if (typeof res.slaHours === 'number' && res.slaHours > 0) setSlaHours(res.slaHours);
      if (typeof res.stalePendingSubmissions === 'number') {
        setStalePendingCount(res.stalePendingSubmissions);
      } else {
        setStalePendingCount(list.filter((s) => s.status === 'pending' && s.sla_overdue).length);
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
    if (canAccessPage) void loadAnalytics();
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

  const tabItems: TabBarItem<AdvertiserTabId>[] = visibleTabs.map((tabId) => ({
    id: tabId,
    label: TAB_LABELS[tabId],
  }));

  function handleRefreshActive() {
    void loadAnalytics();
    if (activeTab === 'advertisers') void loadAdvertisers();
    else if (activeTab === 'campaigns') void loadCampaigns();
    else if (activeTab === 'deposits') void loadDeposits();
    else if (activeTab === 'submissions') void loadSubmissionOversight();
    else if (activeTab === 'webhooks') void loadWebhookLogs();
    else if (activeTab === 'referrals') void loadReferralAnalytics();
  }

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
          onClick={handleRefreshActive}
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

      <TabBar
        tabs={tabItems}
        activeTab={activeTab}
        onChange={(nextTab) => {
          setAdvPage(1);
          setSubPage(1);
          setTab(nextTab, { id: null, status: null, q: null });
        }}
        ariaLabel="Advertiser operations tabs"
      />

      {activeTab === 'advertisers' && canAdvTab ? (
        <AdvertisersListTab
          advertisers={advertisers}
          total={advTotal}
          page={advPage}
          limit={advLimit}
          loading={advLoading}
          statusFilter={advStatusFilter}
          searchQuery={q}
          focusId={id}
          canManageBalances={canManageBalances}
          canManageUsers={canManageUsers}
          canViewAuditLogs={canViewAuditLogs}
          onStatusFilterChange={(next) => {
            setAdvPage(1);
            setStatus(next);
          }}
          onSearchChange={(next) => {
            setAdvPage(1);
            setQuery(next);
          }}
          onPageChange={setAdvPage}
          onClearFocusId={clearId}
          onRefresh={async () => {
            await Promise.all([
              loadAdvertisers(),
              canCampTab ? loadCampaigns() : Promise.resolve(),
              loadAnalytics(),
            ]);
          }}
        />
      ) : null}

      {activeTab === 'campaigns' && canCampTab ? (
        <CampaignsTab
          campaigns={campaigns}
          loading={campLoading}
          statusFilter={campStatusFilter}
          focusId={id}
          canManageBalances={canManageBalances}
          canViewAuditLogs={canViewAuditLogs}
          onStatusFilterChange={(next) => setStatus(next)}
          onClearFocusId={clearId}
          onRefresh={async () => {
            await Promise.all([
              loadCampaigns(),
              loadAnalytics(),
              canRefTab ? loadReferralAnalytics() : Promise.resolve(),
            ]);
          }}
        />
      ) : null}

      {activeTab === 'deposits' && canDepTab ? (
        <DepositsReconciliationTab
          invoices={invoices}
          reconciliations={reconciliations}
          loading={depLoading}
          providerFilter={depProviderFilter}
          statusFilter={depStatusFilter}
          focusId={id}
          canManageSettings={canManageSettings}
          canManageBalances={canManageBalances}
          onProviderFilterChange={setDepProviderFilter}
          onStatusFilterChange={(next) => setStatus(next)}
          onClearFocusId={clearId}
          onRefresh={async () => {
            await Promise.all([loadDeposits(), loadAnalytics()]);
          }}
        />
      ) : null}

      {activeTab === 'submissions' && canSubTab ? (
        <AdvertiserSubmissionsTab
          submissions={advSubmissions}
          reviews={advReviews}
          total={subTotal}
          page={subPage}
          limit={subLimit}
          loading={subOversightLoading}
          slaHours={slaHours}
          stalePendingCount={stalePendingCount}
          statusFilter={subStatusFilter}
          slaOverdueOnly={subSlaOverdueOnly}
          advertiserFilter={subAdvertiserFilter}
          taskFilter={subTaskFilter}
          canRunSlaCheck={canRunSlaCheck}
          canReviewSubmissions={canReviewSubmissions}
          canManageBalances={canManageBalances}
          onStatusFilterChange={(next) => {
            setSubPage(1);
            setStatus(next);
          }}
          onSlaOverdueOnlyChange={(next) => {
            setSubPage(1);
            setSubSlaOverdueOnly(next);
          }}
          onAdvertiserFilterChange={(next) => {
            setSubPage(1);
            setSubAdvertiserFilter(next);
          }}
          onTaskFilterChange={(next) => {
            setSubPage(1);
            setSubTaskFilter(next);
          }}
          onPageChange={setSubPage}
          onResetFilters={() => {
            setStatus('all');
            setSubSlaOverdueOnly(false);
            setSubAdvertiserFilter('');
            setSubTaskFilter('');
            setSubPage(1);
          }}
          onRefresh={async () => {
            await Promise.all([loadSubmissionOversight(), loadAnalytics()]);
          }}
        />
      ) : null}

      {activeTab === 'webhooks' && canWebhookTab ? (
        <WebhookLogsTab logs={webhookLogs} loading={webhookLoading} />
      ) : null}

      {activeTab === 'referrals' && canRefTab ? (
        <AdvertiserReferralsTab
          statusFilter={refStatusFilter}
          onStatusChange={(next) => setStatus(next)}
          summary={refSummary}
          commissions={refCommissions}
          loading={refLoading}
        />
      ) : null}
    </div>
  );
}
