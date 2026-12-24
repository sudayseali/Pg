import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Receipt, X, XCircle } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../lib/adminApi';
import {
  formatCoins,
  formatDateTime,
  formatNumber,
  formatUsd,
  truncateMiddle,
  usdToCoins,
} from '../../lib/formatters';
import { AdvertiserDepositGatewaysCard } from '../../components/advertisers/AdvertiserDepositGatewaysCard';
import { EntityRefLink } from '../../components/ui/EntityRefLink';
import { Modal } from '../../components/ui/Modal';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { TableSkeleton } from '../../components/ui/Skeletons';
import type { DepositInvoice, PaymentReconciliationLog } from '../../types/admin';

interface DepositsReconciliationTabProps {
  invoices: DepositInvoice[];
  reconciliations: PaymentReconciliationLog[];
  loading: boolean;
  providerFilter: 'all' | 'nowpayments' | 'faucetpay';
  statusFilter: string;
  focusId: string;
  canManageSettings: boolean;
  canManageBalances: boolean;
  onProviderFilterChange: (provider: 'all' | 'nowpayments' | 'faucetpay') => void;
  onStatusFilterChange: (status: string) => void;
  onClearFocusId: () => void;
  onRefresh: () => Promise<void>;
}

export function DepositsReconciliationTab({
  invoices,
  reconciliations,
  loading,
  providerFilter,
  statusFilter,
  focusId,
  canManageSettings,
  canManageBalances,
  onProviderFilterChange,
  onStatusFilterChange,
  onClearFocusId,
  onRefresh,
}: DepositsReconciliationTabProps) {
  const { pushToast } = useToast();
  const [recActionTarget, setRecActionTarget] = useState<{
    log: PaymentReconciliationLog;
    policyAction: 'credit_received' | 'dismiss';
  } | null>(null);
  const [recCreditUsd, setRecCreditUsd] = useState('');
  const [recNote, setRecNote] = useState('');
  const [resolvingRec, setResolvingRec] = useState(false);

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
      await onRefresh();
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

  return (
    <div className="space-y-6">
      {canManageSettings ? <AdvertiserDepositGatewaysCard /> : null}

      {focusId ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-500/35 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200">
          <span>
            Deep-linked invoice / deposit:{' '}
            <span className="font-mono font-semibold text-sky-100">{focusId}</span>
          </span>
          <button
            type="button"
            onClick={onClearFocusId}
            className="inline-flex items-center gap-1 rounded border border-sky-500/40 px-2 py-1 text-[11px] font-medium text-sky-100 hover:bg-sky-500/20"
          >
            <X className="h-3 w-3" />
            Clear focus
          </button>
        </div>
      ) : null}

      <div className="fintech-card flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#060913] p-1">
          {(['all', 'nowpayments', 'faucetpay'] as const).map((prov) => (
            <button
              key={prov}
              type="button"
              onClick={() => onProviderFilterChange(prov)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                providerFilter === prov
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
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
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
        {loading ? (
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
                    undefined;
                  const assetLabel = inv.expected_asset ?? inv.asset ?? '—';
                  const networkLabel = inv.expected_network ?? inv.network;
                  const isFocused = Boolean(
                    focusId &&
                      (inv.id === focusId ||
                        inv.external_order_id === focusId ||
                        inv.external_invoice_id === focusId),
                  );
                  return (
                    <tr
                      key={inv.id}
                      className={
                        isFocused
                          ? 'bg-sky-500/10 ring-1 ring-inset ring-sky-500/40'
                          : 'hover:bg-slate-800/30'
                      }
                    >
                      <td className="px-5 py-3">
                        <EntityRefLink
                          type="deposit"
                          id={inv.id}
                          label={orderRef}
                          hideTypePrefix
                        />
                        <p className="mt-0.5 font-mono uppercase text-[11px] text-slate-400">
                          {inv.provider}
                        </p>
                      </td>
                      <td className="px-5 py-3 text-slate-300">
                        {inv.advertiser_id ? (
                          <EntityRefLink
                            type="advertiser"
                            id={inv.advertiser_id}
                            label={
                              inv.advertiser?.username
                                ? `@${inv.advertiser.username}`
                                : inv.advertiser?.telegram_id
                                  ? `TG: ${inv.advertiser.telegram_id}`
                                  : undefined
                            }
                            hideTypePrefix
                          />
                        ) : (
                          '—'
                        )}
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
        {loading ? (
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
                        <div className="mt-0.5">
                          {rec.invoice_id ? (
                            <EntityRefLink type="deposit" id={rec.invoice_id} hideTypePrefix />
                          ) : (
                            <span className="text-[11px] text-slate-500">—</span>
                          )}
                        </div>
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
                            status={rec.resolved ? rec.policy_action || 'resolved' : 'open'}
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
                Admin Resolution Note (Optional)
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
