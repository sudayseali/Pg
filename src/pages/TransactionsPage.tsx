import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, Download, Search, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useUrlState } from '../hooks/useUrlState';
import { adminApi } from '../lib/adminApi';
import { hasPermission } from '../lib/rbac';
import { getTransactionBadgeMeta } from '../lib/activityChart';
import {
  escapeCsvCell,
  formatDateTime,
  formatMicroUsd,
  formatNumber,
  formatServerReportToCsv,
  triggerCsvDownload,
} from '../lib/formatters';
import { AccessDenied } from '../components/ui/AccessDenied';
import { EntityRefLink } from '../components/ui/EntityRefLink';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Pagination } from '../components/ui/Pagination';
import { TableSkeleton } from '../components/ui/Skeletons';
import type { RecentTransaction } from '../types/admin';

export { escapeCsvCell };

const TRANSACTION_TYPES = [
  { value: 'all', label: 'All Types' },
  { value: 'task_reward', label: 'Task Reward' },
  { value: 'offer_reward', label: 'Offer Reward' },
  { value: 'survey_reward', label: 'Survey Reward' },
  { value: 'withdrawal_request', label: 'Withdrawal Request' },
  { value: 'withdrawal_refund', label: 'Withdrawal Refund' },
  { value: 'referral_commission', label: 'Referral Commission' },
  { value: 'advertiser_referral_commission', label: 'Advertiser Referral Commission' },
  { value: 'advertiser_referral_reversal', label: 'Advertiser Referral Reversal' },
  { value: 'fee_refund', label: 'Platform Fee Refund' },
  { value: 'manual_adjustment', label: 'Manual Adjustment' },
] as const;

const TRANSACTION_STATUSES = [
  { value: 'all', label: 'All Statuses' },
  { value: 'completed', label: 'Completed' },
  { value: 'pending', label: 'Pending' },
  { value: 'failed', label: 'Failed' },
  { value: 'reversed', label: 'Reversed' },
] as const;

