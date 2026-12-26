import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CornerDownLeft, Hash, Search, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { canAccessRoute } from '../../lib/rbac';
import { detectQuickJumpSuggestions } from '../../lib/entityLinks';

export interface QuickJumpRouteItem {
  to: string;
  label: string;
  group: string;
  icon: LucideIcon;
  keywords?: string;
}

interface PaletteEntry {
  id: string;
  label: string;
  subtitle: string;
  href: string;
  group: string;
  icon?: LucideIcon;
}

export function QuickJumpPalette({
  open,
  onClose,
  routes,
}: {
  open: boolean;
  onClose: () => void;
  routes: QuickJumpRouteItem[];
}) {
  const { admin } = useAuth();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const trimmed = query.trim();
    const lower = trimmed.toLowerCase();
    const list: PaletteEntry[] = [];

    // 1. Smart entity / pattern detections
    if (trimmed) {
      const smart = detectQuickJumpSuggestions(trimmed, admin?.role);
      for (const s of smart) {
        list.push({
          id: s.id,
          label: s.label,
          subtitle: s.subtitle,
          href: s.href,
          group: 'Detected Records & References',
        });
      }
    }

    // 2. Matching routes / tabs
    const matchedRoutes = trimmed
      ? routes.filter(
          (r) =>
            r.label.toLowerCase().includes(lower) ||
            r.group.toLowerCase().includes(lower) ||
            (r.keywords ?? '').toLowerCase().includes(lower),
        )
      : routes;

    for (const r of matchedRoutes) {
      list.push({
        id: `route-${r.to}`,
        label: r.label,
        subtitle: r.group,
        href: r.to,
        group: trimmed ? 'Matching Pages & Tabs' : r.group,
        icon: r.icon,
      });
    }

    // 3. Generic cross-page search actions when query isn't empty
    if (trimmed) {
      const searchTargets: { path: string; label: string; subtitle: string; href: string }[] = [
        {
          path: '/users',
          label: `Search Users for "${trimmed}"`,
          subtitle: '/users',
          href: `/users?q=${encodeURIComponent(trimmed)}`,
        },
        {
          path: '/withdrawals',
          label: `Search Withdrawals for "${trimmed}"`,
          subtitle: '/withdrawals',
          href: `/withdrawals?q=${encodeURIComponent(trimmed)}`,
        },
        {
          path: '/transactions',
          label: `Search Transactions for "${trimmed}"`,
          subtitle: '/transactions',
          href: `/transactions?q=${encodeURIComponent(trimmed)}`,
        },
        {
          path: '/audit-logs',
          label: `Search Audit Logs for "${trimmed}"`,
          subtitle: '/audit-logs',
          href: `/audit-logs?q=${encodeURIComponent(trimmed)}`,
        },
      ];

      for (const st of searchTargets) {
        if (
          canAccessRoute(admin?.role, st.path) &&
          !list.some((existing) => existing.href === st.href)
        ) {
          list.push({
            id: `search-${st.path}`,
            label: st.label,
            subtitle: st.subtitle,
            href: st.href,
            group: 'Search Across Console',
          });
        }
      }
    }

    return list;
  }, [admin?.role, query, routes]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    setActiveIndex((prev) => {
      if (entries.length === 0) return 0;
      return prev >= entries.length ? entries.length - 1 : prev;
    });
  }, [entries.length]);

  useEffect(() => {
    if (!open) return;
    itemRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  function handleSelect(entry: PaletteEntry | undefined) {
    if (!entry) return;
    navigate(entry.href);
    onClose();
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (entries.length === 0 ? 0 : (prev + 1) % entries.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        entries.length === 0 ? 0 : (prev - 1 + entries.length) % entries.length,
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const safeIndex = entries.length > 0 ? Math.min(activeIndex, entries.length - 1) : 0;
      handleSelect(entries[safeIndex]);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh]"
      role="dialog"
      aria-modal="true"
      aria-label="Quick-Jump Command Palette"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-xs"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className="relative z-10 w-full max-w-xl overflow-hidden rounded-2xl border border-slate-700/80 bg-[#0A1124] shadow-2xl"
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 border-b border-slate-800 px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-blue-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to page, SUP-..., @username, Telegram ID, wallet, tx hash, or UUID..."
            aria-label="Quick-jump search"
            className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Quick-Jump palette"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {entries.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500">
              No matching pages or actions for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <div className="space-y-1">
              {entries.map((entry, idx) => {
                const active = idx === activeIndex;
                const Icon = entry.icon ?? Hash;
                const showHeading = idx === 0 || entries[idx - 1].group !== entry.group;
                return (
                  <div key={entry.id}>
                    {showHeading ? (
                      <p className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        {entry.group}
                      </p>
                    ) : null}
                    <button
                      ref={(el) => {
                        itemRefs.current[idx] = el;
                      }}
                      type="button"
                      data-active={active ? 'true' : 'false'}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleSelect(entry)}
                      className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                        active
                          ? 'bg-blue-600/20 text-white ring-1 ring-inset ring-blue-500/40'
                          : 'text-slate-300 hover:bg-slate-800/60'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={`h-3.5 w-3.5 shrink-0 ${
                            active ? 'text-blue-300' : 'text-slate-400'
                          }`}
                        />
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{entry.label}</span>
                          <span className="block truncate font-mono text-[10px] text-slate-400">
                            {entry.subtitle}
                          </span>
                        </span>
                      </span>
                      {active ? (
                        <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-blue-300" />
                      ) : null}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-[#060B1A] px-4 py-2 text-[11px] text-slate-500">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                ↑↓
              </kbd>{' '}
              Navigate
            </span>
            <span>
              <kbd className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                Enter
              </kbd>{' '}
              Open
            </span>
            <span>
              <kbd className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                Esc
              </kbd>{' '}
              Close
            </span>
          </div>
          <span className="font-mono text-[10px] text-slate-400">
            Detects SUP-*, @user, TG ID, tx/wallet, UUID
          </span>
        </div>
      </div>
    </div>
  );
}
