import { useEffect, useState } from 'react';
import { ExternalLink, Monitor, Smartphone } from 'lucide-react';
import {
  formatCoins,
  formatNumber,
  formatUsd,
  getTaskCompletedCount,
  getTaskRewardCoins,
  isSafeHttpUrl,
  normalizeAllowedDevices,
  normalizeCpaNetwork,
  normalizeTaskCategory,
} from '../../lib/formatters';
import {
  getCountryFlag,
  getCountryName,
  isInternationalSelection,
  normalizeSelectedCountries,
} from '../../lib/countries';
import { EntityRefLink } from '../../components/ui/EntityRefLink';
import { Modal } from '../../components/ui/Modal';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { AdminNotesPanel } from '../../components/shared/AdminNotesPanel';
import { EntityTimelinePanel } from '../../components/shared/EntityTimelinePanel';
import type { MicroTask } from '../../types/admin';
import { getDeviceBadgeLabel, isRestrictedDevices } from './taskConstants';

interface TaskDetailModalProps {
  task: MicroTask | null;
  canViewAuditLogs: boolean;
  onClose: () => void;
}

export function TaskDetailModal({ task, canViewAuditLogs, onClose }: TaskDetailModalProps) {
  const [taskDetailTab, setTaskDetailTab] = useState<'overview' | 'timeline' | 'notes'>('overview');

  useEffect(() => {
    if (task) setTaskDetailTab('overview');
  }, [task?.id]);

  return (
    <Modal
      open={Boolean(task)}
      title={task?.title || 'Task Details & Traceability'}
      subtitle={task ? `Task ID: ${task.id}` : undefined}
      onClose={onClose}
      maxWidthClass="max-w-4xl"
    >
      {task ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <EntityRefLink type="task" id={task.id} />
            {task.advertiser_id ? (
              <EntityRefLink type="advertiser" id={task.advertiser_id} />
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#060913] p-1">
            {(
              [
                { id: 'overview', label: 'Task Overview' },
                ...(canViewAuditLogs ? [{ id: 'timeline' as const, label: 'Timeline' }] : []),
                { id: 'notes', label: 'Admin Notes' },
              ] as { id: 'overview' | 'timeline' | 'notes'; label: string }[]
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTaskDetailTab(t.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  taskDetailTab === t.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {taskDetailTab === 'overview' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                  <p className="text-[11px] text-slate-400">Worker Reward</p>
                  <p className="mt-1 font-mono text-lg font-bold text-emerald-400">
                    {formatCoins(getTaskRewardCoins(task))}
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-slate-400">
                    {formatUsd(task.reward)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                  <p className="text-[11px] text-slate-400">Slot Completions</p>
                  <p className="mt-1 font-mono text-lg font-bold text-slate-100">
                    {formatNumber(getTaskCompletedCount(task))} /{' '}
                    {formatNumber(task.max_completions)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                  <p className="text-[11px] text-slate-400">Status & Source</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <StatusBadge status={task.status} />
                    <span className="font-mono text-xs text-slate-300">
                      {task.source_type || 'platform'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-800 bg-[#060913] p-4 text-xs sm:grid-cols-2">
                <div>
                  <span className="text-slate-400">Category: </span>
                  <span className="text-slate-200">{normalizeTaskCategory(task.category)}</span>
                </div>
                <div>
                  <span className="text-slate-400">Verification: </span>
                  <span className="font-mono text-slate-200">
                    {task.verification_type || 'manual_screenshot'}
                  </span>
                </div>
                {task.verification_type === 'auto_cpa_postback' ? (
                  <div>
                    <span className="text-slate-400">CPA Network: </span>
                    <span className="font-mono text-violet-300">
                      {normalizeCpaNetwork(task.cpa_network)}
                    </span>
                  </div>
                ) : null}
                {task.verification_chat_id ? (
                  <div>
                    <span className="text-slate-400">Telegram Chat ID: </span>
                    <span className="font-mono text-slate-200">
                      {task.verification_chat_id}
                    </span>
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-slate-400">Allowed Countries:</span>
                  {(() => {
                    const countries = normalizeSelectedCountries(task.allowed_countries);
                    if (isInternationalSelection(countries)) {
                      return <span className="text-slate-200">🌍 International</span>;
                    }
                    return countries.map((code) => (
                      <span
                        key={code}
                        title={getCountryName(code)}
                        className="inline-flex items-center gap-1 rounded border border-slate-700/80 bg-slate-900/90 px-1.5 py-0.5 text-[11px] text-slate-200 whitespace-nowrap"
                      >
                        <span aria-hidden="true">{getCountryFlag(code)}</span>
                        <span className="font-mono text-[10px]">{code}</span>
                      </span>
                    ));
                  })()}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-slate-400">Target Devices:</span>
                  {isRestrictedDevices(task.allowed_devices) ? (
                    normalizeAllowedDevices(task.allowed_devices).map((device) => (
                      <span
                        key={device}
                        className="inline-flex items-center gap-1 rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[11px] font-medium text-sky-300 whitespace-nowrap"
                      >
                        {device === 'desktop' ? (
                          <Monitor className="h-3 w-3 shrink-0" aria-hidden="true" />
                        ) : (
                          <Smartphone className="h-3 w-3 shrink-0" aria-hidden="true" />
                        )}
                        <span>{getDeviceBadgeLabel(device)}</span>
                      </span>
                    ))
                  ) : (
                    <span className="text-slate-200">All Devices</span>
                  )}
                </div>
                <div className="sm:col-span-2">
                  <span className="text-slate-400">Target URL: </span>
                  {isSafeHttpUrl(task.target_url) ? (
                    <a
                      href={task.target_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-sky-300 hover:underline break-all"
                    >
                      <span>{task.target_url}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  ) : (
                    <span className="font-mono text-slate-300">{task.target_url}</span>
                  )}
                </div>
                <div className="sm:col-span-2">
                  <p className="text-slate-400">Description</p>
                  <p className="mt-1 whitespace-pre-wrap text-slate-200">
                    {task.description || '—'}
                  </p>
                </div>
                {task.proof_instructions ? (
                  <div className="sm:col-span-2">
                    <p className="text-slate-400">Proof Instructions</p>
                    <p className="mt-1 text-slate-200">{task.proof_instructions}</p>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {taskDetailTab === 'timeline' && canViewAuditLogs ? (
            <EntityTimelinePanel targetType="task" targetId={task.id} />
          ) : null}

          {taskDetailTab === 'notes' ? (
            <AdminNotesPanel targetType="task" targetId={task.id} />
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
