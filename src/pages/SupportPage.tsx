import { useEffect, useState } from 'react';
import { Inbox, Megaphone, MessageSquare, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { hasPermission } from '../lib/rbac';
import { formatNumber } from '../lib/formatters';
import { useUrlState } from '../hooks/useUrlState';
import { AccessDenied } from '../components/ui/AccessDenied';
import { SupportInboxTab } from '../features/support/SupportInboxTab';
import { BroadcastTab } from '../features/support/BroadcastTab';

type SupportViewTab = 'inbox' | 'broadcast';

export function SupportPage() {
  const { admin, openSupportCount } = useAuth();
  const { tab: urlTab, setTab } = useUrlState();

  const canAccess = hasPermission(admin?.role, 'manage_support');
  const canManageSettings = hasPermission(admin?.role, 'manage_settings');

  const initialTab: SupportViewTab =
    urlTab === 'broadcast' && canManageSettings ? 'broadcast' : 'inbox';
  const [viewTab, setViewTab] = useState<SupportViewTab>(initialTab);
  const [openCount, setOpenCount] = useState(openSupportCount);
  const [inboxLoading, setInboxLoading] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);

  useEffect(() => {
    setOpenCount(openSupportCount);
  }, [openSupportCount]);

  useEffect(() => {
    if (urlTab === 'broadcast' && canManageSettings) {
      setViewTab('broadcast');
    } else if (urlTab === 'inbox') {
      setViewTab('inbox');
    }
  }, [urlTab, canManageSettings]);

  useEffect(() => {
    if (!canManageSettings && viewTab === 'broadcast') {
      setViewTab('inbox');
    }
  }, [canManageSettings, viewTab]);

  if (!canAccess) {
    return <AccessDenied role={admin?.role} required="Support Messages" />;
  }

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
                onClick={() => {
                  setViewTab('inbox');
                  setTab('inbox');
                }}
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
                onClick={() => {
                  setViewTab('broadcast');
                  setTab('broadcast');
                }}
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
              disabled={inboxLoading}
              onClick={() => setRefreshSignal((n) => n + 1)}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-700 bg-[#0B1120] px-3.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-600 hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${inboxLoading ? 'animate-spin' : ''}`} />
              <span>Refresh Inbox</span>
            </button>
          ) : null}
        </div>
      </div>

      {effectiveTab === 'broadcast' && canManageSettings ? (
        <BroadcastTab />
      ) : (
        <SupportInboxTab
          refreshSignal={refreshSignal}
          onOpenCountChange={setOpenCount}
          onLoadingChange={setInboxLoading}
        />
      )}
    </div>
  );
}
