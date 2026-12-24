import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  ExternalLink,
  Image as ImageIcon,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../lib/adminApi';
import {
  formatCoins,
  formatDateTime,
  isAdvertiserTask,
  isImageUrl,
  isSafeHttpUrl,
  MAX_BATCH_REJECT_IDS,
  parseAutoTelegramProof,
  validateBatchRejectSelection,
} from '../../lib/formatters';
import { EntityRefLink } from '../../components/ui/EntityRefLink';
import { Modal } from '../../components/ui/Modal';
import { Pagination } from '../../components/ui/Pagination';
import { TableSkeleton } from '../../components/ui/Skeletons';
import { StatusBadge } from '../../components/ui/StatusBadge';
import type { TaskSubmission } from '../../types/admin';

type SubmissionFilter = 'pending' | 'approved' | 'rejected' | 'all';

const SUBMISSION_FILTERS: SubmissionFilter[] = ['pending', 'approved', 'rejected', 'all'];

function isValidSubmissionFilter(value: string): value is SubmissionFilter {
  return SUBMISSION_FILTERS.includes(value as SubmissionFilter);
}

interface TaskSubmissionsTabProps {
  canReviewSubmissions: boolean;
  urlStatus: string;
  onStatusChange: (status: string) => void;
  urlQuery: string;
  onQueryChange: (q: string) => void;
  focusId: string;
  onClearFocusId: () => void;
  taskFilter: { id: string; title?: string } | null;
  onClearTaskFilter: () => void;
}

