import { Webhook } from 'lucide-react';
import { formatDateTime, formatNumber, truncateMiddle } from '../../lib/formatters';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { TableSkeleton } from '../../components/ui/Skeletons';
import type { PaymentWebhookLog } from '../../types/admin';

interface WebhookLogsTabProps {
  logs: PaymentWebhookLog[];
  loading: boolean;
}

export function WebhookLogsTab({ logs, loading }: WebhookLogsTabProps) {
  return (
    <div className="overflow-hidden fintech-card rounded-xl">
      <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-3.5">
        <div className="flex items-center gap-2">
          <Webhook className="h-4 w-4 text-sky-400" />
          <h2 className="text-sm font-semibold text-slate-100">
            Inbound Crypto Payment Webhook Logs
          </h2>
        </div>
        <span className="font-mono text-xs text-slate-400">{formatNumber(logs.length)} events</span>
      </div>
      {loading ? (
        <TableSkeleton rows={6} cols={6} />
      ) : logs.length === 0 ? (
        <div className="px-6 py-12 text-center text-xs text-slate-400">
          No payment webhook logs recorded yet.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
              <tr>
                <th className="px-5 py-3">Provider</th>
                <th className="px-5 py-3">Signature</th>
                <th className="px-5 py-3">HTTP Status</th>
                <th className="px-5 py-3">Verification Error</th>
                <th className="px-5 py-3">IP Address</th>
                <th className="px-5 py-3">Payload Hash</th>
                <th className="px-5 py-3 text-right">Received</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-800/30">
                  <td className="px-5 py-3 font-mono font-semibold uppercase text-slate-200">
                    {log.provider}
                  </td>
                  <td className="px-5 py-3">
                    <StatusBadge
                      status={log.signature_valid === true ? 'valid' : 'failed'}
                      labelOverride={
                        log.signature_valid === true
                          ? 'Signature Valid'
                          : log.signature_valid === false
                            ? 'Invalid Sig'
                            : 'Unchecked'
                      }
                    />
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-200">{log.http_status ?? '—'}</td>
                  <td className="max-w-xs truncate px-5 py-3 text-rose-300">
                    {log.verification_error || '—'}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-300">{log.ip_address || '—'}</td>
                  <td className="px-5 py-3 font-mono text-slate-400">
                    {truncateMiddle(log.payload_hash, 10, 8)}
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-400">
                    {formatDateTime(log.created_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
