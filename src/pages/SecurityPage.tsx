import { useCallback, useEffect, useMemo, useState } from 'react';
import { Gauge, Radar, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { adminApi } from '../lib/adminApi';
import { hasPermission } from '../lib/rbac';
import { DEFAULT_ANTI_FRAUD_CONFIG, normalizeAntiFraudConfig } from '../lib/formatters';
import { useUrlState } from '../hooks/useUrlState';
import { AccessDenied } from '../components/ui/AccessDenied';
import { VpnPolicyTab } from '../features/security/VpnPolicyTab';
import { RiskQueueTab } from '../features/security/RiskQueueTab';
import { FraudRadarTab } from '../features/security/FraudRadarTab';
import type {
  AntiFraudConfig,
  AntiFraudSecretsStatus,
  FraudRadarResponse,
  VpnBlockEvent,
} from '../types/admin';

type SecurityTab = 'vpn_policy' | 'risk_queue' | 'fraud_radar';
const VALID_SECURITY_TABS: SecurityTab[] = ['vpn_policy', 'risk_queue', 'fraud_radar'];

const EMPTY_RADAR: FraudRadarResponse = {
  sharedWallets: [],
  sharedIpUsers: [],
  advertiserWorkerCollusion: [],
  highRejectionAdvertisers: [],
  suspiciousWorkers: [],
  suspiciousWorkUrls: [],
  reusedProofs: [],
  flaggedAdvertisers: [],
  flaggedIpCache: [],
};

export function SecurityPage() {
  const { admin } = useAuth();
  const { pushToast } = useToast();
  const { tab: urlTab, setTab } = useUrlState();

  const canManageSettings = hasPermission(admin?.role, 'manage_settings');
  const canManageUsers = hasPermission(admin?.role, 'manage_users');
  const canManageTasks = hasPermission(admin?.role, 'manage_tasks');
  const canAccessPage = canManageSettings || canManageUsers;

  const defaultTab: SecurityTab = canManageSettings ? 'vpn_policy' : 'risk_queue';
  const initialTab: SecurityTab =
    urlTab && VALID_SECURITY_TABS.includes(urlTab as SecurityTab)
      ? urlTab === 'vpn_policy' && !canManageSettings
        ? 'risk_queue'
        : (urlTab as SecurityTab)
      : defaultTab;

  const [activeTab, setActiveTab] = useState<SecurityTab>(initialTab);

  // Policy & VPN State
  const [config, setConfig] = useState<AntiFraudConfig>(DEFAULT_ANTI_FRAUD_CONFIG);
  const [secretsStatus, setSecretsStatus] = useState<AntiFraudSecretsStatus>({
    proxycheckConfigured: false,
    ipapiConfigured: false,
    anyConfigured: false,
    telegramBotConfigured: false,
    envAlertChatIdsConfigured: false,
    resolvedAlertRecipientsCount: 0,
  });
  const [recentBlocks, setRecentBlocks] = useState<VpnBlockEvent[]>([]);
  const [loading, setLoading] = useState(canManageSettings);
  const [highRiskUsersCount, setHighRiskUsersCount] = useState(0);

  // Fraud Radar State
  const [radar, setRadar] = useState<FraudRadarResponse>(EMPTY_RADAR);
  const [radarLoading, setRadarLoading] = useState(false);

  useEffect(() => {
    if (urlTab && VALID_SECURITY_TABS.includes(urlTab as SecurityTab)) {
      if (urlTab === 'vpn_policy' && !canManageSettings) {
        setActiveTab('risk_queue');
      } else {
        setActiveTab(urlTab as SecurityTab);
      }
    }
  }, [urlTab, canManageSettings]);

  useEffect(() => {
    if (!canManageSettings && canManageUsers && activeTab === 'vpn_policy') {
      setActiveTab('risk_queue');
    }
  }, [canManageSettings, canManageUsers, activeTab]);

  const loadConfig = useCallback(async () => {
    if (!canManageSettings) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await adminApi.getAntiFraudConfig();
      setConfig(normalizeAntiFraudConfig(res.config));
      if (res.secretsStatus) {
        setSecretsStatus((prev) => ({ ...prev, ...res.secretsStatus }));
      }
      setRecentBlocks(res.recentVpnBlocks ?? []);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load anti-fraud configuration',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [canManageSettings, pushToast]);

  const loadRiskQueueSummary = useCallback(async () => {
    if (!canManageUsers && !canManageSettings) return;
    try {
      const res = await adminApi.getFraudRiskQueue({ limit: 1, minScore: 60 });
      setHighRiskUsersCount(res.summary?.highRiskUsersCount ?? 0);
    } catch {
      // Non-blocking badge preload
    }
  }, [canManageUsers, canManageSettings]);

  const loadRadar = useCallback(async () => {
    if (!canManageUsers && !canManageSettings) return;
    setRadarLoading(true);
    try {
      const res = await adminApi.getFraudRadar();
      setRadar({
        sharedWallets: res.sharedWallets ?? [],
        sharedIpUsers: res.sharedIpUsers ?? [],
        advertiserWorkerCollusion: res.advertiserWorkerCollusion ?? [],
        highRejectionAdvertisers: res.highRejectionAdvertisers ?? [],
        suspiciousWorkers: res.suspiciousWorkers ?? [],
        suspiciousWorkUrls: res.suspiciousWorkUrls ?? [],
        reusedProofs: res.reusedProofs ?? [],
        flaggedAdvertisers: res.flaggedAdvertisers ?? [],
        flaggedIpCache: res.flaggedIpCache ?? [],
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load fraud radar',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setRadarLoading(false);
    }
  }, [canManageUsers, canManageSettings, pushToast]);

  useEffect(() => {
    void loadConfig();
    void loadRiskQueueSummary();
    void loadRadar();
  }, [loadConfig, loadRiskQueueSummary, loadRadar]);

  const radarAlertCount = useMemo(() => {
    return (
      radar.sharedWallets.length +
      (radar.sharedIpUsers?.length ?? 0) +
      (radar.advertiserWorkerCollusion?.length ?? 0) +
      (radar.highRejectionAdvertisers?.length ?? 0) +
      radar.flaggedAdvertisers.length +
      (radar.suspiciousWorkers?.length ?? 0) +
      radar.reusedProofs.length +
      (radar.suspiciousWorkUrls?.length ?? 0) +
      radar.flaggedIpCache.length
    );
  }, [radar]);

  if (!canAccessPage) {
    return <AccessDenied role={admin?.role} required="Anti-Fraud & VPN Controls" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100">
            Anti-Fraud &amp; Security Center
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Configure VPN detection &amp; automation kill-switches, triage dynamic user risk scores,
            and inspect fraud radar clusters.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-800 bg-[#0B1120] p-1">
          {canManageSettings ? (
            <button
              type="button"
              onClick={() => {
                setActiveTab('vpn_policy');
                setTab('vpn_policy');
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'vpn_policy'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Automation &amp; Policy Rules</span>
            </button>
          ) : null}
          {canManageUsers || canManageSettings ? (
            <button
              type="button"
              onClick={() => {
                setActiveTab('risk_queue');
                setTab('risk_queue');
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'risk_queue'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Gauge className="h-3.5 w-3.5" />
              <span>Fraud Risk Queue</span>
              {highRiskUsersCount > 0 ? (
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums ${
                    activeTab === 'risk_queue'
                      ? 'bg-white/20 text-white'
                      : 'bg-rose-500/90 text-white'
                  }`}
                >
                  {highRiskUsersCount}
                </span>
              ) : null}
            </button>
          ) : null}
          {canManageUsers || canManageSettings ? (
            <button
              type="button"
              onClick={() => {
                setActiveTab('fraud_radar');
                setTab('fraud_radar');
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'fraud_radar'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Radar className="h-3.5 w-3.5" />
              <span>Fraud Radar &amp; IP Cache</span>
              {radarAlertCount > 0 ? (
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums ${
                    activeTab === 'fraud_radar'
                      ? 'bg-white/20 text-white'
                      : 'bg-amber-500/90 text-slate-950'
                  }`}
                >
                  {radarAlertCount}
                </span>
              ) : null}
            </button>
          ) : null}
        </div>
      </div>

      {activeTab === 'vpn_policy' && canManageSettings ? (
        <VpnPolicyTab
          config={config}
          setConfig={setConfig}
          secretsStatus={secretsStatus}
          setSecretsStatus={setSecretsStatus}
          recentBlocks={recentBlocks}
          loading={loading}
          canManageSettings={canManageSettings}
          onSaved={loadConfig}
        />
      ) : null}

      {activeTab === 'risk_queue' && (canManageUsers || canManageSettings) ? (
        <RiskQueueTab
          canManageUsers={canManageUsers}
          onSummaryChange={setHighRiskUsersCount}
        />
      ) : null}

      {activeTab === 'fraud_radar' && (canManageUsers || canManageSettings) ? (
        <FraudRadarTab
          radar={radar}
          setRadar={setRadar}
          radarLoading={radarLoading}
          onRefresh={loadRadar}
          canManageUsers={canManageUsers}
          canManageSettings={canManageSettings}
          canManageTasks={canManageTasks}
        />
      ) : null}
    </div>
  );
}
