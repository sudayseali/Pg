import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Clock,
  ExternalLink,
  Image as ImageIcon,
  Scale,
} from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../lib/adminApi';
import {
  formatCoins,
  formatDateTime,
  formatNumber,
  isImageUrl,
  isSafeHttpUrl,
  usdToCoins,
} from '../../lib/formatters';
import { EntityRefLink } from '../../components/ui/EntityRefLink';
import { Modal } from '../../components/ui/Modal';
import { Pagination } from '../../components/ui/Pagination';
import { TableSkeleton } from '../../components/ui/Skeletons';
import { StatusBadge } from '../../components/ui/StatusBadge';
import type {
  AdvertiserReviewLog,
  AdvertiserSubmissionRecord,
} from '../../types/admin';

interface AdvertiserSubmissionsTabProps {
  submissions: AdvertiserSubmissionRecord[];
  reviews: AdvertiserReviewLog[];
  total: number;
  page: number;
  limit: number;
  loading: boolean;
  slaHours: number;
  stalePendingCount: number;
  statusFilter: 'all' | 'pending' | 'approved' | 'rejected';
  slaOverdueOnly: boolean;
  advertiserFilter: string;
  taskFilter: string;
  canRunSlaCheck: boolean;
  canReviewSubmissions: boolean;
  canManageBalances: boolean;
  onStatusFilterChange: (status: 'all' | 'pending' | 'approved' | 'rejected') => void;
  onSlaOverdueOnlyChange: (overdue: boolean) => void;
  onAdvertiserFilterChange: (val: string) => void;
  onTaskFilterChange: (val: string) => void;
  onPageChange: (page: number) => void;
  onResetFilters: () => void;
  onRefresh: () => Promise<void>;
}

