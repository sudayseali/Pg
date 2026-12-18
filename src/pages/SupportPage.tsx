import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  ExternalLink,
  Inbox,
  Megaphone,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  Trash2,
  User,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { adminApi } from '../lib/adminApi';
import { hasPermission } from '../lib/rbac';
import { formatDateTime, formatNumber } from '../lib/formatters';
import { AccessDenied } from '../components/ui/AccessDenied';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Pagination } from '../components/ui/Pagination';
import { Modal } from '../components/ui/Modal';
import { TableSkeleton } from '../components/ui/Skeletons';
import type {
  AppUser,
  BroadcastTarget,
  SendAdminBroadcastResponse,
  SupportMessage,
  SupportMessageStatus,
} from '../types/admin';

type StatusFilter = 'all' | SupportMessageStatus;
type SupportViewTab = 'inbox' | 'broadcast';

const STATUS_TABS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
];

const DEFAULT_CATEGORIES: { value: string; label: string }[] = [
  { value: 'general', label: 'General' },
  { value: 'appeal', label: 'Appeals' },
  { value: 'withdrawal', label: 'Withdrawals' },
  { value: 'tasks', label: 'Tasks' },
  { value: 'offers', label: 'Offers' },
  { value: 'account', label: 'Account' },
  { value: 'bug', label: 'Bug Report' },
];

const CATEGORY_LABELS = new Map(DEFAULT_CATEGORIES.map((c) => [c.value, c.label]));

function formatSupportCategoryLabel(category?: string | null): string {
  const normalized = (category ?? '').trim().toLowerCase();
  if (!normalized) return 'General';
  return CATEGORY_LABELS.get(normalized) ?? category!.trim();
}

function getSenderMeta(msg: SupportMessage) {
  const username = msg.username || msg.user?.username || null;
  const firstName = msg.first_name || msg.user?.first_name || '';
  const lastName = msg.last_name || msg.user?.last_name || '';
  const fullName = `${firstName} ${lastName}`.trim();
  const telegramId = msg.telegram_id ?? msg.user?.telegram_id ?? null;

  const primaryName = fullName || (username ? `@${username}` : 'Telegram User');
  const handle = username ? `@${username}` : null;

  return {
    primaryName,
    handle,
    telegramId: telegramId !== null && telegramId !== undefined ? String(telegramId) : null,
  };
}

