import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Filter,
  Globe,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { adminApi } from '../../lib/adminApi';
import { useAuth } from '../../context/AuthContext';
import { hasPermission } from '../../lib/rbac';
import { formatDateTime, getErrorMessage } from '../../lib/formatters';
import type { EntityTargetType, EntityTimelineEvent } from '../../types/admin';

const SOURCE_META: Record<string, { label: string; badgeClass: string; dotClass: string }> = {
  audit: {
    label: 'Audit',
    badgeClass: 'border-blue-500/35 bg-blue-500/10 text-blue-300',
    dotClass: 'bg-blue-400',
  },
  transaction: {
    label: 'Transaction',
    badgeClass: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300',
    dotClass: 'bg-emerald-400',
  },
  withdrawal: {
    label: 'Withdrawal',
    badgeClass: 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300',
    dotClass: 'bg-cyan-400',
  },
  submission: {
    label: 'Submission',
    badgeClass: 'border-indigo-500/35 bg-indigo-500/10 text-indigo-300',
    dotClass: 'bg-indigo-400',
  },
  ledger: {
    label: 'Ledger',
    badgeClass: 'border-teal-500/35 bg-teal-500/10 text-teal-300',
    dotClass: 'bg-teal-400',
  },
  deposit: {
    label: 'Deposit',
    badgeClass: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300',
    dotClass: 'bg-emerald-400',
  },
  campaign: {
    label: 'Campaign',
    badgeClass: 'border-violet-500/35 bg-violet-500/10 text-violet-300',
    dotClass: 'bg-violet-400',
  },
  review: {
    label: 'Review',
    badgeClass: 'border-amber-500/35 bg-amber-500/10 text-amber-300',
    dotClass: 'bg-amber-400',
  },
  admin_note: {
    label: 'Admin Note',
    badgeClass: 'border-red-500/35 bg-red-500/10 text-red-300',
    dotClass: 'bg-red-400',
  },
};

const ALL_KNOWN_SOURCES = [
  'audit',
  'transaction',
  'withdrawal',
  'submission',
  'ledger',
  'deposit',
  'campaign',
  'review',
  'admin_note',
] as const;

export function EntityTimelinePanel({
  targetType,
  targetId,
}: {
  targetType: EntityTargetType;
  targetId: string;
}) {
  const { admin } = useAuth();
  const canViewAuditLogs = hasPermission(admin?.role, 'view_audit_logs');

  const [events, setEvents] = useState<EntityTimelineEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  const loadTimeline = useCallback(async () => {
    if (!canViewAuditLogs || !targetId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getEntityTimeline({
        targetType,
        targetId,
        limit: 60,
      });
      setEvents(res.events ?? []);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [canViewAuditLogs, targetId, targetType]);

  useEffect(() => {
    setSourceFilter('all');
    setExpandedKeys({});
    void loadTimeline();
  }, [loadTimeline]);

  const availableSources = useMemo(() => {
    const present = new Set(events.map((e) => e.source));
    return ALL_KNOWN_SOURCES.filter((s) => present.has(s)).concat(
      Array.from(present).filter(
        (s) => !(ALL_KNOWN_SOURCES as readonly string[]).includes(s),
      ) as never[],
    );
  }, [events]);

  const filteredEvents = useMemo(() => {
    if (sourceFilter === 'all') return events;
    return events.filter((e) => e.source === sourceFilter);
  }, [events, sourceFilter]);

  if (!canViewAuditLogs) {
    return (
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <p className="font-semibold text-amber-100">Audit Timeline Restricted</p>
            <p className="mt-1 text-amber-200/85">
              Your role does not include <span className="font-mono">view_audit_logs</span>{' '}
              permission required to view unified entity traceability logs.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#060913] px-3.5 py-2.5">
        <div className="flex items-center gap-2 text-xs text-slate-300">
          <Clock className="h-3.5 w-3.5 text-sky-400" />
          <span className="font-medium">
            {filteredEvents.length} {filteredEvents.length === 1 ? 'event' : 'events'}
          </span>
          {sourceFilter !== 'all' ? (
            <span className="text-slate-500">({events.length} total)</span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5">
            <Filter className="h-3.5 w-3.5 text-slate-400" />
            <select
              aria-label="Filter timeline by source"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="h-8 rounded-md border border-slate-700 bg-[#0B1120] px-2.5 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
            >
              <option value="all">All Sources ({events.length})</option>
              {availableSources.map((src) => {
                const count = events.filter((e) => e.source === src).length;
                const label = SOURCE_META[src]?.label ?? src;
                return (
                  <option key={src} value={src}>
                    {label} ({count})
                  </option>
                );
              })}
            </select>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadTimeline()}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-700 bg-[#0B1120] px-2.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error ? (
        <div className="rounded-lg border border-red-500/40 bg-red-950/40 px-3.5 py-2.5 text-xs text-red-300">
          {error}
        </div>
      ) : null}

      {loading && events.length === 0 ? (
        <div className="space-y-2 py-6">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-14 animate-pulse rounded-lg border border-slate-800/70 bg-[#060913]"
            />
          ))}
        </div>
      ) : filteredEvents.length === 0 ? (
        <div className="rounded-lg border border-slate-800/80 bg-[#060913] px-4 py-8 text-center text-xs text-slate-500">
          No chronological events recorded for this {targetType}.
        </div>
      ) : (
        <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
          {filteredEvents.map((ev, idx) => {
            const key = `${ev.source}-${ev.created_at}-${idx}`;
            const metaInfo = SOURCE_META[ev.source] ?? {
              label: ev.source,
              badgeClass: 'border-slate-700 bg-slate-800/70 text-slate-300',
              dotClass: 'bg-slate-400',
            };
            const hasMeta = Boolean(ev.meta && Object.keys(ev.meta).length > 0);
            const expanded = Boolean(expandedKeys[key]);

            return (
              <div
                key={key}
                className="relative rounded-lg border border-slate-800/80 bg-[#060913] px-3.5 py-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-medium ${metaInfo.badgeClass}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${metaInfo.dotClass}`} />
                      <span>{metaInfo.label}</span>
                    </span>
                    <span className="text-xs font-medium text-slate-100">{ev.event}</span>
                  </div>

                  <div className="flex items-center gap-2.5 text-[11px] text-slate-400">
                    {ev.ip ? (
                      <span className="inline-flex items-center gap-1 font-mono text-slate-300">
                        <Globe className="h-3 w-3 text-slate-500" />
                        <span>{ev.ip}</span>
                      </span>
                    ) : null}
                    <span className="font-mono tabular-nums">{formatDateTime(ev.created_at)}</span>
                  </div>
                </div>

                {hasMeta ? (
                  <div className="mt-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }))
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-400 hover:text-sky-300"
                    >
                      {expanded ? (
                        <ChevronDown className="h-3 w-3" />
                      ) : (
                        <ChevronRight className="h-3 w-3" />
                      )}
                      <span>{expanded ? 'Hide metadata' : 'Inspect metadata'}</span>
                    </button>

                    {expanded ? (
                      <pre className="mt-2 max-h-48 overflow-auto rounded-md border border-slate-800/80 bg-[#050914] p-2.5 font-mono text-[11px] leading-relaxed text-slate-300">
                        {JSON.stringify(ev.meta, null, 2)}
                      </pre>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
