import { AlertTriangle, CheckCircle2, Clock, PauseCircle, ShieldAlert, XCircle } from 'lucide-react';

type Tone = 'emerald' | 'amber' | 'red' | 'blue' | 'slate';

const STATUS_MAP: Record<string, { label: string; tone: Tone; icon: typeof CheckCircle2 }> = {
  active: { label: 'Active', tone: 'emerald', icon: CheckCircle2 },
  available: { label: 'Available', tone: 'emerald', icon: CheckCircle2 },
  approved: { label: 'Approved', tone: 'emerald', icon: CheckCircle2 },
  resolved: { label: 'Resolved', tone: 'emerald', icon: CheckCircle2 },
  success: { label: 'Success', tone: 'emerald', icon: CheckCircle2 },
  valid: { label: 'Valid', tone: 'emerald', icon: CheckCircle2 },
  completed: { label: 'Completed', tone: 'emerald', icon: CheckCircle2 },
  credited: { label: 'Credited', tone: 'emerald', icon: CheckCircle2 },
  paid: { label: 'Paid', tone: 'emerald', icon: CheckCircle2 },
  confirmed: { label: 'Confirmed', tone: 'emerald', icon: CheckCircle2 },
  finished: { label: 'Finished (Credited)', tone: 'emerald', icon: CheckCircle2 },
  refunded: { label: 'Refunded', tone: 'blue', icon: CheckCircle2 },
  fee_refund: { label: 'Fee Refund', tone: 'blue', icon: CheckCircle2 },
  upfront_fee: { label: 'Upfront 5% Fee', tone: 'blue', icon: CheckCircle2 },
  legacy_per_completion: { label: 'Legacy Per-Completion', tone: 'slate', icon: Clock },
  processing: { label: 'Processing', tone: 'blue', icon: Clock },
  pending: { label: 'Pending', tone: 'amber', icon: Clock },
  created: { label: 'Created', tone: 'slate', icon: Clock },
  waiting: { label: 'Waiting', tone: 'amber', icon: Clock },
  confirming: { label: 'Confirming', tone: 'blue', icon: Clock },
  sending: { label: 'Sending', tone: 'blue', icon: Clock },
  partially_paid: { label: 'Partially Paid', tone: 'amber', icon: AlertTriangle },
  open: { label: 'Open', tone: 'amber', icon: AlertTriangle },
  pending_approval: { label: 'Pending Approval', tone: 'amber', icon: Clock },
  pending_review: { label: 'Pending Review', tone: 'amber', icon: Clock },
  under_review: { label: 'Under Review', tone: 'amber', icon: Clock },
  flagged: { label: 'Flagged', tone: 'amber', icon: AlertTriangle },
  underpaid: { label: 'Underpaid', tone: 'amber', icon: AlertTriangle },
  overpaid: { label: 'Overpaid', tone: 'blue', icon: AlertTriangle },
  mismatch: { label: 'Mismatch', tone: 'red', icon: AlertTriangle },
  in_progress: { label: 'In Progress', tone: 'blue', icon: Clock },
  investigating: { label: 'Investigating', tone: 'blue', icon: Clock },
  paused: { label: 'Paused', tone: 'slate', icon: PauseCircle },
  inactive: { label: 'Inactive', tone: 'slate', icon: PauseCircle },
  archived: { label: 'Archived', tone: 'slate', icon: PauseCircle },
  cancelled: { label: 'Cancelled', tone: 'slate', icon: XCircle },
  expired: { label: 'Expired', tone: 'slate', icon: Clock },
  closed: { label: 'Closed', tone: 'slate', icon: PauseCircle },
  disabled: { label: 'Disabled', tone: 'red', icon: XCircle },
  rejected: { label: 'Rejected', tone: 'red', icon: XCircle },
  suspended: { label: 'Suspended', tone: 'red', icon: ShieldAlert },
  reversed: { label: 'Reversed', tone: 'red', icon: XCircle },
  failed: { label: 'Failed', tone: 'red', icon: XCircle },
  chargeback: { label: 'Chargeback', tone: 'red', icon: ShieldAlert },
  error: { label: 'Error', tone: 'red', icon: XCircle },
  credit_received: { label: 'Credited & Resolved', tone: 'emerald', icon: CheckCircle2 },
  admin_manual_credit: { label: 'Credited & Resolved', tone: 'emerald', icon: CheckCircle2 },
  dismiss: { label: 'Dismissed', tone: 'slate', icon: PauseCircle },
  admin_dismissed: { label: 'Dismissed', tone: 'slate', icon: PauseCircle },
  system_sla: { label: '72h Auto-SLA', tone: 'blue', icon: Clock },
  overdue: { label: 'Overdue', tone: 'red', icon: AlertTriangle },
  healthy: { label: 'Configured', tone: 'emerald', icon: CheckCircle2 },
  degraded: { label: 'Warning', tone: 'amber', icon: AlertTriangle },
  unconfigured: { label: 'Missing Config', tone: 'red', icon: XCircle },
  same_telegram_id: { label: 'Same Telegram ID', tone: 'red', icon: ShieldAlert },
  referrer_self_task: { label: 'Referrer Self-Task', tone: 'amber', icon: AlertTriangle },
  concentrated_activity: { label: 'Concentrated Activity', tone: 'amber', icon: AlertTriangle },
  raw_ip_url: { label: 'Raw IP URL', tone: 'red', icon: ShieldAlert },
  url_shortener: { label: 'URL Shortener', tone: 'amber', icon: AlertTriangle },
  strike: { label: 'Strike', tone: 'red', icon: ShieldAlert },
  warning: { label: 'Warning', tone: 'amber', icon: AlertTriangle },
  info: { label: 'Info', tone: 'blue', icon: Clock },
};

const TONE_CLASSES: Record<Tone, string> = {
  emerald: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/25',
  amber: 'text-amber-300 bg-amber-500/10 border-amber-500/25',
  red: 'text-red-300 bg-red-500/10 border-red-500/25',
  blue: 'text-blue-300 bg-blue-500/10 border-blue-500/25',
  slate: 'text-slate-300 bg-slate-800/70 border-slate-700/80',
};

export function StatusBadge({
  status,
  labelOverride,
}: {
  status: string | null | undefined;
  labelOverride?: string;
}) {
  const key = (status ?? 'unknown').toLowerCase();
  const mapped = STATUS_MAP[key] ?? {
    label: status ? status.charAt(0).toUpperCase() + status.slice(1) : 'Unknown',
    tone: 'slate' as Tone,
    icon: Clock,
  };
  const Icon = mapped.icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${TONE_CLASSES[mapped.tone]}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{labelOverride ?? mapped.label}</span>
    </span>
  );
}