export function TaskSubmissionsTab({
  canReviewSubmissions,
  urlStatus,
  onStatusChange,
  urlQuery,
  onQueryChange,
  focusId,
  onClearFocusId,
  taskFilter,
  onClearTaskFilter,
}: TaskSubmissionsTabProps) {
  const { refreshAdminData } = useAuth();
  const { pushToast } = useToast();

  const subFilter: SubmissionFilter = isValidSubmissionFilter(urlStatus) ? urlStatus : 'pending';

  const [subOnlyDuplicates, setSubOnlyDuplicates] = useState(false);
  const [subSearchInput, setSubSearchInput] = useState(urlQuery);
  const [subSearch, setSubSearch] = useState(urlQuery);
  const [subPage, setSubPage] = useState(1);
  const subLimit = 15;
  const [submissions, setSubmissions] = useState<TaskSubmission[]>([]);
  const [subTotal, setSubTotal] = useState(0);
  const [subsLoading, setSubsLoading] = useState(false);
  const [selectedSub, setSelectedSub] = useState<TaskSubmission | null>(null);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [brokenImgIds, setBrokenImgIds] = useState<Record<string, boolean>>({});
  const [selectedBatchIds, setSelectedBatchIds] = useState<string[]>([]);
  const [batchRejectOpen, setBatchRejectOpen] = useState(false);
  const [batchRejectReason, setBatchRejectReason] = useState('');
  const [batchRejectError, setBatchRejectError] = useState<string | null>(null);
  const [batchRejecting, setBatchRejecting] = useState(false);

  useEffect(() => {
    setSubSearchInput(urlQuery);
    setSubSearch(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = subSearchInput.trim();
      setSubSearch((prev) => {
        if (prev === next) return prev;
        setSubPage(1);
        setSelectedBatchIds([]);
        onQueryChange(next);
        return next;
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [subSearchInput, onQueryChange]);

  const loadSubmissions = useCallback(async () => {
    if (!canReviewSubmissions) return;
    setSubsLoading(true);
    try {
      const res = await adminApi.getSubmissions({
        status: subFilter,
        page: subPage,
        limit: subLimit,
        onlyDuplicates: subOnlyDuplicates || undefined,
        taskId: taskFilter?.id || undefined,
        search: subSearch || undefined,
      });
      const list = res.submissions ?? [];
      setSubmissions(list);
      setSubTotal(res.total ?? 0);
      setSelectedBatchIds((prev) =>
        prev.filter((id) =>
          list.some((s) => s.id === id && s.status === 'pending' && !isAdvertiserTask(s.task)),
        ),
      );
      if (list.length > 0) {
        setSelectedSub((prev) => {
          if (focusId) {
            const focused = list.find((s) => s.id === focusId);
            if (focused) return focused;
          }
          return list.find((s) => s.id === prev?.id) ?? list[0];
        });
      } else {
        setSelectedSub(null);
      }
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load submissions',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubsLoading(false);
    }
  }, [
    canReviewSubmissions,
    subFilter,
    subPage,
    subOnlyDuplicates,
    taskFilter?.id,
    subSearch,
    focusId,
    pushToast,
  ]);

  useEffect(() => {
    void loadSubmissions();
  }, [loadSubmissions]);

  const submitReviewDecision = useCallback(
    async (decision: 'approved' | 'rejected') => {
      if (!selectedSub || reviewing || isAdvertiserTask(selectedSub.task)) return;
      if (selectedSub.status !== 'pending') return;
      setReviewing(true);
      try {
        await adminApi.reviewSubmission({
          submissionId: selectedSub.id,
          decision,
          comment: reviewComment.trim() || undefined,
        });
        pushToast({
          variant: 'success',
          title: decision === 'approved' ? 'Submission approved' : 'Submission rejected',
          description:
            decision === 'approved'
              ? 'User credited (+10% referrer commission applied) and notified via Telegram.'
              : 'User notified via Telegram.',
        });
        setReviewComment('');
        await Promise.all([loadSubmissions(), refreshAdminData()]);
      } catch (err) {
        pushToast({
          variant: 'error',
          title: 'Review failed',
          description: err instanceof Error ? err.message : undefined,
        });
      } finally {
        setReviewing(false);
      }
    },
    [selectedSub, reviewing, reviewComment, pushToast, loadSubmissions, refreshAdminData],
  );

  useEffect(() => {
    if (!canReviewSubmissions || submissions.length === 0 || batchRejectOpen) {
      return;
    }

    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const currentIdx = selectedSub
          ? submissions.findIndex((item) => item.id === selectedSub.id)
          : -1;
        const nextIdx =
          e.key === 'ArrowDown'
            ? currentIdx < 0
              ? 0
              : Math.min(submissions.length - 1, currentIdx + 1)
            : currentIdx <= 0
              ? 0
              : currentIdx - 1;
        const nextSub = submissions[nextIdx];
        if (nextSub && nextSub.id !== selectedSub?.id) {
          setSelectedSub(nextSub);
          setReviewComment('');
        }
        return;
      }

      if (
        !selectedSub ||
        selectedSub.status !== 'pending' ||
        isAdvertiserTask(selectedSub.task)
      ) {
        return;
      }

      const key = e.key.toLowerCase();
      if (key === 'a') {
        e.preventDefault();
        void submitReviewDecision('approved');
      } else if (key === 'r') {
        e.preventDefault();
        const inputEl = document.getElementById('submission-comment') as HTMLTextAreaElement | null;
        inputEl?.focus();
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canReviewSubmissions, submissions, selectedSub, batchRejectOpen, submitReviewDecision]);

  function toggleBatchSelection(submissionId: string) {
    setSelectedBatchIds((prev) => {
      if (prev.includes(submissionId)) {
        return prev.filter((id) => id !== submissionId);
      }
      if (prev.length >= MAX_BATCH_REJECT_IDS) {
        pushToast({
          variant: 'info',
          title: `Batch limit reached (${MAX_BATCH_REJECT_IDS})`,
          description: `You can reject up to ${MAX_BATCH_REJECT_IDS} pending platform submissions at a time.`,
        });
        return prev;
      }
      return [...prev, submissionId];
    });
  }

  async function handleBatchReject(e: React.FormEvent) {
    e.preventDefault();
    if (batchRejecting) return;
    const validation = validateBatchRejectSelection(selectedBatchIds, batchRejectReason);
    if (!validation.valid) {
      setBatchRejectError(validation.error ?? 'Invalid batch rejection request.');
      return;
    }

    setBatchRejectError(null);
    setBatchRejecting(true);
    try {
      const res = await adminApi.batchRejectSubmissions({
        submissionIds: selectedBatchIds,
        reason: batchRejectReason.trim(),
      });
      pushToast({
        variant: 'success',
        title: `Rejected ${res.rejectedCount} submission(s)`,
        description:
          res.skippedCount > 0
            ? `${res.skippedCount} skipped (non-pending or advertiser escrow protected).`
            : 'Users notified via Telegram.',
      });
      setBatchRejectOpen(false);
      setBatchRejectReason('');
      setSelectedBatchIds([]);
      await Promise.all([loadSubmissions(), refreshAdminData()]);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Batch rejection failed.';
      setBatchRejectError(message);
      pushToast({
        variant: 'error',
        title: 'Batch rejection failed',
        description: message,
      });
    } finally {
      setBatchRejecting(false);
    }
  }

  const autoProof = parseAutoTelegramProof(selectedSub?.proof_text ?? selectedSub?.proof_data);
  const rawProofText = selectedSub?.proof_text || selectedSub?.proof_data || '';
  const proofSource = selectedSub?.proof_signed_url || selectedSub?.proof_url || rawProofText;
  const showImagePreview =
    selectedSub &&
    !autoProof.isAuto &&
    !brokenImgIds[selectedSub.id] &&
    (isImageUrl(selectedSub.proof_signed_url) ||
      isImageUrl(selectedSub.proof_url) ||
      isImageUrl(rawProofText));
  const previewImageUrl = isImageUrl(selectedSub?.proof_signed_url)
    ? selectedSub?.proof_signed_url
    : isImageUrl(selectedSub?.proof_url)
      ? selectedSub?.proof_url
      : isImageUrl(rawProofText)
        ? rawProofText
        : null;

  return (
    <div className="space-y-4">
      {focusId ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-500/35 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200">
          <span>
            Deep-linked submission:{' '}
            <span className="font-mono font-semibold text-sky-100">{focusId}</span>
            {!subsLoading && !submissions.some((s) => s.id === focusId) && subFilter !== 'all' ? (
              <span className="ml-2 text-amber-200">
                Not found in "{subFilter}" — try switching to "All".
              </span>
            ) : null}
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0B1120] p-1">
            {SUBMISSION_FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => {
                  onStatusChange(f);
                  setSubPage(1);
                  setSelectedBatchIds([]);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                  subFilter === f
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-slate-800 bg-[#0B1120] px-3 text-xs font-medium text-slate-200 hover:border-slate-700">
            <input
              type="checkbox"
              checked={subOnlyDuplicates}
              onChange={(e) => {
                setSubOnlyDuplicates(e.target.checked);
                setSubPage(1);
                setSelectedBatchIds([]);
              }}
              className="h-3.5 w-3.5 accent-amber-500"
            />
            <span>Only Duplicates</span>
          </label>

          <div className="relative w-56 sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={subSearchInput}
              onChange={(e) => setSubSearchInput(e.target.value)}
              placeholder="Search user, TG ID, or proof..."
              aria-label="Search task submissions"
              className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {taskFilter ? (
            <span className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 px-2.5 text-xs text-blue-200">
              <span className="max-w-[160px] truncate">
                Task: <span className="font-mono">{taskFilter.title || taskFilter.id.slice(0, 8)}</span>
              </span>
              <button
                type="button"
                aria-label="Clear task filter"
                onClick={() => {
                  onClearTaskFilter();
                  setSubPage(1);
                  setSelectedBatchIds([]);
                }}
                className="rounded p-0.5 text-blue-300 hover:bg-blue-500/20 hover:text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ) : null}
        </div>

        {selectedBatchIds.length > 0 ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedBatchIds([])}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Clear Selection
            </button>
            <button
              type="button"
              onClick={() => {
                setBatchRejectError(null);
                setBatchRejectReason('');
                setBatchRejectOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-3.5 py-1.5 text-xs font-semibold text-red-200 transition-colors hover:bg-red-500/25"
            >
              <X className="h-3.5 w-3.5" />
              <span>
                Batch Reject Selected ({selectedBatchIds.length}/{MAX_BATCH_REJECT_IDS})
              </span>
            </button>
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Queue List */}
        <div className="overflow-hidden fintech-card rounded-xl lg:col-span-7">
          {subsLoading ? (
            <TableSkeleton rows={6} cols={4} />
          ) : submissions.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-slate-400">
              No {subFilter === 'all' ? '' : subFilter} proof submissions found.
            </div>
          ) : (
            <div className="divide-y divide-slate-800/60">
              {submissions.map((sub) => {
                const isSelected = selectedSub?.id === sub.id;
                const isFocused = focusId === sub.id;
                const userLabel =
                  sub.username || sub.user?.username
                    ? `@${sub.username || sub.user?.username}`
                    : sub.first_name || sub.user?.first_name || 'User';
                const taskTitle = sub.task_title || sub.task?.title || 'Micro-Task';
                const rewardCoins =
                  sub.task_reward_coins ??
                  sub.task?.reward_coins ??
                  Math.round(Number(sub.task_reward ?? sub.task?.reward ?? 0) * 1000);
                const isAdvSub = isAdvertiserTask(sub.task);
                const canBatchSelect = !isAdvSub && sub.status === 'pending';
                const isBatchChecked = selectedBatchIds.includes(sub.id);

                return (
                  <div
                    key={sub.id}
                    className={`flex w-full items-center gap-3 px-4 py-3.5 transition-colors ${
                      isFocused
                        ? 'bg-sky-500/15 ring-1 ring-inset ring-sky-500/40'
                        : isSelected
                          ? 'bg-blue-600/10'
                          : 'hover:bg-slate-800/40'
                    }`}
                  >
                    {canBatchSelect ? (
                      <input
                        type="checkbox"
                        checked={isBatchChecked}
                        onChange={() => toggleBatchSelection(sub.id)}
                        aria-label={`Select submission ${taskTitle} for batch rejection`}
                        className="h-4 w-4 shrink-0 cursor-pointer accent-red-500"
                      />
                    ) : (
                      <span className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSub(sub);
                        setReviewComment('');
                      }}
                      className="flex min-w-0 flex-1 items-center justify-between gap-4 text-left"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-medium text-slate-100">
                            {taskTitle}
                          </p>
                          {isAdvSub ? (
                            <span className="inline-flex items-center rounded border border-indigo-500/35 bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-medium text-indigo-300 whitespace-nowrap">
                              Advertiser Task
                            </span>
                          ) : null}
                          {sub.is_duplicate_proof ? (
                            <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 whitespace-nowrap">
                              <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
                              <span>
                                Reused Screenshot (×{sub.duplicate_hash_count ?? 2})
                              </span>
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-400">
                          {userLabel} · {formatDateTime(sub.submitted_at ?? sub.created_at)}
                          {sub.proof_hash ? (
                            <span className="ml-2 font-mono text-[10px] text-slate-500">
                              #{sub.proof_hash.slice(0, 12)}
                            </span>
                          ) : null}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono text-xs font-semibold tabular-nums text-emerald-400">
                          {formatCoins(rewardCoins)}
                        </span>
                        <StatusBadge status={sub.status} />
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          <Pagination
            page={subPage}
            limit={subLimit}
            total={subTotal}
            onPageChange={setSubPage}
            disabled={subsLoading}
          />
        </div>

        {/* Side-by-Side Proof Viewer */}
        <div className="fintech-card rounded-xl p-5 lg:col-span-5">
          {selectedSub ? (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3 border-b border-slate-800/80 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-slate-100">
                      {selectedSub.task_title || selectedSub.task?.title || 'Proof Review'}
                    </h2>
                    {isAdvertiserTask(selectedSub.task) ? (
                      <span className="inline-flex items-center rounded border border-indigo-500/35 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-300">
                        Advertiser Task
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    Submitted {formatDateTime(selectedSub.submitted_at ?? selectedSub.created_at)} ·{' '}
                    <span className="font-mono font-semibold text-emerald-400">
                      {formatCoins(
                        selectedSub.task_reward_coins ??
                          selectedSub.task?.reward_coins ??
                          Math.round(
                            Number(selectedSub.task_reward ?? selectedSub.task?.reward ?? 0) *
                              1000,
                          ),
                      )}
                    </span>
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <EntityRefLink type="submission" id={selectedSub.id} />
                    <EntityRefLink
                      type="user"
                      id={selectedSub.user_id}
                      label={
                        selectedSub.username || selectedSub.user?.username
                          ? `@${selectedSub.username || selectedSub.user?.username}`
                          : undefined
                      }
                    />
                    <EntityRefLink type="task" id={selectedSub.task_id} />
                    {selectedSub.task?.advertiser_id ? (
                      <EntityRefLink type="advertiser" id={selectedSub.task.advertiser_id} />
                    ) : null}
                  </div>
                </div>
                <StatusBadge status={selectedSub.status} />
              </div>

              {selectedSub.is_duplicate_proof ? (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/15 p-3 text-xs text-amber-200">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
                      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        Reused Screenshot (×{selectedSub.duplicate_hash_count ?? 2})
                      </span>
                    </span>
                    {selectedSub.proof_hash ? (
                      <span className="rounded border border-amber-500/30 bg-black/30 px-2 py-0.5 font-mono text-[11px] text-amber-200">
                        Hash: {selectedSub.proof_hash.slice(0, 12)}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-[11px] text-amber-200/85">
                    This proof image hash matches multiple submissions. Verify carefully before
                    approving.
                  </p>
                </div>
              ) : selectedSub.proof_hash ? (
                <div className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#060913] px-3 py-1.5 text-[11px] text-slate-400">
                  <span>Proof SHA Hash</span>
                  <span className="font-mono text-slate-300">
                    {selectedSub.proof_hash.slice(0, 12)}
                  </span>
                </div>
              ) : null}

              {/* Proof Media / Text */}
              <div className="rounded-lg border border-slate-800 bg-[#060913] p-4">
                <p className="mb-2 text-xs font-medium text-slate-400">Submitted Proof</p>
                {autoProof.isAuto ? (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs">
                    <div className="flex items-center gap-2 font-semibold text-emerald-300">
                      <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
                      <span>Auto-Verified via Telegram Bot (getChatMember)</span>
                    </div>
                    <div className="mt-2.5 space-y-1 text-slate-200">
                      {autoProof.chatId ? (
                        <p>
                          <span className="text-slate-400">Channel / Chat: </span>
                          <span className="font-mono text-emerald-200">{autoProof.chatId}</span>
                        </p>
                      ) : null}
                      {autoProof.memberStatus ? (
                        <p>
                          <span className="text-slate-400">Member Status: </span>
                          <span className="font-mono text-emerald-200">
                            {autoProof.memberStatus}
                          </span>
                        </p>
                      ) : null}
                      {autoProof.metadata && !autoProof.chatId && !autoProof.memberStatus ? (
                        <p className="font-mono break-all text-emerald-200">
                          {autoProof.metadata}
                        </p>
                      ) : null}
                    </div>
                  </div>
                ) : showImagePreview && previewImageUrl ? (
                  <div className="space-y-3">
                    <img
                      src={previewImageUrl}
                      alt="User task completion proof"
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setBrokenImgIds((prev) => ({ ...prev, [selectedSub.id]: true }))
                      }
                      className="max-h-72 w-full rounded-lg border border-slate-800 object-contain bg-black/40"
                    />
                    <a
                      href={previewImageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Open Original Signed Image</span>
                    </a>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {rawProofText ? (
                      <p className="whitespace-pre-wrap break-words text-sm text-slate-200">
                        {rawProofText}
                      </p>
                    ) : null}
                    {isSafeHttpUrl(proofSource) ? (
                      <a
                        href={proofSource}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300"
                      >
                        <ImageIcon className="h-3.5 w-3.5" />
                        <span>Open Proof Link</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : !rawProofText ? (
                      <p className="text-xs text-slate-500">No proof payload provided.</p>
                    ) : null}
                  </div>
                )}
              </div>

              {isAdvertiserTask(selectedSub.task) ? (
                <div className="rounded-lg border border-indigo-500/35 bg-indigo-500/10 p-3.5 text-xs text-indigo-200">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-100">
                      <Bot className="h-4 w-4 text-indigo-300" />
                      <span>Managed by Advertiser Bot</span>
                    </span>
                    <span className="rounded border border-indigo-400/30 bg-indigo-500/20 px-2 py-0.5 text-[11px] font-medium text-indigo-200">
                      Read-Only
                    </span>
                  </div>
                  <p className="mt-1.5 text-indigo-200/85">
                    Submissions for escrow-backed advertiser tasks are approved or rejected
                    exclusively by the owning advertiser inside the Advertiser Bot.
                  </p>
                </div>
              ) : selectedSub.status === 'pending' ? (
                <div className="space-y-3 border-t border-slate-800/80 pt-4">
                  <div>
                    <label
                      htmlFor="submission-comment"
                      className="mb-1.5 block text-xs font-medium text-slate-300"
                    >
                      Reviewer Comment (Optional)
                    </label>
                    <textarea
                      id="submission-comment"
                      rows={2}
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="Verification note sent to user on rejection or approval"
                      className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      disabled={reviewing}
                      onClick={() => void submitReviewDecision('approved')}
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
                    >
                      <Check className="h-4 w-4" />
                      <span>{reviewing ? 'Saving...' : 'Approve & Credit'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={reviewing}
                      onClick={() => void submitReviewDecision('rejected')}
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 text-xs font-semibold text-red-300 transition-colors hover:bg-red-500/20 disabled:opacity-50"
                    >
                      <X className="h-4 w-4" />
                      <span>Reject Proof</span>
                    </button>
                  </div>
                  <p className="text-center font-mono text-[11px] text-slate-500">
                    Keyboard shortcuts: <span className="text-slate-300">A</span> Approve ·{' '}
                    <span className="text-slate-300">R</span> Focus Note ·{' '}
                    <span className="text-slate-300">&uarr;/&darr;</span> Navigate
                  </p>
                </div>
              ) : selectedSub.admin_comment ? (
                <div className="rounded-lg border border-slate-800 bg-[#060913] p-3 text-xs text-slate-300">
                  <span className="font-medium text-slate-400">Admin Note: </span>
                  {selectedSub.admin_comment}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="py-16 text-center text-sm text-slate-500">
              Select a submission from the queue to inspect proof details.
            </div>
          )}
        </div>
      </div>

      {/* Batch Reject Pending Platform Submissions Modal */}
      <Modal
        open={batchRejectOpen}
        title="Batch Reject Platform Submissions"
        subtitle={`Rejecting ${selectedBatchIds.length} selected pending platform submission(s) (max ${MAX_BATCH_REJECT_IDS}).`}
        onClose={() => {
          if (!batchRejecting) {
            setBatchRejectOpen(false);
            setBatchRejectError(null);
          }
        }}
        busy={batchRejecting}
      >
        <form onSubmit={(e) => void handleBatchReject(e)} className="space-y-4">
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            Only pending platform-task submissions are rejected here. Advertiser-funded escrow
            submissions are strictly protected and skipped automatically.
          </div>

          <div>
            <label
              htmlFor="batch-reject-reason"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Rejection Reason (Minimum 3 characters) <span className="text-red-400">*</span>
            </label>
            <textarea
              id="batch-reject-reason"
              required
              rows={3}
              value={batchRejectReason}
              onChange={(e) => {
                setBatchRejectReason(e.target.value);
                if (batchRejectError) setBatchRejectError(null);
              }}
              placeholder="Duplicate or invalid proof screenshot submitted."
              className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-red-500 focus:outline-none"
            />
            {batchRejectError ? (
              <p className="mt-1.5 text-xs text-red-400">{batchRejectError}</p>
            ) : null}
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={batchRejecting}
              onClick={() => {
                setBatchRejectOpen(false);
                setBatchRejectError(null);
              }}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={batchRejecting}
              className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
            >
              {batchRejecting
                ? 'Rejecting...'
                : `Confirm Reject (${selectedBatchIds.length})`}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
