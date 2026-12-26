import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Download, Search, SlidersHorizontal, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useUrlState } from '../hooks/useUrlState';
import { adminApi } from '../lib/adminApi';
import { hasPermission, ROLE_LABELS } from '../lib/rbac';
import {
  formatDateTime,
  formatNumber,
  formatServerReportToCsv,
  triggerCsvDownload,
} from '../lib/formatters';
import { AccessDenied } from '../components/ui/AccessDenied';
import { EntityRefLink } from '../components/ui/EntityRefLink';
import { Pagination } from '../components/ui/Pagination';
import { TableSkeleton } from '../components/ui/Skeletons';
import type { AdminRole, AuditLogEntry } from '../types/admin';

const COMMON_AUDIT_ACTIONS = [
  'approve_withdrawal',
  'reject_withdrawal',
  'adjust_user_balance',
  'update_user_status',
  'revoke_user_sessions',
  'create_task',
  'update_task',
  'update_task_status',
  'delete_task',
  'review_submission',
  'update_offer_provider',
  'update_commission_config',
  'trigger_offer_sync',
  'update_admin_offer',
  'resolve_offer_dispute',
  'update_anti_fraud_config',
  'update_setting',
  'create_admin',
  'update_admin_role',
  'reply_support_message',
  'delete_support_message',
  'update_advertiser_status',
  'update_advertiser_campaign_status',
  'resolve_deposit_discrepancy',
  'run_advertiser_sla_auto_approve',
  'update_advertiser_deposit_settings',
  'suspend_fraud_cluster',
  'clear_ip_risk_cache',
  'send_admin_broadcast',
  'admin_manual_credit',
  'admin_dismissed',
  'system_sla_auto_approve',
];

