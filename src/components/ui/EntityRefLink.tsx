import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ENTITY_TYPE_LABELS, getEntityHref, normalizeEntityType } from '../../lib/entityLinks';

interface EntityRefLinkProps {
  type: string;
  id: string | number | null | undefined;
  label?: string;
  extra?: Record<string, string>;
  hideTypePrefix?: boolean;
  hideCopy?: boolean;
  className?: string;
  fallback?: string;
}

function formatShortId(rawId: string): string {
  if (rawId.length <= 12) return rawId;
  return `${rawId.slice(0, 8)}…`;
}

export function EntityRefLink({
  type,
  id,
  label,
  extra,
  hideTypePrefix = false,
  hideCopy = false,
  className = '',
  fallback = '—',
}: EntityRefLinkProps) {
  const { admin } = useAuth();
  const [copied, setCopied] = useState(false);

  const cleanId = id !== null && id !== undefined ? String(id).trim() : '';
  if (!cleanId) {
    return <span className="font-mono text-xs text-slate-500">{fallback}</span>;
  }

  const normalizedType = normalizeEntityType(type);
  const typeLabel = ENTITY_TYPE_LABELS[normalizedType] ?? normalizedType;
  const href = getEntityHref(type, cleanId, extra, admin?.role);
  const displayText =
    label ?? (hideTypePrefix ? formatShortId(cleanId) : `${typeLabel} · ${formatShortId(cleanId)}`);

  async function handleCopy(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(cleanId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API unavailable
    }
  }

  return (
    <span className={`inline-flex max-w-full items-center gap-1 align-middle ${className}`}>
      {href ? (
        <Link
          to={href}
          onClick={(e) => e.stopPropagation()}
          title={`Open ${typeLabel}: ${cleanId}`}
          className="inline-flex min-w-0 items-center gap-1 rounded border border-slate-700/80 bg-[#060913] px-1.5 py-0.5 font-mono text-[11px] text-sky-300 transition-colors hover:border-sky-500/50 hover:bg-sky-500/10 hover:text-sky-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <span className="truncate">{displayText}</span>
          <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-70" />
        </Link>
      ) : (
        <span
          title={`${typeLabel}: ${cleanId}`}
          className="inline-flex min-w-0 items-center rounded border border-slate-800 bg-[#060913] px-1.5 py-0.5 font-mono text-[11px] text-slate-300"
        >
          <span className="truncate">{displayText}</span>
        </span>
      )}

      {!hideCopy ? (
        <button
          type="button"
          onClick={(e) => void handleCopy(e)}
          aria-label={`Copy ${typeLabel} ID ${cleanId}`}
          title={copied ? 'Copied' : `Copy ${cleanId}`}
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-slate-800 bg-[#060913] text-slate-400 transition-colors hover:border-slate-700 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          {copied ? (
            <Check className="h-2.5 w-2.5 text-emerald-400" />
          ) : (
            <Copy className="h-2.5 w-2.5" />
          )}
        </button>
      ) : null}
    </span>
  );
}
