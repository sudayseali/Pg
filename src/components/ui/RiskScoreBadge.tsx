import { ShieldAlert, ShieldCheck } from 'lucide-react';
import type { FraudRiskLevel } from '../../types/admin';

function resolveRiskLevel(
  score: number,
  level?: FraudRiskLevel | string | null,
  whitelisted?: boolean | null,
): FraudRiskLevel {
  if (whitelisted || level === 'whitelisted') return 'whitelisted';
  if (level === 'critical' || level === 'high' || level === 'medium' || level === 'low') {
    return level;
  }
  if (score >= 80) return 'critical';
  if (score >= 60) return 'high';
  if (score >= 30) return 'medium';
  return 'low';
}

const LEVEL_STYLES: Record<FraudRiskLevel, string> = {
  critical: 'border-red-500/40 bg-red-500/15 text-red-300',
  high: 'border-orange-500/40 bg-orange-500/15 text-orange-300',
  medium: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  low: 'border-slate-700 bg-slate-800/70 text-slate-300',
  whitelisted: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
};

const LEVEL_LABELS: Record<FraudRiskLevel, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  whitelisted: 'Whitelisted',
};

export function RiskScoreBadge({
  score,
  level,
  whitelisted,
  reasons,
  compact = false,
}: {
  score: number | null | undefined;
  level?: FraudRiskLevel | string | null;
  whitelisted?: boolean | null;
  reasons?: string[] | null;
  compact?: boolean;
}) {
  const safeScore = typeof score === 'number' && Number.isFinite(score) ? Math.round(score) : 0;
  const resolved = resolveRiskLevel(safeScore, level, whitelisted);
  const titleText =
    reasons && reasons.length > 0
      ? `${LEVEL_LABELS[resolved]} (${safeScore}/100): ${reasons.join(' · ')}`
      : `${LEVEL_LABELS[resolved]} Risk (${safeScore}/100)`;

  return (
    <span
      title={titleText}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums whitespace-nowrap ${LEVEL_STYLES[resolved]}`}
    >
      {resolved === 'whitelisted' ? (
        <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
      ) : resolved === 'critical' || resolved === 'high' ? (
        <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
      ) : null}
      <span>{safeScore}</span>
      {!compact ? (
        <span className="font-sans text-[10px] font-medium uppercase tracking-wide opacity-90">
          {LEVEL_LABELS[resolved]}
        </span>
      ) : null}
    </span>
  );
}