export function AdvertiserSubmissionsTab({
  submissions,
  reviews,
  total,
  page,
  limit,
  loading,
  slaHours,
  stalePendingCount,
  statusFilter,
  slaOverdueOnly,
  advertiserFilter,
  taskFilter,
  canRunSlaCheck,
  canReviewSubmissions,
  canManageBalances,
  onStatusFilterChange,
  onSlaOverdueOnlyChange,
  onAdvertiserFilterChange,
  onTaskFilterChange,
  onPageChange,
  onResetFilters,
  onRefresh,
}: AdvertiserSubmissionsTabProps) {
  const { pushToast } = useToast();
  const [selectedAdvSub, setSelectedAdvSub] = useState<AdvertiserSubmissionRecord | null>(null);
  const [brokenProofImgs, setBrokenProofImgs] = useState<Record<string, boolean>>({});

  // Override dispute modal
  const [subOverrideTarget, setSubOverrideTarget] = useState<AdvertiserSubmissionRecord | null>(null);
  const [subOverrideDecision, setSubOverrideDecision] = useState<'approved' | 'rejected'>('rejected');
  const [subOverrideReason, setSubOverrideReason] = useState('');
  const [subOverrideError, setSubOverrideError] = useState<string | null>(null);
  const [overridingSub, setOverridingSub] = useState(false);

  // SLA modal
  const [runningSlaCheck, setRunningSlaCheck] = useState(false);
  const [slaModalOpen, setSlaModalOpen] = useState(false);
  const [slaOverrideHours, setSlaOverrideHours] = useState('');
  const [slaOverrideLimit, setSlaOverrideLimit] = useState('');

  useEffect(() => {
    if (submissions.length > 0) {
      setSelectedAdvSub((prev) => submissions.find((item) => item.id === prev?.id) ?? submissions[0]);
    } else {
      setSelectedAdvSub(null);
    }
  }, [submissions]);

  function openSubOverrideModal(sub: AdvertiserSubmissionRecord) {
    setSubOverrideTarget(sub);
    setSubOverrideDecision(canManageBalances && sub.status === 'rejected' ? 'approved' : 'rejected');
    setSubOverrideReason('');
    setSubOverrideError(null);
  }

  async function handleConfirmSubOverride(e: React.FormEvent) {
    e.preventDefault();
    if (!subOverrideTarget || overridingSub || !canReviewSubmissions) return;
    if (subOverrideDecision === 'approved' && !canManageBalances) {
      setSubOverrideError('Approving an escrow payout requires manage_balances permission.');
      return;
    }
    if (subOverrideReason.trim().length < 3) {
      setSubOverrideError('Dispute resolution reason must be at least 3 characters.');
      return;
    }

    setOverridingSub(true);
    setSubOverrideError(null);
    try {
      const res = await adminApi.overrideAdvertiserSubmission({
        submissionId: subOverrideTarget.id,
        decision: subOverrideDecision,
        reason: subOverrideReason.trim(),
      });
      pushToast({
        variant: 'success',
        title: `Submission dispute overridden (${subOverrideDecision})`,
        description: res.message || `Submission ${subOverrideTarget.id.slice(0, 10)} resolved.`,
      });
      setSubOverrideTarget(null);
      setSubOverrideReason('');
      await onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to override submission.';
      setSubOverrideError(msg);
      pushToast({
        variant: 'error',
        title: 'Dispute override failed',
        description: msg,
      });
    } finally {
      setOverridingSub(false);
    }
  }

  function openSlaCheckModal() {
    setSlaOverrideHours(String(slaHours || 72));
    setSlaOverrideLimit('');
    setSlaModalOpen(true);
  }

  async function handleRunSlaCheck(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!canRunSlaCheck || runningSlaCheck) return;

    const trimmedHours = slaOverrideHours.trim();
    const trimmedLimit = slaOverrideLimit.trim();
    const parsedHours = trimmedHours === '' ? undefined : Number(trimmedHours);
    const parsedLimit = trimmedLimit === '' ? undefined : Number.parseInt(trimmedLimit, 10);

    if (
      parsedHours !== undefined &&
      (!Number.isFinite(parsedHours) || parsedHours < 1 || parsedHours > 720)
    ) {
      pushToast({
        variant: 'error',
        title: 'Invalid SLA hours',
        description: 'Enter a value between 1 and 720 hours (default 72h).',
      });
      return;
    }

    if (
      parsedLimit !== undefined &&
      (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 500)
    ) {
      pushToast({
        variant: 'error',
        title: 'Invalid batch limit',
        description: 'Enter a whole number between 1 and 500.',
      });
      return;
    }

    setRunningSlaCheck(true);
    try {
      const res = await adminApi.runAdvertiserSlaAutoApprove({
        ...(parsedHours !== undefined ? { slaHours: parsedHours } : {}),
        ...(parsedLimit !== undefined ? { limit: parsedLimit } : {}),
      });
      const count = res.processedCount ?? 0;
      pushToast({
        variant: 'success',
        title: `${parsedHours ?? slaHours}h Auto-SLA Check Complete`,
        description:
          res.message ||
          `Processed ${formatNumber(count)} overdue pending submission${count === 1 ? '' : 's'}.`,
      });
      setSlaModalOpen(false);
      await onRefresh();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to run Auto-SLA check',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setRunningSlaCheck(false);
    }
  }

  const selectedProofRaw = selectedAdvSub?.proof_text || selectedAdvSub?.proof_data || '';
  const selectedProofSource =
    selectedAdvSub?.proof_signed_url || selectedAdvSub?.proof_url || selectedProofRaw;
  const showOversightImg =
    selectedAdvSub &&
    !brokenProofImgs[selectedAdvSub.id] &&
    (isImageUrl(selectedAdvSub.proof_signed_url) ||
      isImageUrl(selectedAdvSub.proof_url) ||
      isImageUrl(selectedProofRaw));
  const oversightImgUrl = isImageUrl(selectedAdvSub?.proof_signed_url)
    ? selectedAdvSub?.proof_signed_url
    : isImageUrl(selectedAdvSub?.proof_url)
      ? selectedAdvSub?.proof_url
      : isImageUrl(selectedProofRaw)
        ? selectedProofRaw
        : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 text-xs text-indigo-200">
        <div className="flex items-start gap-2.5">
          <Bot className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
          <div>
            <p>
              <span className="font-semibold">Read-Only Oversight ({slaHours}h SLA):</span>{' '}
              Advertiser-funded task proofs are reviewed exclusively by the owning advertiser in
              the Advertiser Bot. Unreviewed pending submissions exceeding {slaHours}h are
              auto-approved by the SLA cron.
            </p>
            {stalePendingCount > 0 ? (
              <p className="mt-1 font-semibold text-amber-300">
                ⚠ {formatNumber(stalePendingCount)} pending submission
                {stalePendingCount === 1 ? ' has' : 's have'} exceeded the {slaHours}-hour SLA
                window.
              </p>
            ) : null}
          </div>
        </div>

        {canRunSlaCheck ? (
          <button
            type="button"
            disabled={runningSlaCheck}
            onClick={openSlaCheckModal}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3.5 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25 disabled:opacity-50 whitespace-nowrap"
          >
            <Clock className={`h-3.5 w-3.5 ${runningSlaCheck ? 'animate-spin' : ''}`} />
            <span>
              {runningSlaCheck ? 'Running Auto-SLA...' : `Run ${slaHours}h Auto-Approve Check`}
            </span>
          </button>
        ) : null}
      </div>

      <div className="fintech-card flex flex-wrap items-center gap-3 rounded-xl p-3.5">
        <select
          aria-label="Filter advertiser submissions by status"
          value={statusFilter}
          onChange={(e) => {
            onStatusFilterChange(e.target.value as 'all' | 'pending' | 'approved' | 'rejected');
            onPageChange(1);
          }}
          className="h-9 rounded-lg border border-slate-800 bg-[#060913] px-3 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
        >
          <option value="all">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </select>

        <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-slate-800 bg-[#060913] px-3 text-xs font-medium text-slate-200 hover:border-slate-700">
          <input
            type="checkbox"
            checked={slaOverdueOnly}
            onChange={(e) => {
              onSlaOverdueOnlyChange(e.target.checked);
              onPageChange(1);
            }}
            className="h-3.5 w-3.5 accent-amber-500"
          />
          <span>SLA Overdue Only</span>
        </label>

        <input
          type="text"
          value={advertiserFilter}
          onChange={(e) => {
            onAdvertiserFilterChange(e.target.value);
            onPageChange(1);
          }}
          placeholder="Filter by Advertiser ID..."
          aria-label="Filter by advertiser ID"
          className="h-9 w-48 rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
        />

        <input
          type="text"
          value={taskFilter}
          onChange={(e) => {
            onTaskFilterChange(e.target.value);
            onPageChange(1);
          }}
          placeholder="Filter by Task ID..."
          aria-label="Filter by task ID"
          className="h-9 w-48 rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
        />

        {statusFilter !== 'all' || slaOverdueOnly || advertiserFilter || taskFilter ? (
          <button
            type="button"
            onClick={onResetFilters}
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-700 px-3 text-xs text-slate-300 hover:bg-slate-800"
          >
            Reset
          </button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="overflow-hidden fintech-card rounded-xl lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-slate-100">
              Worker Submissions on Advertiser Tasks
            </h2>
            <span className="font-mono text-xs text-slate-400">
              {formatNumber(submissions.length)} loaded
            </span>
          </div>
          {loading ? (
            <TableSkeleton rows={5} cols={4} />
          ) : submissions.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-slate-400">
              No advertiser task submissions recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-800/60">
              {submissions.map((sub) => {
                const isSelected = selectedAdvSub?.id === sub.id;
                const rewardUsd = sub.task?.reward ?? 0;
                const rewardCoins = sub.task?.reward_coins ?? usdToCoins(rewardUsd);
                const workerLabel = sub.user?.username
                  ? `@${sub.user.username}`
                  : sub.user?.first_name || sub.user_id.slice(0, 10);

                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setSelectedAdvSub(sub)}
                    className={`flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors ${
                      isSelected ? 'bg-blue-600/10' : 'hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-medium text-slate-100">
                          {sub.task?.title || sub.task_id}
                        </p>
                        {sub.is_duplicate_proof ? (
                          <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 whitespace-nowrap">
                            <AlertTriangle className="h-2.5 w-2.5" />
                            <span>Reused Proof ×{sub.duplicate_hash_count ?? 2}</span>
                          </span>
                        ) : null}
                        {sub.status === 'pending' && sub.sla_overdue ? (
                          <span className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-red-300 whitespace-nowrap">
                            <Clock className="h-2.5 w-2.5" />
                            <span>Overdue ≥{slaHours}h</span>
                          </span>
                        ) : sub.status === 'pending' &&
                          typeof sub.sla_remaining_hours === 'number' ? (
                          <span className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-300 whitespace-nowrap">
                            <Clock className="h-2.5 w-2.5" />
                            <span>{sub.sla_remaining_hours}h left</span>
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-400">
                        Worker: {workerLabel} · {formatDateTime(sub.submitted_at ?? sub.created_at)}
                        {sub.proof_hash ? (
                          <span className="ml-2 font-mono text-[10px] text-slate-500">
                            #{sub.proof_hash.slice(0, 12)}
                          </span>
                        ) : null}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono text-xs font-semibold tabular-nums text-amber-300">
                        {formatCoins(rewardCoins)}
                      </span>
                      <StatusBadge status={sub.status} />
                    </div>
                  </button>
                );
              })}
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

        <div className="fintech-card rounded-xl p-5 lg:col-span-5">
          {selectedAdvSub ? (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3 border-b border-slate-800/80 pb-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-100">
                    {selectedAdvSub.task?.title || 'Submission Proof'}
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    Submitted{' '}
                    {formatDateTime(selectedAdvSub.submitted_at ?? selectedAdvSub.created_at)} ·{' '}
                    <span className="font-mono font-semibold text-amber-300">
                      {formatCoins(
                        selectedAdvSub.task?.reward_coins ??
                          usdToCoins(selectedAdvSub.task?.reward ?? 0),
                      )}
                    </span>
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <EntityRefLink type="submission" id={selectedAdvSub.id} />
                    <EntityRefLink type="task" id={selectedAdvSub.task_id} />
                    <EntityRefLink
                      type="user"
                      id={selectedAdvSub.user_id}
                      label={selectedAdvSub.user?.username ? `@${selectedAdvSub.user.username}` : undefined}
                    />
                    {selectedAdvSub.task?.advertiser_id ? (
                      <EntityRefLink type="advertiser" id={selectedAdvSub.task.advertiser_id} />
                    ) : null}
                  </div>
                  {selectedAdvSub.status === 'pending' ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {selectedAdvSub.sla_overdue ? (
                        <span className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/15 px-2 py-0.5 text-[11px] font-semibold text-red-300">
                          <Clock className="h-3 w-3" />
                          <span>
                            Overdue ≥{slaHours}h ({selectedAdvSub.hours_pending ?? slaHours}h
                            pending)
                          </span>
                        </span>
                      ) : typeof selectedAdvSub.sla_remaining_hours === 'number' ? (
                        <span className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                          <Clock className="h-3 w-3" />
                          <span>{selectedAdvSub.sla_remaining_hours}h left before SLA</span>
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <StatusBadge status={selectedAdvSub.status} />
              </div>

              {selectedAdvSub.is_duplicate_proof ? (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/15 p-3 text-xs text-amber-200">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>Reused Proof ×{selectedAdvSub.duplicate_hash_count ?? 2}</span>
                    </span>
                    {selectedAdvSub.proof_hash ? (
                      <span className="rounded border border-amber-500/30 bg-black/30 px-2 py-0.5 font-mono text-[11px] text-amber-200">
                        #{selectedAdvSub.proof_hash.slice(0, 12)}
                      </span>
                    ) : null}
                  </div>
                </div>
              ) : null}

              <div className="rounded-lg border border-slate-800 bg-[#060913] p-4">
                <p className="mb-2 text-xs font-medium text-slate-400">Submitted Proof</p>
                {showOversightImg && oversightImgUrl ? (
                  <div className="space-y-3">
                    <img
                      src={oversightImgUrl}
                      alt="Worker proof screenshot"
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setBrokenProofImgs((prev) => ({
                          ...prev,
                          [selectedAdvSub.id]: true,
                        }))
                      }
                      className="max-h-72 w-full rounded-lg border border-slate-800 bg-black/40 object-contain"
                    />
                    <a
                      href={oversightImgUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Open Signed Proof Image</span>
                    </a>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {selectedProofRaw ? (
                      <p className="whitespace-pre-wrap break-words text-sm text-slate-200">
                        {selectedProofRaw}
                      </p>
                    ) : null}
                    {isSafeHttpUrl(selectedProofSource) ? (
                      <a
                        href={selectedProofSource}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300"
                      >
                        <ImageIcon className="h-3.5 w-3.5" />
                        <span>Open Proof Link</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : !selectedProofRaw ? (
                      <p className="text-xs text-slate-500">No proof payload provided.</p>
                    ) : null}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#060913] px-3.5 py-2.5 text-xs text-slate-300">
                <span>
                  Managed by Advertiser Bot review queue (auto-approved after {slaHours}h if
                  unreviewed).
                </span>
                {canReviewSubmissions ? (
                  <button
                    type="button"
                    onClick={() => openSubOverrideModal(selectedAdvSub)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/20 whitespace-nowrap"
                  >
                    <Scale className="h-3.5 w-3.5" />
                    <span>Override / Resolve Dispute</span>
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="py-16 text-center text-sm text-slate-500">
              Select a submission to inspect worker proof details.
            </div>
          )}
        </div>
      </div>

      {/* Advertiser Review Audit Logs */}
      <div className="overflow-hidden fintech-card rounded-xl">
        <div className="border-b border-slate-800/80 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-100">Advertiser Proof Review Log</h2>
        </div>
        {loading ? (
          <TableSkeleton rows={4} cols={5} />
        ) : reviews.length === 0 ? (
          <div className="px-6 py-8 text-center text-xs text-slate-400">
            No advertiser review decisions logged yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                <tr>
                  <th className="px-5 py-3">Submission</th>
                  <th className="px-5 py-3">Advertiser</th>
                  <th className="px-5 py-3">Reviewer</th>
                  <th className="px-5 py-3">Decision</th>
                  <th className="px-5 py-3">Reason</th>
                  <th className="px-5 py-3 text-right">Reviewed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {reviews.map((rev) => (
                  <tr key={rev.id} className="hover:bg-slate-800/30">
                    <td className="px-5 py-3 font-mono text-slate-200">
                      {rev.submission_id ? (
                        <EntityRefLink type="submission" id={rev.submission_id} hideTypePrefix />
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-5 py-3 font-mono text-slate-400">
                      {rev.advertiser_id ? (
                        <EntityRefLink type="advertiser" id={rev.advertiser_id} hideTypePrefix />
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-5 py-3">
                      {rev.reviewer_type === 'system_sla' ? (
                        <StatusBadge status="system_sla" labelOverride="72h Auto-SLA" />
                      ) : (
                        <span className="inline-flex items-center rounded border border-slate-700 bg-slate-800/70 px-2 py-0.5 text-[11px] font-medium text-slate-300">
                          Advertiser
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge status={rev.decision} />
                    </td>
                    <td className="max-w-sm px-5 py-3 text-slate-300">{rev.reason || '—'}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-400">
                      {formatDateTime(rev.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Override Advertiser Submission Dispute Modal */}
      <Modal
        open={Boolean(subOverrideTarget)}
        title="Override / Resolve Advertiser Submission"
        subtitle={
          subOverrideTarget
            ? `${subOverrideTarget.task?.title || subOverrideTarget.task_id} · Current: ${subOverrideTarget.status}`
            : undefined
        }
        onClose={() => {
          if (!overridingSub) {
            setSubOverrideTarget(null);
            setSubOverrideError(null);
          }
        }}
        busy={overridingSub}
      >
        {subOverrideTarget ? (
          <form onSubmit={(e) => void handleConfirmSubOverride(e)} className="space-y-4">
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              Admin overrides bypass the advertiser&apos;s bot queue and settle or reject the
              submission directly in the audit log.
              {!canManageBalances ? (
                <span className="mt-1 block text-amber-300">
                  Note: Approving a disputed payout requires <span className="font-mono">manage_balances</span> permission.
                </span>
              ) : null}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Override Decision
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!canManageBalances}
                  onClick={() => setSubOverrideDecision('approved')}
                  className={`h-9 rounded-lg border text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    subOverrideDecision === 'approved'
                      ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-800 bg-[#060913] text-slate-400'
                  }`}
                >
                  Approve &amp; Pay Worker
                </button>
                <button
                  type="button"
                  onClick={() => setSubOverrideDecision('rejected')}
                  className={`h-9 rounded-lg border text-xs font-semibold transition-colors ${
                    subOverrideDecision === 'rejected'
                      ? 'border-red-500/60 bg-red-500/15 text-red-300'
                      : 'border-slate-800 bg-[#060913] text-slate-400'
                  }`}
                >
                  Reject Submission
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="sub-override-reason"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Mandatory Dispute Resolution Reason (min 3 chars){' '}
                <span className="text-red-400">*</span>
              </label>
              <textarea
                id="sub-override-reason"
                rows={3}
                required
                value={subOverrideReason}
                onChange={(e) => {
                  setSubOverrideReason(e.target.value);
                  if (subOverrideError) setSubOverrideError(null);
                }}
                placeholder="Verified worker proof satisfies campaign instructions despite advertiser rejection"
                className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            {subOverrideError ? (
              <div className="rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-300">
                {subOverrideError}
              </div>
            ) : null}

            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                disabled={overridingSub}
                onClick={() => {
                  setSubOverrideTarget(null);
                  setSubOverrideError(null);
                }}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={overridingSub}
                className={`rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                  subOverrideDecision === 'approved'
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'bg-red-600 hover:bg-red-500'
                }`}
              >
                {overridingSub ? 'Submitting...' : `Confirm ${subOverrideDecision}`}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Run Advertiser SLA Auto-Approve Confirmation Modal */}
      <Modal
        open={slaModalOpen}
        title="Run SLA Auto-Approve Check"
        subtitle={`Auto-approve overdue pending advertiser submissions (default: ${slaHours}h SLA)`}
        onClose={() => {
          if (!runningSlaCheck) setSlaModalOpen(false);
        }}
        busy={runningSlaCheck}
      >
        <form onSubmit={(e) => void handleRunSlaCheck(e)} className="space-y-4">
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200">
            This will process unreviewed pending advertiser submissions that have exceeded the SLA
            window and credit workers from reserved campaign escrow. Default SLA policy is{' '}
            <span className="font-mono font-semibold">{slaHours || 72}h</span>.
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="sla-hours-input" className="mb-1 block text-xs font-medium text-slate-300">
                SLA Window (Hours, optional)
              </label>
              <input
                id="sla-hours-input"
                type="number"
                min="1"
                max="720"
                step="1"
                value={slaOverrideHours}
                onChange={(e) => setSlaOverrideHours(e.target.value)}
                placeholder="72"
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-400">Default: 72 hours</p>
            </div>
            <div>
              <label htmlFor="sla-limit-input" className="mb-1 block text-xs font-medium text-slate-300">
                Max Batch Limit (optional)
              </label>
              <input
                id="sla-limit-input"
                type="number"
                min="1"
                max="500"
                step="1"
                value={slaOverrideLimit}
                onChange={(e) => setSlaOverrideLimit(e.target.value)}
                placeholder="Server default"
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-400">Leave blank for default batch size</p>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              disabled={runningSlaCheck}
              onClick={() => setSlaModalOpen(false)}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={runningSlaCheck}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
            >
              <Clock className={`h-3.5 w-3.5 ${runningSlaCheck ? 'animate-spin' : ''}`} />
              <span>{runningSlaCheck ? 'Processing...' : 'Confirm & Run SLA Check'}</span>
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
