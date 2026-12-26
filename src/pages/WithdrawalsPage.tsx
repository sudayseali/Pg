import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Download, Search, ShieldAlert, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { adminApi } from '../lib/adminApi';
import { hasPermission } from '../lib/rbac';
import {
  buildCsvContent,
  formatDateTime,
  formatNumber,
  formatServerReportToCsv,
  formatUsd,
  triggerCsvDownload,
  truncateMiddle,
  validateRejectReason,
} from '../lib/formatters';
import { AccessDenied } from '../components/ui/AccessDenied';
import { RiskScoreBadge } from '../components/ui/RiskScoreBadge';
import { StatusBadge } from '../components/ui/StatusBadge';
import { CopyButton } from '../components/ui/CopyButton';
import { Pagination } from '../components/ui/Pagination';
import { Modal } from '../components/ui/Modal';
import { TableSkeleton } from '../components/ui/Skeletons';
import { EntityRefLink } from '../components/ui/EntityRefLink';
import { useUrlState } from '../hooks/useUrlState';
import type { WithdrawalRecord } from '../types/admin';

type StatusFilter = 'pending' | 'processing' | 'completed' | 'rejected' | 'all';
const VALID_STATUS_FILTERS: StatusFilter[] = ['pending', 'processing', 'completed', 'rejected', 'all'];

