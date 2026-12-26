import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  DollarSign,
  Eye,
  KeyRound,
  Monitor,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Snowflake,
  Unlock,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { adminApi } from '../lib/adminApi';
import { hasPermission } from '../lib/rbac';
import { getTransactionBadgeMeta } from '../lib/activityChart';
import {
  formatCoins,
  formatDateTime,
  formatMicroUsd,
  formatNumber,
  formatUsd,
  generateIdempotencyKey,
  getTaskRewardCoins,
  isFutureTimestamp,
  truncateMiddle,
  usdToCoins,
  validateBalanceAdjustment,
} from '../lib/formatters';
import { getCountryFlag, getCountryName } from '../lib/countries';
import { AccessDenied } from '../components/ui/AccessDenied';
import { RiskScoreBadge } from '../components/ui/RiskScoreBadge';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Pagination } from '../components/ui/Pagination';
import { Modal } from '../components/ui/Modal';
import { TableSkeleton } from '../components/ui/Skeletons';
import { EntityTimelinePanel } from '../components/shared/EntityTimelinePanel';
import { AdminNotesPanel } from '../components/shared/AdminNotesPanel';
import { EntityRefLink } from '../components/ui/EntityRefLink';
import { useUrlState } from '../hooks/useUrlState';
import {
  FraudUserActionModals,
  type FreezeWithdrawalsModalTarget,
  type WhitelistModalTarget,
} from '../components/security/FraudUserActionModals';
import type {
  AppUser,
  UserDetailsResponse,
  VerifyUserChannelStatusResponse,
} from '../types/admin';

type UserStatusFilter = 'all' | 'active' | 'suspended' | 'under_review';
type TargetStanding = 'active' | 'under_review' | 'suspended';
type SuspensionMode = 'temporary' | 'permanent';
type UserDetailTab =
  | 'profile'
  | 'transactions'
  | 'withdrawals'
  | 'submissions'
  | 'offers'
  | 'referrals'
  | 'timeline'
  | 'notes';

const VALID_USER_STATUSES: UserStatusFilter[] = ['all', 'active', 'suspended', 'under_review'];