export function TransactionsPage() {
  const { admin } = useAuth();
  const { pushToast } = useToast();
  const { q: urlQ, status: urlStatus, getParam, setParams } = useUrlState();

  const permitted = hasPermission(admin?.role, 'view_transactions');

  const urlUserId = getParam('userId');
  const urlType = getParam('type') || 'all';
  const nextUrlStatus = urlStatus || 'all';
  const [searchInput, setSearchInput] = useState(urlQ);
  const [activeSearch, setActiveSearch] = useState(urlQ);
  const [userIdInput, setUserIdInput] = useState(urlUserId);
  const [activeUserId, setActiveUserId] = useState(urlUserId);
  const [typeFilter, setTypeFilter] = useState<string>(urlType);
  const [statusFilter, setStatusFilter] = useState<string>(nextUrlStatus);
  const [page, setPage] = useState(1);
  const limit = 30;

  useEffect(() => {
    setSearchInput(urlQ);
    setActiveSearch(urlQ);
    setUserIdInput(urlUserId);
    setActiveUserId(urlUserId);
    setTypeFilter(urlType);
    setStatusFilter(nextUrlStatus);
    setPage(1);
  }, [urlQ, urlUserId, urlType, nextUrlStatus]);

  const [transactions, setTransactions] = useState<RecentTransaction[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [exportingServer, setExportingServer] = useState(false);

  const loadTransactions = useCallback(async () => {
    if (!permitted) return;
    setLoading(true);
    try {
      const res = await adminApi.getTransactions({
        page,
        limit,
        search: activeSearch.trim() || undefined,
        type: typeFilter === 'all' ? undefined : typeFilter,
        status: statusFilter === 'all' ? undefined : statusFilter,
        userId: activeUserId.trim() || undefined,
      });
      setTransactions(res.transactions ?? []);
      setTotal(res.total ?? 0);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load transactions',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [permitted, page, activeSearch, typeFilter, statusFilter, activeUserId, pushToast]);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions]);

  if (!permitted) {
    return <AccessDenied role={admin?.role} required="Transactions Ledger" />;
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const nextSearch = searchInput.trim();
    const nextUserId = userIdInput.trim();
    setPage(1);
    setActiveSearch(nextSearch);
    setActiveUserId(nextUserId);
    setParams({
      q: nextSearch || null,
      userId: nextUserId || null,
      type: typeFilter === 'all' ? null : typeFilter,
      status: statusFilter === 'all' ? null : statusFilter,
    });
  }

  function handleResetFilters() {
    setSearchInput('');
    setActiveSearch('');
    setUserIdInput('');
    setActiveUserId('');
    setTypeFilter('all');
    setStatusFilter('all');
    setPage(1);
    setParams({ q: null, userId: null, type: null, status: null });
  }

  function handleExportCsv() {
    if (transactions.length === 0) {
      pushToast({
        variant: 'info',
        title: 'Nothing to export',
        description: 'No transaction rows are currently loaded.',
      });
      return;
    }

    const headers = [
      'ID',
      'Reference',
      'User ID',
      'Username',
      'Telegram ID',
      'Type',
      'Status',
      'Amount USD',
      'Description',
      'Created At',
    ];

    const rows = transactions.map((tx) => {
      const ref = tx.reference ?? tx.reference_id ?? '';
      const username = tx.username ?? tx.user?.username;
      const tgId = tx.telegram_id ?? tx.user?.telegram_id ?? '';
      return [
        tx.id,
        ref,
        tx.user_id ?? '',
        username ? `@${username}` : tx.user_email ?? '',
        tgId,
        tx.type,
        tx.status ?? 'completed',
        tx.amount,
        tx.description ?? '',
        tx.created_at,
      ];
    });

    const csvContent = [headers, ...rows]
      .map((row) => row.map(escapeCsvCell).join(','))
      .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `payvora-transactions-page-${page}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    pushToast({
      variant: 'success',
      title: 'CSV exported',
      description: `Exported ${transactions.length} ledger row(s).`,
    });
  }

  async function handleExportServerReport() {
    if (exportingServer) return;
    setExportingServer(true);
    try {
      const res = await adminApi.exportAdminReport({
        reportType: 'transactions',
        status: statusFilter === 'all' ? undefined : statusFilter,
        limit: 2000,
      });
      const { csv, rowCount } = formatServerReportToCsv(res);
      const stamp = new Date().toISOString().slice(0, 10);
      triggerCsvDownload(`payvora-transactions-full-${stamp}.csv`, csv);
      pushToast({
        variant: 'success',
        title: 'Full server report exported',
        description: `Exported ${formatNumber(res.count ?? rowCount)} transaction ledger row(s).`,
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

  const hasFilters =
    Boolean(activeSearch) ||
    Boolean(activeUserId) ||
    typeFilter !== 'all' ||
    statusFilter !== 'all';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-blue-500/30 bg-blue-600/15 text-sky-400">
            <ArrowLeftRight className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-100">
              Transactions Ledger
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Full immutable ledger of rewards, referral commissions, adjustments, and payout
              movements ({formatNumber(total)} matching entries).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={loading || transactions.length === 0}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-700 bg-[#0B1120] px-3.5 text-xs font-semibold text-slate-200 transition-colors hover:border-slate-600 hover:bg-slate-800 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export Page CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportServerReport()}
            disabled={exportingServer}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-blue-500/40 bg-blue-500/10 px-3.5 text-xs font-semibold text-blue-200 transition-colors hover:bg-blue-500/20 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{exportingServer ? 'Exporting...' : 'Export Full Report (Server)'}</span>
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <form
        onSubmit={handleSearchSubmit}
        className="fintech-card flex flex-wrap items-center gap-3 rounded-xl p-3.5"
      >
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            aria-label="Search transactions"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search username, TG ID, description, reference..."
            className="h-9 w-full rounded-lg border border-slate-800 bg-[#060913] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>

        <input
          type="text"
          aria-label="Filter by User ID"
          value={userIdInput}
          onChange={(e) => setUserIdInput(e.target.value)}
          placeholder="User ID (optional)"
          className="h-9 w-44 rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
        />

        <select
          aria-label="Filter by transaction type"
          value={typeFilter}
          onChange={(e) => {
            const next = e.target.value;
            setTypeFilter(next);
            setPage(1);
            setParams({ type: next === 'all' ? null : next });
          }}
          className="h-9 rounded-lg border border-slate-800 bg-[#060913] px-3 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
        >
          {TRANSACTION_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by transaction status"
          value={statusFilter}
          onChange={(e) => {
            const next = e.target.value;
            setStatusFilter(next);
            setPage(1);
            setParams({ status: next === 'all' ? null : next });
          }}
          className="h-9 rounded-lg border border-slate-800 bg-[#060913] px-3 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
        >
          {TRANSACTION_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>

        <button
          type="submit"
          className="h-9 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-500"
        >
          Apply
        </button>

        {hasFilters ? (
          <button
            type="button"
            onClick={handleResetFilters}
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-700 px-3 text-xs text-slate-300 hover:bg-slate-800"
          >
            <X className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>
        ) : null}
      </form>

      {/* Ledger Table */}
      <div className="fintech-card overflow-hidden rounded-xl">
        {loading ? (
          <TableSkeleton rows={8} cols={6} />
        ) : transactions.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-400">
            No transactions match the selected filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800/80 bg-[#060913] text-xs font-medium text-slate-400">
                <tr>
                  <th className="px-5 py-3">Reference / Description</th>
                  <th className="px-5 py-3">User</th>
                  <th className="px-5 py-3">Type</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Amount</th>
                  <th className="px-5 py-3 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {transactions.map((tx) => {
                  const typeMeta = getTransactionBadgeMeta(tx.type, tx.amount);
                  const typeBadgeClasses =
                    typeMeta.tone === 'blue'
                      ? 'border-blue-500/30 bg-blue-500/15 text-blue-300'
                      : typeMeta.tone === 'emerald'
                        ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                        : typeMeta.tone === 'violet'
                          ? 'border-violet-500/30 bg-violet-500/15 text-violet-300'
                          : 'border-slate-700 bg-slate-800/70 text-slate-300';

                  const absUsd = formatMicroUsd(Math.abs(tx.amount), 8);
                  const signedAmount = typeMeta.isOutflow ? `-${absUsd}` : `+${absUsd}`;
                  const ref = tx.reference ?? tx.reference_id;
                  const username = tx.username ?? tx.user?.username;
                  const tgId = tx.telegram_id ?? tx.user?.telegram_id;

                  return (
                    <tr key={tx.id} className="hover:bg-slate-800/30">
                      <td className="px-5 py-3.5">
                        <EntityRefLink
                          type={
                            tx.type.includes('withdrawal') && ref
                              ? 'withdrawal'
                              : 'transaction'
                          }
                          id={ref || tx.id}
                          label={ref ? (ref.length > 16 ? `${ref.slice(0, 14)}…` : ref) : `tx · ${tx.id.slice(0, 8)}…`}
                        />
                        {tx.description ? (
                          <p className="mt-1 max-w-sm truncate text-xs text-slate-400">
                            {tx.description}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-5 py-3.5 text-xs">
                        {tx.user_id || tx.user?.id ? (
                          <EntityRefLink
                            type="user"
                            id={tx.user_id || tx.user?.id}
                            label={username ? `@${username}` : tx.user_email || undefined}
                          />
                        ) : (
                          <p className="font-medium text-slate-200">
                            {username ? `@${username}` : tx.user_email || '—'}
                          </p>
                        )}
                        {tgId ? (
                          <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                            TG: {tgId}
                          </p>
                        ) : null}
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
        <Pagination
          page={page}
          limit={limit}
          total={total}
          onPageChange={setPage}
          disabled={loading}
        />
      </div>
    </div>
  );
}
