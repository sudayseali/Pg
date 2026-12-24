import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Bot,
  CheckCircle2,
  Eye,
  Image as ImageIcon,
  Link2,
  Lock,
  Monitor,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../lib/adminApi';
import {
  formatCoins,
  formatNumber,
  getTaskCompletedCount,
  getTaskRewardCoins,
  isAdvertiserTask,
  normalizeAllowedDevices,
  normalizeCpaNetwork,
  normalizeTaskCategory,
} from '../../lib/formatters';
import {
  formatCountryLabel,
  getCountryFlag,
  getCountryName,
  isInternationalSelection,
  normalizeSelectedCountries,
} from '../../lib/countries';
import { EntityRefLink } from '../../components/ui/EntityRefLink';
import { Modal } from '../../components/ui/Modal';
import { Pagination } from '../../components/ui/Pagination';
import { TableSkeleton } from '../../components/ui/Skeletons';
import { StatusBadge } from '../../components/ui/StatusBadge';
import type { MicroTask } from '../../types/admin';
import { getDeviceBadgeLabel, isRestrictedDevices } from './taskConstants';
import { TaskDetailModal } from './TaskDetailModal';
import { TaskFormModal } from './TaskFormModal';

type TaskStatusFilter = 'all' | 'active' | 'paused' | 'completed' | 'archived';

const TASK_STATUS_FILTERS: TaskStatusFilter[] = [
  'all',
  'active',
  'paused',
  'completed',
  'archived',
];

function isValidTaskStatus(value: string): value is TaskStatusFilter {
  return TASK_STATUS_FILTERS.includes(value as TaskStatusFilter);
}

interface TasksCatalogTabProps {
  canManageTasks: boolean;
  canReviewSubmissions: boolean;
  canViewAuditLogs: boolean;
  createOpen: boolean;
  onCloseCreate: () => void;
  onOpenCreate: () => void;
  urlStatus: string;
  onStatusChange: (status: string) => void;
  urlQuery: string;
  onQueryChange: (q: string) => void;
  focusId: string;
  onClearFocusId: () => void;
  onInspectProofs: (task: MicroTask) => void;
}

