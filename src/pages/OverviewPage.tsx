import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart2,
  CheckCircle2,
  Clock,
  Coins,
  DollarSign,
  Gift,
  Layers,
  Megaphone,
  MousePointerClick,
  Play,
  RefreshCw,
  Scale,
  ShieldCheck,
  TrendingUp,
  Trophy,
  Users,
  Wallet,
} from 'lucide-react';
import { type AdminDataDays, useAuth } from '../context/AuthContext';
import { adminApi } from '../lib/adminApi';
import { canAccessRoute, hasPermission } from '../lib/rbac';
import {
  type ActivityWindow,
  buildActivitySeriesFromDaily,
  buildDailyActivitySeries,
  buildSmoothSvgPath,
  getTransactionBadgeMeta,
} from '../lib/activityChart';
import {
  computePlatformSolvency,
  type DisplayCurrencyUnit,
  formatAmountByUnit,
  formatCoins,
  formatDateTime,
  formatNumber,
  formatPercent,
  formatUsd,
  usdToCoins,
} from '../lib/formatters';
import { StatusBadge } from '../components/ui/StatusBadge';
import { KpiGridSkeleton, TableSkeleton } from '../components/ui/Skeletons';
import { PlatformActivityChart } from '../components/dashboard/PlatformActivityChart';
import type { AdvertiserAnalytics, OfferAnalytics } from '../types/admin';

