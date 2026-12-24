import React from 'react';
import { formatDateTime } from '../../lib/formatters';
import { TableSkeleton } from '../../components/ui/Skeletons';
import { EntityRefLink } from '../../components/ui/EntityRefLink';
import { AntiFraudAutomationControlCenter } from '../../components/security/AntiFraudAutomationControlCenter';
import type { AntiFraudConfig, AntiFraudSecretsStatus, VpnBlockEvent } from '../../types/admin';

interface VpnPolicyTabProps {
  config: AntiFraudConfig;
  setConfig: React.Dispatch<React.SetStateAction<AntiFraudConfig>>;
  secretsStatus: AntiFraudSecretsStatus;
  setSecretsStatus: React.Dispatch<React.SetStateAction<AntiFraudSecretsStatus>>;
  recentBlocks: VpnBlockEvent[];
  loading: boolean;
  canManageSettings: boolean;
  onSaved: () => Promise<void>;
}

export function VpnPolicyTab({
  config,
  setConfig,
  secretsStatus,
  setSecretsStatus,
  recentBlocks,
  loading,
  canManageSettings,
  onSaved,
}: VpnPolicyTabProps) {
  return (
    <div className="space-y-6">
      <AntiFraudAutomationControlCenter
        config={config}
        setConfig={setConfig}
        secretsStatus={secretsStatus}
        setSecretsStatus={setSecretsStatus}
        loading={loading}
        canManageSettings={canManageSettings}
        onSaved={onSaved}
      />

      {/* Recent VPN Blocks */}
      <div className="fintech-card overflow-hidden rounded-xl">
        <div className="border-b border-slate-800/80 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-100">Recent VPN &amp; Proxy Blocks</h2>
        </div>
        {loading ? (
          <TableSkeleton rows={5} cols={5} />
        ) : recentBlocks.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-slate-400">
            No blocked VPN attempts recorded recently.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                <tr>
                  <th className="px-5 py-3">User</th>
                  <th className="px-5 py-3">IP Address</th>
                  <th className="px-5 py-3">Action</th>
                  <th className="px-5 py-3 text-right">Risk Score</th>
                  <th className="px-5 py-3">Reason</th>
                  <th className="px-5 py-3 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {recentBlocks.map((b) => {
                  const details = b.details && typeof b.details === 'object' ? b.details : undefined;
                  const country = b.country ?? details?.countryCode ?? details?.country;
                  const actionContext = b.action_type ?? details?.context;
                  const riskScore = b.risk_score ?? details?.riskScore ?? details?.risk_score;
                  const reason = b.reason ?? details?.reason;
                  return (
                    <tr key={b.id} className="hover:bg-slate-800/30">
                      <td className="px-5 py-3 text-slate-200">
                        {b.user_id ? (
                          <EntityRefLink
                            type="user"
                            id={b.user_id}
                            label={b.username ? `@${b.username}` : undefined}
                            hideTypePrefix={Boolean(b.username)}
                          />
                        ) : (
                          <span>{b.username ? `@${b.username}` : 'Anonymous'}</span>
                        )}
                      </td>
                      <td className="px-5 py-3 font-mono text-slate-300">
                        {b.ip_address || '—'} {country ? `(${country})` : ''}
                      </td>
                      <td className="px-5 py-3 font-mono text-slate-300">
                        {actionContext || '—'}
                      </td>
                      <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums text-red-400">
                        {riskScore ?? '—'}
                      </td>
                      <td className="max-w-xs truncate px-5 py-3 text-slate-300">
                        {reason || 'VPN / Proxy detected'}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-400">
                        {formatDateTime(b.created_at)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
