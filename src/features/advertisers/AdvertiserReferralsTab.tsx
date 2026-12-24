import { Download, Layers } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import {
  buildCsvContent,
  formatCoins,
  formatDateTime,
  formatMicroUsd,
  formatNumber,
  triggerCsvDownload,
  usdToCoins,
} from '../../lib/formatters';
import { EntityRefLink } from '../../components/ui/EntityRefLink';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { TableSkeleton } from '../../components/ui/Skeletons';
import type {
  AdvertiserReferralAnalyticsSummary,
  AdvertiserReferralCommissionRecord,
} from '../../types/admin';

type ReferralStatusFilter = 'all' | 'pending' | 'available' | 'reversed';

interface AdvertiserReferralsTabProps {
  statusFilter: ReferralStatusFilter;
  onStatusChange: (status: ReferralStatusFilter) => void;
  summary: AdvertiserReferralAnalyticsSummary | null;
  commissions: AdvertiserReferralCommissionRecord[];
  loading: boolean;
}

export function AdvertiserReferralsTab({
  statusFilter,
  onStatusChange,
  summary,
  commissions,
  loading,
}: AdvertiserReferralsTabProps) {
  const { pushToast } = useToast();

  function handleExportReferralCsv() {
    if (commissions.length === 0) {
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
    const rows = commissions.map((rc) => [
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

  return (
    <div className="space-y-5">
      {summary ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <div className="fintech-card rounded-xl p-4">
            <p className="text-xs text-slate-400">Total Commissions</p>
            <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-slate-100">
              {formatMicroUsd(summary.totalCommissionsUsd, 8)}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-amber-300/90">
              {formatCoins(usdToCoins(summary.totalCommissionsUsd))}
            </p>
          </div>
          <div className="fintech-card rounded-xl p-4">
            <p className="text-xs text-slate-400">Pending Escrow</p>
            <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-amber-300">
              {formatMicroUsd(summary.pendingCommissionsUsd, 8)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">Held until campaign completes</p>
          </div>
          <div className="fintech-card rounded-xl p-4">
            <p className="text-xs text-slate-400">Available / Released</p>
            <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-emerald-400">
              {formatMicroUsd(summary.availableCommissionsUsd, 8)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">Credited to worker wallets</p>
          </div>
          <div className="fintech-card rounded-xl p-4">
            <p className="text-xs text-slate-400">Reversed / Clawback</p>
            <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-rose-400">
              {formatMicroUsd(summary.reversedCommissionsUsd, 8)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">Cancelled or fee-refunded</p>
          </div>
          <div className="fintech-card rounded-xl p-4">
            <p className="text-xs text-slate-400">Gross Platform Fees</p>
            <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-sky-300">
              {formatMicroUsd(summary.grossPlatformFeeUsd, 8)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">Referred sponsor fees</p>
          </div>
          <div className="fintech-card rounded-xl p-4">
            <p className="text-xs text-slate-400">Payvora Net Revenue</p>
            <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-emerald-300">
              {formatMicroUsd(summary.payvoraNetFeeRevenueUsd, 8)}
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
              onClick={() => onStatusChange(st)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                statusFilter === st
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
            disabled={loading || commissions.length === 0}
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
            {formatNumber(commissions.length)} records
          </span>
        </div>

        {loading ? (
          <TableSkeleton rows={5} cols={7} />
        ) : commissions.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-slate-400">
            No {statusFilter === 'all' ? '' : statusFilter} advertiser referral commissions found.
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
                {commissions.map((rc) => {
                  const campId = rc.campaign_id ?? rc.campaign?.id;
                  const campFee = rc.campaign?.platform_fee_amount;

                  return (
                    <tr key={rc.id} className="hover:bg-slate-800/30">
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-100">
                          {rc.campaign?.title || 'Campaign'}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {campId ? <EntityRefLink type="campaign" id={campId} /> : null}
                          {rc.campaign?.status ? <StatusBadge status={rc.campaign.status} /> : null}
                        </div>
                      </td>
                      <td className="px-5 py-3 text-slate-300">
                        <EntityRefLink
                          type="advertiser"
                          id={rc.advertiser_id}
                          label={rc.advertiser?.username ? `@${rc.advertiser.username}` : rc.advertiser?.first_name || undefined}
                          hideTypePrefix
                        />
                        {rc.advertiser?.telegram_id ? (
                          <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                            TG: {rc.advertiser.telegram_id}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-5 py-3 text-slate-200">
                        <EntityRefLink
                          type="user"
                          id={rc.referrer_user_id}
                          label={rc.referrer?.username ? `@${rc.referrer.username}` : rc.referrer?.first_name || undefined}
                          hideTypePrefix
                        />
                        {rc.referrer?.telegram_id ? (
                          <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                            TG: {rc.referrer.telegram_id}
                          </p>
                        ) : null}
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
  );
}