export function WithdrawalsPage() {
  const { admin, refreshAdminData } = useAuth();
  const { pushToast } = useToast();
  const { status: urlStatus, q: urlQuery, id: urlId, setParams, clearId } = useUrlState();

  const initialStatus: StatusFilter = VALID_STATUS_FILTERS.includes(urlStatus as StatusFilter)
    ? (urlStatus as StatusFilter)
    : urlId
      ? 'all'
      : 'pending';

  const [statusFilter, setStatusFilter] = useState<StatusFilter>(initialStatus);
  const [methodFilter, setMethodFilter] = useState<string>('all');
  const [highRiskOnly, setHighRiskOnly] = useState(false);
  const [searchInput, setSearchInput] = useState(urlQuery || '');
  const [searchQuery, setSearchQuery] = useState(urlQuery || '');
  const [page, setPage] = useState(1);
  const limit = 20;
  const [withdrawals, setWithdrawals] = useState<WithdrawalRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [approveTarget, setApproveTarget] = useState<WithdrawalRecord | null>(null);
  const [txHash, setTxHash] = useState('');
  const [approveNote, setApproveNote] = useState('');

  const [rejectTarget, setRejectTarget] = useState<WithdrawalRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [exportingServer, setExportingServer] = useState(false);

  const statusFilterRef = useRef<StatusFilter>(statusFilter);
  const permitted = hasPermission(admin?.role, 'manage_withdrawals');

  useEffect(() => {
    statusFilterRef.current = statusFilter;
  }, [statusFilter]);

  useEffect(() => {
    const nextStatus: StatusFilter =
      urlStatus && VALID_STATUS_FILTERS.includes(urlStatus as StatusFilter)
        ? (urlStatus as StatusFilter)
        : urlId
          ? 'all'
          : 'pending';
    if (nextStatus !== statusFilterRef.current) {
      setStatusFilter(nextStatus);
      setPage(1);
    }
  }, [urlStatus, urlId]);

  useEffect(() => {
    if (urlQuery !== searchQuery) {
      setSearchInput(urlQuery);
      setSearchQuery(urlQuery);
      setPage(1);
    }
  }, [urlQuery, searchQuery]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = searchInput.trim();
      if (next === searchQuery) return;
      setSearchQuery(next);
      setPage(1);
      setParams({ q: next || null });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, searchQuery, setParams]);

  const fetchWithdrawals = useCallback(async () => {
    if (!permitted) return;
    setLoading(true);
    setError(null);
    try {
      const effectiveSearch = searchQuery || urlId || undefined;
      const res = await adminApi.getWithdrawals({
        status: statusFilter,
        page,
        limit,
        method: methodFilter === 'all' ? undefined : methodFilter,
        search: effectiveSearch,
      });
      setWithdrawals(res.withdrawals ?? []);
      setTotal(res.total ?? 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load withdrawals.');
    } finally {
      setLoading(false);
    }
  }, [permitted, statusFilter, methodFilter, searchQuery, urlId, page]);

  useEffect(() => {
    void fetchWithdrawals();
  }, [fetchWithdrawals]);

  if (!permitted) {
    return <AccessDenied role={admin?.role} required="Withdrawals Management" />;
  }

  async function handleApprove() {
    if (!approveTarget || submitting) return;
    setSubmitting(true);
    try {
      await adminApi.approveWithdrawal({
        withdrawalId: approveTarget.id,
        txHash: txHash.trim() || undefined,
        note: approveNote.trim() || undefined,
      });
      pushToast({
        variant: 'success',
        title: 'Withdrawal completed',
        description: `Payout of ${formatUsd(approveTarget.amount)} marked completed and Telegram notification sent.`,
      });
      setApproveTarget(null);
      setTxHash('');
      setApproveNote('');
      await Promise.all([fetchWithdrawals(), refreshAdminData()]);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Approval failed',
        description: err instanceof Error ? err.message : 'Could not approve withdrawal.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReject() {
    if (!rejectTarget || submitting) return;
    const check = validateRejectReason(rejectReason);
    if (!check.valid) {
      setRejectError(check.error ?? 'Reason is required.');
      return;
    }
    setRejectError(null);
    setSubmitting(true);
    try {
      await adminApi.rejectWithdrawal({
        withdrawalId: rejectTarget.id,
        reason: rejectReason.trim(),
      });
      pushToast({
        variant: 'success',
        title: 'Withdrawal rejected & refunded',
        description: `${formatUsd(rejectTarget.amount)} refunded to user wallet.`,
      });
      setRejectTarget(null);
      setRejectReason('');
      await Promise.all([fetchWithdrawals(), refreshAdminData()]);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Rejection failed',
        description: err instanceof Error ? err.message : 'Could not reject withdrawal.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  const tabs: { value: StatusFilter; label: string }[] = [
    { value: 'pending', label: 'Pending' },
    { value: 'processing', label: 'Processing' },
    { value: 'completed', label: 'Completed / Approved' },
    { value: 'rejected', label: 'Rejected' },
    { value: 'all', label: 'All Requests' },
  ];

  function handleExportCsv() {
    if (withdrawals.length === 0) {
      pushToast({
        variant: 'info',
        title: 'Nothing to export',
        description: 'No withdrawal rows are currently loaded.',
      });
      return;
    }

    const headers = [
      'id',
      'requested_at',
      'user',
      'telegram_id',
      'method',
      'amount',
      'destination_address',
      'risk_score',
      'risk_level',
      'status',
      'tx_hash',
    ];

    const rows = visibleWithdrawals.map((w) => {
      const username = w.username || w.user?.username;
      const firstName = w.first_name || w.user?.first_name;
      const userLabel = username ? `@${username}` : firstName || w.user_id;
      const tgId = w.telegram_id ?? w.user?.telegram_id ?? '';
      const destination = w.destination_address ?? w.wallet_address ?? '';
      const requestedAt = w.requested_at ?? w.created_at ?? '';
      return [
        w.id,
        requestedAt,
        userLabel,
        tgId,
        w.method,
        w.amount,
        destination,
        w.risk_score ?? 0,
        w.risk_level ?? '',
        w.status,
        w.tx_hash ?? '',
      ];
    });

    const csv = buildCsvContent(headers, rows);
    triggerCsvDownload(`payvora-withdrawals-${statusFilter}-page-${page}.csv`, csv);
  }

  async function handleExportServerReport() {
    if (exportingServer) return;
    setExportingServer(true);
    try {
      const res = await adminApi.exportAdminReport({
        reportType: 'withdrawals',
        status: statusFilter === 'all' ? undefined : statusFilter,
        limit: 2000,
      });
      const { csv, rowCount } = formatServerReportToCsv(res);
      const stamp = new Date().toISOString().slice(0, 10);
      triggerCsvDownload(`payvora-withdrawals-full-${statusFilter}-${stamp}.csv`, csv);
      pushToast({
        variant: 'success',
        title: 'Full withdrawals report exported',
        description: `Exported ${formatNumber(res.count ?? rowCount)} withdrawal record(s).`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Server report export failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setExportingServer(false);
    }
  }

  const visibleWithdrawals = highRiskOnly
    ? withdrawals.filter((w) => (w.risk_score ?? 0) >= 60)
    : withdrawals;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100">
            Withdrawals Management
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Verify destination addresses, submit settlement hashes, or refund rejected requests.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0B1120] p-1">
            {tabs.map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => {
                  setStatusFilter(tab.value);
                  setPage(1);
                  setParams({ status: tab.value });
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === tab.value
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={loading || withdrawals.length === 0}
            onClick={handleExportCsv}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1120] px-3.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export Page CSV</span>
          </button>

          <button
            type="button"
            disabled={exportingServer}
            onClick={() => void handleExportServerReport()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 px-3.5 text-xs font-semibold text-blue-200 transition-colors hover:bg-blue-500/20 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{exportingServer ? 'Exporting...' : 'Export Full Report (Server)'}</span>
          </button>
        </div>
      </div>

      <div className="fintech-card flex flex-wrap items-center gap-3 rounded-xl p-3.5">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search user, TG ID, address, or txHash..."
            aria-label="Search withdrawals"
            className="h-9 w-full rounded-lg border border-slate-800 bg-[#060913] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>

        <select
          aria-label="Filter withdrawals by payout method"
          value={methodFilter}
          onChange={(e) => {
            setMethodFilter(e.target.value);
            setPage(1);
          }}
          className="h-9 rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
        >
          <option value="all">All Methods</option>
          <option value="usdt">USDT (TRC20)</option>
          <option value="usdt_bep20">USDT (BEP20)</option>
          <option value="trx">TRX (TRON)</option>
        </select>

        <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-slate-800 bg-[#060913] px-3 text-xs font-medium text-slate-200 hover:border-amber-500/40">
          <input
            type="checkbox"
            checked={highRiskOnly}
            onChange={(e) => setHighRiskOnly(e.target.checked)}
            className="h-3.5 w-3.5 accent-amber-500"
          />
          <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
          <span>High Risk Only (risk_score &gt;= 60)</span>
        </label>

        {(methodFilter !== 'all' || searchQuery || highRiskOnly || urlId) ? (
          <button
            type="button"
            onClick={() => {
              setMethodFilter('all');
              setHighRiskOnly(false);
              setSearchInput('');
              setSearchQuery('');
              setPage(1);
              setParams({ q: null, id: null });
            }}
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-700 px-3 text-xs text-slate-300 hover:bg-slate-800"
          >
            <X className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>
        ) : null}
      </div>

      {urlId ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-500/30 bg-blue-500/10 px-4 py-2 text-xs text-blue-200">
          <div className="flex items-center gap-2">
            <span>Filtered by deep-linked withdrawal:</span>
            <code className="rounded bg-[#060913] px-1.5 py-0.5 font-mono text-[11px] text-sky-300">
              {urlId}
            </code>
          </div>
          <button
            type="button"
            onClick={() => {
              clearId();
              setPage(1);
            }}
            className="inline-flex items-center gap-1 rounded border border-blue-400/40 px-2 py-0.5 text-[11px] font-medium hover:bg-blue-500/20"
          >
            <X className="h-3 w-3" />
            <span>Clear</span>
          </button>
        </div>
      ) : null}

      {error ? (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
          {error}
        </div>
      ) : null}

      {!loading && error && visibleWithdrawals.length === 0 ? null : (
        <div className="fintech-card overflow-hidden rounded-xl">
          {loading ? (
            <TableSkeleton rows={6} cols={8} />
          ) : visibleWithdrawals.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-slate-400">
              {highRiskOnly && withdrawals.length > 0
                ? 'No high-risk withdrawals (risk_score >= 60) found on this page.'
                : `No ${statusFilter === 'all' ? '' : statusFilter} withdrawal requests found.`}
            </div>
          ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800/80 bg-[#060913] text-xs font-medium text-slate-400">
                <tr>
                  <th className="px-5 py-3">User</th>
                  <th className="px-5 py-3">Method</th>
                  <th className="px-5 py-3">Destination Address</th>
                  <th className="px-5 py-3 text-right">Amount</th>
                  <th className="px-5 py-3">Risk Score</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Requested</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {visibleWithdrawals.map((w) => {
                  const username = w.username || w.user?.username;
                  const firstName = w.first_name || w.user?.first_name;
                  const tgId = w.telegram_id || w.user?.telegram_id;
                  const destinationAddress = w.destination_address ?? w.wallet_address ?? '';
                  const requestedAt = w.created_at ?? w.requested_at;
                  const userBalance = w.user?.balance ?? w.user?.wallet_balance;
                  const riskReasons = w.risk_reasons ?? [];
                  const isHighRisk = (w.risk_score ?? 0) >= 60 && !w.fraud_whitelisted;
                  const isCriticalRisk = (w.risk_score ?? 0) >= 80 && !w.fraud_whitelisted;
                  const isHighlighted = Boolean(urlId && w.id === urlId);
                  return (
                    <tr
                      key={w.id}
                      className={`hover:bg-slate-800/30 ${
                        isHighlighted
                          ? 'border-l-2 border-l-blue-400 bg-blue-500/10'
                          : isCriticalRisk
                            ? 'border-l-2 border-l-red-500 bg-red-500/5'
                            : isHighRisk
                              ? 'border-l-2 border-l-amber-500 bg-amber-500/5'
                              : ''
                      }`}
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <EntityRefLink
                            type="user"
                            id={w.user_id}
                            label={username ? `@${username}` : firstName || 'User'}
                          />
                        </div>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                          TG: {tgId ?? '—'}
                          {userBalance !== undefined && userBalance !== null
                            ? ` · Bal: ${formatUsd(userBalance)}`
                            : ''}
                        </p>
                        <div className="mt-1">
                          <EntityRefLink
                            type="withdrawal"
                            id={w.id}
                            hideTypePrefix
                          />
                        </div>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs font-medium text-slate-200 whitespace-nowrap">
                        {w.method}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <span
                            title={destinationAddress}
                            className="font-mono text-xs text-slate-300"
                          >
                            {truncateMiddle(destinationAddress, 10, 8)}
                          </span>
                          {destinationAddress ? (
                            <CopyButton
                              value={destinationAddress}
                              label={`Copy address ${destinationAddress}`}
                            />
                          ) : null}
                        </div>
                        {w.tx_hash ? (
                          <div className="mt-1 flex items-center gap-1.5">
                            <span className="font-mono text-[11px] text-emerald-400">
                              TX: {truncateMiddle(w.tx_hash, 8, 6)}
                            </span>
                            <CopyButton
                              value={w.tx_hash}
                              label={`Copy tx hash ${w.tx_hash}`}
                            />
                          </div>
                        ) : null}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-slate-100">
                        {formatUsd(w.amount)}
                      </td>
                      <td className="px-5 py-3.5">
                        <RiskScoreBadge
                          score={w.risk_score}
                          level={w.risk_level}
                          whitelisted={w.fraud_whitelisted}
                          reasons={riskReasons}
                        />
                        {riskReasons.length > 0 ? (
                          <p
                            title={riskReasons.join(' · ')}
                            className="mt-1 max-w-[190px] truncate text-[11px] text-slate-400"
                          >
                            {riskReasons[0]}
                          </p>
                        ) : (w.shared_wallet_user_count ?? 0) > 1 || (w.recent_vpn_blocks ?? 0) > 0 ? (
                          <p className="mt-1 font-mono text-[10px] text-amber-300">
                            {(w.shared_wallet_user_count ?? 0) > 1
                              ? `Shared wallet (${w.shared_wallet_user_count})`
                              : ''}
                            {(w.shared_wallet_user_count ?? 0) > 1 && (w.recent_vpn_blocks ?? 0) > 0
                              ? ' · '
                              : ''}
                            {(w.recent_vpn_blocks ?? 0) > 0
                              ? `VPN blocks (${w.recent_vpn_blocks})`
                              : ''}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-5 py-3.5">
                        <StatusBadge status={w.status} />
                        {w.rejection_reason ? (
                          <p className="mt-1 max-w-[200px] truncate text-xs text-red-400">
                            {w.rejection_reason}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-slate-400 whitespace-nowrap">
                        {formatDateTime(requestedAt)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {w.status === 'pending' ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setApproveTarget(w);
                                setTxHash('');
                                setApproveNote('');
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-500"
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRejectTarget(w);
                                setRejectReason('');
                                setRejectError(null);
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/20"
                            >
                              <X className="h-3.5 w-3.5" />
                              <span>Reject</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-500">Processed</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
          <Pagination
            page={page}
            limit={limit}
            total={total}
            onPageChange={setPage}
            disabled={loading}
          />
        </div>
      )}

      {/* Approve Modal */}
      <Modal
        open={Boolean(approveTarget)}
        title="Approve Withdrawal Payout"
        subtitle={
          approveTarget
            ? `${formatUsd(approveTarget.amount)} via ${approveTarget.method}`
            : undefined
        }
        onClose={() => setApproveTarget(null)}
        busy={submitting}
      >
        {approveTarget ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2 text-slate-400">
                <span>Destination Address</span>
                {(approveTarget.destination_address ?? approveTarget.wallet_address) ? (
                  <CopyButton
                    value={approveTarget.destination_address ?? approveTarget.wallet_address ?? ''}
                  />
                ) : null}
              </div>
              <p className="mt-1 break-all font-mono text-slate-200">
                {approveTarget.destination_address ?? approveTarget.wallet_address ?? '—'}
              </p>
            </div>

            <div>
              <label
                htmlFor="approve-tx-hash"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Transaction Hash (Optional)
              </label>
              <input
                id="approve-tx-hash"
                type="text"
                value={txHash}
                onChange={(e) => setTxHash(e.target.value)}
                placeholder="0x... or TRON tx hash"
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="approve-note"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Internal / User Note (Optional)
              </label>
              <textarea
                id="approve-note"
                rows={2}
                value={approveNote}
                onChange={(e) => setApproveNote(e.target.value)}
                placeholder="Processed via Treasury hot wallet"
                className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setApproveTarget(null)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleApprove()}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {submitting ? 'Approving...' : 'Confirm Approval'}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Reject Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        title="Reject & Refund Withdrawal"
        subtitle={
          rejectTarget
            ? `Refunding ${formatUsd(rejectTarget.amount)} back to user wallet`
            : undefined
        }
        onClose={() => setRejectTarget(null)}
        busy={submitting}
      >
        {rejectTarget ? (
          <div className="space-y-4">
            <div>
              <label
                htmlFor="reject-reason"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Rejection Reason (Minimum 3 characters)
              </label>
              <textarea
                id="reject-reason"
                rows={3}
                value={rejectReason}
                onChange={(e) => {
                  setRejectReason(e.target.value);
                  if (rejectError) setRejectError(null);
                }}
                placeholder="Invalid TRC20 destination address or failed compliance verification"
                className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-red-500 focus:outline-none"
              />
              {rejectError ? <p className="mt-1.5 text-xs text-red-400">{rejectError}</p> : null}
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setRejectTarget(null)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleReject()}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
              >
                {submitting ? 'Refunding...' : 'Reject & Refund Wallet'}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
