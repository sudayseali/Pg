import { useEffect, useState } from 'react';
import {
  formatCoins,
  formatDateTime,
  formatMicroUsd,
  formatNumber,
  usdToCoins,
} from '../../lib/formatters';
import { EntityRefLink } from '../../components/ui/EntityRefLink';
import { Modal } from '../../components/ui/Modal';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { AdminNotesPanel } from '../../components/shared/AdminNotesPanel';
import { EntityTimelinePanel } from '../../components/shared/EntityTimelinePanel';
import type { AdvertiserCampaignRecord } from '../../types/admin';

type CampaignDetailTab = 'overview' | 'timeline' | 'notes';

interface CampaignDetailModalProps {
  campaign: AdvertiserCampaignRecord | null;
  canViewAuditLogs: boolean;
  onClose: () => void;
}

export function CampaignDetailModal({
  campaign,
  canViewAuditLogs,
  onClose,
}: CampaignDetailModalProps) {
  const [campDetailTab, setCampDetailTab] = useState<CampaignDetailTab>('overview');

  useEffect(() => {
    if (campaign) setCampDetailTab('overview');
  }, [campaign?.id]);

  return (
    <Modal
      open={Boolean(campaign)}
      title={campaign?.title || campaign?.task?.title || 'Campaign Details & Traceability'}
      subtitle={campaign ? `Campaign ID: ${campaign.id}` : undefined}
      onClose={onClose}
      maxWidthClass="max-w-4xl"
    >
      {campaign ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <EntityRefLink type="campaign" id={campaign.id} />
            <EntityRefLink
              type="advertiser"
              id={campaign.advertiser_id}
              label={
                campaign.advertiser?.username ? `@${campaign.advertiser.username}` : undefined
              }
            />
            {campaign.task_id || campaign.task?.id ? (
              <EntityRefLink type="task" id={campaign.task_id || campaign.task?.id || ''} />
            ) : null}
          </div>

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
                      campaign.reward_per_completion_coins ??
                        campaign.task?.reward_coins ??
                        usdToCoins(
                          campaign.reward_per_worker ??
                            campaign.reward_per_completion_usd ??
                            campaign.task?.reward ??
                            0,
                        ),
                    )}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                    {formatMicroUsd(
                      campaign.reward_per_worker ??
                        campaign.reward_per_completion_usd ??
                        campaign.task?.reward ??
                        0,
                      6,
                    )}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                  <p className="text-[11px] text-slate-400">Gross Budget</p>
                  <p className="mt-1 font-mono text-base font-bold text-slate-100">
                    {formatMicroUsd(campaign.gross_budget ?? campaign.total_budget_usd ?? 0, 6)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                  <p className="text-[11px] text-slate-400">Reserved Escrow</p>
                  <p className="mt-1 font-mono text-base font-bold text-indigo-300">
                    {formatMicroUsd(campaign.reserved_remaining ?? campaign.reserved_usd ?? 0, 6)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                  <p className="text-[11px] text-slate-400">Platform Fee</p>
                  <p className="mt-1 font-mono text-base font-bold text-sky-300">
                    {formatMicroUsd(
                      campaign.platform_fee_amount ?? campaign.platform_fee_usd ?? 0,
                      8,
                    )}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-800 bg-[#060913] p-4 text-xs sm:grid-cols-2">
                <div>
                  <span className="text-slate-400">Status: </span>
                  <StatusBadge status={campaign.status} />
                </div>
                <div>
                  <span className="text-slate-400">Billing Model: </span>
                  <StatusBadge status={campaign.billing_model ?? 'upfront_fee'} />
                </div>
                <div>
                  <span className="text-slate-400">Advertiser: </span>
                  <EntityRefLink
                    type="advertiser"
                    id={campaign.advertiser_id}
                    label={
                      campaign.advertiser?.username ? `@${campaign.advertiser.username}` : undefined
                    }
                    hideTypePrefix
                  />
                </div>
                <div>
                  <span className="text-slate-400">Linked Task: </span>
                  {campaign.task_id || campaign.task?.id ? (
                    <EntityRefLink
                      type="task"
                      id={campaign.task_id || campaign.task?.id || ''}
                      hideTypePrefix
                    />
                  ) : (
                    <span className="font-mono text-slate-400">—</span>
                  )}
                </div>
                <div>
                  <span className="text-slate-400">Completions: </span>
                  <span className="font-mono text-slate-200">
                    {formatNumber(
                      campaign.current_completions ?? campaign.task?.current_completions ?? 0,
                    )}{' '}
                    /{' '}
                    {formatNumber(
                      campaign.total_slots ??
                        campaign.max_completions ??
                        campaign.task?.max_completions ??
                        0,
                    )}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">Created: </span>
                  <span className="font-mono text-slate-200">
                    {formatDateTime(campaign.created_at)}
                  </span>
                </div>
                {campaign.flag_reason ? (
                  <div className="sm:col-span-2">
                    <span className="text-amber-300">Flag Reason: </span>
                    <span className="text-slate-200">{campaign.flag_reason}</span>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {campDetailTab === 'timeline' && canViewAuditLogs ? (
            <EntityTimelinePanel targetType="campaign" targetId={campaign.id} />
          ) : null}

          {campDetailTab === 'notes' ? (
            <AdminNotesPanel targetType="campaign" targetId={campaign.id} />
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
