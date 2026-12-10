import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { MessageSquarePlus, RefreshCw, StickyNote } from 'lucide-react';
import { adminApi } from '../../lib/adminApi';
import { useAuth } from '../../context/AuthContext';
import { hasAnyPermission } from '../../lib/rbac';
import { formatDateTime, getErrorMessage } from '../../lib/formatters';
import { StatusBadge } from '../ui/StatusBadge';
import type { AdminNoteRecord, EntityTargetType } from '../../types/admin';

type NoteSeverity = 'info' | 'warning' | 'strike';

export function AdminNotesPanel({
  targetType,
  targetId,
}: {
  targetType: EntityTargetType;
  targetId: string;
}) {
  const { admin } = useAuth();
  const canAddNotes = hasAnyPermission(admin?.role, [
    'manage_users',
    'manage_tasks',
    'manage_balances',
    'manage_withdrawals',
    'manage_support',
    'manage_settings',
  ]);

  const [notes, setNotes] = useState<AdminNoteRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [noteText, setNoteText] = useState('');
  const [severity, setSeverity] = useState<NoteSeverity>('info');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const loadNotes = useCallback(async () => {
    if (!targetId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getAdminNotes({ targetType, targetId });
      setNotes(res.notes ?? []);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [targetId, targetType]);

  useEffect(() => {
    setNoteText('');
    setSeverity('info');
    setSubmitError(null);
    void loadNotes();
  }, [loadNotes]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = noteText.trim();
    if (trimmed.length < 3) {
      setSubmitError('Please enter an internal note (minimum 3 characters).');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      await adminApi.addAdminNote({
        targetType,
        targetId,
        note: trimmed,
        severity,
        isStrike: severity === 'strike',
      });
      setNoteText('');
      setSeverity('info');
      await loadNotes();
    } catch (err) {
      setSubmitError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {canAddNotes ? (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-3 rounded-lg border border-slate-800/80 bg-[#060913] p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="admin-note-input" className="text-xs font-semibold text-slate-200">
              Add Internal Note / Strike
            </label>
            <select
              aria-label="Note severity"
              value={severity}
              onChange={(e) => setSeverity(e.target.value as NoteSeverity)}
              className="h-8 rounded-md border border-slate-700 bg-[#0B1120] px-2.5 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
            >
              <option value="info">Internal Note</option>
              <option value="warning">Warning Flag</option>
              <option value="strike">Compliance Strike</option>
            </select>
          </div>

          <textarea
            id="admin-note-input"
            rows={2}
            value={noteText}
            onChange={(e) => {
              setNoteText(e.target.value);
              if (submitError) setSubmitError(null);
            }}
            placeholder={`Record internal investigation context or strike for this ${targetType}...`}
            className="w-full rounded-lg border border-slate-800 bg-[#0B1120] p-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />

          {submitError ? (
            <div className="rounded-md border border-red-500/40 bg-red-950/40 px-3 py-1.5 text-xs text-red-300">
              {submitError}
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500">
              Visible only to internal Payvora administrators.
            </span>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              <span>{submitting ? 'Saving...' : severity === 'strike' ? 'Log Strike' : 'Save Note'}</span>
            </button>
          </div>
        </form>
      ) : null}

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-300">
          <StickyNote className="h-3.5 w-3.5 text-amber-400" />
          <span>Recorded Notes & Strikes ({notes.length})</span>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadNotes()}
          className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-700 bg-[#060913] px-2 text-[11px] font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error ? (
        <div className="rounded-lg border border-red-500/40 bg-red-950/40 px-3.5 py-2.5 text-xs text-red-300">
          {error}
        </div>
      ) : null}

      {loading && notes.length === 0 ? (
        <div className="space-y-2">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="h-16 animate-pulse rounded-lg border border-slate-800/70 bg-[#060913]"
            />
          ))}
        </div>
      ) : notes.length === 0 ? (
        <div className="rounded-lg border border-slate-800/80 bg-[#060913] px-4 py-8 text-center text-xs text-slate-500">
          No internal notes or strikes logged for this {targetType} yet.
        </div>
      ) : (
        <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
          {notes.map((item) => {
            const badgeStatus = item.is_strike ? 'strike' : item.severity || 'info';
            return (
              <div
                key={item.id}
                className="rounded-lg border border-slate-800/80 bg-[#060913] px-3.5 py-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <StatusBadge status={badgeStatus} />
                    <span className="text-xs font-medium text-slate-200">
                      {item.admin_name || item.admin_email || item.admin_id || 'Admin'}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] tabular-nums text-slate-400">
                    {formatDateTime(item.created_at)}
                  </span>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-slate-300">
                  {item.note}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