export function SupportPage() {
  const { admin, openSupportCount, setOpenSupportCount } = useAuth();
  const { pushToast } = useToast();

  const canAccess = hasPermission(admin?.role, 'manage_support');
  const canManageSettings = hasPermission(admin?.role, 'manage_settings');

  const [viewTab, setViewTab] = useState<SupportViewTab>('inbox');

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchInput, setSearchInput] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [page, setPage] = useState(1);
  const limit = 15;

  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [total, setTotal] = useState(0);
  const [openCount, setLocalOpenCount] = useState(openSupportCount);
  const [loading, setLoading] = useState(false);

  const [selectedMsg, setSelectedMsg] = useState<SupportMessage | null>(null);
  const [panelStatus, setPanelStatus] = useState<SupportMessageStatus>('in_progress');
  const [panelReply, setPanelReply] = useState('');
  const [panelError, setPanelError] = useState<string | null>(null);
  const [savingReply, setSavingReply] = useState(false);

  // Modal state for quick reply from list rows / mobile
  const [replyModalTarget, setReplyModalTarget] = useState<SupportMessage | null>(null);
  const [modalStatus, setModalStatus] = useState<SupportMessageStatus>('resolved');
  const [modalReply, setModalReply] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);

  // Delete confirmation modal state
  const [deleteTarget, setDeleteTarget] = useState<SupportMessage | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Broadcast Composer State (manage_settings only)
  const [broadcastTarget, setBroadcastTarget] = useState<BroadcastTarget>('all_users');
  const [broadcastUserId, setBroadcastUserId] = useState('');
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [broadcastSendTelegram, setBroadcastSendTelegram] = useState(true);
  const [broadcastError, setBroadcastError] = useState<string | null>(null);
  const [sendingBroadcast, setSendingBroadcast] = useState(false);
  const [confirmBroadcastOpen, setConfirmBroadcastOpen] = useState(false);
  const [lastBroadcastResult, setLastBroadcastResult] =
    useState<SendAdminBroadcastResponse | null>(null);

  // Optional user lookup helper for specific_user target
  const [userLookupQuery, setUserLookupQuery] = useState('');
  const [userLookupResults, setUserLookupResults] = useState<AppUser[]>([]);
  const [lookingUpUsers, setLookingUpUsers] = useState(false);

  const syncSelectedForm = useCallback((msg: SupportMessage | null) => {
    setPanelError(null);
    if (!msg) {
      setPanelStatus('in_progress');
      setPanelReply('');
      return;
    }
    setPanelStatus(msg.status === 'open' ? 'resolved' : msg.status);
    setPanelReply(msg.admin_reply ?? '');
  }, []);

  const loadMessages = useCallback(async () => {
    if (!canAccess) return;
    setLoading(true);
    try {
      const res = await adminApi.getSupportMessages({
        status: statusFilter,
        category: categoryFilter === 'all' ? undefined : categoryFilter,
        search: activeSearch.trim() || undefined,
        page,
        limit,
      });

      const list = res.messages ?? [];
      const nextOpenCount = typeof res.openCount === 'number' ? res.openCount : 0;
      setMessages(list);
      setTotal(res.total ?? list.length);
      setLocalOpenCount(nextOpenCount);
      setOpenSupportCount(nextOpenCount);

      setSelectedMsg((prev) => {
        const nextSelected = prev
          ? list.find((m) => m.id === prev.id) ?? list[0] ?? null
          : list[0] ?? null;
        syncSelectedForm(nextSelected);
        return nextSelected;
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load support messages',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [
    canAccess,
    statusFilter,
    categoryFilter,
    activeSearch,
    page,
    pushToast,
    setOpenSupportCount,
    syncSelectedForm,
  ]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  useEffect(() => {
    if (!canManageSettings && viewTab === 'broadcast') {
      setViewTab('inbox');
    }
  }, [canManageSettings, viewTab]);

  const categoryOptions = useMemo(() => {
    const map = new Map<string, string>(DEFAULT_CATEGORIES.map((c) => [c.value, c.label]));
    for (const msg of messages) {
      const raw = msg.category?.trim();
      if (!raw) continue;
      const lower = raw.toLowerCase();
      if (!map.has(lower)) {
        map.set(lower, raw);
      }
    }
    return Array.from(map.entries()).map(([value, label]) => ({ value, label }));
  }, [messages]);

  if (!canAccess) {
    return <AccessDenied role={admin?.role} required="Support Messages" />;
  }

  function handleSelectMessage(msg: SupportMessage) {
    setSelectedMsg(msg);
    syncSelectedForm(msg);
  }

  function openReplyModal(msg: SupportMessage) {
    setReplyModalTarget(msg);
    setModalStatus(msg.status === 'open' ? 'resolved' : msg.status);
    setModalReply(msg.admin_reply ?? '');
    setModalError(null);
  }

  async function submitReplyUpdate(params: {
    target: SupportMessage;
    nextStatus: SupportMessageStatus;
    replyText: string;
    fromModal: boolean;
  }) {
    if (savingReply) return;
    const trimmedReply = params.replyText.trim();
    const setErr = params.fromModal ? setModalError : setPanelError;

    if (!trimmedReply && params.nextStatus === params.target.status) {
      setErr('Enter a reply message or select a new ticket status before submitting.');
      return;
    }

    setErr(null);
    setSavingReply(true);
    try {
      const res = await adminApi.replySupportMessage({
        messageId: params.target.id,
        status: params.nextStatus,
        adminReply: trimmedReply,
      });

      const updated = res.message;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === params.target.id
            ? {
                ...m,
                ...(updated ?? {}),
                status: updated?.status ?? params.nextStatus,
                admin_reply: updated?.admin_reply ?? (trimmedReply || m.admin_reply),
                replied_at: updated?.replied_at ?? new Date().toISOString(),
              }
            : m,
        ),
      );

      if (params.fromModal) {
        setReplyModalTarget(null);
      }

      pushToast({
        variant: 'success',
        title: trimmedReply ? 'Reply sent via Telegram Bot' : 'Support status updated',
        description: trimmedReply
          ? `User notified and ticket marked ${params.nextStatus.replace('_', ' ')}.`
          : `Ticket status changed to ${params.nextStatus.replace('_', ' ')}.`,
      });

      await loadMessages();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to send support reply.';
      setErr(message);
      pushToast({
        variant: 'error',
        title: 'Support update failed',
        description: message,
      });
    } finally {
      setSavingReply(false);
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget || deletingId) return;
    const target = deleteTarget;
    setDeletingId(target.id);
    setDeleteError(null);
    try {
      await adminApi.deleteSupportMessage({ messageId: target.id });
      setMessages((prev) => prev.filter((item) => item.id !== target.id));
      if (selectedMsg?.id === target.id) {
        setSelectedMsg(null);
      }
      if (replyModalTarget?.id === target.id) {
        setReplyModalTarget(null);
      }
      setDeleteTarget(null);
      pushToast({
        variant: 'success',
        title: 'Support message deleted',
        description: target.subject || 'Ticket permanently removed.',
      });
      await loadMessages();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to delete support message.';
      setDeleteError(message);
      pushToast({
        variant: 'error',
        title: 'Failed to delete support message',
        description: message,
      });
    } finally {
      setDeletingId(null);
    }
  }

  function validateBroadcastForm(): string | null {
    const trimmedTitle = broadcastTitle.trim();
    const trimmedMessage = broadcastMessage.trim();
    const trimmedUserId = broadcastUserId.trim();

    if (trimmedTitle.length < 3 || trimmedTitle.length > 140) {
      return 'Broadcast title must be between 3 and 140 characters.';
    }
    if (trimmedMessage.length < 5 || trimmedMessage.length > 500) {
      return 'Broadcast message must be between 5 and 500 characters.';
    }
    if (broadcastTarget === 'specific_user') {
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          trimmedUserId,
        )
      ) {
        return 'Enter a valid User UUID for a targeted user broadcast.';
      }
    }
    return null;
  }

  async function executeBroadcastSend() {
    if (sendingBroadcast) return;
    const validationErr = validateBroadcastForm();
    if (validationErr) {
      setBroadcastError(validationErr);
      setConfirmBroadcastOpen(false);
      return;
    }

    setBroadcastError(null);
    setSendingBroadcast(true);
    try {
      const res = await adminApi.sendAdminBroadcast({
        target: broadcastTarget,
        userId: broadcastTarget === 'specific_user' ? broadcastUserId.trim() : undefined,
        title: broadcastTitle.trim(),
        message: broadcastMessage.trim(),
        sendTelegram: broadcastSendTelegram,
      });

      setLastBroadcastResult(res);
      setConfirmBroadcastOpen(false);
      setBroadcastTitle('');
      setBroadcastMessage('');
      if (broadcastTarget === 'specific_user') {
        setBroadcastUserId('');
      }
      pushToast({
        variant: 'success',
        title: 'Broadcast delivered',
        description: `Targeted ${formatNumber(res.totalTargeted)} recipient(s) · ${formatNumber(res.telegramDelivered)} Telegram deliveries.`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to deliver broadcast.';
      setBroadcastError(message);
      setConfirmBroadcastOpen(false);
      pushToast({
        variant: 'error',
        title: 'Broadcast failed',
        description: message,
      });
    } finally {
      setSendingBroadcast(false);
    }
  }

  function handleBroadcastSubmit(e: React.FormEvent) {
    e.preventDefault();
    const validationErr = validateBroadcastForm();
    if (validationErr) {
      setBroadcastError(validationErr);
      return;
    }
    setBroadcastError(null);

    if (broadcastTarget === 'all_users' || broadcastTarget === 'all_advertisers') {
      setConfirmBroadcastOpen(true);
      return;
    }

    void executeBroadcastSend();
  }

  async function handleLookupUsers(e: React.FormEvent) {
    e.preventDefault();
    const q = userLookupQuery.trim();
    if (!q || lookingUpUsers) return;
    setLookingUpUsers(true);
    try {
      const res = await adminApi.getUsers({
        page: 1,
        limit: 5,
        search: q,
        status: 'all',
      });
      setUserLookupResults(res.users ?? []);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'User lookup failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLookingUpUsers(false);
    }
  }

  const selectedSender = selectedMsg ? getSenderMeta(selectedMsg) : null;
  const effectiveTab: SupportViewTab = canManageSettings ? viewTab : 'inbox';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-blue-500/30 bg-blue-600/15 text-sky-400">
            {effectiveTab === 'broadcast' ? (
              <Megaphone className="h-5 w-5" aria-hidden="true" />
            ) : (
              <MessageSquare className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-slate-100">
                {effectiveTab === 'broadcast'
                  ? 'Announcements & Broadcasts'
                  : 'Support Messages'}
              </h1>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums ${
                  openCount > 0
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                    : 'border-slate-700 bg-slate-800/70 text-slate-300'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    openCount > 0 ? 'bg-amber-400' : 'bg-slate-500'
                  }`}
                />
                <span>{formatNumber(openCount)} Open</span>
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-400">
              {effectiveTab === 'broadcast'
                ? 'Send platform announcements to workers or advertisers with optional Telegram Bot push delivery.'
                : 'Private inbox for Telegram user support requests. Replies automatically deliver via the Payvora Telegram Bot.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canManageSettings ? (
            <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0B1120] p-1">
              <button
                type="button"
                onClick={() => setViewTab('inbox')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  effectiveTab === 'inbox'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Inbox className="h-3.5 w-3.5" />
                <span>Support Inbox</span>
              </button>
              <button
                type="button"
                onClick={() => setViewTab('broadcast')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  effectiveTab === 'broadcast'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Megaphone className="h-3.5 w-3.5" />
                <span>Announcements / Broadcast</span>
              </button>
            </div>
          ) : null}

          {effectiveTab === 'inbox' ? (
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadMessages()}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-700 bg-[#0B1120] px-3.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-600 hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh Inbox</span>
            </button>
          ) : null}
        </div>
      </div>

      {effectiveTab === 'broadcast' && canManageSettings ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Broadcast Composer Card */}
          <form
            onSubmit={handleBroadcastSubmit}
            className="fintech-card space-y-5 rounded-xl p-6 lg:col-span-7"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-800/80 pb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-100">Compose Announcement</h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Stores in-app notifications and optionally dispatches Telegram messages.
                </p>
              </div>
              <span className="rounded border border-blue-500/30 bg-blue-500/10 px-2.5 py-1 font-mono text-[11px] font-medium text-sky-300">
                Admin Broadcast
              </span>
            </div>

            <div>
              <label className="mb-2 block text-xs font-medium text-slate-300">
                Audience Target
              </label>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {[
                  {
                    id: 'all_users' as const,
                    label: 'All Users',
                    desc: 'Every active worker account',
                    icon: Users,
                  },
                  {
                    id: 'specific_user' as const,
                    label: 'Specific User',
                    desc: 'Single user by UUID',
                    icon: User,
                  },
                  {
                    id: 'all_advertisers' as const,
                    label: 'All Advertisers',
                    desc: 'Every Advertiser Bot partner',
                    icon: Bot,
                  },
                ].map((opt) => {
                  const Icon = opt.icon;
                  const active = broadcastTarget === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setBroadcastTarget(opt.id);
                        if (broadcastError) setBroadcastError(null);
                      }}
                      className={`rounded-lg border p-3 text-left transition-colors ${
                        active
                          ? 'border-blue-500 bg-blue-600/15 text-slate-100'
                          : 'border-slate-800 bg-[#060913] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <Icon className={`h-3.5 w-3.5 ${active ? 'text-sky-400' : 'text-slate-500'}`} />
                        <span>{opt.label}</span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-400">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {broadcastTarget === 'specific_user' ? (
              <div className="space-y-2 rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                <label
                  htmlFor="broadcast-user-uuid"
                  className="block text-xs font-medium text-slate-300"
                >
                  Target User UUID <span className="text-red-400">*</span>
                </label>
                <input
                  id="broadcast-user-uuid"
                  type="text"
                  required
                  value={broadcastUserId}
                  onChange={(e) => {
                    setBroadcastUserId(e.target.value);
                    if (broadcastError) setBroadcastError(null);
                  }}
                  placeholder="00000000-0000-0000-0000-000000000000"
                  className="h-10 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
                <p className="text-[11px] text-slate-500">
                  Paste the user&apos;s UUID directly or search by @username / Telegram ID on the
                  right to auto-fill.
                </p>
              </div>
            ) : null}

            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <label htmlFor="broadcast-title" className="font-medium text-slate-300">
                  Announcement Title <span className="text-red-400">*</span>
                </label>
                <span className="font-mono text-[11px] text-slate-500">
                  {broadcastTitle.trim().length} / 140
                </span>
              </div>
              <input
                id="broadcast-title"
                type="text"
                required
                minLength={3}
                maxLength={140}
                value={broadcastTitle}
                onChange={(e) => {
                  setBroadcastTitle(e.target.value);
                  if (broadcastError) setBroadcastError(null);
                }}
                placeholder="e.g. Weekend 2x Task Rewards Live!"
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <label htmlFor="broadcast-message" className="font-medium text-slate-300">
                  Message Body <span className="text-red-400">*</span>
                </label>
                <span className="font-mono text-[11px] text-slate-500">
                  {broadcastMessage.trim().length} / 500
                </span>
              </div>
              <textarea
                id="broadcast-message"
                required
                rows={5}
                minLength={5}
                maxLength={500}
                value={broadcastMessage}
                onChange={(e) => {
                  setBroadcastMessage(e.target.value);
                  if (broadcastError) setBroadcastError(null);
                }}
                placeholder="Write a clear announcement (5–500 characters)..."
                className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-[#060913] px-4 py-3 text-xs">
              <div>
                <p className="font-medium text-slate-200">Deliver via Telegram Bot</p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Also send direct push notification through the Payvora Telegram Bot.
                </p>
              </div>
              <input
                type="checkbox"
                checked={broadcastSendTelegram}
                onChange={(e) => setBroadcastSendTelegram(e.target.checked)}
                className="h-4 w-4 accent-blue-600"
              />
            </label>

            {broadcastError ? (
              <div className="rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-300">
                {broadcastError}
              </div>
            ) : null}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={sendingBroadcast}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-5 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                <span>
                  {sendingBroadcast
                    ? 'Sending Broadcast...'
                    : broadcastTarget === 'specific_user'
                      ? 'Send Targeted Message'
                      : 'Review & Broadcast'}
                </span>
              </button>
            </div>
          </form>

          {/* Right Column: Delivery Summary + User UUID Lookup */}
          <div className="space-y-6 lg:col-span-5">
            {lastBroadcastResult ? (
              <div className="fintech-card rounded-xl border-emerald-500/30 p-5">
                <div className="flex items-center gap-2 text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  <h3 className="text-sm font-semibold">Latest Broadcast Delivery Summary</h3>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-3">
                    <p className="text-[11px] text-slate-400">Targeted</p>
                    <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-100">
                      {formatNumber(lastBroadcastResult.totalTargeted)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-3">
                    <p className="text-[11px] text-slate-400">Stored In-App</p>
                    <p className="mt-1 font-mono text-lg font-bold tabular-nums text-sky-300">
                      {formatNumber(lastBroadcastResult.notificationsStored)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-3">
                    <p className="text-[11px] text-slate-400">Telegram Sent</p>
                    <p className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-300">
                      {formatNumber(lastBroadcastResult.telegramDelivered)}
                    </p>
                  </div>
                </div>
              </div>
            ) : null}

            <div className="fintech-card rounded-xl p-5">
              <h3 className="text-sm font-semibold text-slate-100">Quick User UUID Lookup</h3>
              <p className="mt-1 text-xs text-slate-400">
                Search by @username or Telegram ID when targeting a specific user.
              </p>

              <form onSubmit={(e) => void handleLookupUsers(e)} className="mt-3 flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={userLookupQuery}
                    onChange={(e) => setUserLookupQuery(e.target.value)}
                    placeholder="@username or Telegram ID..."
                    className="h-9 w-full rounded-lg border border-slate-800 bg-[#060913] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={lookingUpUsers}
                  className="h-9 rounded-lg border border-slate-700 bg-slate-800/80 px-3 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                >
                  {lookingUpUsers ? '...' : 'Find'}
                </button>
              </form>

              {userLookupResults.length > 0 ? (
                <div className="mt-3 divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-[#060913]">
                  {userLookupResults.map((u) => (
                    <div
                      key={u.id}
                      className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-100">
                          {u.username ? `@${u.username}` : u.first_name || 'Telegram User'}
                        </p>
                        <p className="truncate font-mono text-[10px] text-slate-400">{u.id}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setBroadcastTarget('specific_user');
                          setBroadcastUserId(u.id);
                          setBroadcastError(null);
                        }}
                        className="shrink-0 rounded border border-blue-500/35 bg-blue-500/10 px-2.5 py-1 text-[11px] font-medium text-blue-300 hover:bg-blue-500/20"
                      >
                        Select
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Filters Toolbar */}
          <div className="fintech-card flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5">
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#060913] p-1">
              {STATUS_TABS.map((tab) => {
                const active = statusFilter === tab.value;
                return (
                  <button
                    key={tab.value}
                    type="button"
                    onClick={() => {
                      setStatusFilter(tab.value);
                      setPage(1);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.value === 'open' && openCount > 0 ? (
                      <span
                        className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums ${
                          active ? 'bg-white/20 text-white' : 'bg-amber-500/90 text-slate-950'
                        }`}
                      >
                        {openCount}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <select
                aria-label="Filter by support category"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(1);
                }}
                className="h-9 rounded-lg border border-slate-800 bg-[#060913] px-3 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
              >
                <option value="all">All Categories</option>
                {categoryOptions.map((cat) => (
                  <option key={cat.value} value={cat.value}>
                    {cat.label}
                  </option>
                ))}
              </select>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setPage(1);
                  setActiveSearch(searchInput.trim());
                }}
                className="flex items-center gap-2"
              >
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    aria-label="Search support messages"
                    value={searchInput}
                    onChange={(e) => {
                      const next = e.target.value;
                      setSearchInput(next);
                      if (!next.trim() && activeSearch) {
                        setActiveSearch('');
                        setPage(1);
                      }
                    }}
                    placeholder="Search user, TG ID, #PV-..., subject..."
                    className="h-9 w-56 rounded-lg border border-slate-800 bg-[#060913] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="h-9 rounded-lg border border-slate-700 bg-slate-800/80 px-3 text-xs font-medium text-slate-200 hover:bg-slate-700"
                >
                  Search
                </button>
              </form>
            </div>
          </div>

          {/* Split Inbox View */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left Column: Message Queue */}
            <div className="fintech-card overflow-hidden rounded-xl lg:col-span-7">
              {loading ? (
                <TableSkeleton rows={6} cols={4} />
              ) : messages.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full border border-slate-800 bg-[#060913] text-slate-400">
                    <Inbox className="h-5 w-5" />
                  </div>
                  <p className="mt-3 text-sm font-medium text-slate-200">
                    No support messages found
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Try clearing your filters or switching status tabs.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-800/60">
                  {messages.map((msg) => {
                    const isSelected = selectedMsg?.id === msg.id;
                    const sender = getSenderMeta(msg);
                    return (
                      <div
                        key={msg.id}
                        className={`group transition-colors ${
                          isSelected ? 'bg-blue-600/10' : 'hover:bg-slate-800/35'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3 px-5 py-4">
                          <button
                            type="button"
                            onClick={() => handleSelectMessage(msg)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-slate-100">
                                {sender.primaryName}
                              </span>
                              {sender.handle && sender.handle !== sender.primaryName ? (
                                <span className="font-mono text-xs text-sky-400">
                                  {sender.handle}
                                </span>
                              ) : null}
                              {sender.telegramId ? (
                                <span className="rounded bg-slate-800/90 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                                  TG: {sender.telegramId}
                                </span>
                              ) : null}
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-2">
                              <span className="rounded border border-slate-700/80 bg-[#060913] px-2 py-0.5 text-[11px] font-medium text-slate-300">
                                {formatSupportCategoryLabel(msg.category)}
                              </span>
                              {msg.case_id ? (
                                <span className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-300">
                                  {msg.case_id.startsWith('#') ? msg.case_id : `#${msg.case_id}`}
                                </span>
                              ) : null}
                              <p className="truncate text-sm font-medium text-slate-200">
                                {msg.subject || 'Support Inquiry'}
                              </p>
                            </div>

                            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-400">
                              {msg.message}
                            </p>

                            <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                                <Clock className="h-3 w-3" />
                                {formatDateTime(msg.created_at)}
                              </span>
                              {msg.admin_reply ? (
                                <span className="inline-flex items-center gap-1 text-emerald-400">
                                  <CheckCircle2 className="h-3 w-3" />
                                  Replied
                                </span>
                              ) : null}
                            </div>
                          </button>

                          <div className="flex shrink-0 flex-col items-end gap-2">
                            <StatusBadge status={msg.status} />
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openReplyModal(msg)}
                                title="Reply & update status"
                                className="inline-flex items-center gap-1 rounded border border-blue-500/35 bg-blue-500/10 px-2 py-1 text-[11px] font-medium text-blue-300 transition-colors hover:bg-blue-500/20"
                              >
                                <Send className="h-3 w-3" />
                                <span>Reply</span>
                              </button>
                              <button
                                type="button"
                                disabled={deletingId === msg.id}
                                onClick={() => {
                                  setDeleteError(null);
                                  setDeleteTarget(msg);
                                }}
                                title="Delete support message"
                                className="inline-flex items-center gap-1 rounded border border-red-500/35 bg-red-500/10 px-2 py-1 text-[11px] font-medium text-red-300 transition-colors hover:bg-red-500/20 disabled:opacity-50"
                              >
                                <Trash2 className="h-3 w-3" />
                                <span>Delete</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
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

            {/* Right Column: Ticket Detail & Reply Panel */}
            <div className="fintech-card rounded-xl p-5 lg:col-span-5">
              {selectedMsg && selectedSender ? (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3 border-b border-slate-800/80 pb-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded border border-slate-700/80 bg-[#060913] px-2 py-0.5 text-[11px] font-medium text-slate-300">
                          {formatSupportCategoryLabel(selectedMsg.category)}
                        </span>
                        {selectedMsg.case_id ? (
                          <span className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-300">
                            {selectedMsg.case_id.startsWith('#')
                              ? selectedMsg.case_id
                              : `#${selectedMsg.case_id}`}
                          </span>
                        ) : null}
                        <StatusBadge status={selectedMsg.status} />
                      </div>
                      <h2 className="mt-2 text-base font-semibold text-slate-100">
                        {selectedMsg.subject || 'Support Inquiry'}
                      </h2>
                      <p className="mt-1 font-mono text-[11px] text-slate-400">
                        Received {formatDateTime(selectedMsg.created_at)}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={deletingId === selectedMsg.id}
                      onClick={() => {
                        setDeleteError(null);
                        setDeleteTarget(selectedMsg);
                      }}
                      title="Delete support message"
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-red-500/35 bg-red-500/10 px-2.5 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>

                  {/* Sender Identity Card */}
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-slate-300">
                        <User className="h-3.5 w-3.5 text-sky-400" />
                        <span className="font-semibold text-slate-100">
                          {selectedSender.primaryName}
                        </span>
                        {selectedSender.handle && selectedSender.handle !== selectedSender.primaryName ? (
                          <span className="font-mono text-sky-400">{selectedSender.handle}</span>
                        ) : null}
                      </div>

                      {selectedSender.telegramId || selectedMsg.user_id ? (
                        <Link
                          to={`/users?q=${encodeURIComponent(selectedSender.telegramId ?? selectedMsg.user_id ?? '')}`}
                          className="inline-flex items-center gap-1 rounded border border-blue-500/35 bg-blue-500/10 px-2 py-1 text-[11px] font-medium text-sky-300 hover:bg-blue-500/20"
                        >
                          <span>Open in Users</span>
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      ) : null}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-slate-400">
                      {selectedSender.telegramId ? (
                        <span>Telegram ID: {selectedSender.telegramId}</span>
                      ) : null}
                      {selectedMsg.user_id ? <span>User ID: {selectedMsg.user_id}</span> : null}
                    </div>
                  </div>

                  {/* Message Body */}
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-4">
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      User Message
                    </p>
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-200">
                      {selectedMsg.message}
                    </p>
                  </div>

                  {/* Previous Reply if present */}
                  {selectedMsg.admin_reply ? (
                    <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3.5 text-xs">
                      <div className="flex items-center justify-between gap-2 text-emerald-300">
                        <span className="font-semibold">Latest Admin Reply</span>
                        {selectedMsg.replied_at ? (
                          <span className="font-mono text-[11px] text-emerald-300/80">
                            {formatDateTime(selectedMsg.replied_at)}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1.5 whitespace-pre-wrap break-words text-slate-200">
                        {selectedMsg.admin_reply}
                      </p>
                    </div>
                  ) : null}

                  {/* Inline Reply & Status Update Form */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void submitReplyUpdate({
                        target: selectedMsg,
                        nextStatus: panelStatus,
                        replyText: panelReply,
                        fromModal: false,
                      });
                    }}
                    className="space-y-3 border-t border-slate-800/80 pt-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="panel-support-status"
                        className="text-xs font-medium text-slate-300"
                      >
                        Ticket Status
                      </label>
                      <span className="inline-flex items-center gap-1 text-[11px] text-sky-400">
                        <Bot className="h-3 w-3" />
                        Auto-notifies user via Telegram
                      </span>
                    </div>

                    <select
                      id="panel-support-status"
                      value={panelStatus}
                      onChange={(e) => setPanelStatus(e.target.value as SupportMessageStatus)}
                      className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
                    >
                      <option value="open">Open</option>
                      <option value="in_progress">In Progress</option>
                      <option value="resolved">Resolved</option>
                      <option value="closed">Closed</option>
                    </select>

                    <div>
                      <label
                        htmlFor="panel-support-reply"
                        className="mb-1.5 block text-xs font-medium text-slate-300"
                      >
                        Reply to User (sent via Telegram Bot)
                      </label>
                      <textarea
                        id="panel-support-reply"
                        rows={4}
                        value={panelReply}
                        onChange={(e) => {
                          setPanelReply(e.target.value);
                          if (panelError) setPanelError(null);
                        }}
                        placeholder="Write a clear response for the user..."
                        className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                      />
                    </div>

                    {panelError ? (
                      <div className="rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-300">
                        {panelError}
                      </div>
                    ) : null}

                    <button
                      type="submit"
                      disabled={savingReply}
                      className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{savingReply ? 'Sending Reply...' : 'Send Reply & Update Status'}</span>
                    </button>
                  </form>
                </div>
              ) : (
                <div className="py-20 text-center text-sm text-slate-500">
                  Select a support message from the inbox to inspect details and reply.
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* Broadcast Mass-Send Confirmation Modal */}
      <Modal
        open={confirmBroadcastOpen}
        title="Confirm Mass Broadcast"
        subtitle={
          broadcastTarget === 'all_users'
            ? 'Recipients: All Active Users'
            : 'Recipients: All Advertisers'
        }
        onClose={() => {
          if (!sendingBroadcast) setConfirmBroadcastOpen(false);
        }}
        busy={sendingBroadcast}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-100">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div>
                <p className="font-semibold">
                  Send this announcement to{' '}
                  {broadcastTarget === 'all_users' ? 'every user' : 'every advertiser'}?
                </p>
                <p className="mt-1 text-amber-200/80">
                  {broadcastSendTelegram
                    ? 'Notifications will be saved in-app and pushed via Telegram Bot.'
                    : 'Notifications will be saved in-app only (Telegram push disabled).'}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5 text-xs">
            <p className="font-semibold text-slate-100">{broadcastTitle.trim()}</p>
            <p className="mt-1.5 whitespace-pre-wrap break-words text-slate-300">
              {broadcastMessage.trim()}
            </p>
          </div>

          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              disabled={sendingBroadcast}
              onClick={() => setConfirmBroadcastOpen(false)}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={sendingBroadcast}
              onClick={() => void executeBroadcastSend()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{sendingBroadcast ? 'Broadcasting...' : 'Confirm & Send Now'}</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* Reply & Status Update Modal */}
      <Modal
        open={Boolean(replyModalTarget)}
        title="Reply & Update Support Ticket"
        subtitle={
          replyModalTarget
            ? `${getSenderMeta(replyModalTarget).primaryName} · ${replyModalTarget.subject}`
            : undefined
        }
        onClose={() => {
          if (!savingReply) {
            setReplyModalTarget(null);
            setModalError(null);
          }
        }}
        busy={savingReply}
      >
        {replyModalTarget ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitReplyUpdate({
                target: replyModalTarget,
                nextStatus: modalStatus,
                replyText: modalReply,
                fromModal: true,
              });
            }}
            className="space-y-4"
          >
            <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 text-slate-400">
                <span>
                  Sender:{' '}
                  <span className="font-semibold text-slate-200">
                    {getSenderMeta(replyModalTarget).primaryName}
                  </span>
                  {getSenderMeta(replyModalTarget).handle
                    ? ` (${getSenderMeta(replyModalTarget).handle})`
                    : ''}
                </span>
                {getSenderMeta(replyModalTarget).telegramId ? (
                  <span className="font-mono">
                    TG ID: {getSenderMeta(replyModalTarget).telegramId}
                  </span>
                ) : null}
              </div>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-200">
                {replyModalTarget.message}
              </p>
            </div>

            <div>
              <label
                htmlFor="modal-support-status"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Status
              </label>
              <select
                id="modal-support-status"
                value={modalStatus}
                onChange={(e) => setModalStatus(e.target.value as SupportMessageStatus)}
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
              >
                <option value="open">Open</option>
                <option value="in_progress">In Progress</option>
                <option value="resolved">Resolved</option>
                <option value="closed">Closed</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="modal-support-reply"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Admin Reply (delivered via Telegram Bot)
              </label>
              <textarea
                id="modal-support-reply"
                rows={4}
                value={modalReply}
                onChange={(e) => {
                  setModalReply(e.target.value);
                  if (modalError) setModalError(null);
                }}
                placeholder="Write your response to the user..."
                className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            {modalError ? (
              <div className="rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-300">
                {modalError}
              </div>
            ) : null}

            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                disabled={savingReply}
                onClick={() => {
                  setReplyModalTarget(null);
                  setModalError(null);
                }}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingReply}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{savingReply ? 'Sending...' : 'Send Reply & Save'}</span>
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        title="Delete Support Message"
        subtitle={deleteTarget?.subject || 'Support Ticket'}
        onClose={() => {
          if (!deletingId) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
        busy={Boolean(deletingId)}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-xs leading-relaxed text-red-200">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              <div>
                <p className="font-semibold text-red-100">
                  Permanently delete this support message?
                </p>
                <p className="mt-1 text-red-200/90">
                  This removes the user&apos;s inquiry and any saved admin reply from the inbox.
                  This action cannot be undone.
                </p>
              </div>
            </div>
          </div>

          {deleteError ? (
            <div className="rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-300">
              {deleteError}
            </div>
          ) : null}

          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              disabled={Boolean(deletingId)}
              onClick={() => {
                setDeleteTarget(null);
                setDeleteError(null);
              }}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={Boolean(deletingId)}
              onClick={() => void handleDeleteConfirm()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-500 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{deletingId ? 'Deleting...' : 'Delete Permanently'}</span>
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