function KpiSparkline({
  values,
  stroke,
  gradientId,
}: {
  values: number[];
  stroke: string;
  gradientId: string;
}) {
  const pathData = useMemo(() => {
    const clean = values.some((v) => v > 0) ? values : [8, 12, 10, 18, 15, 22, 20];
    const max = Math.max(1, ...clean);
    const w = 96;
    const h = 34;
    const coords = clean.map((v, idx) => ({
      x: clean.length <= 1 ? w / 2 : (idx / (clean.length - 1)) * w,
      y: h - 4 - (v / max) * (h - 10),
    }));
    return buildSmoothSvgPath(coords);
  }, [values]);

  return (
    <svg viewBox="0 0 96 34" className="h-9 w-24 shrink-0 overflow-visible" aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.35" />
          <stop offset="100%" stopColor={stroke} stopOpacity="1" />
        </linearGradient>
      </defs>
      <path
        d={pathData}
        fill="none"
        stroke={`url(#${gradientId})`}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function OverviewPage() {
  const {
    admin,
    stats,
    recentTransactions,
    dailySeries,
    unitEconomics,
    topEarners,
    selectedDays,
    refreshAdminData,
    openDisputesCount,
    openSupportCount,
    loading: authLoading,
  } = useAuth();
  const canViewDashboard = hasPermission(admin?.role, 'view_dashboard');
  const canManageSupport = hasPermission(admin?.role, 'manage_support');
  const canViewTransactions = hasPermission(admin?.role, 'view_transactions');
  const canAccessAdvertisers = canAccessRoute(admin?.role, '/advertisers');
  const canAccessUsers = canAccessRoute(admin?.role, '/users');
  const [timeframe, setTimeframe] = useState<ActivityWindow>(
    selectedDays === 7 ? '7D' : selectedDays === 30 ? '30D' : '14D',
  );
  const [displayUnit, setDisplayUnit] = useState<DisplayCurrencyUnit>('usd');
  const [refreshingPeriod, setRefreshingPeriod] = useState(false);
  const [offerAnalytics, setOfferAnalytics] = useState<OfferAnalytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const [advertiserAnalytics, setAdvertiserAnalytics] = useState<AdvertiserAnalytics | null>(null);
  const [advAnalyticsLoading, setAdvAnalyticsLoading] = useState(true);
  const [advAnalyticsError, setAdvAnalyticsError] = useState<string | null>(null);

  async function handlePeriodChange(days: AdminDataDays) {
    if (refreshingPeriod) return;
    setTimeframe(days === 7 ? '7D' : days === 30 ? '30D' : '14D');
    setRefreshingPeriod(true);
    try {
      await refreshAdminData(days);
    } finally {
      setRefreshingPeriod(false);
    }
  }

  useEffect(() => {
    let active = true;
    async function loadOfferSummary() {
      setAnalyticsLoading(true);
      setAnalyticsError(null);
      try {
        const res = await adminApi.getOfferAnalytics();
        if (active) setOfferAnalytics(res.analytics);
      } catch (err) {
        if (active) {
          setAnalyticsError(
            err instanceof Error ? err.message : 'Unable to load offerwall analytics.',
          );
        }
      } finally {
        if (active) setAnalyticsLoading(false);
      }
    }

    async function loadAdvertiserSummary() {
      if (!canViewDashboard) {
        if (active) setAdvAnalyticsLoading(false);
        return;
      }
      setAdvAnalyticsLoading(true);
      setAdvAnalyticsError(null);
      try {
        const res = await adminApi.getAdvertiserAnalytics();
        if (active) setAdvertiserAnalytics(res.analytics);
      } catch (err) {
        if (active) {
          setAdvAnalyticsError(
            err instanceof Error ? err.message : 'Unable to load advertiser analytics.',
          );
        }
      } finally {
        if (active) setAdvAnalyticsLoading(false);
      }
    }

    void Promise.all([loadOfferSummary(), loadAdvertiserSummary()]);
    return () => {
      active = false;
    };
  }, [canViewDashboard]);

  const activitySeries = useMemo(
    () =>
      dailySeries && dailySeries.length > 0
        ? buildActivitySeriesFromDaily(dailySeries, timeframe)
        : buildDailyActivitySeries(recentTransactions, timeframe),
    [dailySeries, recentTransactions, timeframe],
  );

  if (authLoading && !stats) {
    return (
      <div className="space-y-6">
        <KpiGridSkeleton count={4} />
        <div className="fintech-card overflow-hidden rounded-2xl">
          <TableSkeleton rows={6} cols={5} />
        </div>
      </div>
    );
  }

  const revenueSpark = activitySeries.points.map((p) => p.revenue);
  const payoutSpark = activitySeries.points.map((p) => p.payouts);
  const volumeSpark = activitySeries.points.map((p) => p.revenue + p.payouts);
  const countSpark = activitySeries.points.map((p) => p.txCount);

  const financialCards = [
    {
      label: 'Total Treasury Balance',
      value: formatAmountByUnit(stats?.totalTreasuryBalance, displayUnit),
      sub:
        displayUnit === 'coins'
          ? `${formatUsd(stats?.totalTreasuryBalance)} · Outstanding liabilities`
          : `${formatCoins(usdToCoins(stats?.totalTreasuryBalance))} · User liabilities`,
      icon: Wallet,
      glowClass: 'kpi-glow-blue',
      iconBg: 'bg-blue-500/20 text-sky-400 border-blue-400/30',
      stroke: '#38BDF8',
      gradId: 'spark-treasury',
      spark: volumeSpark,
    },
    {
      label: 'Total Platform Earned',
      value: formatAmountByUnit(stats?.totalPlatformEarned, displayUnit),
      sub:
        displayUnit === 'coins'
          ? `${formatUsd(stats?.totalPlatformEarned)} · Gross earnings`
          : `${formatCoins(usdToCoins(stats?.totalPlatformEarned))} · Cumulative`,
      icon: BarChart2,
      glowClass: 'kpi-glow-emerald',
      iconBg: 'bg-emerald-500/20 text-emerald-400 border-emerald-400/30',
      stroke: '#34D399',
      gradId: 'spark-earned',
      spark: revenueSpark,
    },
    {
      label: 'Total Paid Out',
      value: formatAmountByUnit(stats?.totalPaidOut, displayUnit),
      sub:
        displayUnit === 'coins'
          ? `${formatUsd(stats?.totalPaidOut)} · Settled payouts`
          : `${formatCoins(usdToCoins(stats?.totalPaidOut))} · Settled payouts`,
      icon: ShieldCheck,
      glowClass: 'kpi-glow-violet',
      iconBg: 'bg-violet-500/20 text-violet-400 border-violet-400/30',
      stroke: '#A78BFA',
      gradId: 'spark-paidout',
      spark: payoutSpark,
    },
    {
      label: 'Registered Users',
      value: formatNumber(stats?.totalUsers),
      sub: `${formatNumber(stats?.activeTasks)} active micro-tasks`,
      icon: Users,
      glowClass: 'kpi-glow-teal',
      iconBg: 'bg-teal-500/20 text-teal-400 border-teal-400/30',
      stroke: '#2DD4BF',
      gradId: 'spark-users',
      spark: countSpark,
    },
  ];

  const actionItems = [
    {
      label: 'Pending Withdrawals',
      count: stats?.pendingWithdrawals ?? 0,
      to: '/withdrawals',
      linkLabel: 'View queue',
      dotColor: 'bg-amber-400',
      countColor: (stats?.pendingWithdrawals ?? 0) > 0 ? 'text-amber-300' : 'text-slate-300',
    },
    {
      label: 'Pending Proofs',
      count: stats?.pendingSubmissions ?? 0,
      to: '/tasks?tab=submissions',
      linkLabel: 'View queue',
      dotColor: 'bg-sky-400',
      countColor: (stats?.pendingSubmissions ?? 0) > 0 ? 'text-sky-300' : 'text-slate-300',
    },
    {
      label: 'Open Offer Disputes',
      count: openDisputesCount,
      to: '/offers?tab=disputes',
      linkLabel: 'View disputes',
      dotColor: 'bg-rose-400',
      countColor: openDisputesCount > 0 ? 'text-rose-300' : 'text-slate-300',
    },
    ...(canManageSupport
      ? [
          {
            label: 'Open Support Messages',
            count: openSupportCount,
            to: '/support?tab=inbox',
            linkLabel: 'View inbox',
            dotColor: 'bg-indigo-400',
            countColor: openSupportCount > 0 ? 'text-indigo-300' : 'text-slate-300',
          },
        ]
      : []),
  ];

  const activeQueues = actionItems.filter((item) => item.count > 0);

  const totalPayout = offerAnalytics?.totalProviderPayout ?? 0;
  const userShareRatio =
    totalPayout > 0
      ? Math.min(
          100,
          Math.max(0, Math.round(((offerAnalytics?.totalUserRewards ?? 0) / totalPayout) * 100)),
        )
      : 0;
  const marginRatio = totalPayout > 0 ? Math.max(0, 100 - userShareRatio) : 0;

  return (
    <div className="space-y-6">
      {/* Executive Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-blue-500/30 bg-blue-600/15 text-sky-400 shadow-[0_0_24px_rgba(56,189,248,0.18)]">
            <TrendingUp className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-50">
              Operations Overview
            </h1>
            <p className="mt-0.5 text-sm text-slate-400">
              Monitor treasury, payouts, tasks and partner performance.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Date Range Selector */}
          <div
            role="group"
            aria-label="Dashboard reporting window"
            className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0B1120] p-1"
          >
            {([7, 14, 30] as AdminDataDays[]).map((d) => (
              <button
                key={d}
                type="button"
                disabled={refreshingPeriod}
                onClick={() => void handlePeriodChange(d)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-60 ${
                  selectedDays === d
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {d}d
              </button>
            ))}
          </div>

          {/* USD vs Coins Display Toggle */}
          <div
            role="group"
            aria-label="Display currency unit"
            className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0B1120] p-1"
          >
            <button
              type="button"
              onClick={() => setDisplayUnit('usd')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                displayUnit === 'usd'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <DollarSign className="h-3 w-3" />
              <span>USD ($)</span>
            </button>
            <button
              type="button"
              onClick={() => setDisplayUnit('coins')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                displayUnit === 'coins'
                  ? 'bg-amber-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Coins className="h-3 w-3" />
              <span>Coins</span>
            </button>
          </div>

          {(stats?.pendingWithdrawals ?? 0) > 0 ? (
            <Link
              to="/withdrawals"
              className="inline-flex items-center gap-2 rounded-xl border border-blue-400/25 bg-gradient-to-b from-blue-500 to-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_18px_-4px_rgba(37,99,235,0.5),inset_0_1px_0_rgba(255,255,255,0.2)] transition-all hover:from-blue-400 hover:to-blue-600 whitespace-nowrap"
            >
              <span>Process {formatNumber(stats?.pendingWithdrawals)} Withdrawals</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          ) : null}
        </div>
      </div>

      {/* Compact Action Queue Summary Row */}
      {activeQueues.length > 0 ? (
        <section
          aria-label="Action Queue Summary"
          className="fintech-card flex flex-wrap items-center gap-2 rounded-xl border-amber-500/20 bg-amber-500/[0.04] px-4 py-2.5"
        >
          <span className="inline-flex items-center gap-1.5 pr-1 text-[11px] font-semibold uppercase tracking-wider text-amber-300">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Action Queue</span>
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {activeQueues.map((q) => (
              <Link
                key={q.to}
                to={q.to}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-700/80 bg-[#060913] px-3 py-1 text-xs font-medium text-slate-200 transition-colors hover:border-blue-500/50 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <span className={`h-2 w-2 rounded-full ${q.dotColor}`} aria-hidden="true" />
                <span>{q.label}</span>
                <span className={`font-mono font-bold tabular-nums ${q.countColor}`}>
                  {formatNumber(q.count)}
                </span>
                <ArrowRight className="h-3 w-3 text-slate-500" aria-hidden="true" />
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* Primary Financial KPI Row */}
      <section
        aria-label="Treasury Metrics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {financialCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className={`fintech-card ${card.glowClass} flex items-end justify-between gap-3 rounded-2xl p-5`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border ${card.iconBg}`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <span className="truncate text-xs font-medium text-slate-300">{card.label}</span>
                </div>
                <p className="mt-3.5 font-mono text-[26px] font-bold leading-none tracking-tight tabular-nums text-slate-50">
                  {card.value}
                </p>
                <p className="mt-2.5 truncate text-xs text-slate-400">{card.sub}</p>
              </div>
              <KpiSparkline
                values={card.spark}
                stroke={card.stroke}
                gradientId={card.gradId}
              />
            </div>
          );
        })}
      </section>

      {/* Mid Asymmetric Split: Platform Activity Chart + Action Required Queue */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <PlatformActivityChart
            dailySeries={dailySeries}
            transactions={recentTransactions}
            timeframe={timeframe}
            displayUnit={displayUnit}
            onTimeframeChange={setTimeframe}
          />
        </div>

        <section
          aria-label="Action Required"
          className="fintech-card flex flex-col justify-between rounded-2xl p-5 sm:p-6 lg:col-span-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/15 text-amber-400">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              </div>
              <h2 className="text-base font-semibold tracking-tight text-slate-50">
                Action Required
              </h2>
            </div>
            <Link
              to="/withdrawals"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 transition-colors hover:text-blue-300 whitespace-nowrap"
            >
              <span>View All</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-4 flex-1 divide-y divide-slate-800/75">
            {actionItems.map((item) => (
              <div
                key={item.label}
                className="flex items-center justify-between gap-3 py-4 first:pt-2 last:pb-1"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${item.dotColor}`}
                    aria-hidden="true"
                  />
                  <span className="truncate text-sm font-medium text-slate-200">{item.label}</span>
                </div>

                <div className="flex shrink-0 items-center gap-4">
                  <span
                    className={`font-mono text-xl font-bold tabular-nums ${item.countColor}`}
                  >
                    {formatNumber(item.count)}
                  </span>
                  <Link
                    to={item.to}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 transition-colors hover:text-blue-300 whitespace-nowrap"
                  >
                    <span>{item.linkLabel}</span>
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Full-Width Offerwall Performance Strip */}
      <section
        aria-label="Offerwall Performance"
        className="fintech-card rounded-2xl p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/15 text-amber-400">
              <Trophy className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold tracking-tight text-slate-50">
                Offerwall Performance
              </h2>
              <p className="text-xs text-slate-400">
                Live partner conversions, net margin, and reversal health
              </p>
            </div>
          </div>

          <Link
            to="/offers"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 transition-colors hover:text-blue-300 whitespace-nowrap"
          >
            <span>View Details</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {analyticsLoading ? (
          <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-7">
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="h-14 animate-pulse rounded-lg bg-slate-800/60" />
            ))}
          </div>
        ) : analyticsError ? (
          <div className="mt-4 flex items-center gap-2 text-xs text-amber-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{analyticsError}</span>
          </div>
        ) : offerAnalytics ? (
          <div className="mt-5 space-y-5">
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-4 lg:grid-cols-7">
              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-500/20 text-blue-400">
                  <Play className="h-3 w-3" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs text-slate-400">Active Offers</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-50">
                    {formatNumber(offerAnalytics.activeOffers)}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-violet-500/20 text-violet-400">
                  <MousePointerClick className="h-3 w-3" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs text-slate-400">Clicks</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-50">
                    {formatNumber(offerAnalytics.totalClicks)}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400">
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs text-slate-400">Conversions</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-50">
                    {formatNumber(offerAnalytics.totalConversions)}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-amber-400">
                  <Coins className="h-3 w-3" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs text-slate-400">Provider Payout</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-50">
                    {formatAmountByUnit(offerAnalytics.totalProviderPayout, displayUnit)}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-rose-500/20 text-rose-400">
                  <Gift className="h-3 w-3" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs text-slate-400">User Rewards</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-amber-300">
                    {formatCoins(usdToCoins(offerAnalytics.totalUserRewards))}
                  </p>
                  <p className="font-mono text-[11px] tabular-nums text-slate-500">
                    {formatUsd(offerAnalytics.totalUserRewards)}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400">
                  <TrendingUp className="h-3 w-3" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs text-slate-400">Net Margin</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-400">
                    {formatAmountByUnit(offerAnalytics.totalNetMargin, displayUnit)}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-orange-500/20 text-orange-400">
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs text-slate-400">Reversal Rate</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-50">
                    {formatPercent(offerAnalytics.reversalRatePercent)}
                  </p>
                </div>
              </div>
            </div>

            {totalPayout > 0 ? (
              <div className="rounded-xl border border-slate-800/80 bg-[#050914] p-3.5">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-400">
                    Revenue Split Distribution (User Rewards vs. Payvora Margin)
                  </span>
                  <div className="flex items-center gap-4 font-mono tabular-nums">
                    <span className="text-sky-300">Users: {userShareRatio}%</span>
                    <span className="text-emerald-400">Margin: {marginRatio}%</span>
                  </div>
                </div>
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full bg-blue-500 transition-all"
                    style={{ width: `${userShareRatio}%` }}
                  />
                  <div
                    className="h-full bg-emerald-500 transition-all"
                    style={{ width: `${marginRatio}%` }}
                  />
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Advertiser Escrow & Bot Summary */}
      {canViewDashboard ? (
        <section
          aria-label="Advertiser Escrow Summary"
          className="fintech-card rounded-2xl p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-indigo-500/30 bg-indigo-500/15 text-indigo-300">
                <Megaphone className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-semibold tracking-tight text-slate-50">
                  Advertiser Escrow & Bot Summary
                </h2>
                <p className="text-xs text-slate-400">
                  Self-serve Advertiser Bot wallets, escrow reserves, deposits, and discrepancies
                </p>
              </div>
            </div>

            {canAccessAdvertisers ? (
              <Link
                to="/advertisers"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 transition-colors hover:text-blue-300 whitespace-nowrap"
              >
                <span>Open Advertisers</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            ) : null}
          </div>

          {advAnalyticsLoading ? (
            <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="h-14 animate-pulse rounded-lg bg-slate-800/60" />
              ))}
            </div>
          ) : advAnalyticsError ? (
            <div className="mt-4 flex items-center gap-2 text-xs text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{advAnalyticsError}</span>
            </div>
          ) : advertiserAnalytics ? (
            (() => {
              const grossAdvFee = advertiserAnalytics.advertiserFeeRevenueUsd ?? 0;
              const refundedAdvFee = advertiserAnalytics.advertiserFeeRefundedUsd ?? 0;
              const advRefTotal = advertiserAnalytics.advertiserReferralTotalUsd ?? 0;
              const advRefPending = advertiserAnalytics.advertiserReferralPendingUsd ?? 0;
              const advRefAvailable = advertiserAnalytics.advertiserReferralAvailableUsd ?? 0;
              const advRefReversed = advertiserAnalytics.advertiserReferralReversedUsd ?? 0;
              const advNetFee =
                advertiserAnalytics.advertiserNetFeeRevenueUsd ??
                Math.max(0, grossAdvFee - refundedAdvFee - advRefTotal);

              return (
                <div className="mt-5 grid grid-cols-2 gap-5 sm:grid-cols-4">
                  <div>
                    <p className="text-xs text-slate-400">Total Advertisers</p>
                    <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-50">
                      {formatNumber(advertiserAnalytics.totalAdvertisers)}
                    </p>
                    <p className="text-[11px] text-slate-500">Registered sponsors</p>
                  </div>

                  <div>
                    <p className="text-xs text-slate-400">Active Campaigns</p>
                    <p className="mt-1 font-mono text-lg font-bold tabular-nums text-sky-400">
                      {formatNumber(advertiserAnalytics.activeCampaigns)}
                    </p>
                    <p className="text-[11px] text-slate-500">Live escrow jobs</p>
                  </div>

                  <div>
                    <p className="text-xs text-slate-400">Escrow Reserved</p>
                    <p className="mt-1 font-mono text-lg font-bold tabular-nums text-indigo-300">
                      {formatAmountByUnit(advertiserAnalytics.totalReservedUsd, displayUnit)}
                    </p>
                    <p className="font-mono text-[11px] tabular-nums text-amber-300/90">
                      {displayUnit === 'coins'
                        ? formatUsd(advertiserAnalytics.totalReservedUsd)
                        : formatCoins(usdToCoins(advertiserAnalytics.totalReservedUsd))}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-slate-400">Total Deposited</p>
                    <p className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-400">
                      {formatAmountByUnit(advertiserAnalytics.totalDepositedUsd, displayUnit)}
                    </p>
                    <p className="font-mono text-[11px] tabular-nums text-slate-500">
                      Spent: {formatAmountByUnit(advertiserAnalytics.totalSpentUsd, displayUnit)}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-slate-400">Gross Platform Fees</p>
                    <p className="mt-1 font-mono text-lg font-bold tabular-nums text-sky-300">
                      {formatAmountByUnit(grossAdvFee, displayUnit, 8)}
                    </p>
                    <p className="font-mono text-[11px] tabular-nums text-slate-500">
                      Refunded: {formatAmountByUnit(refundedAdvFee, displayUnit, 8)}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-slate-400">Advertiser Referrals</p>
                    <p className="mt-1 font-mono text-lg font-bold tabular-nums text-amber-300">
                      {formatAmountByUnit(advRefTotal, displayUnit, 8)}
                    </p>
                    <p className="font-mono text-[11px] tabular-nums text-slate-500">
                      Pend: {formatAmountByUnit(advRefPending, displayUnit, 6)} · Avail:{' '}
                      {formatAmountByUnit(advRefAvailable, displayUnit, 6)}
                      {advRefReversed > 0
                        ? ` · Rev: ${formatAmountByUnit(advRefReversed, displayUnit, 6)}`
                        : ''}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-slate-400">Payvora Net Fee Revenue</p>
                    <p className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-400">
                      {formatAmountByUnit(advNetFee, displayUnit, 8)}
                    </p>
                    <p className="text-[11px] text-slate-500">After refunds &amp; 10% ref split</p>
                  </div>

                  <div>
                    <p className="text-xs text-slate-400">Payment Discrepancies</p>
                    <div className="mt-1 flex items-center gap-2">
                      <p
                        className={`font-mono text-lg font-bold tabular-nums ${
                          advertiserAnalytics.unresolvedDiscrepancies > 0
                            ? 'text-amber-300'
                            : 'text-emerald-400'
                        }`}
                      >
                        {formatNumber(advertiserAnalytics.unresolvedDiscrepancies)}
                      </p>
                      {advertiserAnalytics.unresolvedDiscrepancies > 0 && canAccessAdvertisers ? (
                        <Link
                          to="/advertisers"
                          className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/25"
                        >
                          Audit
                        </Link>
                      ) : null}
                    </div>
                    <p className="text-[11px] text-slate-500">Unresolved logs</p>
                  </div>
                </div>
              );
            })()
          ) : null}
        </section>
      ) : null}

      {/* Treasury & Unit Economics + Top 5 Earners Split */}
      {unitEconomics || (topEarners && topEarners.length > 0) ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {unitEconomics ? (
            <section
              aria-label="Treasury and Unit Economics"
              className={`fintech-card rounded-2xl p-5 sm:p-6 ${
                topEarners && topEarners.length > 0 ? 'lg:col-span-7' : 'lg:col-span-12'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
                    <Scale className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold tracking-tight text-slate-50">
                      Treasury & Unit Economics
                    </h2>
                    <p className="text-xs text-slate-400">
                      Liabilities, isolated advertiser escrow, and net platform margin ({selectedDays}d)
                    </p>
                  </div>
                </div>

                {(unitEconomics.stalePendingAdvertiserSubs ?? 0) > 0 && canAccessAdvertisers ? (
                  <Link
                    to="/advertisers"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-2.5 py-1 text-xs font-semibold text-red-300 hover:bg-red-500/25"
                  >
                    <Clock className="h-3.5 w-3.5" />
                    <span>
                      {formatNumber(unitEconomics.stalePendingAdvertiserSubs)} Stale SLA Subs
                    </span>
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                ) : null}
              </div>

              {(() => {
                const refPending = unitEconomics.advertiserReferralPendingUsd ?? 0;
                const refAvailable = unitEconomics.advertiserReferralAvailableUsd ?? 0;
                const refTotal =
                  unitEconomics.advertiserReferralTotalUsd ?? refPending + refAvailable;
                const netAdvFee =
                  unitEconomics.advertiserNetFeeRevenueUsd ??
                  Math.max(0, (unitEconomics.advertiserFeeRevenueUsd ?? 0) - refTotal);
                const offerGross = unitEconomics.offerwallGrossRevenueUsd;
                const solvency = computePlatformSolvency({
                  treasuryBalanceUsd: stats?.totalTreasuryBalance ?? 0,
                  userLiabilityUsd: unitEconomics.userLiabilityUsd ?? 0,
                  pendingWithdrawalsUsd: unitEconomics.pendingWithdrawalsUsd ?? 0,
                  advertiserEscrowAvailableUsd: unitEconomics.advertiserEscrowAvailableUsd ?? 0,
                  advertiserEscrowReservedUsd: unitEconomics.advertiserEscrowReservedUsd ?? 0,
                });

                return (
                  <div className="mt-5 space-y-4">
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                      <div className="rounded-xl border border-slate-800/80 bg-[#050914] p-3.5">
                        <p className="text-xs text-slate-400">User Wallet Liability</p>
                        <p className="mt-1.5 font-mono text-base font-bold tabular-nums text-slate-100">
                          {formatAmountByUnit(unitEconomics.userLiabilityUsd, displayUnit)}
                        </p>
                        <p className="mt-1 font-mono text-[11px] text-amber-300">
                          Pending WD:{' '}
                          {formatAmountByUnit(unitEconomics.pendingWithdrawalsUsd, displayUnit)}
                        </p>
                      </div>

                      <div className="rounded-xl border border-slate-800/80 bg-[#050914] p-3.5">
                        <p className="text-xs text-slate-400">Advertiser Escrow Pool</p>
                        <p className="mt-1.5 font-mono text-base font-bold tabular-nums text-indigo-300">
                          {formatAmountByUnit(unitEconomics.advertiserEscrowAvailableUsd, displayUnit)}
                        </p>
                        <p className="mt-1 font-mono text-[11px] text-slate-400">
                          Reserved:{' '}
                          {formatAmountByUnit(unitEconomics.advertiserEscrowReservedUsd, displayUnit)}
                        </p>
                      </div>

                      <div className="rounded-xl border border-slate-800/80 bg-[#050914] p-3.5">
                        <p className="text-xs text-slate-400">Gross Advertiser Fees</p>
                        <p className="mt-1.5 font-mono text-base font-bold tabular-nums text-sky-300">
                          {formatAmountByUnit(unitEconomics.advertiserFeeRevenueUsd, displayUnit, 8)}
                        </p>
                        <p className="mt-1 font-mono text-[11px] text-emerald-300/90">
                          Payvora Net: {formatAmountByUnit(netAdvFee, displayUnit, 8)}
                        </p>
                      </div>

                      <div className="rounded-xl border border-slate-800/80 bg-[#050914] p-3.5">
                        <p className="text-xs text-slate-400">Advertiser Referral Share</p>
                        <p className="mt-1.5 font-mono text-base font-bold tabular-nums text-amber-300">
                          {formatAmountByUnit(refTotal, displayUnit, 8)}
                        </p>
                        <p className="mt-1 font-mono text-[11px] text-slate-400">
                          Pend: {formatAmountByUnit(refPending, displayUnit, 6)} · Paid:{' '}
                          {formatAmountByUnit(refAvailable, displayUnit, 6)}
                        </p>
                      </div>

                      <div className="rounded-xl border border-slate-800/80 bg-[#050914] p-3.5">
                        <p className="text-xs text-slate-400">Offerwall Net Margin</p>
                        <p className="mt-1.5 font-mono text-base font-bold tabular-nums text-emerald-300">
                          {formatAmountByUnit(unitEconomics.offerwallNetMarginUsd, displayUnit, 6)}
                        </p>
                        <p className="mt-1 font-mono text-[11px] text-slate-500">
                          {typeof offerGross === 'number'
                            ? `Gross: ${formatAmountByUnit(offerGross, displayUnit, 6)}`
                            : 'Partner spread retained'}
                        </p>
                      </div>

                      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
                        <p className="text-xs font-medium text-emerald-200">Platform Net Revenue</p>
                        <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-emerald-400">
                          {formatAmountByUnit(unitEconomics.platformNetRevenueUsd, displayUnit, 8)}
                        </p>
                        <p className="mt-1 font-mono text-[11px] text-emerald-200/80">
                          {displayUnit === 'coins'
                            ? `${formatUsd(unitEconomics.platformNetRevenueUsd, 6)} · Net fees + Offerwall`
                            : `${formatCoins(usdToCoins(unitEconomics.platformNetRevenueUsd))} · Excl. referral split`}
                        </p>
                      </div>
                    </div>

                    {/* Platform Solvency Guard */}
                    <div
                      className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4 ${
                        solvency.isSolvent
                          ? 'border-emerald-500/30 bg-emerald-500/5'
                          : 'border-rose-500/40 bg-rose-500/10'
                      }`}
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                              solvency.isSolvent
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                : 'border-rose-500/40 bg-rose-500/20 text-rose-200'
                            }`}
                          >
                            {solvency.isSolvent ? 'Solvent Reserve' : 'Reserve Deficit'}
                          </span>
                          <span className="text-xs font-semibold text-slate-200">
                            Platform Solvency Guard
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-[11px] text-slate-400">
                          Treasury Assets:{' '}
                          <span className="text-slate-200">
                            {formatAmountByUnit(solvency.treasuryBalanceUsd, displayUnit)}
                          </span>{' '}
                          vs. Total Liabilities (Users + Pending WD + Escrow):{' '}
                          <span className="text-slate-200">
                            {formatAmountByUnit(solvency.totalLiabilitiesUsd, displayUnit)}
                          </span>
                        </p>
                      </div>

                      <div className="text-right font-mono tabular-nums">
                        <p
                          className={`text-base font-bold ${
                            solvency.isSolvent ? 'text-emerald-400' : 'text-rose-300'
                          }`}
                        >
                          {solvency.surplusOrDeficitUsd >= 0 ? '+' : '-'}
                          {formatAmountByUnit(
                            Math.abs(solvency.surplusOrDeficitUsd),
                            displayUnit,
                          )}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          Coverage: {formatPercent(solvency.coveragePercent)}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </section>
          ) : null}

          {topEarners && topEarners.length > 0 ? (
            <section
              aria-label="Top 5 Earners"
              className={`fintech-card rounded-2xl p-5 sm:p-6 ${
                unitEconomics ? 'lg:col-span-5' : 'lg:col-span-12'
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/15 text-amber-400">
                    <Award className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold tracking-tight text-slate-50">
                      Top 5 Earners
                    </h2>
                    <p className="text-xs text-slate-400">Highest lifetime worker earnings</p>
                  </div>
                </div>
                {canAccessUsers ? (
                  <Link
                    to="/users"
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300"
                  >
                    <span>All Users</span>
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                ) : null}
              </div>

              <div className="mt-4 divide-y divide-slate-800/70">
                {topEarners.slice(0, 5).map((earner, idx) => {
                  const displayName = earner.username
                    ? `@${earner.username}`
                    : earner.first_name || earner.id.slice(0, 10);
                  const searchVal = earner.username || String(earner.telegram_id ?? earner.id);
                  const rowContent = (
                    <div className="flex items-center justify-between gap-3 py-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-slate-700 bg-[#050914] font-mono text-[11px] font-bold text-slate-300">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-slate-100">
                            {displayName}
                          </p>
                          <p className="font-mono text-[11px] text-slate-400">
                            TG: {earner.telegram_id ?? '—'} · Bal:{' '}
                            {formatAmountByUnit(earner.wallet_balance, displayUnit)}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5">
                        <div className="text-right font-mono tabular-nums">
                          <p className="text-xs font-bold text-emerald-400">
                            {formatAmountByUnit(earner.total_earned, displayUnit)}
                          </p>
                        </div>
                        <StatusBadge status={earner.status} />
                      </div>
                    </div>
                  );

                  return canAccessUsers ? (
                    <Link
                      key={earner.id}
                      to={`/users?q=${encodeURIComponent(searchVal)}`}
                      className="block rounded-lg px-1.5 transition-colors hover:bg-slate-800/40"
                    >
                      {rowContent}
                    </Link>
                  ) : (
                    <div key={earner.id} className="px-1.5">
                      {rowContent}
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {/* Recent Transactions Ledger Table */}
      {canViewTransactions ? (
        <section className="fintech-card overflow-hidden rounded-2xl">
          <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-4 sm:px-6">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700/80 bg-[#050914] text-slate-300">
                <Layers className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-semibold tracking-tight text-slate-50">
                  Recent Transactions
                </h2>
                <p className="text-xs text-slate-400">Latest ledger entries across user wallets</p>
              </div>
            </div>

            <Link
              to="/transactions"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 transition-colors hover:text-blue-300 whitespace-nowrap"
            >
              <span>View All</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {recentTransactions.length === 0 ? (
            <div className="px-5 py-12 text-center text-sm text-slate-400">
              No recent transactions recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-800/80 bg-[#050914]/80 text-xs font-medium text-slate-400">
                  <tr>
                    <th className="px-5 py-3">Reference</th>
                    <th className="px-5 py-3">User</th>
                    <th className="px-5 py-3">Type</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Amount</th>
                    <th className="px-5 py-3 text-right">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {recentTransactions.map((tx) => {
                    const typeMeta = getTransactionBadgeMeta(tx.type, tx.amount);
                    const typeBadgeClasses =
                      typeMeta.tone === 'blue'
                        ? 'border-blue-500/30 bg-blue-500/15 text-blue-300'
                        : typeMeta.tone === 'emerald'
                          ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                          : typeMeta.tone === 'violet'
                            ? 'border-violet-500/30 bg-violet-500/15 text-violet-300'
                            : 'border-slate-700 bg-slate-800/70 text-slate-300';

                    const absAmount = formatAmountByUnit(Math.abs(tx.amount), displayUnit, 8);
                    const signedAmount = typeMeta.isOutflow ? `-${absAmount}` : `+${absAmount}`;
                    const ref = tx.reference ?? tx.reference_id;
                    const username = tx.username ?? tx.user?.username;
                    const tgId = tx.telegram_id ?? tx.user?.telegram_id;

                    return (
                      <tr key={tx.id} className="transition-colors hover:bg-slate-800/25">
                        <td className="px-5 py-3.5">
                          <p className="font-mono text-xs font-semibold text-slate-200">
                            {ref || tx.description || tx.id.slice(0, 12)}
                          </p>
                          {ref && tx.description ? (
                            <p className="mt-0.5 max-w-xs truncate text-[11px] text-slate-500">
                              {tx.description}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-5 py-3.5 text-xs font-medium text-slate-200">
                          {username
                            ? `@${username}`
                            : tx.user_email || (tgId ? `TG: ${tgId}` : tx.user_id || '—')}
                        </td>
                        <td className="px-5 py-3.5">
                          <span
                            className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${typeBadgeClasses}`}
                          >
                            {typeMeta.label}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <StatusBadge status={tx.status || 'completed'} />
                        </td>
                        <td
                          className={`px-5 py-3.5 text-right font-mono text-sm font-semibold tabular-nums ${
                            typeMeta.isOutflow ? 'text-rose-400' : 'text-emerald-400'
                          }`}
                        >
                          {signedAmount}
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-slate-400">
                          {formatDateTime(tx.created_at)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