export function TasksCatalogTab({
  canManageTasks,
  canReviewSubmissions,
  canViewAuditLogs,
  createOpen,
  onCloseCreate,
  onOpenCreate,
  urlStatus,
  onStatusChange,
  urlQuery,
  onQueryChange,
  focusId,
  onClearFocusId,
  onInspectProofs,
}: TasksCatalogTabProps) {
  const { refreshAdminData } = useAuth();
  const { pushToast } = useToast();

  const taskStatusFilter: TaskStatusFilter = isValidTaskStatus(urlStatus) ? urlStatus : 'all';

  const [tasks, setTasks] = useState<MicroTask[]>([]);
  const [tasksTotal, setTasksTotal] = useState(0);
  const [taskSearchInput, setTaskSearchInput] = useState(urlQuery);
  const [taskSearch, setTaskSearch] = useState(urlQuery);
  const [taskPage, setTaskPage] = useState(1);
  const taskLimit = 15;
  const [tasksLoading, setTasksLoading] = useState(false);

  const [detailTask, setDetailTask] = useState<MicroTask | null>(null);
  const [editTarget, setEditTarget] = useState<MicroTask | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MicroTask | null>(null);
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const autoOpenedIdRef = useRef<string>('');

  useEffect(() => {
    setTaskSearchInput(urlQuery);
    setTaskSearch(urlQuery);
    setTaskPage(1);
  }, [urlQuery]);

  const loadTasks = useCallback(async () => {
    if (!canManageTasks) return;
    setTasksLoading(true);
    try {
      const effectiveSearch = taskSearch.trim() || (focusId ? focusId.trim() : '');
      const res = await adminApi.getTasks({
        search: effectiveSearch || undefined,
        status: taskStatusFilter,
        page: taskPage,
        limit: taskLimit,
      });
      const fetched = res.tasks ?? [];
      if (typeof res.total === 'number') {
        setTasks(fetched);
        setTasksTotal(res.total);
      } else {
        const q = effectiveSearch.toLowerCase();
        const filtered = fetched.filter((t) => {
          const matchesStatus = taskStatusFilter === 'all' || t.status === taskStatusFilter;
          const matchesQuery =
            !q ||
            t.id.toLowerCase() === q ||
            t.title.toLowerCase().includes(q) ||
            t.description.toLowerCase().includes(q) ||
            (t.category || '').toLowerCase().includes(q);
          return matchesStatus && matchesQuery;
        });
        setTasksTotal(filtered.length);
        const start = (taskPage - 1) * taskLimit;
        setTasks(filtered.slice(start, start + taskLimit));
      }
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load micro-tasks',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setTasksLoading(false);
    }
  }, [canManageTasks, taskSearch, focusId, taskStatusFilter, taskPage, pushToast]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  useEffect(() => {
    if (!focusId || tasksLoading || autoOpenedIdRef.current === focusId) return;
    const match = tasks.find((t) => t.id === focusId);
    if (match) {
      autoOpenedIdRef.current = focusId;
      setDetailTask(match);
    }
  }, [focusId, tasks, tasksLoading]);

  async function handleTaskStatus(
    task: MicroTask,
    status: 'active' | 'paused' | 'completed' | 'archived',
  ) {
    try {
      await adminApi.updateTaskStatus({ taskId: task.id, status });
      pushToast({
        variant: 'success',
        title: `Task ${status}`,
        description: task.title,
      });
      await Promise.all([loadTasks(), refreshAdminData()]);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Status update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  async function handleDeleteTask() {
    if (!deleteTarget || deletingTaskId || !canManageTasks || isAdvertiserTask(deleteTarget)) {
      return;
    }
    const target = deleteTarget;
    setDeletingTaskId(target.id);
    setDeleteError(null);
    try {
      const res = await adminApi.deleteTask({ taskId: target.id });
      const removedId = res.deletedTaskId || target.id;
      setTasks((prev) => prev.filter((item) => item.id !== removedId));
      setDeleteTarget(null);
      pushToast({
        variant: 'success',
        title: 'Micro-task permanently deleted',
        description:
          res.message ||
          `Removed "${target.title}" and ${res.deletedSubmissionsCount ?? 0} linked submission record(s).`,
      });
      await Promise.all([loadTasks(), refreshAdminData()]);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to delete task.';
      setDeleteError(message);
      pushToast({
        variant: 'error',
        title: 'Failed to delete task',
        description: message,
      });
    } finally {
      setDeletingTaskId(null);
    }
  }

  return (
    <div className="space-y-4">
      {focusId ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-500/35 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200">
          <span>
            Deep-linked task:{' '}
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
          {TASK_STATUS_FILTERS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                onStatusChange(st);
                setTaskPage(1);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                taskStatusFilter === st
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const next = taskSearchInput.trim();
            setTaskPage(1);
            setTaskSearch(next);
            onQueryChange(next);
          }}
          className="flex items-center gap-2"
        >
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              aria-label="Search micro-tasks"
              value={taskSearchInput}
              onChange={(e) => {
                const next = e.target.value;
                setTaskSearchInput(next);
                if (!next.trim() && taskSearch) {
                  setTaskSearch('');
                  onQueryChange('');
                  setTaskPage(1);
                }
              }}
              placeholder="Search title, category..."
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

      <div className="overflow-hidden fintech-card rounded-xl">
        {tasksLoading ? (
          <TableSkeleton rows={5} cols={6} />
        ) : tasks.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm text-slate-400">
              {taskSearch || taskStatusFilter !== 'all'
                ? 'No micro-tasks match your search or status filter.'
                : 'No micro-tasks configured yet.'}
            </p>
            {!taskSearch && taskStatusFilter === 'all' ? (
              <button
                type="button"
                onClick={onOpenCreate}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create First Task</span>
              </button>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800/80 bg-[#060913] text-xs font-medium text-slate-400">
                <tr>
                  <th className="px-5 py-3">Task</th>
                  <th className="px-5 py-3">Category</th>
                  <th className="px-5 py-3">Verification</th>
                  <th className="px-5 py-3 text-right">Reward</th>
                  <th className="px-5 py-3">Slot Progress</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {tasks.map((task) => {
                  const max = Math.max(1, task.max_completions || 1);
                  const completedCount = getTaskCompletedCount(task);
                  const pct = Math.min(100, Math.round((completedCount / max) * 100));
                  const isAutoJoin = task.verification_type === 'auto_telegram_join';
                  const isAutoCpa = task.verification_type === 'auto_cpa_postback';
                  const isAdvTask = isAdvertiserTask(task);
                  const isFocused = focusId === task.id;
                  return (
                    <tr
                      key={task.id}
                      className={
                        isFocused
                          ? 'bg-sky-500/10 ring-1 ring-inset ring-sky-500/40'
                          : 'hover:bg-slate-800/30'
                      }
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium text-slate-100">{task.title}</p>
                          {isAdvTask ? (
                            <span className="inline-flex items-center gap-1 rounded border border-indigo-500/35 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-300 whitespace-nowrap">
                              <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                              <span>Advertiser Escrow</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded border border-slate-700/80 bg-slate-800/70 px-2 py-0.5 text-[11px] font-medium text-slate-300 whitespace-nowrap">
                              Platform Task
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 max-w-md truncate text-xs text-slate-400">
                          {task.description}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <EntityRefLink type="task" id={task.id} />
                          {task.advertiser_id ? (
                            <EntityRefLink type="advertiser" id={task.advertiser_id} />
                          ) : null}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-300">
                        <p className="font-medium text-slate-200">
                          {normalizeTaskCategory(task.category)}
                        </p>
                        {(() => {
                          const countries = normalizeSelectedCountries(task.allowed_countries);
                          if (isInternationalSelection(countries)) {
                            return (
                              <p className="mt-0.5 text-[11px] text-slate-400">
                                <span aria-hidden="true">🌍</span> International
                              </p>
                            );
                          }
                          const visible = countries.slice(0, 3);
                          const remaining = countries.length - visible.length;
                          return (
                            <div className="mt-1 flex flex-wrap items-center gap-1">
                              {visible.map((code) => (
                                <span
                                  key={code}
                                  title={getCountryName(code)}
                                  className="inline-flex items-center gap-1 rounded border border-slate-700/80 bg-slate-900/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-200 whitespace-nowrap"
                                >
                                  <span aria-hidden="true">{getCountryFlag(code)}</span>
                                  <span>{code}</span>
                                </span>
                              ))}
                              {remaining > 0 ? (
                                <span
                                  title={countries
                                    .slice(3)
                                    .map((code) => formatCountryLabel(code))
                                    .join(', ')}
                                  className="rounded border border-slate-800 bg-slate-950/70 px-1.5 py-0.5 text-[10px] text-slate-400 whitespace-nowrap"
                                >
                                  +{remaining} more
                                </span>
                              ) : null}
                            </div>
                          );
                        })()}
                        {isRestrictedDevices(task.allowed_devices) ? (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {normalizeAllowedDevices(task.allowed_devices).map((device) => (
                              <span
                                key={device}
                                className="inline-flex items-center gap-1 rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-300 whitespace-nowrap"
                              >
                                {device === 'desktop' ? (
                                  <Monitor className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                ) : (
                                  <Smartphone className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                )}
                                <span>{getDeviceBadgeLabel(device)}</span>
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-5 py-3.5">
                        {isAutoJoin ? (
                          <div>
                            <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-300 whitespace-nowrap">
                              <Bot className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>Instant Bot Verify</span>
                            </span>
                            {task.verification_chat_id ? (
                              <p className="mt-1 font-mono text-[11px] text-slate-400">
                                {task.verification_chat_id}
                              </p>
                            ) : null}
                          </div>
                        ) : isAutoCpa ? (
                          <span className="inline-flex items-center gap-1.5 rounded-md border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 text-xs font-medium text-violet-300 whitespace-nowrap">
                            <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>Auto CPA · {normalizeCpaNetwork(task.cpa_network)}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-xs font-medium text-slate-300 whitespace-nowrap">
                            <ImageIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>Manual Screenshot</span>
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-emerald-400">
                        {formatCoins(getTaskRewardCoins(task))}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="w-40">
                          <div className="flex justify-between font-mono text-xs tabular-nums text-slate-300">
                            <span>
                              {formatNumber(completedCount)} / {formatNumber(task.max_completions)}
                            </span>
                            <span>{pct}%</span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                            <div
                              className="h-full rounded-full bg-blue-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <StatusBadge status={task.status} />
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailTask(task)}
                            title="Inspect timeline and admin notes"
                            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#060913] px-2 py-1 text-xs font-medium text-slate-200 hover:border-blue-500/50 hover:text-sky-300"
                          >
                            <Eye className="h-3 w-3" />
                            <span>Inspect</span>
                          </button>

                          {canReviewSubmissions ? (
                            <button
                              type="button"
                              onClick={() => onInspectProofs(task)}
                              title="Filter submissions for this task"
                              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#060913] px-2 py-1 text-xs font-medium text-slate-300 hover:border-blue-500/50 hover:text-sky-300"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              <span>Proofs</span>
                            </button>
                          ) : null}

                          <button
                            type="button"
                            onClick={() => setEditTarget(task)}
                            title="Edit task"
                            className="inline-flex items-center gap-1 rounded border border-blue-500/35 bg-blue-500/10 px-2 py-1 text-xs font-medium text-blue-300 hover:bg-blue-500/20"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>Edit</span>
                          </button>

                          {task.status === 'active' ? (
                            <button
                              type="button"
                              onClick={() => void handleTaskStatus(task, 'paused')}
                              title="Pause task"
                              className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
                            >
                              <Pause className="h-3 w-3" />
                              <span>Pause</span>
                            </button>
                          ) : task.status === 'paused' ? (
                            <button
                              type="button"
                              onClick={() => void handleTaskStatus(task, 'active')}
                              title="Activate task"
                              className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-xs text-emerald-300 hover:bg-emerald-500/20"
                            >
                              <Play className="h-3 w-3" />
                              <span>Activate</span>
                            </button>
                          ) : null}

                          {task.status !== 'completed' && task.status !== 'archived' ? (
                            <button
                              type="button"
                              onClick={() => void handleTaskStatus(task, 'completed')}
                              title="Mark completed"
                              className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              <span>Complete</span>
                            </button>
                          ) : null}

                          {task.status !== 'archived' ? (
                            <button
                              type="button"
                              onClick={() => void handleTaskStatus(task, 'archived')}
                              title="Archive task"
                              className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-xs text-slate-400 hover:bg-slate-800 hover:text-amber-300"
                            >
                              <Archive className="h-3 w-3" />
                              <span>Archive</span>
                            </button>
                          ) : null}

                          {canManageTasks ? (
                            <button
                              type="button"
                              disabled={deletingTaskId === task.id || isAdvTask}
                              onClick={() => {
                                if (isAdvTask) return;
                                setDeleteError(null);
                                setDeleteTarget(task);
                              }}
                              title={
                                isAdvTask
                                  ? 'Escrow-backed advertiser tasks must be paused or cancelled from Advertisers -> Campaigns.'
                                  : 'Permanently delete task'
                              }
                              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-xs font-medium transition-colors ${
                                isAdvTask
                                  ? 'cursor-not-allowed border-slate-800 bg-slate-900/60 text-slate-600'
                                  : 'border-red-500/35 bg-red-500/10 text-red-300 hover:border-red-500/60 hover:bg-red-500/20 hover:text-red-200 disabled:opacity-50'
                              }`}
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>Delete</span>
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
          page={taskPage}
          limit={taskLimit}
          total={tasksTotal}
          onPageChange={setTaskPage}
          disabled={tasksLoading}
        />
      </div>

      {/* Create Task Modal */}
      <TaskFormModal
        open={createOpen}
        mode="create"
        onClose={onCloseCreate}
        onSaved={async () => {
          await Promise.all([loadTasks(), refreshAdminData()]);
        }}
      />

      {/* Edit Task Modal */}
      <TaskFormModal
        open={Boolean(editTarget)}
        mode="edit"
        task={editTarget}
        onClose={() => setEditTarget(null)}
        onSaved={async () => {
          await Promise.all([loadTasks(), refreshAdminData()]);
        }}
      />

      {/* Task Detail & Traceability Modal */}
      <TaskDetailModal
        task={detailTask}
        canViewAuditLogs={canViewAuditLogs}
        onClose={() => {
          setDetailTask(null);
          if (focusId) {
            autoOpenedIdRef.current = '';
            onClearFocusId();
          }
        }}
      />

      {/* Permanent Task Deletion Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        title="Delete Micro-Task Permanently"
        subtitle={deleteTarget?.title}
        onClose={() => {
          if (!deletingTaskId) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
        busy={Boolean(deletingTaskId)}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-xs leading-relaxed text-red-200">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              <div className="space-y-1.5">
                <p className="font-semibold text-red-100">
                  This action permanently deletes the micro-task and cannot be undone.
                </p>
                <p className="text-red-200/90">
                  All pending and linked submission records as well as uploaded proof screenshots
                  associated with this task will be permanently removed.
                </p>
                <p className="text-slate-300">
                  Users&apos; already-credited wallet balances and past transaction history will
                  remain intact.
                </p>
              </div>
            </div>
          </div>

          {deleteTarget ? (
            <div className="rounded-lg border border-slate-800 bg-[#060913] px-3.5 py-2.5 text-xs text-slate-300">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Task Reward</span>
                <span className="font-mono font-semibold text-emerald-400">
                  {formatCoins(getTaskRewardCoins(deleteTarget))}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="text-slate-400">Completions</span>
                <span className="font-mono text-slate-200">
                  {formatNumber(getTaskCompletedCount(deleteTarget))} /{' '}
                  {formatNumber(deleteTarget.max_completions)}
                </span>
              </div>
            </div>
          ) : null}

          {deleteError ? (
            <div className="rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-300">
              {deleteError}
            </div>
          ) : null}

          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              disabled={Boolean(deletingTaskId)}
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
              disabled={Boolean(deletingTaskId)}
              onClick={() => void handleDeleteTask()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-500 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{deletingTaskId ? 'Deleting...' : 'Delete Permanently'}</span>
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
