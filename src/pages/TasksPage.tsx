import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { hasPermission } from '../lib/rbac';
import { useUrlState } from '../hooks/useUrlState';
import { AccessDenied } from '../components/ui/AccessDenied';
import { TabBar, type TabBarItem } from '../components/shared/TabBar';
import { TasksCatalogTab } from '../features/tasks/TasksCatalogTab';
import { TaskSubmissionsTab } from '../features/tasks/TaskSubmissionsTab';
import type { MicroTask } from '../types/admin';

type TasksSubTab = 'tasks' | 'submissions';

export function TasksPage() {
  const { admin } = useAuth();
  const { tab, id, status, q, setTab, clearId, setStatus, setQuery } = useUrlState();

  const canManageTasks = hasPermission(admin?.role, 'manage_tasks');
  const canReviewSubmissions = hasPermission(admin?.role, 'review_submissions');
  const canViewAuditLogs = hasPermission(admin?.role, 'view_audit_logs');

  const [createOpen, setCreateOpen] = useState(false);
  const [subTaskFilter, setSubTaskFilter] = useState<{ id: string; title?: string } | null>(null);

  if (!canManageTasks && !canReviewSubmissions) {
    return <AccessDenied role={admin?.role} required="Tasks & Proof Submissions" />;
  }

  const tabs: TabBarItem<TasksSubTab>[] = [
    ...(canReviewSubmissions ? [{ id: 'submissions' as const, label: 'Proof Submissions' }] : []),
    ...(canManageTasks ? [{ id: 'tasks' as const, label: 'Micro-Tasks' }] : []),
  ];

  const validTabIds = new Set<string>(tabs.map((t) => t.id));
  const defaultTab: TasksSubTab = canReviewSubmissions ? 'submissions' : 'tasks';
  const activeTab: TasksSubTab = validTabIds.has(tab) ? (tab as TasksSubTab) : defaultTab;

  function handleInspectProofs(task: MicroTask) {
    setSubTaskFilter({ id: task.id, title: task.title });
    setTab('submissions', { status: 'all', id: null, q: null });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100">
            Micro-Tasks & Proof Verification
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Publish Telegram micro-tasks, monitor slot capacity, and verify user proof submissions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <TabBar
            tabs={tabs}
            activeTab={activeTab}
            onChange={(nextTab) => setTab(nextTab, { id: null, status: null, q: null })}
            ariaLabel="Tasks and submissions tabs"
          />

          {canManageTasks && activeTab === 'tasks' ? (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create Task</span>
            </button>
          ) : null}
        </div>
      </div>

      {activeTab === 'tasks' && canManageTasks ? (
        <TasksCatalogTab
          canManageTasks={canManageTasks}
          canReviewSubmissions={canReviewSubmissions}
          canViewAuditLogs={canViewAuditLogs}
          createOpen={createOpen}
          onCloseCreate={() => setCreateOpen(false)}
          onOpenCreate={() => setCreateOpen(true)}
          urlStatus={status}
          onStatusChange={setStatus}
          urlQuery={q}
          onQueryChange={setQuery}
          focusId={id}
          onClearFocusId={clearId}
          onInspectProofs={handleInspectProofs}
        />
      ) : null}

      {activeTab === 'submissions' && canReviewSubmissions ? (
        <TaskSubmissionsTab
          canReviewSubmissions={canReviewSubmissions}
          urlStatus={status}
          onStatusChange={setStatus}
          urlQuery={q}
          onQueryChange={setQuery}
          focusId={id}
          onClearFocusId={clearId}
          taskFilter={subTaskFilter}
          onClearTaskFilter={() => setSubTaskFilter(null)}
        />
      ) : null}
    </div>
  );
}
