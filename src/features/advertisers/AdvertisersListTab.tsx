import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  DollarSign,
  Download,
  Eye,
  Search,
  ShieldAlert,
  Snowflake,
  UserCheck,
  X,
} from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../lib/adminApi';
import {
  buildCsvContent,
  formatCoins,
  formatNumber,
  formatServerReportToCsv,
  formatUsd,
  generateIdempotencyKey,
  getAdvertiserWalletMetrics,
  getFraudFlagCount,
  triggerCsvDownload,
  usdToCoins,
  validateAdvertiserBalanceAdjustment,
} from '../../lib/formatters';
import { EntityRefLink } from '../../components/ui/EntityRefLink';
import { Modal } from '../../components/ui/Modal';
import { Pagination } from '../../components/ui/Pagination';
import { TableSkeleton } from '../../components/ui/Skeletons';
import { StatusBadge } from '../../components/ui/StatusBadge';
import type {
  AdvertiserDetailsResponse,
  AdvertiserRecord,
  AdvertiserStatus,
} from '../../types/admin';
import { AdvertiserDetailModal } from './AdvertiserDetailModal';

interface AdvertisersListTabProps {
  advertisers: AdvertiserRecord[];
  total: number;
  page: number;
  limit: number;
  loading: boolean;
  statusFilter: 'all' | AdvertiserStatus;
  searchQuery: string;
  focusId: string;
  canManageBalances: boolean;
  canManageUsers: boolean;
  canViewAuditLogs: boolean;
  onStatusFilterChange: (status: 'all' | AdvertiserStatus) => void;
  onSearchChange: (q: string) => void;
  onPageChange: (page: number) => void;
  onClearFocusId: () => void;
  onRefresh: () => Promise<void>;
}