export function AuditLogsPage() {
  const { admin } = useAuth();
  const { pushToast } = useToast();
  const { q: urlQ, getParam, setParams } = useUrlState();

  const permitted = hasPermission(admin?.role, 'view_audit_logs');
  const [page, setPage] = useState(1);
  const limit = 25;
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [exportingServer, setExportingServer] = useState(false);

  // Filters (initialized and synced from URL params)
  const urlAction = getParam('action');
  const urlActorId = getParam('actorId');
  const urlActorType = getParam('actorType');
  const urlTargetType = getParam('targetType');
  const urlTargetId = getParam('targetId');

  const [searchInput, setSearchInput] = useState(urlQ);
  const [activeSearch, setActiveSearch] = useState(urlQ);
  const [filterAction, setFilterAction] = useState(urlAction);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(
    Boolean(urlActorId || urlActorType || urlTargetType || urlTargetId),
  );
  const [actorId, setActorId] = useState(urlActorId);
  const [actorType, setActorType] = useState(urlActorType);
  const [targetType, setTargetType] = useState(urlTargetType);
  const [targetId, setTargetId] = useState(urlTargetId);
  const [ipAddress, setIpAddress] = useState('');

  useEffect(() => {
    setSearchInput(urlQ);
    setActiveSearch(urlQ);
    setFilterAction(urlAction);
    setActorId(urlActorId);
    setActorType(urlActorType);
    setTargetType(urlTargetType);
    setTargetId(urlTargetId);
    if (urlActorId || urlActorType || urlTargetType || urlTargetId) {
      setShowAdvancedFilters(true);
    }
    setPage(1);
  }, [urlQ, urlAction, urlActorId, urlActorType, urlTargetType, urlTargetId]);

  const loadLogs = useCallback(async () => {
    if (!permitted) return;
    setLoading(true);
    try {
      const res = await adminApi.getAuditLogs({
        page,
        limit,
        search: activeSearch.trim() || undefined,
        filterAction: filterAction.trim() || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        actorId: actorId.trim() || undefined,
        actorType: actorType.trim() || undefined,
        targetType: targetType.trim() || undefined,
        targetId: targetId.trim() || undefined,
        ipAddress: ipAddress.trim() || undefined,
      });
      setLogs(res.logs ?? []);
      setTotal(res.total ?? 0);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load audit logs',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [
    permitted,
    page,
    activeSearch,
    filterAction,
    dateFrom,
    dateTo,
    actorId,
    actorType,
    targetType,
    targetId,
    ipAddress,
    pushToast,
  ]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  if (!permitted) {
    return <AccessDenied role={admin?.role} required="Immutable Audit Logs" />;
  }

  function toggleRow(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function handleFilterSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = searchInput.trim();
    setPage(1);
    setActiveSearch(trimmed);
    setParams({
      q: trimmed || null,
      action: filterAction.trim() || null,
      actorId: actorId.trim() || null,
      actorType: actorType.trim() || null,
      targetType: targetType.trim() || null,
      targetId: targetId.trim() || null,
    });
  }

  function handleResetFilters() {
    setSearchInput('');
    setActiveSearch('');
    setFilterAction('');
    setDateFrom('');
    setDateTo('');
    setActorId('');
    setActorType('');
    setTargetType('');
    setTargetId('');
    setIpAddress('');
    setPage(1);
    setParams({
      q: null,
      action: null,
      actorId: null,
      actorType: null,
      targetType: null,
      targetId: null,
    });
  }

  function applyQuickActionFilter(action: string) {
    setFilterAction(action);
    setPage(1);
    setParams({ action });
  }

  function applyQuickTargetTypeFilter(nextTargetType: string) {
    setTargetType(nextTargetType);
    setShowAdvancedFilters(true);
    setPage(1);
    setParams({ targetType: nextTargetType });
  }

  async function handleExportServerReport() {
    if (exportingServer) return;
    setExportingServer(true);
    try {
      const res = await adminApi.exportAdminReport({
        reportType: 'audit_logs',
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        limit: 2000,
      });
      const { csv, rowCount } = formatServerReportToCsv(res);
      const stamp = new Date().toISOString().slice(0, 10);
      triggerCsvDownload(`payvora-audit-logs-${stamp}.csv`, csv);
      pushToast({
        variant: 'success',
        title: 'Audit logs report exported',
        description: `Exported ${formatNumber(res.count ?? rowCount)} audit log row(s).`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Audit logs export failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setExportingServer(false);
    }
  }

  const hasAdvancedFilters = Boolean(actorId || actorType || targetType || targetId || ipAddress);
  const hasFilters = Boolean(
    activeSearch || filterAction || dateFrom || dateTo || hasAdvancedFilters,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100">Immutable Audit Logs</h1>
          <p className="mt-1 text-sm text-slate-400">
            Read-only cryptographic trail of all administrative mutations across Payvora.
          </p>
        </div>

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

      {/* Filters Toolbar */}
      <form
        onSubmit={handleFilterSubmit}
        className="fintech-card flex flex-wrap items-end gap-3 rounded-xl p-3.5"
      >
        <div className="min-w-[200px] flex-1">
          <label htmlFor="audit-search" className="mb-1 block text-[11px] font-medium text-slate-400">
            Search
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              id="audit-search"
              type="search"
              value={searchInput}
              onChange={(e) => {
                const next = e.target.value;
                setSearchInput(next);
                if (!next.trim() && activeSearch) {
                  setActiveSearch('');
                  setPage(1);
                }
              }}
              placeholder="Admin email, target ID, details..."
              className="h-9 w-full rounded-lg border border-slate-800 bg-[#060913] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="w-48">
          <label htmlFor="audit-action" className="mb-1 block text-[11px] font-medium text-slate-400">
            Action Filter
          </label>
          <input
            id="audit-action"
            type="text"
            list="audit-action-options"
            value={filterAction}
            onChange={(e) => {
              setFilterAction(e.target.value);
              setPage(1);
            }}
            placeholder="All actions"
            className="h-9 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
          <datalist id="audit-action-options">
            {COMMON_AUDIT_ACTIONS.map((act) => (
              <option key={act} value={act} />
            ))}
          </datalist>
        </div>

        <div>
          <label htmlFor="audit-from" className="mb-1 block text-[11px] font-medium text-slate-400">
            From Date
          </label>
          <input
            id="audit-from"
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="audit-to" className="mb-1 block text-[11px] font-medium text-slate-400">
            To Date
          </label>
          <input
            id="audit-to"
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
          />
        </div>

        <button
          type="button"
          onClick={() => setShowAdvancedFilters((prev) => !prev)}
          aria-expanded={showAdvancedFilters}
          className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
            showAdvancedFilters || hasAdvancedFilters
              ? 'border-blue-500/40 bg-blue-500/10 text-blue-200'
              : 'border-slate-700 text-slate-300 hover:bg-slate-800'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>Advanced Filters</span>
        </button>

        <button
          type="submit"
          className="h-9 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-500"
        >
          Filter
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

        {showAdvancedFilters ? (
          <div className="mt-1 grid w-full grid-cols-1 gap-3 border-t border-slate-800/80 pt-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label htmlFor="audit-actor-type" className="mb-1 block text-[11px] font-medium text-slate-400">
                Actor Type
              </label>
              <select
                id="audit-actor-type"
                value={actorType}
                onChange={(e) => {
                  setActorType(e.target.value);
                  setPage(1);
                }}
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              >
                <option value="">All actor types</option>
                <option value="admin">Admin</option>
                <option value="advertiser">Advertiser</option>
                <option value="user">User</option>
                <option value="system">System</option>
              </select>
            </div>

            <div>
              <label htmlFor="audit-actor-id" className="mb-1 block text-[11px] font-medium text-slate-400">
                Actor ID
              </label>
              <input
                id="audit-actor-id"
                type="text"
                value={actorId}
                onChange={(e) => {
                  setActorId(e.target.value);
                  setPage(1);
                }}
                placeholder="UUID or ID..."
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="audit-target-type" className="mb-1 block text-[11px] font-medium text-slate-400">
                Target Type
              </label>
              <select
                id="audit-target-type"
                value={targetType}
                onChange={(e) => {
                  setTargetType(e.target.value);
                  setPage(1);
                }}
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              >
                <option value="">All target types</option>
                <option value="user">User</option>
                <option value="advertiser">Advertiser</option>
                <option value="campaign">Campaign</option>
                <option value="task">Task</option>
                <option value="submission">Submission</option>
                <option value="withdrawal">Withdrawal</option>
                <option value="setting">Setting</option>
                <option value="offer_provider">Offer Provider</option>
                <option value="admin">Admin</option>
              </select>
            </div>

            <div>
              <label htmlFor="audit-target-id" className="mb-1 block text-[11px] font-medium text-slate-400">
                Target ID
              </label>
              <input
                id="audit-target-id"
                type="text"
                value={targetId}
                onChange={(e) => {
                  setTargetId(e.target.value);
                  setPage(1);
                }}
                placeholder="Target UUID or key..."
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="audit-ip" className="mb-1 block text-[11px] font-medium text-slate-400">
                IP Address
              </label>
              <input
                id="audit-ip"
                type="text"
                value={ipAddress}
                onChange={(e) => {
                  setIpAddress(e.target.value);
                  setPage(1);
                }}
                placeholder="e.g. 203.0.113.10"
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>
        ) : null}
      </form>

      <div className="fintech-card overflow-hidden rounded-xl">
        {loading ? (
          <TableSkeleton rows={8} cols={5} />
        ) : logs.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-400">
            No audit log entries match your filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800/80 bg-[#060913] text-xs font-medium text-slate-400">
                <tr>
                  <th className="w-10 px-4 py-3" />
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Target</th>
                  <th className="px-4 py-3 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {logs.map((log) => {
                  const expanded = Boolean(expandedIds[log.id]);
                  const actorPrimary =
                    log.admin_name ||
                    log.admin_email ||
                    log.admin_id ||
                    log.actor_id ||
                    'System';
                  const roleLabel = log.admin_role
                    ? ROLE_LABELS[log.admin_role as AdminRole] ?? log.admin_role
                    : null;

                  return (
                    <React.Fragment key={log.id}>
                      <tr className="hover:bg-slate-800/30">
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => toggleRow(log.id)}
                            aria-expanded={expanded}
                            aria-label={`Toggle details for ${log.action}`}
                            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                          >
                            {expanded ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )}
                          </button>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-blue-300">
                          <button
                            type="button"
                            onClick={() => applyQuickActionFilter(log.action)}
                            title={`Filter audit logs by action "${log.action}"`}
                            className="rounded border border-transparent px-1.5 py-0.5 text-left transition-colors hover:border-blue-500/40 hover:bg-blue-500/10 hover:text-blue-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                          >
                            {log.action}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            {log.admin_id || log.actor_id ? (
                              <EntityRefLink
                                type={log.admin_role ? 'admin' : 'admin'}
                                id={log.admin_id || log.actor_id}
                                label={actorPrimary}
                              />
                            ) : (
                              <span className="font-medium text-slate-100">{actorPrimary}</span>
                            )}
                            {roleLabel ? (
                              <span className="rounded border border-slate-700/80 bg-[#060913] px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                                {roleLabel}
                              </span>
                            ) : null}
                          </div>
                          {log.admin_email && log.admin_name ? (
                            <p className="mt-0.5 text-[11px] text-slate-400">{log.admin_email}</p>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-300">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {log.target_type ? (
                              <button
                                type="button"
                                onClick={() => applyQuickTargetTypeFilter(log.target_type!)}
                                title={`Filter audit logs by target type "${log.target_type}"`}
                                className="rounded border border-slate-700/80 bg-[#060913] px-1.5 py-0.5 font-mono text-[10px] text-slate-300 transition-colors hover:border-blue-500/40 hover:text-sky-200"
                              >
                                {log.target_type}
                              </button>
                            ) : (
                              <span className="font-mono text-slate-500">—</span>
                            )}
                            {log.target_id ? (
                              <EntityRefLink
                                type={log.target_type || 'setting'}
                                id={log.target_id}
                                hideTypePrefix
                              />
                            ) : null}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-400">
                          {formatDateTime(log.created_at)}
                        </td>
                      </tr>
                      {expanded ? (
                        <tr className="bg-[#060913]/80">
                          <td colSpan={5} className="px-6 py-4">
                            <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-[#060913] p-3 font-mono text-xs text-slate-300">
                              {JSON.stringify(log.details ?? {}, null, 2)}
                            </pre>
                          </td>
                        </tr>
                      ) : null}
                    </React.Fragment>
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
