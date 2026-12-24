import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../lib/adminApi';
import {
  coinsToUsd,
  formatCoins,
  formatDateTime,
  formatUsd,
  usdToCoins,
} from '../../lib/formatters';
import { EntityRefLink } from '../../components/ui/EntityRefLink';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { Modal } from '../../components/ui/Modal';
import { TableSkeleton } from '../../components/ui/Skeletons';
import type { OfferDispute } from '../../types/admin';

type DisputeStatusFilter = 'open' | 'investigating' | 'resolved' | 'rejected' | 'all';

const DISPUTE_STATUS_FILTERS: DisputeStatusFilter[] = [
  'open',
  'investigating',
  'resolved',
  'rejected',
  'all',
];

function isValidDisputeFilter(value: string): value is DisputeStatusFilter {
  return DISPUTE_STATUS_FILTERS.includes(value as DisputeStatusFilter);
}

interface OfferDisputesTabProps {
  canManageBalances: boolean;
  urlStatus: string;
  onStatusChange: (status: string) => void;
  focusId: string;
  onClearFocusId: () => void;
}

export function OfferDisputesTab({
  canManageBalances,
  urlStatus,
  onStatusChange,
  focusId,
  onClearFocusId,
}: OfferDisputesTabProps) {
  const { refreshAdminData } = useAuth();
  const { pushToast } = useToast();

  const disputeFilter: DisputeStatusFilter = isValidDisputeFilter(urlStatus)
    ? urlStatus
    : 'open';

  const [disputes, setDisputes] = useState<OfferDispute[]>([]);
  const [disputesLoading, setDisputesLoading] = useState(false);
  const [resolveTarget, setResolveTarget] = useState<OfferDispute | null>(null);
  const [disputeForm, setDisputeForm] = useState({
    status: 'resolved' as 'open' | 'investigating' | 'resolved' | 'rejected',
    adminNote: '',
    creditAmount: '',
  });
  const [resolving, setResolving] = useState(false);
  const autoOpenedIdRef = useRef<string>('');

  const openResolveModal = useCallback((d: OfferDispute) => {
    setResolveTarget(d);
    setDisputeForm({
      status: d.status === 'open' ? 'resolved' : d.status,
      adminNote: d.admin_note ?? '',
      creditAmount: d.expected_reward_coins
        ? String(Math.round(d.expected_reward_coins))
        : d.expected_reward_usd
          ? String(usdToCoins(d.expected_reward_usd))
          : '',
    });
  }, []);

  const loadDisputes = useCallback(async () => {
    setDisputesLoading(true);
    try {
      const res = await adminApi.getOfferDisputes({ status: disputeFilter });
      setDisputes(res.disputes ?? []);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load disputes',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDisputesLoading(false);
    }
  }, [disputeFilter, pushToast]);

  useEffect(() => {
    void loadDisputes();
  }, [loadDisputes]);

  useEffect(() => {
    if (!focusId || disputesLoading || autoOpenedIdRef.current === focusId) return;
    const match = disputes.find((d) => d.id === focusId);
    if (match) {
      autoOpenedIdRef.current = focusId;
      openResolveModal(match);
    }
  }, [focusId, disputes, disputesLoading, openResolveModal]);

  function handleCloseModal() {
    setResolveTarget(null);
    if (focusId) {
      autoOpenedIdRef.current = '';
      onClearFocusId();
    }
  }

  async function handleResolveDispute(e: React.FormEvent) {
    e.preventDefault();
    if (!resolveTarget || resolving) return;
    const trimmedCredit = disputeForm.creditAmount.trim();
    const creditCoinsNum = trimmedCredit === '' ? undefined : Number(trimmedCredit);

    if (
      creditCoinsNum !== undefined &&
      (!Number.isFinite(creditCoinsNum) || !Number.isInteger(creditCoinsNum) || creditCoinsNum < 1)
    ) {
      pushToast({
        variant: 'error',
        title: 'Invalid credit amount',
        description: 'Minimum goodwill credit is 1 Coin ($0.001) in whole numbers, or leave blank.',
      });
      return;
    }

    const creditUsd = creditCoinsNum ? coinsToUsd(creditCoinsNum) : undefined;

    if (creditUsd && creditUsd > 0 && !canManageBalances) {
      pushToast({
        variant: 'error',
        title: 'Permission required',
        description: 'Crediting user balances requires manage_balances permission.',
      });
      return;
    }

    setResolving(true);
    try {
      await adminApi.resolveOfferDispute({
        disputeId: resolveTarget.id,
        status: disputeForm.status,
        adminNote: disputeForm.adminNote.trim(),
        creditAmount: creditUsd && creditUsd > 0 ? creditUsd : undefined,
      });
      pushToast({
        variant: 'success',
        title: 'Dispute updated',
        description:
          creditCoinsNum && creditUsd
            ? `Status set to ${disputeForm.status} and credited ${formatCoins(creditCoinsNum)} (${formatUsd(creditUsd)}).`
            : `Status set to ${disputeForm.status}.`,
      });
      handleCloseModal();
      await Promise.all([loadDisputes(), refreshAdminData()]);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to resolve dispute',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setResolving(false);
    }
  }

  return (
    <div className="space-y-4">
      {focusId ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-500/35 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200">
          <span>
            Deep-linked dispute:{' '}
            <span className="font-mono font-semibold text-sky-100">{focusId}</span>
            {!disputesLoading && !disputes.some((d) => d.id === focusId) && disputeFilter !== 'all' ? (
              <span className="ml-2 text-amber-200">
                Not found in "{disputeFilter}" — try switching to "All".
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

      <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#0B1120] p-1 w-fit">
        {DISPUTE_STATUS_FILTERS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onStatusChange(s)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
              disputeFilter === s
                ? 'bg-blue-600 text-white'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="overflow-hidden fintech-card rounded-xl">
        {disputesLoading ? (
          <TableSkeleton rows={5} cols={5} />
        ) : disputes.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-400">
            No {disputeFilter === 'all' ? '' : disputeFilter} offer disputes found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800/80 bg-[#060913] text-xs font-medium text-slate-400">
                <tr>
                  <th className="px-5 py-3">User / Ref</th>
                  <th className="px-5 py-3">Offer / Provider</th>
                  <th className="px-5 py-3">Description</th>
                  <th className="px-5 py-3 text-right">Expected</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {disputes.map((d) => {
                  const isFocused = focusId === d.id;
                  return (
                    <tr
                      key={d.id}
                      className={
                        isFocused
                          ? 'bg-sky-500/10 ring-1 ring-inset ring-sky-500/40'
                          : 'hover:bg-slate-800/30'
                      }
                    >
                      <td className="px-5 py-3.5 text-xs">
                        <div className="flex flex-col items-start gap-1">
                          <EntityRefLink
                            type="user"
                            id={d.user_id}
                            label={d.username ? `@${d.username}` : undefined}
                          />
                          <EntityRefLink type="dispute" id={d.id} />
                          <p className="font-mono text-slate-500">{formatDateTime(d.created_at)}</p>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-xs">
                        <p className="font-medium text-slate-200">{d.offer_title || 'Offer'}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-slate-400">{d.provider_key || '—'}</span>
                          {d.offer_id ? <EntityRefLink type="offer" id={d.offer_id} /> : null}
                        </div>
                      </td>
                      <td className="max-w-xs px-5 py-3.5 text-xs text-slate-300">
                        <p className="line-clamp-2">{d.description ?? d.reason ?? '—'}</p>
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono tabular-nums text-slate-200">
                        {d.expected_reward_coins || d.expected_reward_usd ? (
                          <div>
                            <p className="font-semibold text-amber-300">
                              {formatCoins(
                                d.expected_reward_coins ?? usdToCoins(d.expected_reward_usd),
                              )}
                            </p>
                            {d.expected_reward_usd ? (
                              <p className="text-[11px] text-slate-500">
                                {formatUsd(d.expected_reward_usd)}
                              </p>
                            ) : null}
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        <StatusBadge status={d.status} />
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => openResolveModal(d)}
                          className="rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                        >
                          Resolve
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Resolve Dispute Modal */}
      <Modal
        open={Boolean(resolveTarget)}
        title="Resolve Missing-Reward Dispute"
        subtitle={resolveTarget?.offer_title || undefined}
        onClose={handleCloseModal}
        busy={resolving}
      >
        <form onSubmit={(e) => void handleResolveDispute(e)} className="space-y-4">
          {resolveTarget ? (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-800 bg-[#060913] px-3 py-2 text-xs">
              <EntityRefLink type="dispute" id={resolveTarget.id} />
              <EntityRefLink
                type="user"
                id={resolveTarget.user_id}
                label={resolveTarget.username ? `@${resolveTarget.username}` : undefined}
              />
              {resolveTarget.offer_id ? (
                <EntityRefLink type="offer" id={resolveTarget.offer_id} />
              ) : null}
            </div>
          ) : null}

          <div>
            <label htmlFor="disp-status" className="mb-1 block text-xs font-medium text-slate-300">
              Resolution Status
            </label>
            <select
              id="disp-status"
              value={disputeForm.status}
              onChange={(e) =>
                setDisputeForm((f) => ({
                  ...f,
                  status: e.target.value as 'open' | 'investigating' | 'resolved' | 'rejected',
                }))
              }
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100"
            >
              <option value="investigating">Investigating</option>
              <option value="resolved">Resolved</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          {canManageBalances ? (
            <div>
              <label htmlFor="disp-credit" className="mb-1 block text-xs font-medium text-slate-300">
                Optional Goodwill / Missing Credit (Coins)
              </label>
              <input
                id="disp-credit"
                type="number"
                min="1"
                step="1"
                placeholder="Leave blank for no credit (min 1 Coin)"
                value={disputeForm.creditAmount}
                onChange={(e) => setDisputeForm((f) => ({ ...f, creditAmount: e.target.value }))}
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-sm text-slate-100"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                1,000 Coins = $1.00 USD
                {disputeForm.creditAmount.trim() !== '' && Number(disputeForm.creditAmount) > 0
                  ? ` · Will credit ${formatUsd(coinsToUsd(disputeForm.creditAmount))}`
                  : ''}
              </p>
            </div>
          ) : null}

          <div>
            <label htmlFor="disp-note" className="mb-1 block text-xs font-medium text-slate-300">
              Admin Resolution Note
            </label>
            <textarea
              id="disp-note"
              required
              rows={3}
              value={disputeForm.adminNote}
              onChange={(e) => setDisputeForm((f) => ({ ...f, adminNote: e.target.value }))}
              placeholder="Verified completion with partner postback log"
              className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={resolving}
              onClick={handleCloseModal}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={resolving}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {resolving ? 'Saving...' : 'Submit Resolution'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