export function AdvertisersListTab({
  advertisers,
  total,
  page,
  limit,
  loading,
  statusFilter,
  searchQuery,
  focusId,
  canManageBalances,
  canManageUsers,
  canViewAuditLogs,
  onStatusFilterChange,
  onSearchChange,
  onPageChange,
  onClearFocusId,
  onRefresh,
}: AdvertisersListTabProps) {
  const { pushToast } = useToast();
  const [advSearchInput, setAdvSearchInput] = useState(searchQuery);
  const [exportingServerLedger, setExportingServerLedger] = useState(false);

  // Advertiser status modal
  const [advStatusTarget, setAdvStatusTarget] = useState<{
    advertiser: AdvertiserRecord;
    nextStatus: AdvertiserStatus;
  } | null>(null);
  const [advStatusReason, setAdvStatusReason] = useState('');
  const [updatingAdvStatus, setUpdatingAdvStatus] = useState(false);

  // Advertiser details modal
  const [detailAdvertiser, setDetailAdvertiser] = useState<AdvertiserRecord | null>(null);
  const [detailData, setDetailData] = useState<AdvertiserDetailsResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Advertiser balance adjustment modal
  const [advBalanceTarget, setAdvBalanceTarget] = useState<AdvertiserRecord | null>(null);
  const [advBalanceType, setAdvBalanceType] = useState<'credit' | 'deduct'>('credit');
  const [advBalanceAmount, setAdvBalanceAmount] = useState('');
  const [advBalanceReason, setAdvBalanceReason] = useState('');
  const [advBalanceIdemKey, setAdvBalanceIdemKey] = useState('');
  const [advBalanceConfirmStep, setAdvBalanceConfirmStep] = useState(false);
  const [advBalanceError, setAdvBalanceError] = useState<string | null>(null);
  const [adjustingAdvBalance, setAdjustingAdvBalance] = useState(false);

  // Advertiser cascade freeze / unfreeze modal
  const [advFreezeTarget, setAdvFreezeTarget] = useState<AdvertiserRecord | null>(null);
  const [advFreezeAction, setAdvFreezeAction] = useState<boolean>(true);
  const [advFreezeAlsoUser, setAdvFreezeAlsoUser] = useState<boolean>(false);
  const [advFreezeReason, setAdvFreezeReason] = useState('');
  const [advFreezeError, setAdvFreezeError] = useState<string | null>(null);
  const [freezingAdv, setFreezingAdv] = useState(false);

  const autoOpenedIdRef = useRef<string>('');

  useEffect(() => {
    setAdvSearchInput(searchQuery);
  }, [searchQuery]);

  async function openAdvertiserDetails(adv: AdvertiserRecord) {
    setDetailAdvertiser(adv);
    setDetailData(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const res = await adminApi.getAdvertiserDetails({ advertiserId: adv.id });
      setDetailData(res);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load advertiser details.';
      setDetailError(message);
      pushToast({
        variant: 'error',
        title: 'Failed to load advertiser details',
        description: message,
      });
    } finally {
      setDetailLoading(false);
    }
  }

  useEffect(() => {
    if (!focusId || autoOpenedIdRef.current === focusId) return;
    const match = advertisers.find((a) => a.id === focusId);
    if (match) {
      autoOpenedIdRef.current = focusId;
      void openAdvertiserDetails(match);
    } else if (!loading) {
      autoOpenedIdRef.current = focusId;
      void openAdvertiserDetails({
        id: focusId,
        telegram_id: '',
        status: 'active',
        created_at: '',
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId, advertisers, loading]);

  async function handleConfirmAdvertiserStatus(e: React.FormEvent) {
    e.preventDefault();
    if (!advStatusTarget || updatingAdvStatus) return;
    const { advertiser, nextStatus } = advStatusTarget;
    if (nextStatus === 'suspended' && advStatusReason.trim().length < 3) {
      pushToast({
        variant: 'error',
        title: 'Audit reason required',
        description: 'Provide a clear reason when suspending an advertiser account.',
      });
      return;
    }

    setUpdatingAdvStatus(true);
    try {
      await adminApi.updateAdvertiserStatus({
        advertiserId: advertiser.id,
        status: nextStatus,
        reason: advStatusReason.trim() || undefined,
      });
      pushToast({
        variant: 'success',
        title: `Advertiser ${nextStatus.replace('_', ' ')}`,
        description: advertiser.username ? `@${advertiser.username}` : advertiser.id,
      });
      setAdvStatusTarget(null);
      setAdvStatusReason('');
      await onRefresh();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Status update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setUpdatingAdvStatus(false);
    }
  }

  function handleExportAdvertisersCsv() {
    if (advertisers.length === 0) {
      pushToast({
        variant: 'info',
        title: 'Nothing to export',
        description: 'No advertiser rows are currently loaded.',
      });
      return;
    }

    const headers = [
      'id',
      'telegram_id',
      'username',
      'first_name',
      'last_name',
      'status',
      'fraud_flags',
      'suspicion_note',
      'available_balance_usd',
      'reserved_balance_usd',
      'total_deposited_usd',
      'total_spent_usd',
      'created_at',
    ];

    const rows = advertisers.map((adv) => {
      const wallet = getAdvertiserWalletMetrics(adv.wallet);
      return [
        adv.id,
        adv.telegram_id ?? '',
        adv.username ? `@${adv.username}` : '',
        adv.first_name ?? '',
        adv.last_name ?? '',
        adv.status,
        getFraudFlagCount(adv.fraud_flags),
        adv.suspicion_note ?? '',
        wallet.available_balance,
        wallet.reserved_balance,
        wallet.total_deposited,
        wallet.total_spent,
        adv.created_at,
      ];
    });

    const csv = buildCsvContent(headers, rows);
    triggerCsvDownload('advertisers.csv', csv);
  }

  async function handleExportServerAdvertiserLedger() {
    if (exportingServerLedger) return;
    setExportingServerLedger(true);
    try {
      const res = await adminApi.exportAdminReport({
        reportType: 'advertiser_ledger',
        limit: 2000,
      });
      const { csv, rowCount } = formatServerReportToCsv(res);
      triggerCsvDownload(
        `advertiser-ledger-${new Date().toISOString().slice(0, 10)}.csv`,
        csv,
      );
      pushToast({
        variant: 'success',
        title: 'Server ledger report exported',
        description: `Downloaded ${formatNumber(res.count ?? rowCount)} ledger row(s).`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to export server report',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setExportingServerLedger(false);
    }
  }

  function openAdvBalanceModal(adv: AdvertiserRecord) {
    setAdvBalanceTarget(adv);
    setAdvBalanceType('credit');
    setAdvBalanceAmount('');
    setAdvBalanceReason('');
    setAdvBalanceError(null);
    setAdvBalanceConfirmStep(false);
    setAdvBalanceIdemKey(generateIdempotencyKey('adv_bal'));
  }

  async function handleConfirmAdvBalance() {
    if (!advBalanceTarget || adjustingAdvBalance || !canManageBalances) return;
    const check = validateAdvertiserBalanceAdjustment(advBalanceAmount, advBalanceReason);
    if (!check.valid || check.amount === undefined) {
      setAdvBalanceError(check.error ?? 'Invalid balance adjustment.');
      return;
    }
    if (!advBalanceConfirmStep) {
      setAdvBalanceError(null);
      setAdvBalanceConfirmStep(true);
      return;
    }

    setAdjustingAdvBalance(true);
    setAdvBalanceError(null);
    try {
      await adminApi.adjustAdvertiserBalance({
        advertiserId: advBalanceTarget.id,
        amount: check.amount,
        type: advBalanceType,
        reason: advBalanceReason.trim(),
        idempotencyKey: advBalanceIdemKey,
      });
      pushToast({
        variant: 'success',
        title: `Advertiser balance ${advBalanceType === 'credit' ? 'credited' : 'deducted'}`,
        description: `${formatUsd(check.amount)} (${formatCoins(usdToCoins(check.amount))})`,
      });
      const updatedId = advBalanceTarget.id;
      setAdvBalanceTarget(null);
      await Promise.all([
        onRefresh(),
        detailAdvertiser?.id === updatedId
          ? openAdvertiserDetails(detailAdvertiser)
          : Promise.resolve(),
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to adjust advertiser balance.';
      setAdvBalanceError(msg);
      pushToast({
        variant: 'error',
        title: 'Advertiser balance adjustment failed',
        description: msg,
      });
    } finally {
      setAdjustingAdvBalance(false);
    }
  }

  function openAdvFreezeModal(adv: AdvertiserRecord) {
    const isCurrentlyFrozen = adv.status === 'suspended';
    setAdvFreezeTarget(adv);
    setAdvFreezeAction(!isCurrentlyFrozen);
    setAdvFreezeAlsoUser(false);
    setAdvFreezeReason('');
    setAdvFreezeError(null);
  }

  async function handleConfirmAdvFreeze(e: React.FormEvent) {
    e.preventDefault();
    if (!advFreezeTarget || freezingAdv || !canManageUsers) return;
    if (advFreezeReason.trim().length < 3) {
      setAdvFreezeError('Audit reason must be at least 3 characters.');
      return;
    }

    setFreezingAdv(true);
    setAdvFreezeError(null);
    try {
      const res = await adminApi.cascadeFreezeAdvertiser({
        advertiserId: advFreezeTarget.id,
        reason: advFreezeReason.trim(),
        freeze: advFreezeAction,
        alsoSuspendLinkedUser: advFreezeAlsoUser,
      });
      pushToast({
        variant: 'success',
        title: advFreezeAction ? 'Advertiser cascade-frozen' : 'Advertiser unfrozen',
        description:
          res.message ||
          `${advFreezeTarget.username ? `@${advFreezeTarget.username}` : advFreezeTarget.id} updated.`,
      });
      const updatedId = advFreezeTarget.id;
      setAdvFreezeTarget(null);
      setAdvFreezeReason('');
      await Promise.all([
        onRefresh(),
        detailAdvertiser?.id === updatedId
          ? openAdvertiserDetails(detailAdvertiser)
          : Promise.resolve(),
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to execute cascade freeze.';
      setAdvFreezeError(msg);
      pushToast({
        variant: 'error',
        title: 'Cascade freeze action failed',
        description: msg,
      });
    } finally {
      setFreezingAdv(false);
    }
  }

  return (
    <div className="space-y-4">
      {focusId ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-500/35 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200">
          <span>
            Deep-linked advertiser:{' '}
            <span className="font-mono font-semibold text-sky-100">{focusId}</span>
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
          {(['all', 'active', 'pending_review', 'suspended'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                onStatusFilterChange(st);
                onPageChange(1);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                statusFilter === st
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {st.replace('_', ' ')}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onPageChange(1);
              onSearchChange(advSearchInput.trim());
            }}
            className="flex items-center gap-2"
          >
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                aria-label="Search advertisers"
                value={advSearchInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setAdvSearchInput(val);
                  if (!val.trim() && searchQuery) {
                    onSearchChange('');
                    onPageChange(1);
                  }
                }}
                placeholder="Username, name, or TG ID"
                className="h-9 w-60 rounded-lg border border-slate-800 bg-[#060913] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="h-9 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-500"
            >
              Search
            </button>
          </form>

          <button
            type="button"
            disabled={loading || advertisers.length === 0}
            onClick={handleExportAdvertisersCsv}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-700 bg-[#060913] px-3 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            disabled={exportingServerLedger}
            onClick={() => void handleExportServerAdvertiserLedger()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 px-3 text-xs font-medium text-sky-300 hover:bg-blue-500/20 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className={`h-3.5 w-3.5 ${exportingServerLedger ? 'animate-pulse' : ''}`} />
            <span>
              {exportingServerLedger ? 'Exporting...' : 'Export Full Report (Server)'}
            </span>
          </button>
        </div>
      </div>

      <div className="overflow-hidden fintech-card rounded-xl">
        {loading ? (
          <TableSkeleton rows={6} cols={6} />
        ) : advertisers.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-400">
            No matching advertisers found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800/80 bg-[#060913] text-xs font-medium text-slate-400">
                <tr>
                  <th className="px-5 py-3">Advertiser</th>
                  <th className="px-5 py-3">Telegram ID</th>
                  <th className="px-5 py-3 text-right">Available</th>
                  <th className="px-5 py-3 text-right">Escrow Reserved</th>
                  <th className="px-5 py-3 text-right">Deposited / Spent</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {advertisers.map((adv) => {
                  const wallet = getAdvertiserWalletMetrics(adv.wallet);
                  const flagCount = getFraudFlagCount(adv.fraud_flags);
                  const isFocused = focusId === adv.id;
                  return (
                    <tr
                      key={adv.id}
                      className={
                        isFocused
                          ? 'bg-sky-500/10 ring-1 ring-inset ring-sky-500/40'
                          : 'hover:bg-slate-800/30'
                      }
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium text-slate-100">
                            {adv.first_name || 'Advertiser'} {adv.last_name || ''}
                          </p>
                          {flagCount > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 whitespace-nowrap">
                              ⚠ {formatNumber(flagCount)} {flagCount === 1 ? 'Flag' : 'Flags'}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="text-xs text-slate-400">
                            {adv.username ? `@${adv.username}` : 'No username'}
                          </span>
                          <EntityRefLink type="advertiser" id={adv.id} />
                        </div>
                        {adv.suspicion_note ? (
                          <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-amber-300">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            <span>{adv.suspicion_note}</span>
                          </p>
                        ) : null}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-300">
                        {adv.telegram_id ?? '—'}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono tabular-nums">
                        <p className="font-semibold text-emerald-400">
                          {formatUsd(wallet.available_balance)}
                        </p>
                        <p className="text-[11px] text-amber-300/90">
                          {formatCoins(usdToCoins(wallet.available_balance))}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono tabular-nums">
                        <p className="font-semibold text-indigo-300">
                          {formatUsd(wallet.reserved_balance)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {formatCoins(usdToCoins(wallet.reserved_balance))}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono tabular-nums text-xs">
                        <p className="text-slate-200">
                          Dep: {formatUsd(wallet.total_deposited)}
                        </p>
                        <p className="text-slate-400">Spent: {formatUsd(wallet.total_spent)}</p>
                      </td>
                      <td className="px-5 py-3.5">
                        <StatusBadge status={adv.status} />
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void openAdvertiserDetails(adv)}
                            className="inline-flex items-center gap-1 rounded border border-blue-500/35 bg-blue-500/10 px-2.5 py-1 text-xs font-medium text-blue-300 hover:bg-blue-500/20"
                          >
                            <Eye className="h-3 w-3" />
                            <span>Details</span>
                          </button>
                          {canManageBalances ? (
                            <button
                              type="button"
                              onClick={() => openAdvBalanceModal(adv)}
                              className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800"
                            >
                              <DollarSign className="h-3 w-3" />
                              <span>Adjust</span>
                            </button>
                          ) : null}
                          {canManageUsers ? (
                            <button
                              type="button"
                              onClick={() => openAdvFreezeModal(adv)}
                              className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-medium ${
                                adv.status === 'suspended'
                                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                                  : 'border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20'
                              }`}
                            >
                              <Snowflake className="h-3 w-3" />
                              <span>{adv.status === 'suspended' ? 'Unfreeze' : 'Freeze'}</span>
                            </button>
                          ) : null}
                          {adv.status !== 'active' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setAdvStatusTarget({ advertiser: adv, nextStatus: 'active' });
                                setAdvStatusReason('');
                              }}
                              className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
                            >
                              <UserCheck className="h-3 w-3" />
                              <span>Activate</span>
                            </button>
                          ) : null}
                          {adv.status !== 'pending_review' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setAdvStatusTarget({
                                  advertiser: adv,
                                  nextStatus: 'pending_review',
                                });
                                setAdvStatusReason('');
                              }}
                              className="rounded border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-300 hover:bg-amber-500/20"
                            >
                              Review
                            </button>
                          ) : null}
                          {adv.status !== 'suspended' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setAdvStatusTarget({ advertiser: adv, nextStatus: 'suspended' });
                                setAdvStatusReason('');
                              }}
                              className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-xs font-medium text-red-300 hover:bg-red-500/20"
                            >
                              <ShieldAlert className="h-3 w-3" />
                              <span>Suspend</span>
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
        <Pagination
          page={page}
          limit={limit}
          total={total}
          onPageChange={onPageChange}
          disabled={loading}
        />
      </div>

      {/* Advertiser Details Modal */}
      <AdvertiserDetailModal
        advertiser={detailAdvertiser}
        detailData={detailData}
        loading={detailLoading}
        error={detailError}
        canViewAuditLogs={canViewAuditLogs}
        canManageBalances={canManageBalances}
        canManageUsers={canManageUsers}
        onClose={() => {
          setDetailAdvertiser(null);
          setDetailData(null);
          setDetailError(null);
          if (focusId) {
            autoOpenedIdRef.current = '';
            onClearFocusId();
          }
        }}
        onOpenBalanceModal={openAdvBalanceModal}
        onOpenFreezeModal={openAdvFreezeModal}
      />

      {/* Update Advertiser Status Modal */}
      <Modal
        open={Boolean(advStatusTarget)}
        title={`Set Advertiser Status: ${advStatusTarget?.nextStatus.replace('_', ' ')}`}
        subtitle={
          advStatusTarget?.advertiser.username
            ? `@${advStatusTarget.advertiser.username}`
            : advStatusTarget?.advertiser.id
        }
        onClose={() => {
          if (!updatingAdvStatus) setAdvStatusTarget(null);
        }}
        busy={updatingAdvStatus}
      >
        <form onSubmit={(e) => void handleConfirmAdvertiserStatus(e)} className="space-y-4">
          <div>
            <label htmlFor="adv-status-reason" className="mb-1 block text-xs font-medium text-slate-300">
              Audit Reason {advStatusTarget?.nextStatus === 'suspended' ? '(Required)' : '(Optional)'}
            </label>
            <textarea
              id="adv-status-reason"
              rows={3}
              required={advStatusTarget?.nextStatus === 'suspended'}
              value={advStatusReason}
              onChange={(e) => setAdvStatusReason(e.target.value)}
              placeholder="Policy compliance review or manual verification result"
              className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              disabled={updatingAdvStatus}
              onClick={() => setAdvStatusTarget(null)}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={updatingAdvStatus}
              className={`rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                advStatusTarget?.nextStatus === 'suspended'
                  ? 'bg-red-600 hover:bg-red-500'
                  : 'bg-blue-600 hover:bg-blue-500'
              }`}
            >
              {updatingAdvStatus ? 'Updating...' : 'Confirm Status Change'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Adjust Advertiser Balance Modal */}
      <Modal
        open={Boolean(advBalanceTarget)}
        title="Audited Advertiser Balance Adjustment"
        subtitle={
          advBalanceTarget
            ? `Available: ${formatUsd(getAdvertiserWalletMetrics(advBalanceTarget.wallet).available_balance)} · ${
                advBalanceTarget.username ? `@${advBalanceTarget.username}` : advBalanceTarget.id
              }`
            : undefined
        }
        onClose={() => {
          if (!adjustingAdvBalance) setAdvBalanceTarget(null);
        }}
        busy={adjustingAdvBalance}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={advBalanceConfirmStep}
              onClick={() => setAdvBalanceType('credit')}
              className={`h-10 rounded-lg border text-xs font-semibold transition-colors ${
                advBalanceType === 'credit'
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-800 bg-[#060913] text-slate-400'
              }`}
            >
              Credit (+ USD)
            </button>
            <button
              type="button"
              disabled={advBalanceConfirmStep}
              onClick={() => setAdvBalanceType('deduct')}
              className={`h-10 rounded-lg border text-xs font-semibold transition-colors ${
                advBalanceType === 'deduct'
                  ? 'border-red-500/50 bg-red-500/15 text-red-300'
                  : 'border-slate-800 bg-[#060913] text-slate-400'
              }`}
            >
              Deduct (- USD)
            </button>
          </div>

          <div>
            <label htmlFor="adv-bal-amount" className="mb-1 block text-xs font-medium text-slate-300">
              Amount (USD · $0.001 to $10,000)
            </label>
            <input
              id="adv-bal-amount"
              type="number"
              min="0.001"
              max="10000"
              step="0.001"
              disabled={advBalanceConfirmStep}
              value={advBalanceAmount}
              onChange={(e) => {
                setAdvBalanceAmount(e.target.value);
                setAdvBalanceError(null);
              }}
              placeholder="10.00"
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-sm text-slate-100 disabled:opacity-60"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              1 USD = 1,000 Coins
              {advBalanceAmount.trim() !== '' && Number.parseFloat(advBalanceAmount) > 0
                ? ` · Eq: ${formatCoins(usdToCoins(advBalanceAmount))}`
                : ''}
            </p>
          </div>

          <div>
            <label htmlFor="adv-bal-reason" className="mb-1 block text-xs font-medium text-slate-300">
              Mandatory Audit Reason (min 3 chars) <span className="text-red-400">*</span>
            </label>
            <textarea
              id="adv-bal-reason"
              rows={2}
              disabled={advBalanceConfirmStep}
              value={advBalanceReason}
              onChange={(e) => {
                setAdvBalanceReason(e.target.value);
                setAdvBalanceError(null);
              }}
              placeholder="Manual deposit settlement or escrow correction"
              className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 disabled:opacity-60"
            />
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#060913] px-3 py-2 font-mono text-[11px] text-slate-400">
            Idempotency Key: {advBalanceIdemKey}
          </div>

          {advBalanceError ? <p className="text-xs text-red-400">{advBalanceError}</p> : null}

          {advBalanceConfirmStep ? (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              Confirm {advBalanceType === 'credit' ? 'crediting' : 'deducting'}{' '}
              <span className="font-mono font-semibold">
                {formatUsd(advBalanceAmount)} ({formatCoins(usdToCoins(advBalanceAmount))})
              </span>{' '}
              on this advertiser wallet?
            </div>
          ) : null}

          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              disabled={adjustingAdvBalance}
              onClick={() => {
                if (advBalanceConfirmStep) setAdvBalanceConfirmStep(false);
                else setAdvBalanceTarget(null);
              }}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              {advBalanceConfirmStep ? 'Back' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={adjustingAdvBalance}
              onClick={() => void handleConfirmAdvBalance()}
              className={`rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                advBalanceType === 'credit'
                  ? 'bg-emerald-600 hover:bg-emerald-500'
                  : 'bg-red-600 hover:bg-red-500'
              }`}
            >
              {adjustingAdvBalance
                ? 'Executing...'
                : advBalanceConfirmStep
                  ? `Execute ${advBalanceType === 'credit' ? 'Credit' : 'Deduction'}`
                  : 'Review Adjustment'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Cascade Freeze / Unfreeze Advertiser Modal */}
      <Modal
        open={Boolean(advFreezeTarget)}
        title={advFreezeAction ? 'Cascade Freeze Advertiser' : 'Unfreeze Advertiser Account'}
        subtitle={
          advFreezeTarget?.username ? `@${advFreezeTarget.username}` : advFreezeTarget?.id
        }
        onClose={() => {
          if (!freezingAdv) {
            setAdvFreezeTarget(null);
            setAdvFreezeError(null);
          }
        }}
        busy={freezingAdv}
      >
        <form onSubmit={(e) => void handleConfirmAdvFreeze(e)} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setAdvFreezeAction(true)}
              className={`h-9 rounded-lg border text-xs font-semibold transition-colors ${
                advFreezeAction
                  ? 'border-red-500/60 bg-red-500/15 text-red-300'
                  : 'border-slate-800 bg-[#060913] text-slate-400'
              }`}
            >
              Freeze &amp; Pause Campaigns
            </button>
            <button
              type="button"
              onClick={() => setAdvFreezeAction(false)}
              className={`h-9 rounded-lg border text-xs font-semibold transition-colors ${
                !advFreezeAction
                  ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-800 bg-[#060913] text-slate-400'
              }`}
            >
              Unfreeze Account
            </button>
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-[#060913] px-3.5 py-2.5 text-xs">
            <div>
              <p className="font-medium text-slate-200">
                Also {advFreezeAction ? 'suspend' : 'restore'} linked worker user account
              </p>
              <p className="text-[11px] text-slate-400">
                Matches Telegram ID across worker &amp; advertiser profiles
              </p>
            </div>
            <input
              type="checkbox"
              checked={advFreezeAlsoUser}
              onChange={(e) => setAdvFreezeAlsoUser(e.target.checked)}
              className="h-4 w-4 accent-blue-600"
            />
          </label>

          <div>
            <label
              htmlFor="adv-cascade-freeze-reason"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              Mandatory Enforcement Reason (min 3 chars) <span className="text-red-400">*</span>
            </label>
            <textarea
              id="adv-cascade-freeze-reason"
              rows={3}
              required
              value={advFreezeReason}
              onChange={(e) => {
                setAdvFreezeReason(e.target.value);
                if (advFreezeError) setAdvFreezeError(null);
              }}
              placeholder="Explain fraud ring, chargeback risk, or compliance release..."
              className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {advFreezeError ? (
            <div className="rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-300">
              {advFreezeError}
            </div>
          ) : null}

          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              disabled={freezingAdv}
              onClick={() => {
                setAdvFreezeTarget(null);
                setAdvFreezeError(null);
              }}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={freezingAdv}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                advFreezeAction
                  ? 'bg-red-600 hover:bg-red-500'
                  : 'bg-emerald-600 hover:bg-emerald-500'
              }`}
            >
              <Snowflake className="h-3.5 w-3.5" />
              <span>
                {freezingAdv
                  ? 'Applying...'
                  : advFreezeAction
                    ? 'Confirm Cascade Freeze'
                    : 'Confirm Unfreeze'}
              </span>
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
