import React, { useEffect, useRef, useState } from 'react';
import { Coins, Eye, Pause, Play, Receipt, X, XCircle } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../lib/adminApi';
import {
  formatCoins,
  formatMicroUsd,
  formatNumber,
  formatUsd,
  usdToCoins,
} from '../../lib/formatters';
import { EntityRefLink } from '../../components/ui/EntityRefLink';
import { Modal } from '../../components/ui/Modal';
import { TableSkeleton } from '../../components/ui/Skeletons';
import { StatusBadge } from '../../components/ui/StatusBadge';
import type {
  AdvertiserCampaignRecord,
  AdvertiserCampaignStatus,
} from '../../types/admin';
import { CampaignDetailModal } from './CampaignDetailModal';

interface CampaignsTabProps {
  campaigns: AdvertiserCampaignRecord[];
  loading: boolean;
  statusFilter: 'all' | AdvertiserCampaignStatus;
  focusId: string;
  canManageBalances: boolean;
  canViewAuditLogs: boolean;
  onStatusFilterChange: (status: 'all' | AdvertiserCampaignStatus) => void;
  onClearFocusId: () => void;
  onRefresh: () => Promise<void>;
}

export function CampaignsTab({
  campaigns,
  loading,
  statusFilter,
  focusId,
  canManageBalances,
  canViewAuditLogs,
  onStatusFilterChange,
  onClearFocusId,
  onRefresh,
}: CampaignsTabProps) {
  const { pushToast } = useToast();
  const [detailCampaign, setDetailCampaign] = useState<AdvertiserCampaignRecord | null>(null);
  const [campModerationTarget, setCampModerationTarget] = useState<{
    campaign: AdvertiserCampaignRecord;
    nextStatus: 'active' | 'paused' | 'cancelled' | 'suspended';
  } | null>(null);
  const [campReason, setCampReason] = useState('');
  const [updatingCampaign, setUpdatingCampaign] = useState(false);

  const [feeRefundTarget, setFeeRefundTarget] = useState<AdvertiserCampaignRecord | null>(null);
  const [feeRefundAmountUsd, setFeeRefundAmountUsd] = useState('');
  const [feeRefundReason, setFeeRefundReason] = useState('');
  const [feeRefundError, setFeeRefundError] = useState<string | null>(null);
  const [refundingFee, setRefundingFee] = useState(false);

  const autoOpenedIdRef = useRef<string>('');

  useEffect(() => {
    if (!focusId || loading || autoOpenedIdRef.current === focusId) return;
    const match = campaigns.find((c) => c.id === focusId);
    if (match) {
      autoOpenedIdRef.current = focusId;
      setDetailCampaign(match);
    }
  }, [focusId, campaigns, loading]);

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
      await onRefresh();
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
      await onRefresh();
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

  return (
    <div className="space-y-4">
      {focusId ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-500/35 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200">
          <span>
            Deep-linked campaign:{' '}
            <span className="font-mono font-semibold text-sky-100">{focusId}</span>
            {!loading && !campaigns.some((c) => c.id === focusId) && statusFilter !== 'all' ? (
              <span className="ml-2 text-amber-200">
                Not found in "{statusFilter}" — try switching to "All".
              </span>
            ) : null}
          </span>
          <button
            type="button"
            onClick={() => {
              autoOpenedIdRef.current = '';
              onClearFocusId();
            }}
            className="inline-flex items-center gap-1 rounded border border-sky-500/40 px-2 py-1 text-[11px] font-medium text-sky-100 hover:bg-sky-500/20"
          >
            <X className="h-3 w-3" />
            Clear focus
          </button>
        </div>
      ) : null}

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
              onClick={() => onStatusFilterChange(st)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                statusFilter === st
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
        {loading ? (
          <TableSkeleton rows={5} cols={6} />
        ) : campaigns.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-400">
            No {statusFilter === 'all' ? '' : statusFilter} advertiser campaigns found.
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
                  const canModerate = camp.status !== 'completed' && camp.status !== 'cancelled';
                  const campCategory = camp.category ?? camp.task?.category;
                  const billingModel = camp.billing_model ?? 'upfront_fee';
                  const grossBudget = camp.gross_budget ?? camp.total_budget_usd ?? 0;
                  const workerPool =
                    camp.worker_pool_amount ?? Number((rewardUsd * maxSlots).toFixed(8));
                  const platformFee = camp.platform_fee_amount ?? camp.platform_fee_usd ?? 0;
                  const refundedFee = camp.refunded_fee_amount ?? 0;
                  const remainingRefundableFee = Math.max(
                    0,
                    Number((platformFee - refundedFee).toFixed(8)),
                  );
                  const reservedRemaining = camp.reserved_remaining ?? camp.reserved_usd ?? 0;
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
                  const isFocused = focusId === camp.id;
                  const linkedTaskId = camp.task_id || camp.task?.id;

                  return (
                    <tr
                      key={camp.id}
                      className={
                        isFocused
                          ? 'bg-sky-500/10 ring-1 ring-inset ring-sky-500/40'
                          : 'hover:bg-slate-800/30'
                      }
                    >
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-slate-100">
                          {camp.title || camp.task?.title || 'Advertiser Campaign'}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={billingModel} />
                          <EntityRefLink type="campaign" id={camp.id} />
                          {linkedTaskId ? <EntityRefLink type="task" id={linkedTaskId} /> : null}
                          {campCategory ? (
                            <span className="font-mono text-[11px] text-slate-400">
                              {campCategory}
                            </span>
                          ) : null}
                        </div>
                        {camp.flag_reason ? (
                          <p className="mt-1 text-[11px] text-amber-300">{camp.flag_reason}</p>
                        ) : null}
                      </td>
                      <td className="px-5 py-3.5 text-xs">
                        <EntityRefLink
                          type="advertiser"
                          id={camp.advertiser_id}
                          label={
                            camp.advertiser?.username
                              ? `@${camp.advertiser.username}`
                              : camp.advertiser?.first_name || undefined
                          }
                          hideTypePrefix
                        />
                        {camp.advertiser?.telegram_id ? (
                          <p className="mt-0.5 font-mono text-slate-500">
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
                            onClick={() => setDetailCampaign(camp)}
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

      {/* Campaign Details Modal */}
      <CampaignDetailModal
        campaign={detailCampaign}
        canViewAuditLogs={canViewAuditLogs}
        onClose={() => {
          setDetailCampaign(null);
          if (focusId) {
            autoOpenedIdRef.current = '';
            onClearFocusId();
          }
        }}
      />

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
    </div>
  );
}