export function UsersPage() {
  const { admin, refreshAdminData } = useAuth();
  const { pushToast } = useToast();
  const { q: urlQuery, status: urlStatus, id: urlId, setParams, setId, clearId } = useUrlState();
  const initialQuery = urlQuery ?? '';
  const initialStatus: UserStatusFilter = VALID_USER_STATUSES.includes(urlStatus as UserStatusFilter)
    ? (urlStatus as UserStatusFilter)
    : 'all';

  const canManageUsers = hasPermission(admin?.role, 'manage_users');
  const canManageBalances = hasPermission(admin?.role, 'manage_balances');
  const canViewTransactions = hasPermission(admin?.role, 'view_transactions');
  const canViewAuditLogs = hasPermission(admin?.role, 'view_audit_logs');

  const [searchInput, setSearchInput] = useState(initialQuery);
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [statusFilter, setStatusFilter] = useState<UserStatusFilter>(initialStatus);
  const [page, setPage] = useState(1);
  const limit = 20;
  const [users, setUsers] = useState<AppUser[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const lastAutoOpenedIdRef = useRef<string | null>(null);
  const statusFilterRef = useRef<UserStatusFilter>(statusFilter);

  useEffect(() => {
    statusFilterRef.current = statusFilter;
  }, [statusFilter]);

  useEffect(() => {
    setSearchInput(urlQuery);
    setSearchQuery(urlQuery);
    setPage(1);
  }, [urlQuery]);

  useEffect(() => {
    const nextStatus: UserStatusFilter =
      urlStatus && VALID_USER_STATUSES.includes(urlStatus as UserStatusFilter)
        ? (urlStatus as UserStatusFilter)
        : 'all';
    if (nextStatus !== statusFilterRef.current) {
      setStatusFilter(nextStatus);
      setPage(1);
    }
  }, [urlStatus]);

  // Status modal
  const [statusTarget, setStatusTarget] = useState<AppUser | null>(null);
  const [targetStanding, setTargetStanding] = useState<TargetStanding>('suspended');
  const [suspensionMode, setSuspensionMode] = useState<SuspensionMode>('temporary');
  const [durationDays, setDurationDays] = useState('7');
  const [appealAllowed, setAppealAllowed] = useState(true);
  const [statusReason, setStatusReason] = useState('');
  const [statusNotes, setStatusNotes] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  // Balance adjustment modal
  const [balanceTarget, setBalanceTarget] = useState<AppUser | null>(null);
  const [balanceType, setBalanceType] = useState<'credit' | 'deduct'>('credit');
  const [balanceAmount, setBalanceAmount] = useState('');
  const [balanceReason, setBalanceReason] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [confirmStep, setConfirmStep] = useState(false);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState(false);

  // User details drawer/modal
  const [detailUser, setDetailUser] = useState<AppUser | null>(null);
  const [detailData, setDetailData] = useState<UserDetailsResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<UserDetailTab>('profile');
  const [channelCheck, setChannelCheck] = useState<VerifyUserChannelStatusResponse | null>(null);
  const [checkingChannels, setCheckingChannels] = useState(false);
  const [channelError, setChannelError] = useState<string | null>(null);

  // Revoke sessions modal
  const [revokeTarget, setRevokeTarget] = useState<AppUser | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revokingSessions, setRevokingSessions] = useState(false);

  // Fraud & Risk Profile action modals
  const [whitelistTarget, setWhitelistTarget] = useState<WhitelistModalTarget | null>(null);
  const [freezeTarget, setFreezeTarget] = useState<FreezeWithdrawalsModalTarget | null>(null);
  const [fraudActionBusy, setFraudActionBusy] = useState(false);
  const [clearingCooldown, setClearingCooldown] = useState(false);

  const loadUsers = useCallback(async () => {
    if (!canManageUsers && !canManageBalances) return;
    setLoading(true);
    try {
      const res = await adminApi.getUsers({
        page,
        limit,
        search: searchQuery || undefined,
        status: statusFilter,
      });
      setUsers(res.users ?? []);
      setTotal(res.total ?? 0);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load users',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [canManageUsers, canManageBalances, page, searchQuery, statusFilter, pushToast]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const openUserDetails = useCallback(async (u: AppUser, syncUrl = true) => {
    if (syncUrl) {
      lastAutoOpenedIdRef.current = u.id;
      setId(u.id);
    }
    setDetailUser(u);
    setDetailData(null);
    setDetailError(null);
    setDetailTab('profile');
    setChannelCheck(null);
    setChannelError(null);
    setDetailLoading(true);
    try {
      const res = await adminApi.getUserDetails({ userId: u.id });
      setDetailData(res);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load user details.';
      setDetailError(message);
      pushToast({
        variant: 'error',
        title: 'Failed to load user details',
        description: message,
      });
    } finally {
      setDetailLoading(false);
    }
  }, [pushToast, setId]);

  useEffect(() => {
    if (!urlId || (!canManageUsers && !canManageBalances)) {
      lastAutoOpenedIdRef.current = null;
      return;
    }
    if (lastAutoOpenedIdRef.current === urlId) return;
    lastAutoOpenedIdRef.current = urlId;
    const match = users.find((u) => u.id === urlId);
    const placeholder: AppUser = match ?? {
      id: urlId,
      telegram_id: 0,
      balance: 0,
      status: 'active',
      created_at: '',
    };
    void openUserDetails(placeholder, false);
  }, [urlId, users, canManageUsers, canManageBalances, openUserDetails]);

  if (!canManageUsers && !canManageBalances) {
    return <AccessDenied role={admin?.role} required="Users & Wallets" />;
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = searchInput.trim();
    setPage(1);
    setSearchQuery(trimmed);
    setParams({ q: trimmed || null });
  }

  async function handleVerifyChannels(userId: string) {
    if (!canManageUsers || checkingChannels) return;
    setCheckingChannels(true);
    setChannelError(null);
    try {
      const res = await adminApi.verifyUserChannelStatus({ userId });
      setChannelCheck(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to verify Telegram channel status.';
      setChannelError(msg);
      pushToast({
        variant: 'error',
        title: 'Channel verification failed',
        description: msg,
      });
    } finally {
      setCheckingChannels(false);
    }
  }

  function openStatusModal(u: AppUser) {
    setStatusTarget(u);
    setTargetStanding(u.status === 'active' ? 'suspended' : 'active');
    setSuspensionMode(u.suspension_type === 'permanent' ? 'permanent' : 'temporary');
    setDurationDays('7');
    setAppealAllowed(u.suspension_appeal_allowed ?? true);
    setStatusReason('');
    setStatusNotes('');
  }

  async function handleToggleStatus() {
    if (!statusTarget || updatingStatus) return;
    if (statusReason.trim().length < 3) {
      pushToast({
        variant: 'error',
        title: 'Reason required',
        description: 'Provide an audit reason (at least 3 characters) for changing account standing.',
      });
      return;
    }

    let parsedDays: number | undefined;
    if (targetStanding === 'suspended' && suspensionMode === 'temporary') {
      const num = Number.parseInt(durationDays, 10);
      if (!Number.isFinite(num) || num < 1 || num > 3650) {
        pushToast({
          variant: 'error',
          title: 'Invalid suspension duration',
          description: 'Enter a valid duration between 1 and 3,650 days.',
        });
        return;
      }
      parsedDays = num;
    }

    setUpdatingStatus(true);
    try {
      const res = await adminApi.updateUserStatus({
        userId: statusTarget.id,
        status: targetStanding,
        reason: statusReason.trim(),
        ...(targetStanding === 'suspended'
          ? {
              suspensionType: suspensionMode,
              ...(parsedDays !== undefined ? { durationDays: parsedDays } : {}),
              appealAllowed,
              notes: statusNotes.trim() || undefined,
            }
          : targetStanding === 'under_review'
            ? {
                suspensionType: 'under_review',
                appealAllowed,
                notes: statusNotes.trim() || undefined,
              }
            : {
                notes: statusNotes.trim() || undefined,
              }),
      });
      const caseId = res.user?.suspension_case_id;
      const caseSuffix = caseId ? ` · Case ${caseId.startsWith('#') ? caseId : `#${caseId}`}` : '';
      pushToast({
        variant: 'success',
        title: `User status updated to ${targetStanding.replace('_', ' ')}`,
        description: `${statusTarget.username ? `@${statusTarget.username}` : statusTarget.id}${caseSuffix}`,
      });
      setStatusTarget(null);
      setStatusReason('');
      setStatusNotes('');
      await loadUsers();
      if (detailUser?.id === statusTarget.id && res.user) {
        setDetailData((prev) => (prev ? { ...prev, user: { ...prev.user, ...res.user } } : prev));
      }
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Status update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setUpdatingStatus(false);
    }
  }

  function openBalanceModal(u: AppUser) {
    setBalanceTarget(u);
    setBalanceType('credit');
    setBalanceAmount('');
    setBalanceReason('');
    setBalanceError(null);
    setConfirmStep(false);
    setIdempotencyKey(generateIdempotencyKey('bal'));
  }

  async function handleAdjustBalance() {
    if (!balanceTarget || adjusting) return;
    const check = validateBalanceAdjustment(balanceAmount, balanceReason);
    if (!check.valid || check.amount === undefined) {
      setBalanceError(check.error ?? 'Invalid balance adjustment.');
      return;
    }

    if (!confirmStep) {
      setBalanceError(null);
      setConfirmStep(true);
      return;
    }

    setAdjusting(true);
    try {
      await adminApi.adjustUserBalance({
        userId: balanceTarget.id,
        amount: check.amount,
        type: balanceType,
        reason: balanceReason.trim(),
        idempotencyKey,
      });
      pushToast({
        variant: 'success',
        title: `Balance ${balanceType === 'credit' ? 'credited' : 'deducted'}`,
        description: `${formatUsd(check.amount)} ${balanceType === 'credit' ? 'added to' : 'deducted from'} wallet.`,
      });
      setBalanceTarget(null);
      await Promise.all([loadUsers(), refreshAdminData()]);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Balance adjustment failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setAdjusting(false);
    }
  }

  async function handleRevokeSessions(e: React.FormEvent) {
    e.preventDefault();
    if (!revokeTarget || revokingSessions || !canManageUsers) return;
    setRevokingSessions(true);
    try {
      const res = await adminApi.revokeUserSessions({
        userId: revokeTarget.id,
        reason: revokeReason.trim() || undefined,
      });
      pushToast({
        variant: 'success',
        title: 'User sessions revoked',
        description:
          res.message ||
          `Invalidated all active Telegram Mini App JWT sessions (token version ${res.token_version}).`,
      });
      setRevokeTarget(null);
      setRevokeReason('');
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to revoke sessions',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setRevokingSessions(false);
    }
  }

  async function refreshDetailAndUsers(userId: string) {
    const [detailsRes] = await Promise.all([
      adminApi.getUserDetails({ userId }),
      loadUsers(),
    ]);
    setDetailData(detailsRes);
  }

  async function handleConfirmWhitelist(target: WhitelistModalTarget, note: string) {
    if (!canManageUsers || fraudActionBusy) return;
    setFraudActionBusy(true);
    try {
      const res = await adminApi.whitelistUserFraud({
        userId: target.userId,
        whitelisted: target.whitelisted,
        note: note || undefined,
      });
      pushToast({
        variant: 'success',
        title: target.whitelisted ? 'User whitelisted & cleared' : 'Fraud whitelist removed',
        description:
          res.message ||
          (target.whitelisted
            ? `${target.label} marked safe; cooldowns & payout freezes cleared.`
            : `${target.label} returned to automated risk monitoring.`),
      });
      setWhitelistTarget(null);
      await refreshDetailAndUsers(target.userId);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Whitelist update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setFraudActionBusy(false);
    }
  }

  async function handleConfirmFreeze(target: FreezeWithdrawalsModalTarget, reason: string) {
    if (!canManageUsers || fraudActionBusy) return;
    setFraudActionBusy(true);
    try {
      const res = await adminApi.setUserWithdrawalsFrozen({
        userId: target.userId,
        frozen: target.frozen,
        reason,
      });
      pushToast({
        variant: 'success',
        title: target.frozen ? 'User withdrawals frozen' : 'User withdrawals unfrozen',
        description:
          res.message ||
          `${target.label} withdrawals ${target.frozen ? 'frozen' : 'restored'}.`,
      });
      setFreezeTarget(null);
      await refreshDetailAndUsers(target.userId);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Withdrawal freeze update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setFraudActionBusy(false);
    }
  }

  async function handleClearUserCooldown(userId: string) {
    if (!canManageUsers || clearingCooldown) return;
    setClearingCooldown(true);
    try {
      const res = await adminApi.clearUserCooldown({ userId });
      pushToast({
        variant: 'success',
        title: 'Cooldown cleared',
        description: res.message || 'Active offer/task cooldown lifted.',
      });
      await refreshDetailAndUsers(userId);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to clear cooldown',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setClearingCooldown(false);
    }
  }

  const profileUser = detailData?.user ?? detailUser;
  const isSyntheticPlaceholder =
    !detailData && Boolean(profileUser && profileUser.telegram_id === 0 && !profileUser.created_at);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100">Users & Wallets</h1>
          <p className="mt-1 text-sm text-slate-400">
            Search Telegram accounts, inspect activity profiles, manage account standing, and execute
            audited wallet adjustments.
          </p>
        </div>

        <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter users by status"
            value={statusFilter}
            onChange={(e) => {
              const nextStatus = e.target.value as UserStatusFilter;
              setStatusFilter(nextStatus);
              setPage(1);
              setParams({ status: nextStatus === 'all' ? null : nextStatus });
            }}
            className="h-10 rounded-lg border border-slate-800 bg-[#0B1120] px-3 text-xs font-medium text-slate-200 focus:border-blue-500 focus:outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="under_review">Under Review</option>
            <option value="suspended">Suspended</option>
          </select>

          <div className="relative w-64 sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => {
                const next = e.target.value;
                setSearchInput(next);
                if (!next.trim() && searchQuery) {
                  setSearchQuery('');
                  setPage(1);
                  setParams({ q: null });
                }
              }}
              placeholder="Username, first name, or TG ID"
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#0B1120] pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="h-10 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-500"
          >
            Search
          </button>
        </form>
      </div>

      <div className="overflow-hidden fintech-card rounded-xl">
        {loading ? (
          <TableSkeleton rows={6} cols={6} />
        ) : users.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-400">
            No matching users found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800/80 bg-[#060913] text-xs font-medium text-slate-400">
                <tr>
                  <th className="px-5 py-3">User</th>
                  <th className="px-5 py-3">Telegram ID</th>
                  <th className="px-5 py-3">Geo / Device</th>
                  <th className="px-5 py-3 text-right">Wallet Balance</th>
                  <th className="px-5 py-3 text-right">Total Earned</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Joined</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-800/30">
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-slate-100">
                        {u.first_name || 'User'} {u.last_name || ''}
                      </p>
                      <p className="text-xs text-slate-400">
                        {u.username ? `@${u.username}` : u.id.slice(0, 12)}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-300">
                      {u.telegram_id ?? '—'}
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      {u.last_country_code || u.last_device ? (
                        <div
                          title={
                            u.last_device_updated_at
                              ? `Last seen: ${formatDateTime(u.last_device_updated_at)}`
                              : 'Telemetry recorded'
                          }
                          className="flex flex-wrap items-center gap-1.5"
                        >
                          {u.last_country_code ? (
                            <span
                              title={getCountryName(u.last_country_code)}
                              className="inline-flex items-center gap-1 rounded border border-slate-700/80 bg-slate-900/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-200 whitespace-nowrap"
                            >
                              <span aria-hidden="true">
                                {getCountryFlag(u.last_country_code)}
                              </span>
                              <span>{u.last_country_code.toUpperCase()}</span>
                            </span>
                          ) : null}
                          {u.last_device ? (
                            <span className="inline-flex items-center gap-1 rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium capitalize text-sky-300 whitespace-nowrap">
                              {u.last_device === 'desktop' ? (
                                <Monitor className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                              ) : (
                                <Smartphone className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                              )}
                              <span>{u.last_device === 'ios' ? 'iOS' : u.last_device}</span>
                            </span>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums">
                      <p className="font-semibold text-slate-100">
                        {formatUsd(u.balance ?? u.wallet_balance ?? 0)}
                      </p>
                      <p className="text-[11px] text-amber-300/90">
                        {formatCoins(usdToCoins(u.balance ?? u.wallet_balance ?? 0))}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-slate-400">
                      <p>{formatUsd(u.total_earned ?? 0)}</p>
                      <p className="text-[11px] text-slate-500">
                        {formatCoins(usdToCoins(u.total_earned ?? 0))}
                      </p>
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge status={u.status} />
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-slate-400">
                      {formatDateTime(u.created_at)}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void openUserDetails(u)}
                          className="inline-flex items-center gap-1 rounded border border-blue-500/35 bg-blue-500/10 px-2.5 py-1.5 text-xs font-medium text-blue-300 hover:bg-blue-500/20"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>View Details</span>
                        </button>
                        {canManageBalances ? (
                          <button
                            type="button"
                            onClick={() => openBalanceModal(u)}
                            className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                          >
                            <DollarSign className="h-3.5 w-3.5" />
                            <span>Adjust</span>
                          </button>
                        ) : null}
                        {canManageUsers ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setRevokeTarget(u);
                                setRevokeReason('');
                              }}
                              title="Force invalidate all active Mini App JWT sessions"
                              className="inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                              <span>Revoke Sessions</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openStatusModal(u)}
                              className={`inline-flex items-center gap-1 rounded border px-2.5 py-1.5 text-xs font-medium ${
                                u.status === 'active'
                                  ? 'border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20'
                                  : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                              }`}
                            >
                              {u.status === 'active' ? (
                                <>
                                  <ShieldAlert className="h-3.5 w-3.5" />
                                  <span>Restrict / Suspend</span>
                                </>
                              ) : (
                                <>
                                  <UserCheck className="h-3.5 w-3.5" />
                                  <span>{u.status === 'under_review' ? 'Resolve Standing' : 'Activate'}</span>
                                </>
                              )}
                            </button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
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

      {/* User Details Drawer / Modal */}
      <Modal
        open={Boolean(detailUser)}
        title={
          profileUser && !isSyntheticPlaceholder
            ? `${profileUser.first_name || 'User'} ${profileUser.last_name || ''}`.trim()
            : 'User Details'
        }
        subtitle={
          profileUser && !isSyntheticPlaceholder
            ? `${profileUser.username ? `@${profileUser.username} · ` : ''}TG ID: ${profileUser.telegram_id ?? '—'}`
            : undefined
        }
        onClose={() => {
          setDetailUser(null);
          setDetailData(null);
          setDetailError(null);
          lastAutoOpenedIdRef.current = null;
          clearId();
        }}
        maxWidthClass="max-w-4xl"
      >
        {detailLoading ? (
          <TableSkeleton rows={5} cols={4} />
        ) : detailError ? (
          <div className="rounded-lg border border-red-500/35 bg-red-500/10 p-4 text-xs text-red-300">
            {detailError}
          </div>
        ) : detailData && profileUser ? (
          <div className="space-y-5">
            {/* Section Tabs */}
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#060913] p-1">
              {(
                [
                  { id: 'profile', label: 'Profile' },
                  {
                    id: 'transactions',
                    label: `Transactions (${detailData.transactions?.length ?? 0})`,
                  },
                  {
                    id: 'withdrawals',
                    label: `Withdrawals (${detailData.withdrawals?.length ?? 0})`,
                  },
                  {
                    id: 'submissions',
                    label: `Task Submissions (${detailData.submissions?.length ?? 0})`,
                  },
                  {
                    id: 'offers',
                    label: `Offer Completions (${detailData.offerCompletions?.length ?? 0})`,
                  },
                  {
                    id: 'referrals',
                    label: `Referrals (${detailData.referralsCount ?? detailData.referrals?.length ?? 0})`,
                  },
                  ...(canViewAuditLogs ? [{ id: 'timeline' as const, label: 'Timeline' }] : []),
                  { id: 'notes', label: 'Admin Notes' },
                ] as { id: UserDetailTab; label: string }[]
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

            {detailTab === 'profile' ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                    <p className="text-[11px] text-slate-400">Wallet Balance</p>
                    <p className="mt-1 font-mono text-lg font-bold text-emerald-400">
                      {formatUsd(profileUser.balance ?? profileUser.wallet_balance ?? 0)}
                    </p>
                    <p className="mt-0.5 font-mono text-xs text-amber-300">
                      {formatCoins(usdToCoins(profileUser.balance ?? profileUser.wallet_balance ?? 0))}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                    <p className="text-[11px] text-slate-400">Total Earned</p>
                    <p className="mt-1 font-mono text-lg font-bold text-slate-100">
                      {formatUsd(profileUser.total_earned ?? 0)}
                    </p>
                    <p className="mt-0.5 font-mono text-xs text-slate-400">
                      {formatCoins(usdToCoins(profileUser.total_earned ?? 0))}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                    <p className="text-[11px] text-slate-400">Total Referrals</p>
                    <p className="mt-1 font-mono text-lg font-bold text-sky-400">
                      {formatNumber(detailData.referralsCount ?? detailData.referrals?.length ?? 0)}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-800 bg-[#060913] p-4 text-xs sm:grid-cols-2">
                  <div>
                    <span className="text-slate-400">User ID: </span>
                    <span className="font-mono text-slate-200">{profileUser.id}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Status: </span>
                    <StatusBadge status={profileUser.status} />
                  </div>
                  <div>
                    <span className="text-slate-400">Telegram ID: </span>
                    <span className="font-mono text-slate-200">
                      {profileUser.telegram_id ?? '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">Referral Code: </span>
                    <span className="font-mono text-slate-200">
                      {profileUser.referral_code || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">Referred By: </span>
                    <span className="font-mono text-slate-200">
                      {profileUser.referred_by || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">Joined: </span>
                    <span className="font-mono text-slate-200">
                      {formatDateTime(profileUser.created_at)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">Last Active: </span>
                    <span className="font-mono text-slate-200">
                      {formatDateTime(profileUser.last_active_at)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 sm:col-span-2">
                    <span className="text-slate-400">Targeting Telemetry:</span>
                    {profileUser.last_country_code ? (
                      <span
                        title={getCountryName(profileUser.last_country_code)}
                        className="inline-flex items-center gap-1 rounded border border-slate-700/80 bg-slate-900/90 px-1.5 py-0.5 font-mono text-[11px] text-slate-200 whitespace-nowrap"
                      >
                        <span aria-hidden="true">
                          {getCountryFlag(profileUser.last_country_code)}
                        </span>
                        <span>{profileUser.last_country_code.toUpperCase()}</span>
                      </span>
                    ) : (
                      <span className="text-slate-500">Country unknown</span>
                    )}
                    {profileUser.last_device ? (
                      <span className="inline-flex items-center gap-1 rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[11px] font-medium capitalize text-sky-300 whitespace-nowrap">
                        {profileUser.last_device === 'desktop' ? (
                          <Monitor className="h-3 w-3 shrink-0" aria-hidden="true" />
                        ) : (
                          <Smartphone className="h-3 w-3 shrink-0" aria-hidden="true" />
                        )}
                        <span>{profileUser.last_device === 'ios' ? 'iOS' : profileUser.last_device}</span>
                      </span>
                    ) : (
                      <span className="text-slate-500">· Device unknown</span>
                    )}
                    {profileUser.last_device_updated_at ? (
                      <span className="font-mono text-[11px] text-slate-500">
                        · Seen {formatDateTime(profileUser.last_device_updated_at)}
                      </span>
                    ) : null}
                  </div>
                  {profileUser.status !== 'active' ||
                  profileUser.suspension_case_id ||
                  profileUser.suspension_type ||
                  profileUser.suspension_reason ? (
                    <div className="sm:col-span-2 mt-1 space-y-1.5 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-amber-200">
                          Enforcement &amp; Case Standing
                        </span>
                        {profileUser.suspension_case_id ? (
                          <span className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-200">
                            {profileUser.suspension_case_id.startsWith('#')
                              ? profileUser.suspension_case_id
                              : `#${profileUser.suspension_case_id}`}
                          </span>
                        ) : null}
                      </div>
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3 text-[11px]">
                        <div>
                          <span className="text-slate-400">Mode: </span>
                          <span className="font-mono capitalize text-slate-200">
                            {(profileUser.suspension_type || profileUser.status).replace('_', ' ')}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">Until: </span>
                          <span className="font-mono text-slate-200">
                            {profileUser.suspended_until
                              ? formatDateTime(profileUser.suspended_until)
                              : profileUser.suspension_type === 'permanent'
                                ? 'Permanent'
                                : '—'}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">Appeals: </span>
                          <span
                            className={`font-medium ${
                              profileUser.suspension_appeal_allowed === false
                                ? 'text-red-300'
                                : 'text-emerald-300'
                            }`}
                          >
                            {profileUser.suspension_appeal_allowed === false ? 'Disabled' : 'Allowed'}
                          </span>
                        </div>
                      </div>
                      {profileUser.suspension_reason ? (
                        <div>
                          <span className="text-red-300">Reason: </span>
                          <span className="text-slate-200">{profileUser.suspension_reason}</span>
                        </div>
                      ) : null}
                      {profileUser.suspension_notes ? (
                        <div>
                          <span className="text-slate-400">Internal Notes: </span>
                          <span className="text-slate-300">{profileUser.suspension_notes}</span>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {/* Security & Risk Profile */}
                {(() => {
                  const rp = detailData.riskProfile ?? null;
                  const isWhitelisted = Boolean(
                    rp?.fraud_whitelisted ?? profileUser.fraud_whitelisted,
                  );
                  const isWithdrawalsFrozen = Boolean(
                    rp?.withdrawals_frozen ?? profileUser.withdrawals_frozen,
                  );
                  const frozenReason =
                    rp?.withdrawals_frozen_reason ?? profileUser.withdrawals_frozen_reason;
                  const cooldownUntil =
                    rp?.offer_cooldown_until ?? profileUser.offer_cooldown_until;
                  const hasActiveCooldown = isFutureTimestamp(cooldownUntil);
                  const riskReasons = rp?.risk_reasons ?? [];
                  const fraudEvents = detailData.recentFraudEvents ?? [];
                  const targetLabel = profileUser.username
                    ? `@${profileUser.username}`
                    : profileUser.first_name || profileUser.id;

                  return (
                    <div className="space-y-3 rounded-lg border border-slate-800 bg-[#060913] p-4 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <ShieldAlert className="h-4 w-4 text-amber-400" />
                          <span className="font-semibold text-slate-100">
                            Security &amp; Risk Profile
                          </span>
                          <RiskScoreBadge
                            score={rp?.risk_score ?? 0}
                            level={rp?.risk_level}
                            whitelisted={isWhitelisted}
                            reasons={riskReasons}
                          />
                          {isWhitelisted ? (
                            <span className="rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                              Whitelisted
                            </span>
                          ) : null}
                          {isWithdrawalsFrozen ? (
                            <span className="rounded border border-red-500/35 bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-300">
                              Withdrawals Frozen
                            </span>
                          ) : null}
                          {hasActiveCooldown ? (
                            <span className="inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                              <Clock className="h-3 w-3" />
                              Cooldown until {formatDateTime(cooldownUntil)}
                            </span>
                          ) : null}
                        </div>

                        {canManageUsers ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setWhitelistTarget({
                                  userId: profileUser.id,
                                  label: targetLabel,
                                  whitelisted: !isWhitelisted,
                                })
                              }
                              className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-medium ${
                                isWhitelisted
                                  ? 'border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                                  : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                              }`}
                            >
                              {isWhitelisted ? (
                                <>
                                  <ShieldOff className="h-3 w-3" />
                                  <span>Remove Whitelist</span>
                                </>
                              ) : (
                                <>
                                  <ShieldCheck className="h-3 w-3" />
                                  <span>Mark Safe</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                setFreezeTarget({
                                  userId: profileUser.id,
                                  label: targetLabel,
                                  frozen: !isWithdrawalsFrozen,
                                  currentReason: frozenReason,
                                })
                              }
                              className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-medium ${
                                isWithdrawalsFrozen
                                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                                  : 'border-red-500/35 bg-red-500/10 text-red-300 hover:bg-red-500/20'
                              }`}
                            >
                              {isWithdrawalsFrozen ? (
                                <>
                                  <Unlock className="h-3 w-3" />
                                  <span>Unfreeze Withdrawals</span>
                                </>
                              ) : (
                                <>
                                  <Snowflake className="h-3 w-3" />
                                  <span>Freeze Withdrawals</span>
                                </>
                              )}
                            </button>

                            {hasActiveCooldown ? (
                              <button
                                type="button"
                                disabled={clearingCooldown}
                                onClick={() => void handleClearUserCooldown(profileUser.id)}
                                className="inline-flex items-center gap-1 rounded border border-sky-500/35 bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/20 disabled:opacity-50"
                              >
                                <Clock className="h-3 w-3" />
                                <span>{clearingCooldown ? 'Clearing...' : 'Clear Cooldown'}</span>
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>

                      {isWithdrawalsFrozen && frozenReason ? (
                        <div className="rounded border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-200">
                          <span className="font-semibold text-red-100">Freeze Reason: </span>
                          <span>{frozenReason}</span>
                        </div>
                      ) : null}

                      {rp ? (
                        <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-800/80 bg-[#0B1120] p-2.5 font-mono text-[11px]">
                          <div>
                            <span className="text-slate-400">VPN Strikes (7d): </span>
                            <span className="font-semibold text-sky-300">
                              {formatNumber(rp.vpn_strikes_7d ?? 0)}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400">Country Hops (7d): </span>
                            <span className="font-semibold text-amber-300">
                              {formatNumber(rp.country_hops_7d ?? 0)}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400">Offer Reversals (30d): </span>
                            <span className="font-semibold text-red-300">
                              {formatNumber(rp.reversals_30d ?? 0)}
                            </span>
                          </div>
                        </div>
                      ) : null}

                      {riskReasons.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {riskReasons.map((reason, idx) => (
                            <span
                              key={`profile-risk-${idx}`}
                              className="rounded border border-slate-700 bg-[#0B1120] px-2 py-0.5 text-[11px] text-slate-300"
                            >
                              {reason}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-500">
                          {rp
                            ? 'No active risk signals recorded on this profile.'
                            : 'Risk score telemetry has not been generated for this account yet.'}
                        </p>
                      )}

                      <div className="border-t border-slate-800/80 pt-3">
                        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          Recent Fraud Events ({fraudEvents.length})
                        </p>
                        {fraudEvents.length === 0 ? (
                          <p className="text-[11px] text-slate-500">
                            No recent fraud, VPN, or country-hopping events recorded.
                          </p>
                        ) : (
                          <div className="max-h-52 divide-y divide-slate-800/70 overflow-y-auto rounded-lg border border-slate-800 bg-[#0B1120]">
                            {fraudEvents.map((ev) => (
                              <div
                                key={ev.id}
                                className="flex flex-wrap items-start justify-between gap-2 px-3 py-2 text-[11px]"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono font-semibold text-slate-200">
                                      {ev.event_type}
                                    </span>
                                    {ev.context ? (
                                      <span className="rounded border border-slate-700 bg-[#060913] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                                        {ev.context}
                                      </span>
                                    ) : null}
                                    {ev.prev_country_code || ev.country_code ? (
                                      <span className="font-mono text-[10px] text-sky-300">
                                        {ev.prev_country_code
                                          ? `${getCountryFlag(ev.prev_country_code)} ${ev.prev_country_code} -> `
                                          : ''}
                                        {ev.country_code
                                          ? `${getCountryFlag(ev.country_code)} ${ev.country_code}`
                                          : ''}
                                      </span>
                                    ) : null}
                                    {typeof ev.risk_score === 'number' ? (
                                      <span className="font-mono text-[10px] text-amber-300">
                                        Score {ev.risk_score}
                                      </span>
                                    ) : null}
                                  </div>
                                  {ev.details ? (
                                    <p className="truncate font-mono text-[10px] text-slate-400">
                                      {typeof ev.details === 'string'
                                        ? ev.details
                                        : JSON.stringify(ev.details)}
                                    </p>
                                  ) : null}
                                </div>
                                <span className="font-mono text-[10px] tabular-nums text-slate-500 whitespace-nowrap">
                                  {formatDateTime(ev.created_at)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  {canManageUsers ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setRevokeTarget(profileUser);
                          setRevokeReason('');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        <span>Revoke Active JWT Sessions</span>
                      </button>

                      <button
                        type="button"
                        disabled={checkingChannels}
                        onClick={() => void handleVerifyChannels(profileUser.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/35 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/20 disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${checkingChannels ? 'animate-spin' : ''}`}
                        />
                        <span>
                          {checkingChannels ? 'Checking Telegram...' : 'Verify Telegram Channels'}
                        </span>
                      </button>
                    </div>
                  ) : (
                    <span />
                  )}

                  {canViewTransactions ? (
                    <Link
                      to={`/transactions?userId=${encodeURIComponent(profileUser.id)}`}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300"
                    >
                      <span>Open full ledger for this user</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  ) : null}
                </div>

                {channelError ? (
                  <div className="rounded-lg border border-red-500/35 bg-red-500/10 p-3 text-xs text-red-300">
                    {channelError}
                  </div>
                ) : null}

                {channelCheck && channelCheck.userId === profileUser.id ? (
                  <div className="space-y-3 rounded-lg border border-slate-800 bg-[#060913] p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-200">
                        Live Telegram Channel Membership Check
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">
                        Checked {formatDateTime(channelCheck.checkedAt)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0B1120] px-3 py-2">
                      <span className="text-slate-300">Required Platform Channel</span>
                      <div className="flex items-center gap-2">
                        {channelCheck.requiredChannel.isMember ? (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-300">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Member ({channelCheck.requiredChannel.status || 'member'})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-medium text-red-300">
                            <XCircle className="h-3.5 w-3.5" />
                            Not a Member (
                            {channelCheck.requiredChannel.error ||
                              channelCheck.requiredChannel.status ||
                              'left'}
                            )
                          </span>
                        )}
                      </div>
                    </div>

                    {channelCheck.taskChannels?.length > 0 ? (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-medium text-slate-400">
                          Auto-Join Task Channels ({channelCheck.taskChannels.length})
                        </p>
                        <div className="divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-[#0B1120]">
                          {channelCheck.taskChannels.map((tc) => (
                            <div
                              key={tc.submissionId}
                              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-medium text-slate-200">
                                  {tc.taskTitle || tc.taskId}
                                </p>
                                <p className="font-mono text-[10px] text-slate-400">
                                  Chat: {tc.chatId} · {formatDateTime(tc.submittedAt)}
                                </p>
                              </div>
                              {tc.isMember ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  {tc.status || 'Member'}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-300">
                                  <XCircle className="h-3.5 w-3.5" />
                                  {tc.error || tc.status || 'Not Member'}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        No recent auto-join Telegram task submissions found for this user.
                      </p>
                    )}
                  </div>
                ) : null}
              </div>
            ) : null}

            {detailTab === 'transactions' ? (
              detailData.transactions?.length ? (
                <div className="overflow-x-auto rounded-lg border border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 bg-[#060913] text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5">Type</th>
                        <th className="px-4 py-2.5">Description</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">Amount</th>
                        <th className="px-4 py-2.5 text-right">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {detailData.transactions.map((tx) => {
                        const typeMeta = getTransactionBadgeMeta(tx.type, tx.amount);
                        const absUsd = formatMicroUsd(Math.abs(tx.amount), 8);
                        const signedAmount = typeMeta.isOutflow ? `-${absUsd}` : `+${absUsd}`;
                        return (
                          <tr key={tx.id}>
                            <td className="px-4 py-2.5 text-slate-200">{typeMeta.label}</td>
                            <td className="max-w-xs px-4 py-2.5 text-slate-300">
                              <div className="truncate">
                                {tx.description || tx.reference || tx.reference_id || '—'}
                              </div>
                              {tx.reference || tx.reference_id ? (
                                <div className="mt-0.5">
                                  <EntityRefLink
                                    type="transaction"
                                    id={String(tx.reference || tx.reference_id)}
                                    hideTypePrefix
                                  />
                                </div>
                              ) : null}
                            </td>
                            <td className="px-4 py-2.5">
                              <StatusBadge status={tx.status || 'completed'} />
                            </td>
                            <td
                              className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums ${
                                typeMeta.isOutflow ? 'text-rose-400' : 'text-emerald-400'
                              }`}
                            >
                              {signedAmount}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-slate-400">
                              {formatDateTime(tx.created_at)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="py-8 text-center text-xs text-slate-400">
                  No recent transactions recorded for this user.
                </p>
              )
            ) : null}

            {detailTab === 'withdrawals' ? (
              detailData.withdrawals?.length ? (
                <div className="overflow-x-auto rounded-lg border border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 bg-[#060913] text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5">Method</th>
                        <th className="px-4 py-2.5">Destination</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">Amount</th>
                        <th className="px-4 py-2.5 text-right">Requested</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {detailData.withdrawals.map((w) => (
                        <tr key={w.id}>
                          <td className="px-4 py-2.5 font-mono uppercase text-slate-200">
                            {w.method}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-300">
                            <div>{truncateMiddle(w.destination_address ?? w.wallet_address)}</div>
                            <div className="mt-0.5">
                              <EntityRefLink type="withdrawal" id={w.id} hideTypePrefix />
                            </div>
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge status={w.status} />
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold text-slate-100">
                            {formatUsd(w.amount)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-400">
                            {formatDateTime(w.created_at ?? w.requested_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="py-8 text-center text-xs text-slate-400">
                  No withdrawals recorded for this user.
                </p>
              )
            ) : null}

            {detailTab === 'submissions' ? (
              detailData.submissions?.length ? (
                <div className="overflow-x-auto rounded-lg border border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 bg-[#060913] text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5">Task</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">Reward</th>
                        <th className="px-4 py-2.5 text-right">Submitted</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {detailData.submissions.map((s) => (
                        <tr key={s.id}>
                          <td className="px-4 py-2.5 text-slate-200">
                            <div>{s.task_title || s.task?.title || s.task_id}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                              {s.task_id ? <EntityRefLink type="task" id={s.task_id} /> : null}
                              <EntityRefLink type="submission" id={s.id} />
                            </div>
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge status={s.status} />
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold text-amber-300">
                            {formatCoins(
                              getTaskRewardCoins({
                                reward_coins: s.task_reward_coins ?? s.task?.reward_coins,
                                reward: s.task_reward ?? s.task?.reward ?? 0,
                              }),
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-400">
                            {formatDateTime(s.submitted_at ?? s.created_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="py-8 text-center text-xs text-slate-400">
                  No micro-task submissions recorded for this user.
                </p>
              )
            ) : null}

            {detailTab === 'offers' ? (
              detailData.offerCompletions?.length ? (
                <div className="overflow-x-auto rounded-lg border border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 bg-[#060913] text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5">Offer</th>
                        <th className="px-4 py-2.5">Provider</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">User Reward</th>
                        <th className="px-4 py-2.5 text-right">Completed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {detailData.offerCompletions.map((oc) => (
                        <tr key={oc.id}>
                          <td className="px-4 py-2.5 text-slate-200">
                            <div>{oc.offer_title || oc.offer_id || 'Offer Completion'}</div>
                            {oc.offer_id ? (
                              <div className="mt-0.5">
                                <EntityRefLink type="offer" id={oc.offer_id} />
                              </div>
                            ) : null}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-300">
                            {oc.provider_key}
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge status={oc.is_reversed ? 'reversed' : oc.status} />
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold text-amber-300">
                            {formatCoins(
                              oc.user_reward_coins ??
                                usdToCoins(oc.user_reward_usd ?? oc.user_reward ?? 0),
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-400">
                            {formatDateTime(oc.created_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="py-8 text-center text-xs text-slate-400">
                  No offerwall completions recorded for this user.
                </p>
              )
            ) : null}

            {detailTab === 'referrals' ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs text-slate-300">
                  <Users className="h-4 w-4 text-sky-400" />
                  <span>
                    Total Referred Users:{' '}
                    <span className="font-mono font-semibold text-slate-100">
                      {formatNumber(detailData.referralsCount ?? detailData.referrals?.length ?? 0)}
                    </span>
                  </span>
                </div>
                {detailData.referrals?.length ? (
                  <div className="overflow-x-auto rounded-lg border border-slate-800">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-800 bg-[#060913] text-slate-400">
                        <tr>
                          <th className="px-4 py-2.5">User</th>
                          <th className="px-4 py-2.5">Telegram ID</th>
                          <th className="px-4 py-2.5">Status</th>
                          <th className="px-4 py-2.5 text-right">Commission Earned</th>
                          <th className="px-4 py-2.5 text-right">Referred Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {detailData.referrals.map((refItem) => {
                          const referred = refItem.referred;
                          const label = referred?.username
                            ? `@${referred.username}`
                            : referred?.first_name ||
                              (referred?.id ?? refItem.referred_user_id).slice(0, 10);
                          return (
                            <tr key={refItem.id}>
                              <td className="px-4 py-2.5 text-slate-200">
                                <EntityRefLink
                                  type="user"
                                  id={referred?.id ?? refItem.referred_user_id}
                                  label={label}
                                  hideTypePrefix
                                />
                              </td>
                              <td className="px-4 py-2.5 font-mono text-slate-300">
                                {referred?.telegram_id ?? '—'}
                              </td>
                              <td className="px-4 py-2.5">
                                <StatusBadge status={referred?.status ?? 'active'} />
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-200">
                                <p>{formatMicroUsd(refItem.total_commission_earned ?? 0, 8)}</p>
                                <p className="text-[11px] text-amber-300/90">
                                  {formatCoins(usdToCoins(refItem.total_commission_earned ?? 0))}
                                </p>
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-slate-400">
                                {formatDateTime(refItem.created_at)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="py-6 text-center text-xs text-slate-400">
                    No referred users recorded yet.
                  </p>
                )}
              </div>
            ) : null}

            {detailTab === 'timeline' && canViewAuditLogs ? (
              <EntityTimelinePanel targetType="user" targetId={profileUser.id} />
            ) : null}

            {detailTab === 'notes' ? (
              <AdminNotesPanel targetType="user" targetId={profileUser.id} />
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Account Standing / Suspension Modal */}
      <Modal
        open={Boolean(statusTarget)}
        title="Update User Account Standing"
        subtitle={
          statusTarget
            ? `${statusTarget.username ? `@${statusTarget.username}` : statusTarget.first_name || statusTarget.id} · Current: ${statusTarget.status.replace('_', ' ')}`
            : undefined
        }
        onClose={() => {
          if (!updatingStatus) setStatusTarget(null);
        }}
        busy={updatingStatus}
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Target Account Standing
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'under_review', label: 'Under Review' },
                  { id: 'suspended', label: 'Suspended' },
                  { id: 'active', label: 'Active' },
                ] as { id: TargetStanding; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTargetStanding(opt.id)}
                  className={`h-9 rounded-lg border text-xs font-semibold transition-colors ${
                    targetStanding === opt.id
                      ? opt.id === 'active'
                        ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                        : opt.id === 'under_review'
                          ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                          : 'border-red-500/60 bg-red-500/15 text-red-300'
                      : 'border-slate-800 bg-[#060913] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {targetStanding === 'suspended' ? (
            <div className="space-y-3 rounded-lg border border-slate-800 bg-[#060913] p-3.5">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Suspension Mode
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSuspensionMode('temporary')}
                    className={`h-9 rounded-lg border text-xs font-semibold transition-colors ${
                      suspensionMode === 'temporary'
                        ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                        : 'border-slate-800 bg-[#0B1120] text-slate-400'
                    }`}
                  >
                    Temporary (Duration)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSuspensionMode('permanent')}
                    className={`h-9 rounded-lg border text-xs font-semibold transition-colors ${
                      suspensionMode === 'permanent'
                        ? 'border-red-500/60 bg-red-500/15 text-red-300'
                        : 'border-slate-800 bg-[#0B1120] text-slate-400'
                    }`}
                  >
                    Permanent Ban
                  </button>
                </div>
              </div>

              {suspensionMode === 'temporary' ? (
                <div>
                  <label
                    htmlFor="user-suspend-days"
                    className="mb-1.5 block text-xs font-medium text-slate-300"
                  >
                    Duration (Days)
                  </label>
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {['1', '3', '7', '14', '30'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setDurationDays(preset)}
                        className={`rounded border px-2.5 py-1 font-mono text-[11px] font-medium ${
                          durationDays === preset
                            ? 'border-blue-500 bg-blue-600/20 text-sky-300'
                            : 'border-slate-700 bg-[#0B1120] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {preset}d
                      </button>
                    ))}
                  </div>
                  <input
                    id="user-suspend-days"
                    type="number"
                    min="1"
                    max="3650"
                    value={durationDays}
                    onChange={(e) => setDurationDays(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          {targetStanding !== 'active' ? (
            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-[#060913] px-3.5 py-2.5 text-xs">
              <div>
                <p className="font-medium text-slate-200">Allow User Appeal Ticket</p>
                <p className="text-[11px] text-slate-400">
                  Permits user to submit an appeal referencing their #PV Case ID
                </p>
              </div>
              <input
                type="checkbox"
                checked={appealAllowed}
                onChange={(e) => setAppealAllowed(e.target.checked)}
                className="h-4 w-4 accent-blue-600"
              />
            </label>
          ) : null}

          <div>
            <label htmlFor="user-status-reason" className="mb-1.5 block text-xs font-medium text-slate-300">
              Mandatory Audit Reason <span className="text-red-400">*</span>
            </label>
            <textarea
              id="user-status-reason"
              rows={2}
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
              placeholder="Multi-account abuse, velocity anomaly, or compliance release"
              className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="user-status-notes" className="mb-1.5 block text-xs font-medium text-slate-300">
              Internal Suspension Notes (Optional)
            </label>
            <textarea
              id="user-status-notes"
              rows={2}
              value={statusNotes}
              onChange={(e) => setStatusNotes(e.target.value)}
              placeholder="Additional context for moderators and support agents"
              className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              disabled={updatingStatus}
              onClick={() => setStatusTarget(null)}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={updatingStatus}
              onClick={() => void handleToggleStatus()}
              className={`rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                targetStanding === 'active'
                  ? 'bg-emerald-600 hover:bg-emerald-500'
                  : targetStanding === 'under_review'
                    ? 'bg-amber-600 hover:bg-amber-500'
                    : 'bg-red-600 hover:bg-red-500'
              }`}
            >
              {updatingStatus
                ? 'Updating...'
                : targetStanding === 'active'
                  ? 'Confirm Activation'
                  : targetStanding === 'under_review'
                    ? 'Place Under Review'
                    : `Confirm ${suspensionMode === 'permanent' ? 'Permanent' : 'Temporary'} Suspension`}
            </button>
          </div>
        </div>
      </Modal>

      {/* Balance Adjustment Modal */}
      <Modal
        open={Boolean(balanceTarget)}
        title="Audited Balance Adjustment"
        subtitle={
          balanceTarget
            ? `Current wallet: ${formatUsd(balanceTarget.balance ?? balanceTarget.wallet_balance ?? 0)} (${formatCoins(usdToCoins(balanceTarget.balance ?? balanceTarget.wallet_balance ?? 0))}) · ${
                balanceTarget.username ? `@${balanceTarget.username}` : balanceTarget.id
              }`
            : undefined
        }
        onClose={() => setBalanceTarget(null)}
        busy={adjusting}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={confirmStep}
              onClick={() => setBalanceType('credit')}
              className={`h-10 rounded-lg border text-xs font-semibold transition-colors ${
                balanceType === 'credit'
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-800 bg-[#060913] text-slate-400'
              }`}
            >
              Credit (+ USD)
            </button>
            <button
              type="button"
              disabled={confirmStep}
              onClick={() => setBalanceType('deduct')}
              className={`h-10 rounded-lg border text-xs font-semibold transition-colors ${
                balanceType === 'deduct'
                  ? 'border-red-500/50 bg-red-500/15 text-red-300'
                  : 'border-slate-800 bg-[#060913] text-slate-400'
              }`}
            >
              Deduct (- USD)
            </button>
          </div>

          <div>
            <label htmlFor="bal-amount" className="mb-1 block text-xs font-medium text-slate-300">
              Amount (USD)
            </label>
            <input
              id="bal-amount"
              type="number"
              min="0.001"
              step="0.001"
              disabled={confirmStep}
              value={balanceAmount}
              onChange={(e) => {
                setBalanceAmount(e.target.value);
                setBalanceError(null);
              }}
              placeholder="5.00"
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-sm text-slate-100 disabled:opacity-60"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              1 USD = 1,000 Coins
              {balanceAmount.trim() !== '' && Number.parseFloat(balanceAmount) > 0
                ? ` · Eq: ${formatCoins(usdToCoins(balanceAmount))}`
                : ''}
            </p>
          </div>

          <div>
            <label htmlFor="bal-reason" className="mb-1 block text-xs font-medium text-slate-300">
              Mandatory Audit Reason
            </label>
            <textarea
              id="bal-reason"
              rows={2}
              disabled={confirmStep}
              value={balanceReason}
              onChange={(e) => {
                setBalanceReason(e.target.value);
                setBalanceError(null);
              }}
              placeholder="Manual compensation for ticket #1042"
              className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 disabled:opacity-60"
            />
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#060913] px-3 py-2 font-mono text-[11px] text-slate-400">
            Idempotency Key: {idempotencyKey}
          </div>

          {balanceError ? <p className="text-xs text-red-400">{balanceError}</p> : null}

          {confirmStep ? (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              Confirm {balanceType === 'credit' ? 'crediting' : 'deducting'}{' '}
              <span className="font-mono font-semibold">
                {formatUsd(balanceAmount)} ({formatCoins(usdToCoins(balanceAmount))})
              </span>
              ? This entry writes directly to the immutable ledger.
            </div>
          ) : null}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={adjusting}
              onClick={() => {
                if (confirmStep) setConfirmStep(false);
                else setBalanceTarget(null);
              }}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              {confirmStep ? 'Back' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={adjusting}
              onClick={() => void handleAdjustBalance()}
              className={`rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                balanceType === 'credit'
                  ? 'bg-emerald-600 hover:bg-emerald-500'
                  : 'bg-red-600 hover:bg-red-500'
              }`}
            >
              {adjusting
                ? 'Executing...'
                : confirmStep
                  ? `Execute ${balanceType === 'credit' ? 'Credit' : 'Deduction'}`
                  : 'Review Adjustment'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Force Session Revocation Modal */}
      <Modal
        open={Boolean(revokeTarget)}
        title="Revoke User JWT Sessions"
        subtitle={
          revokeTarget
            ? `${revokeTarget.username ? `@${revokeTarget.username}` : revokeTarget.first_name || revokeTarget.id}`
            : undefined
        }
        onClose={() => {
          if (!revokingSessions) {
            setRevokeTarget(null);
            setRevokeReason('');
          }
        }}
        busy={revokingSessions}
      >
        <form onSubmit={(e) => void handleRevokeSessions(e)} className="space-y-4">
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-200">
            This increments the user&apos;s <span className="font-mono">token_version</span> and
            immediately invalidates every active Telegram Mini App session token across all devices.
          </div>

          <div>
            <label
              htmlFor="revoke-sessions-reason"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Audit Reason (Optional)
            </label>
            <textarea
              id="revoke-sessions-reason"
              rows={2}
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              placeholder="Suspected compromised Telegram session or security escalation"
              className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              disabled={revokingSessions}
              onClick={() => {
                setRevokeTarget(null);
                setRevokeReason('');
              }}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={revokingSessions}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>{revokingSessions ? 'Revoking...' : 'Revoke All Sessions'}</span>
            </button>
          </div>
        </form>
      </Modal>

      <FraudUserActionModals
        whitelistTarget={whitelistTarget}
        freezeTarget={freezeTarget}
        busy={fraudActionBusy}
        onCloseWhitelist={() => setWhitelistTarget(null)}
        onCloseFreeze={() => setFreezeTarget(null)}
        onConfirmWhitelist={handleConfirmWhitelist}
        onConfirmFreeze={handleConfirmFreeze}
      />
    </div>
  );
}
