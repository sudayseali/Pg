import { useEffect, useState } from 'react';
import { DollarSign, Snowflake } from 'lucide-react';
import {
  formatCoins,
  formatDateTime,
  formatLedgerEntryLabel,
  formatMicroUsd,
  formatUsd,
  getAdvertiserWalletMetrics,
  usdToCoins,
} from '../../lib/formatters';
import { EntityRefLink } from '../../components/ui/EntityRefLink';
import { Modal } from '../../components/ui/Modal';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { TableSkeleton } from '../../components/ui/Skeletons';
import { AdminNotesPanel } from '../../components/shared/AdminNotesPanel';
import { EntityTimelinePanel } from '../../components/shared/EntityTimelinePanel';
import type { AdvertiserDetailsResponse, AdvertiserRecord } from '../../types/admin';

type AdvertiserDetailTab =
  | 'overview'
  | 'ledger'
  | 'invoices'
  | 'campaigns'
  | 'referrals'
  | 'notifications'
  | 'timeline'
  | 'notes';

interface AdvertiserDetailModalProps {
  advertiser: AdvertiserRecord | null;
  detailData: AdvertiserDetailsResponse | null;
  loading: boolean;
  error: string | null;
  canViewAuditLogs: boolean;
  canManageBalances: boolean;
  canManageUsers: boolean;
  onClose: () => void;
  onOpenBalanceModal: (adv: AdvertiserRecord) => void;
  onOpenFreezeModal: (adv: AdvertiserRecord) => void;
}

export function AdvertiserDetailModal({
  advertiser,
  detailData,
  loading,
  error,
  canViewAuditLogs,
  canManageBalances,
  canManageUsers,
  onClose,
  onOpenBalanceModal,
  onOpenFreezeModal,
}: AdvertiserDetailModalProps) {
  const [detailTab, setDetailTab] = useState<AdvertiserDetailTab>('overview');

  useEffect(() => {
    if (advertiser) setDetailTab('overview');
  }, [advertiser?.id]);

  const profileAdv = detailData?.advertiser ?? advertiser;
  const profileWallet = getAdvertiserWalletMetrics(detailData?.wallet ?? profileAdv?.wallet);

  return (
    <Modal
      open={Boolean(advertiser)}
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
      onClose={onClose}
      maxWidthClass="max-w-4xl"
    >
      {loading ? (
        <TableSkeleton rows={5} cols={4} />
      ) : error ? (
        <div className="rounded-lg border border-red-500/35 bg-red-500/10 p-4 text-xs text-red-300">
          {error}
        </div>
      ) : detailData && profileAdv ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <EntityRefLink type="advertiser" id={profileAdv.id} />
            {profileAdv.referred_by_user_id ? (
              <EntityRefLink
                type="user"
                id={profileAdv.referred_by_user_id}
                label={`Referrer · ${profileAdv.referred_by_user_id.slice(0, 8)}`}
              />
            ) : null}
          </div>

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
                    <EntityRefLink type="user" id={profileAdv.referred_by_user_id} hideTypePrefix />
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
                      onClick={() => onOpenBalanceModal(profileAdv)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
                    >
                      <DollarSign className="h-3.5 w-3.5" />
                      <span>Adjust Advertiser Balance</span>
                    </button>
                  ) : null}
                  {canManageUsers ? (
                    <button
                      type="button"
                      onClick={() => onOpenFreezeModal(profileAdv)}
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
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="uppercase">{inv.provider}</span>
                            <EntityRefLink
                              type="deposit"
                              id={inv.id}
                              label={
                                inv.external_order_id ||
                                inv.external_payment_id ||
                                inv.external_invoice_id ||
                                undefined
                              }
                              hideTypePrefix
                            />
                          </div>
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
                            <p className="font-medium">{c.title || c.task?.title || 'Campaign'}</p>
                            <div className="mt-1">
                              <EntityRefLink type="campaign" id={c.id} hideTypePrefix />
                            </div>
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
                          {rc.campaign_id ? (
                            <EntityRefLink
                              type="campaign"
                              id={rc.campaign_id}
                              label={rc.campaign?.title || undefined}
                              hideTypePrefix
                            />
                          ) : (
                            rc.campaign?.title || '—'
                          )}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-300">
                          <EntityRefLink
                            type="user"
                            id={rc.referrer_user_id}
                            label={rc.referrer?.username ? `@${rc.referrer.username}` : undefined}
                            hideTypePrefix
                          />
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
  );
}
