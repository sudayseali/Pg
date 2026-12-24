import { useCallback, useEffect, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../lib/adminApi';
import { formatCoins, formatDateTime, formatUsd, usdToCoins } from '../../lib/formatters';
import { EntityRefLink } from '../../components/ui/EntityRefLink';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { TableSkeleton } from '../../components/ui/Skeletons';
import type { OfferConversion, ProviderPostback } from '../../types/admin';

export function OfferConversionsTab() {
  const { pushToast } = useToast();
  const [conversions, setConversions] = useState<OfferConversion[]>([]);
  const [postbacks, setPostbacks] = useState<ProviderPostback[]>([]);
  const [convLoading, setConvLoading] = useState(false);

  const loadConversions = useCallback(async () => {
    setConvLoading(true);
    try {
      const res = await adminApi.getOfferConversions({ limit: 50 });
      setConversions(res.conversions ?? []);
      setPostbacks(res.postbacks ?? []);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load conversions & postbacks',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setConvLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadConversions();
  }, [loadConversions]);

  return (
    <div className="space-y-6">
      <div className="overflow-hidden fintech-card rounded-xl">
        <div className="border-b border-slate-800/80 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-100">Offer Completions</h2>
        </div>
        {convLoading ? (
          <TableSkeleton rows={5} cols={6} />
        ) : conversions.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-slate-400">
            No offer conversions recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                <tr>
                  <th className="px-5 py-3">Offer / Provider</th>
                  <th className="px-5 py-3">User</th>
                  <th className="px-5 py-3 text-right">Provider Payout</th>
                  <th className="px-5 py-3 text-right">User Reward</th>
                  <th className="px-5 py-3 text-right">Payvora Margin</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {conversions.map((c) => {
                  const payoutUsd = c.provider_payout_usd ?? c.provider_reward ?? 0;
                  const userRewardUsd = c.user_reward_usd ?? c.user_reward ?? 0;
                  const margin =
                    c.net_margin_usd ?? c.payvora_commission ?? payoutUsd - userRewardUsd;
                  return (
                    <tr key={c.id} className="hover:bg-slate-800/30">
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-100">
                          {c.offer_title || c.offer_id || 'Offer Completion'}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-slate-400">{c.provider_key}</span>
                          {c.offer_id ? <EntityRefLink type="offer" id={c.offer_id} /> : null}
                        </div>
                      </td>
                      <td className="px-5 py-3 text-slate-300">
                        <EntityRefLink
                          type="user"
                          id={c.user_id}
                          label={c.username ? `@${c.username}` : undefined}
                        />
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-200">
                        {formatUsd(payoutUsd)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums">
                        <p className="font-semibold text-amber-300">
                          {formatCoins(c.user_reward_coins ?? usdToCoins(userRewardUsd))}
                        </p>
                        <p className="text-[11px] text-slate-500">{formatUsd(userRewardUsd)}</p>
                      </td>
                      <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums text-emerald-400">
                        {formatUsd(margin)}
                      </td>
                      <td className="px-5 py-3">
                        <StatusBadge status={c.is_reversed ? 'reversed' : c.status} />
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-400">
                        {formatDateTime(c.created_at)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="overflow-hidden fintech-card rounded-xl">
        <div className="border-b border-slate-800/80 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-100">
            Raw Provider Postbacks & Signature Audit
          </h2>
        </div>
        {convLoading ? (
          <TableSkeleton rows={5} cols={5} />
        ) : postbacks.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-slate-400">
            No inbound postbacks logged yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                <tr>
                  <th className="px-5 py-3">Provider</th>
                  <th className="px-5 py-3">External Tx ID</th>
                  <th className="px-5 py-3">Signature</th>
                  <th className="px-5 py-3">Processing</th>
                  <th className="px-5 py-3 text-right">Payout</th>
                  <th className="px-5 py-3 text-right">Received</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {postbacks.map((pb) => {
                  const extTxId = pb.external_tx_id ?? pb.external_transaction_id;
                  return (
                    <tr key={pb.id} className="hover:bg-slate-800/30">
                      <td className="px-5 py-3 font-mono text-slate-200">{pb.provider_key}</td>
                      <td className="px-5 py-3 font-mono text-slate-300">
                        {extTxId ? (
                          <EntityRefLink
                            type="transaction"
                            id={extTxId}
                            hideTypePrefix
                          />
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-5 py-3">
                        <StatusBadge
                          status={pb.signature_valid === true ? 'valid' : 'failed'}
                          labelOverride={
                            pb.signature_valid === true
                              ? 'Signature Valid'
                              : pb.signature_valid === false
                                ? 'Invalid Sig'
                                : 'Unchecked'
                          }
                        />
                      </td>
                      <td className="px-5 py-3">
                        <StatusBadge status={pb.processing_status} />
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-200">
                        {pb.payout_usd !== null && pb.payout_usd !== undefined
                          ? formatUsd(pb.payout_usd)
                          : '—'}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-400">
                        {formatDateTime(pb.created_at ?? pb.received_at)}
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
