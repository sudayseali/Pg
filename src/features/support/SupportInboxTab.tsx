import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  Inbox,
  Search,
  Send,
  Trash2,
  User,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../lib/adminApi';
import { formatDateTime } from '../../lib/formatters';
import { useUrlState } from '../../hooks/useUrlState';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { Pagination } from '../../components/ui/Pagination';
import { Modal } from '../../components/ui/Modal';
import { TableSkeleton } from '../../components/ui/Skeletons';
import { EntityRefLink } from '../../components/ui/EntityRefLink';
import type { SupportMessage, SupportMessageStatus } from '../../types/admin';

type StatusFilter = 'all' | SupportMessageStatus;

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
const VALID_STATUS_FILTERS: StatusFilter[] = ['all', 'open', 'in_progress', 'resolved', 'closed'];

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

interface SupportInboxTabProps {
  refreshSignal: number;
  onOpenCountChange: (count: number) => void;
  onLoadingChange: (loading: boolean) => void;
}

export function SupportInboxTab({
  refreshSignal,
  onOpenCountChange,
  onLoadingChange,
}: SupportInboxTabProps) {
  const { openSupportCount, setOpenSupportCount } = useAuth();
  const { pushToast } = useToast();
  const { status: urlStatus, q: urlQuery, id: urlId, setParams, setId } = useUrlState();

  const initialStatus: StatusFilter = VALID_STATUS_FILTERS.includes(urlStatus as StatusFilter)
    ? (urlStatus as StatusFilter)
    : 'all';

  const [statusFilter, setStatusFilter] = useState<StatusFilter>(initialStatus);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchInput, setSearchInput] = useState(urlQuery || '');
  const [activeSearch, setActiveSearch] = useState(urlQuery || '');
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

  const [replyModalTarget, setReplyModalTarget] = useState<SupportMessage | null>(null);
  const [modalStatus, setModalStatus] = useState<SupportMessageStatus>('resolved');
  const [modalReply, setModalReply] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<SupportMessage | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const statusFilterRef = useRef<StatusFilter>(statusFilter);
  const selectedMsgIdRef = useRef<string | null>(selectedMsg?.id ?? null);

  useEffect(() => {
    statusFilterRef.current = statusFilter;
  }, [statusFilter]);

  useEffect(() => {
    selectedMsgIdRef.current = selectedMsg?.id ?? null;
  }, [selectedMsg]);

  useEffect(() => {
    const nextStatus: StatusFilter =
      urlStatus && VALID_STATUS_FILTERS.includes(urlStatus as StatusFilter)
        ? (urlStatus as StatusFilter)
        : 'all';
    if (nextStatus !== statusFilterRef.current) {
      setStatusFilter(nextStatus);
      setPage(1);
    }
  }, [urlStatus]);

  useEffect(() => {
    if (urlQuery !== activeSearch) {
      setSearchInput(urlQuery);
      setActiveSearch(urlQuery);
      setPage(1);
    }
  }, [urlQuery, activeSearch]);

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
    setLoading(true);
    onLoadingChange(true);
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
      onOpenCountChange(nextOpenCount);

      const prevSelectedId = selectedMsgIdRef.current;
      const deepLinked = urlId ? list.find((m) => m.id === urlId || m.case_id === urlId) : null;
      const nextSelected =
        deepLinked ??
        (prevSelectedId
          ? (list.find((m) => m.id === prevSelectedId) ?? list[0] ?? null)
          : (list[0] ?? null));
      selectedMsgIdRef.current = nextSelected?.id ?? null;
      setSelectedMsg(nextSelected);
      syncSelectedForm(nextSelected);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load support messages',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
      onLoadingChange(false);
    }
  }, [
    statusFilter,
    categoryFilter,
    activeSearch,
    page,
    urlId,
    pushToast,
    setOpenSupportCount,
    onOpenCountChange,
    onLoadingChange,
    syncSelectedForm,
  ]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages, refreshSignal]);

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

  function handleSelectMessage(msg: SupportMessage) {
    setSelectedMsg(msg);
    syncSelectedForm(msg);
    setId(msg.id);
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

  const selectedSender = selectedMsg ? getSenderMeta(selectedMsg) : null;

  return (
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
                  setParams({ status: tab.value === 'all' ? null : tab.value });
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  active ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-100'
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
              const next = searchInput.trim();
              setPage(1);
              setActiveSearch(next);
              setParams({ q: next || null });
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
                    setParams({ q: null });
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
              <p className="mt-3 text-sm font-medium text-slate-200">No support messages found</p>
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
                            <span className="font-mono text-xs text-sky-400">{sender.handle}</span>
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
                  <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400">
                    <span>Received {formatDateTime(selectedMsg.created_at)}</span>
                    <EntityRefLink type="support_message" id={selectedMsg.id} />
                  </div>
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
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-slate-400">
                  {selectedSender.telegramId ? (
                    <span>Telegram ID: {selectedSender.telegramId}</span>
                  ) : null}
                  {selectedMsg.user_id ? (
                    <EntityRefLink type="user" id={selectedMsg.user_id} />
                  ) : null}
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
    </>
  );
}
