import React, { useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Gauge,
  Globe2,
  PauseCircle,
  Plus,
  RotateCcw,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
  Zap,
} from 'lucide-react';
import { adminApi } from '../../lib/adminApi';
import { useToast } from '../../context/ToastContext';
import {
  MAX_TELEGRAM_ALERT_CHAT_IDS,
  normalizeAntiFraudConfig,
  parseTelegramAlertChatIdsInput,
  TELEGRAM_ALERT_CHAT_ID_REGEX,
  validateAntiFraudConfig,
  validateTelegramAlertChatIds,
} from '../../lib/formatters';
import type {
  AntiFraudConfig,
  AntiFraudSecretsStatus,
  VpnAutoSuspendMode,
} from '../../types/admin';

type GroupId = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

function ToggleSwitch({
  checked,
  onChange,
  disabled,
  label,
  description,
  offWarning,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
  description: string;
  offWarning?: string;
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border border-slate-800 bg-[#060913] p-3.5 transition-colors hover:border-slate-700">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-100">{label}</span>
          <span
            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
              checked
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                : 'bg-slate-800 text-slate-400 border border-slate-700'
            }`}
          >
            {checked ? 'ON' : 'OFF'}
          </span>
        </div>
        <p className="mt-1 text-xs text-slate-400">{description}</p>
        {!checked && offWarning ? (
          <p className="mt-1.5 flex items-center gap-1 text-[11px] text-amber-300">
            <AlertTriangle className="h-3 w-3 shrink-0" />
            <span>{offWarning}</span>
          </p>
        ) : null}
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={(e) => {
          e.preventDefault();
          if (!disabled) onChange(!checked);
        }}
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:opacity-50 ${
          checked
            ? 'border-emerald-500/60 bg-emerald-600'
            : 'border-slate-700 bg-slate-800'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </label>
  );
}

function NumericField({
  id,
  label,
  hint,
  value,
  min,
  max,
  step = 1,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  onChange: (next: number) => void;
}) {
  const isInvalid = !Number.isFinite(value) || value < min || value > max;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-slate-300">
        {label}
      </label>
      <input
        id={id}
        type="number"
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={Number.isFinite(value) ? value : ''}
        onChange={(e) => {
          const raw = e.target.value;
          if (raw === '') {
            onChange(Number.NaN);
            return;
          }
          const parsed = Number(raw);
          onChange(Number.isFinite(parsed) ? parsed : Number.NaN);
        }}
        className={`h-10 w-full rounded-lg border bg-[#060913] px-3 font-mono text-sm text-slate-100 focus:outline-none disabled:opacity-50 ${
          isInvalid
            ? 'border-red-500/60 focus:border-red-500'
            : 'border-slate-800 focus:border-blue-500'
        }`}
      />
      <p className={`mt-1 text-[11px] ${isInvalid ? 'text-red-400' : 'text-slate-500'}`}>
        {hint}
      </p>
    </div>
  );
}

export function AntiFraudAutomationControlCenter({
  config,
  setConfig,
  secretsStatus,
  setSecretsStatus,
  loading,
  canManageSettings,
  onSaved,
}: {
  config: AntiFraudConfig;
  setConfig: React.Dispatch<React.SetStateAction<AntiFraudConfig>>;
  secretsStatus: AntiFraudSecretsStatus;
  setSecretsStatus: React.Dispatch<React.SetStateAction<AntiFraudSecretsStatus>>;
  loading: boolean;
  canManageSettings: boolean;
  onSaved: () => Promise<void>;
}) {
  const { pushToast } = useToast();
  const [saving, setSaving] = useState(false);
  const [pausingAll, setPausingAll] = useState(false);
  const [sendingTestAlert, setSendingTestAlert] = useState(false);
  const [chatIdInput, setChatIdInput] = useState('');
  const [chatIdError, setChatIdError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [openGroups, setOpenGroups] = useState<Record<GroupId, boolean>>({
    A: true,
    B: true,
    C: true,
    D: true,
    E: true,
    F: true,
  });

  function toggleGroup(id: GroupId) {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function updateField<K extends keyof AntiFraudConfig>(field: K, value: AntiFraudConfig[K]) {
    setFormError(null);
    setConfig((prev) => ({ ...prev, [field]: value }));
  }

  const anyAutomationActive =
    config.auto_escalate_vpn_enabled ||
    config.country_hopping_block_enabled ||
    config.auto_hold_high_risk_withdrawals ||
    config.auto_pause_high_reversal_offers ||
    config.auto_flag_chargeback_users;

  async function handleQuickPauseAll() {
    if (!canManageSettings || pausingAll || saving) return;
    const pausedPatch: Partial<AntiFraudConfig> = {
      auto_escalate_vpn_enabled: false,
      country_hopping_block_enabled: false,
      auto_hold_high_risk_withdrawals: false,
      auto_pause_high_reversal_offers: false,
      auto_flag_chargeback_users: false,
    };

    setPausingAll(true);
    setFormError(null);
    try {
      const res = await adminApi.updateAntiFraudConfig(pausedPatch);
      if (res.config) {
        setConfig(normalizeAntiFraudConfig(res.config));
      } else {
        setConfig((prev) => ({ ...prev, ...pausedPatch }));
      }
      if (res.secretsStatus) setSecretsStatus(res.secretsStatus);
      pushToast({
        variant: 'success',
        title: 'All automated enforcement paused',
        description:
          'VPN auto-escalation, country-hop blocking, risk payout holds, and offer/user kill-switches are now OFF while passive logging stays intact.',
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to pause automations',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setPausingAll(false);
    }
  }

  function handleAddChatIds() {
    const tokens = parseTelegramAlertChatIdsInput(chatIdInput);
    if (tokens.length === 0) return;

    for (const token of tokens) {
      if (!TELEGRAM_ALERT_CHAT_ID_REGEX.test(token)) {
        setChatIdError(
          `Invalid Chat ID "${token}". Enter numeric Telegram IDs (5–20 digits, optional leading "-").`,
        );
        return;
      }
    }

    const merged = Array.from(new Set([...(config.telegram_alert_chat_ids ?? []), ...tokens]));
    const check = validateTelegramAlertChatIds(merged);
    if (!check.valid) {
      setChatIdError(check.error ?? 'Invalid Telegram chat IDs.');
      return;
    }

    setChatIdError(null);
    setChatIdInput('');
    updateField('telegram_alert_chat_ids', check.normalized);
  }

  function handleRemoveChatId(idToRemove: string) {
    setChatIdError(null);
    updateField(
      'telegram_alert_chat_ids',
      (config.telegram_alert_chat_ids ?? []).filter((id) => id !== idToRemove),
    );
  }

  async function handleSendTestAlert() {
    if (!canManageSettings || sendingTestAlert) return;
    setSendingTestAlert(true);
    try {
      const res = await adminApi.testTelegramAdminAlert();
      if (res.sent) {
        pushToast({
          variant: 'success',
          title: 'Test Telegram alert sent',
          description: `Delivered to ${res.recipientCount ?? 0} admin recipient(s).`,
        });
      } else {
        pushToast({
          variant: 'error',
          title: 'Test alert did not deliver',
          description:
            res.message ||
            `Recipient count: ${res.recipientCount ?? 0}. Check bot token & chat IDs.`,
        });
      }
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Test Telegram alert failed',
        description: err instanceof Error ? err.message : 'Telegram alert bot or chat IDs unconfigured.',
      });
    } finally {
      setSendingTestAlert(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!canManageSettings || saving) return;

    let nextConfig = config;
    if (chatIdInput.trim()) {
      const pendingTokens = parseTelegramAlertChatIdsInput(chatIdInput);
      const merged = Array.from(
        new Set([...(config.telegram_alert_chat_ids ?? []), ...pendingTokens]),
      );
      const chatCheck = validateTelegramAlertChatIds(merged);
      if (!chatCheck.valid) {
        setChatIdError(chatCheck.error ?? 'Invalid Telegram chat IDs.');
        setFormError(chatCheck.error ?? 'Invalid Telegram chat IDs.');
        return;
      }
      nextConfig = { ...config, telegram_alert_chat_ids: chatCheck.normalized };
      setConfig(nextConfig);
      setChatIdInput('');
      setChatIdError(null);
    }

    const validation = validateAntiFraudConfig(nextConfig);
    if (!validation.valid) {
      setFormError(validation.error ?? 'Please fix invalid anti-fraud threshold values.');
      pushToast({
        variant: 'error',
        title: 'Validation error',
        description: validation.error,
      });
      return;
    }

    setFormError(null);
    setSaving(true);
    try {
      const res = await adminApi.updateAntiFraudConfig(nextConfig);
      if (res.config) {
        setConfig(normalizeAntiFraudConfig(res.config));
      }
      if (res.secretsStatus) {
        setSecretsStatus(res.secretsStatus);
      }
      pushToast({
        variant: 'success',
        title: 'Anti-fraud automation policy saved',
        description: 'All toggles, thresholds, and Telegram alert rules updated.',
      });
      await onSaved();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Save failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  }

  const recipientCount =
    secretsStatus.resolvedAlertRecipientsCount ?? config.telegram_alert_chat_ids.length;

  return (
    <div className="space-y-6">
      {/* Secrets & Readiness Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="fintech-card rounded-xl p-4">
          <p className="text-xs text-slate-400">PROXYCHECK_KEY</p>
          <div className="mt-2 flex items-center gap-2 text-sm font-medium">
            {secretsStatus.proxycheckConfigured ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <span className="text-emerald-300">Configured</span>
              </>
            ) : (
              <>
                <ShieldAlert className="h-4 w-4 text-amber-400" />
                <span className="text-amber-300">Not Configured</span>
              </>
            )}
          </div>
        </div>
        <div className="fintech-card rounded-xl p-4">
          <p className="text-xs text-slate-400">IPAPI_KEY</p>
          <div className="mt-2 flex items-center gap-2 text-sm font-medium">
            {secretsStatus.ipapiConfigured ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <span className="text-emerald-300">Configured</span>
              </>
            ) : (
              <>
                <ShieldAlert className="h-4 w-4 text-amber-400" />
                <span className="text-amber-300">Not Configured</span>
              </>
            )}
          </div>
        </div>
        <div className="fintech-card rounded-xl p-4">
          <p className="text-xs text-slate-400">VPN Engine Readiness</p>
          <div className="mt-2 flex items-center gap-2 text-sm font-medium">
            {secretsStatus.anyConfigured ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <span className="text-emerald-300">Provider Active</span>
              </>
            ) : (
              <>
                <ShieldAlert className="h-4 w-4 text-red-400" />
                <span className="text-red-300">No Provider Key Set</span>
              </>
            )}
          </div>
        </div>
        <div className="fintech-card rounded-xl p-4">
          <p className="text-xs text-slate-400">Telegram Admin Alerts</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm font-medium">
            {secretsStatus.telegramBotConfigured ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <span className="text-emerald-300">Bot Ready</span>
              </>
            ) : (
              <>
                <ShieldAlert className="h-4 w-4 text-amber-400" />
                <span className="text-amber-300">Bot Unconfigured</span>
              </>
            )}
            <span className="rounded border border-slate-700 bg-[#060913] px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
              {recipientCount} recipient{recipientCount === 1 ? '' : 's'}
            </span>
          </div>
        </div>
      </div>

      {/* Top Quick-Action Banner */}
      <div
        className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4 ${
          anyAutomationActive
            ? 'border-amber-500/30 bg-amber-500/10'
            : 'border-slate-800 bg-[#0B1120]'
        }`}
      >
        <div className="flex items-start gap-3">
          <PauseCircle
            className={`mt-0.5 h-5 w-5 shrink-0 ${
              anyAutomationActive ? 'text-amber-400' : 'text-slate-400'
            }`}
          />
          <div>
            <p className="text-sm font-semibold text-slate-100">
              {anyAutomationActive
                ? 'Automated Anti-Fraud Enforcement Active'
                : 'All Automated Enforcement Modules Paused'}
            </p>
            <p className="mt-0.5 text-xs text-slate-300/90">
              Quickly pause VPN auto-escalation, country-hop blocking, high-risk withdrawal holds,
              high-reversal offer pausing, and chargeback user flags in one click while keeping
              passive logging intact.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={!canManageSettings || pausingAll || loading || !anyAutomationActive}
          onClick={() => void handleQuickPauseAll()}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/20 px-3.5 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/30 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
        >
          <PauseCircle className="h-3.5 w-3.5" />
          <span>
            {pausingAll
              ? 'Pausing Automations...'
              : anyAutomationActive
                ? 'Quick Pause All Automations'
                : 'All Automations Paused'}
          </span>
        </button>
      </div>

      <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
        {formError ? (
          <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-950/40 px-4 py-3 text-xs text-red-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <span>{formError}</span>
          </div>
        ) : null}

        {/* Group A — Core VPN & Context Blocking */}
        <div className="fintech-card overflow-hidden rounded-xl">
          <button
            type="button"
            onClick={() => toggleGroup('A')}
            className="flex w-full items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-4 text-left hover:bg-slate-800/20"
          >
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 text-blue-400" />
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  Group A — Core VPN &amp; Context Blocking
                </h2>
                <p className="text-xs text-slate-400">
                  Master VPN switch, context guards, risk threshold (20–100), and daily payout limit.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${
                  config.vpn_detection_enabled
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {config.vpn_detection_enabled ? 'VPN ON' : 'VPN OFF'}
              </span>
              {openGroups.A ? (
                <ChevronUp className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              )}
            </div>
          </button>

          {openGroups.A ? (
            <div className="space-y-5 p-5">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <ToggleSwitch
                  checked={config.vpn_detection_enabled}
                  onChange={(v) => updateField('vpn_detection_enabled', v)}
                  disabled={!canManageSettings || loading}
                  label="Master VPN / Proxy Detection"
                  description="Enable IP intelligence checks across all gated actions below."
                  offWarning="VPN/Proxy blocking is globally paused across all endpoints."
                />
                <ToggleSwitch
                  checked={config.block_vpn_on_offers}
                  onChange={(v) => updateField('block_vpn_on_offers', v)}
                  disabled={!canManageSettings || loading}
                  label="Block VPN on Offerwall Clicks"
                  description="Reject offer redirects originating from VPN or proxy exit nodes."
                />
                <ToggleSwitch
                  checked={config.block_vpn_on_tasks}
                  onChange={(v) => updateField('block_vpn_on_tasks', v)}
                  disabled={!canManageSettings || loading}
                  label="Block VPN on Micro-Tasks"
                  description="Prevent task submissions from masked connections."
                />
                <ToggleSwitch
                  checked={config.block_vpn_on_checkin}
                  onChange={(v) => updateField('block_vpn_on_checkin', v)}
                  disabled={!canManageSettings || loading}
                  label="Block VPN on Daily Check-In"
                  description="Disallow daily streak claims behind VPNs."
                />
                <ToggleSwitch
                  checked={config.block_vpn_on_withdraw}
                  onChange={(v) => updateField('block_vpn_on_withdraw', v)}
                  disabled={!canManageSettings || loading}
                  label="Block VPN on Withdrawals"
                  description="Require clean IP reputation before submitting withdrawal requests."
                />
                <ToggleSwitch
                  checked={config.block_vpn_on_auth}
                  onChange={(v) => updateField('block_vpn_on_auth', v)}
                  disabled={!canManageSettings || loading}
                  label="Block VPN on Authentication"
                  description="Block Mini App session initialization over VPNs."
                />
                <ToggleSwitch
                  checked={config.block_hosting_ips}
                  onChange={(v) => updateField('block_hosting_ips', v)}
                  disabled={!canManageSettings || loading}
                  label="Block Hosting / Datacenter ASNs"
                  description="Reject traffic from cloud servers (AWS, GCP, DigitalOcean, etc.)."
                />
                <ToggleSwitch
                  checked={config.strict_fail_closed}
                  onChange={(v) => updateField('strict_fail_closed', v)}
                  disabled={!canManageSettings || loading}
                  label="Strict Fail-Closed Mode"
                  description="Deny gated actions if upstream IP intelligence provider times out."
                />
              </div>

              <div className="grid grid-cols-1 gap-6 border-t border-slate-800/80 pt-5 md:grid-cols-2">
                <div>
                  <div className="mb-2 flex items-center justify-between text-xs font-medium">
                    <label htmlFor="vpn-threshold" className="text-slate-300">
                      VPN Risk Score Threshold (20–100)
                    </label>
                    <span className="font-mono text-sm font-semibold tabular-nums text-blue-400">
                      {Number.isFinite(config.vpn_risk_threshold) ? config.vpn_risk_threshold : '—'}{' '}
                      / 100
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      id="vpn-threshold"
                      type="range"
                      min={20}
                      max={100}
                      step={1}
                      disabled={!canManageSettings || loading}
                      value={
                        Number.isFinite(config.vpn_risk_threshold)
                          ? Math.min(100, Math.max(20, config.vpn_risk_threshold))
                          : 66
                      }
                      onChange={(e) =>
                        updateField('vpn_risk_threshold', Number.parseInt(e.target.value, 10))
                      }
                      className="w-full accent-blue-600"
                    />
                    <input
                      type="number"
                      min={20}
                      max={100}
                      step={1}
                      aria-label="VPN Risk Score Threshold numeric"
                      disabled={!canManageSettings || loading}
                      value={
                        Number.isFinite(config.vpn_risk_threshold) ? config.vpn_risk_threshold : ''
                      }
                      onChange={(e) =>
                        updateField(
                          'vpn_risk_threshold',
                          e.target.value === '' ? Number.NaN : Number(e.target.value),
                        )
                      }
                      className="h-9 w-20 rounded-lg border border-slate-800 bg-[#060913] px-2 text-center font-mono text-xs text-slate-100"
                    />
                  </div>
                  <div className="mt-1 flex justify-between font-mono text-[11px] text-slate-500">
                    <span>20 (Strictest)</span>
                    <span>Default: 66</span>
                    <span>100 (Lenient)</span>
                  </div>
                </div>

                <NumericField
                  id="max-daily-withdrawals"
                  label="Max Daily Withdrawals per User"
                  hint="Allowed range: 1 – 50 (default 3)"
                  value={config.max_daily_withdrawals}
                  min={1}
                  max={50}
                  disabled={!canManageSettings || loading}
                  onChange={(v) => updateField('max_daily_withdrawals', v)}
                />
              </div>
            </div>
          ) : null}
        </div>

        {/* Group B — VPN Auto-Escalation */}
        <div className="fintech-card overflow-hidden rounded-xl">
          <button
            type="button"
            onClick={() => toggleGroup('B')}
            className="flex w-full items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-4 text-left hover:bg-slate-800/20"
          >
            <div className="flex items-center gap-2.5">
              <Zap className="h-4 w-4 text-amber-400" />
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  Group B — VPN Auto-Escalation
                </h2>
                <p className="text-xs text-slate-400">
                  Independent ON/OFF cooldowns &amp; automated suspensions on repeat 24h VPN hits.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${
                  config.auto_escalate_vpn_enabled
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {config.auto_escalate_vpn_enabled ? 'ON' : 'PAUSED'}
              </span>
              {openGroups.B ? (
                <ChevronUp className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              )}
            </div>
          </button>

          {openGroups.B ? (
            <div className="space-y-4 p-5">
              <ToggleSwitch
                checked={config.auto_escalate_vpn_enabled}
                onChange={(v) => updateField('auto_escalate_vpn_enabled', v)}
                disabled={!canManageSettings || loading}
                label="Enable VPN Auto-Escalation"
                description="Automatically issue temporary offer/task cooldowns and escalate repeat VPN offenders."
                offWarning="Paused: repeat VPN blocks will still be logged without automatic cooldowns or suspensions."
              />

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <NumericField
                  id="vpn-cooldown-strikes"
                  label="Cooldown Strikes (24h)"
                  hint="Range: 2 – 20 strikes (default 3)"
                  value={config.vpn_cooldown_strikes_24h}
                  min={2}
                  max={20}
                  disabled={!canManageSettings || loading}
                  onChange={(v) => updateField('vpn_cooldown_strikes_24h', v)}
                />
                <NumericField
                  id="vpn-cooldown-minutes"
                  label="Cooldown Duration (Minutes)"
                  hint="Range: 15 – 1,440 mins (default 120)"
                  value={config.vpn_cooldown_minutes}
                  min={15}
                  max={1440}
                  disabled={!canManageSettings || loading}
                  onChange={(v) => updateField('vpn_cooldown_minutes', v)}
                />
                <NumericField
                  id="vpn-autosuspend-strikes"
                  label="Auto-Suspend Strikes (24h)"
                  hint="Range: 3 – 50 strikes (default 5)"
                  value={config.vpn_auto_suspend_strikes_24h}
                  min={3}
                  max={50}
                  disabled={!canManageSettings || loading}
                  onChange={(v) => updateField('vpn_auto_suspend_strikes_24h', v)}
                />
                <div>
                  <label
                    htmlFor="vpn-autosuspend-mode"
                    className="mb-1.5 block text-xs font-medium text-slate-300"
                  >
                    Auto-Suspend Mode
                  </label>
                  <select
                    id="vpn-autosuspend-mode"
                    disabled={!canManageSettings || loading}
                    value={config.vpn_auto_suspend_mode}
                    onChange={(e) =>
                      updateField('vpn_auto_suspend_mode', e.target.value as VpnAutoSuspendMode)
                    }
                    className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-xs font-medium text-slate-100 focus:border-blue-500 focus:outline-none disabled:opacity-50"
                  >
                    <option value="under_review">Under Review (Manual Review Queue)</option>
                    <option value="temporary_24h">Temporary 24h Suspension</option>
                  </select>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Action taken when 24h strikes reach suspend threshold.
                  </p>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* Group C — Country-Hopping / Impossible Travel Guard */}
        <div className="fintech-card overflow-hidden rounded-xl">
          <button
            type="button"
            onClick={() => toggleGroup('C')}
            className="flex w-full items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-4 text-left hover:bg-slate-800/20"
          >
            <div className="flex items-center gap-2.5">
              <Globe2 className="h-4 w-4 text-sky-400" />
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  Group C — Country-Hopping / Impossible Travel Guard
                </h2>
                <p className="text-xs text-slate-400">
                  Detect rapid cross-country IP changes and optionally apply automatic cooldowns.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${
                  config.country_hopping_detection_enabled
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {config.country_hopping_detection_enabled ? 'DETECT ON' : 'OFF'}
              </span>
              {openGroups.C ? (
                <ChevronUp className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              )}
            </div>
          </button>

          {openGroups.C ? (
            <div className="space-y-4 p-5">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <ToggleSwitch
                  checked={config.country_hopping_detection_enabled}
                  onChange={(v) => updateField('country_hopping_detection_enabled', v)}
                  disabled={!canManageSettings || loading}
                  label="Country-Hopping Detection & Logging"
                  description="Log impossible travel events & send admin alerts when a user switches countries fast."
                  offWarning="Paused: impossible travel events will not be logged or scored."
                />
                <ToggleSwitch
                  checked={config.country_hopping_block_enabled}
                  onChange={(v) => updateField('country_hopping_block_enabled', v)}
                  disabled={!canManageSettings || loading}
                  label="Auto-Cooldown Blocking on Country-Hop"
                  description="Apply temporary offer/task cooldown when distinct 24h countries limit is exceeded."
                  offWarning="Passive mode: country hops are logged without blocking user actions."
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <NumericField
                  id="country-hop-window"
                  label="Rapid Switch Window (Hours)"
                  hint="Range: 1 – 24 hours (default 2)"
                  value={config.country_hopping_window_hours}
                  min={1}
                  max={24}
                  disabled={!canManageSettings || loading}
                  onChange={(v) => updateField('country_hopping_window_hours', v)}
                />
                <NumericField
                  id="country-hop-limit"
                  label="Distinct Countries Limit (24h)"
                  hint="Range: 2 – 10 countries (default 3)"
                  value={config.country_hopping_distinct_24h_limit}
                  min={2}
                  max={10}
                  disabled={!canManageSettings || loading}
                  onChange={(v) => updateField('country_hopping_distinct_24h_limit', v)}
                />
              </div>
            </div>
          ) : null}
        </div>

        {/* Group D — Dynamic Risk Score & Payout Protection */}
        <div className="fintech-card overflow-hidden rounded-xl">
          <button
            type="button"
            onClick={() => toggleGroup('D')}
            className="flex w-full items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-4 text-left hover:bg-slate-800/20"
          >
            <div className="flex items-center gap-2.5">
              <Gauge className="h-4 w-4 text-orange-400" />
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  Group D — Dynamic Risk Score &amp; Payout Protection
                </h2>
                <p className="text-xs text-slate-400">
                  Real-time 0–100 user fraud risk scoring and high-risk withdrawal flagging/holds.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${
                  config.risk_scoring_enabled
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {config.risk_scoring_enabled ? 'SCORING ON' : 'OFF'}
              </span>
              {openGroups.D ? (
                <ChevronUp className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              )}
            </div>
          </button>

          {openGroups.D ? (
            <div className="space-y-4 p-5">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <ToggleSwitch
                  checked={config.risk_scoring_enabled}
                  onChange={(v) => updateField('risk_scoring_enabled', v)}
                  disabled={!canManageSettings || loading}
                  label="Dynamic User Risk Scoring (0–100)"
                  description="Master risk score calculation across VPN strikes, hops, clusters, and reversals."
                  offWarning="Paused: dynamic user risk scores will not be computed or updated."
                />
                <ToggleSwitch
                  checked={config.auto_hold_high_risk_withdrawals}
                  onChange={(v) => updateField('auto_hold_high_risk_withdrawals', v)}
                  disabled={!canManageSettings || loading}
                  label="Auto-Hold & Alert High-Risk Withdrawals"
                  description="Flag and trigger Telegram alerts when withdrawal requests exceed threshold."
                  offWarning="Paused: high-risk withdrawals will queue normally without automatic hold alerts."
                />
              </div>

              <div className="max-w-sm">
                <NumericField
                  id="high-risk-threshold"
                  label="High-Risk Score Threshold"
                  hint="Range: 20 – 95 (default 60)"
                  value={config.high_risk_threshold}
                  min={20}
                  max={95}
                  disabled={!canManageSettings || loading}
                  onChange={(v) => updateField('high_risk_threshold', v)}
                />
              </div>
            </div>
          ) : null}
        </div>

        {/* Group E — Offer Reversal Kill-Switch & Chargeback Hold */}
        <div className="fintech-card overflow-hidden rounded-xl">
          <button
            type="button"
            onClick={() => toggleGroup('E')}
            className="flex w-full items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-4 text-left hover:bg-slate-800/20"
          >
            <div className="flex items-center gap-2.5">
              <RotateCcw className="h-4 w-4 text-red-400" />
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  Group E — Offer Reversal Kill-Switch &amp; Chargeback Hold
                </h2>
                <p className="text-xs text-slate-400">
                  Auto-pause spiking reversal offers and freeze user payouts on repeat chargebacks.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${
                  config.auto_pause_high_reversal_offers || config.auto_flag_chargeback_users
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {config.auto_pause_high_reversal_offers || config.auto_flag_chargeback_users
                  ? 'ACTIVE'
                  : 'PAUSED'}
              </span>
              {openGroups.E ? (
                <ChevronUp className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              )}
            </div>
          </button>

          {openGroups.E ? (
            <div className="space-y-4 p-5">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <ToggleSwitch
                  checked={config.auto_pause_high_reversal_offers}
                  onChange={(v) => updateField('auto_pause_high_reversal_offers', v)}
                  disabled={!canManageSettings || loading}
                  label="Auto-Pause High-Reversal Offers"
                  description="Automatically set offers.is_active = false when reversal rate spikes above threshold."
                  offWarning="Paused: high-reversal offers stay active until manually paused in Offers Analytics."
                />
                <ToggleSwitch
                  checked={config.auto_flag_chargeback_users}
                  onChange={(v) => updateField('auto_flag_chargeback_users', v)}
                  disabled={!canManageSettings || loading}
                  label="Auto-Freeze Chargeback Repeat Offenders"
                  description="Automatically freeze user withdrawals after repeated offer chargebacks."
                  offWarning="Paused: repeat user chargebacks will not automatically freeze withdrawals."
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <NumericField
                  id="offer-rev-min-conv"
                  label="Min Conversions Before Kill-Switch"
                  hint="Range: 3 – 50 conversions (default 5)"
                  value={config.offer_reversal_min_conversions}
                  min={3}
                  max={50}
                  disabled={!canManageSettings || loading}
                  onChange={(v) => updateField('offer_reversal_min_conversions', v)}
                />
                <NumericField
                  id="offer-rev-rate"
                  label="Reversal Rate Threshold (%)"
                  hint="Range: 15% – 90% (default 40%)"
                  value={config.offer_reversal_rate_threshold_percent}
                  min={15}
                  max={90}
                  step={0.5}
                  disabled={!canManageSettings || loading}
                  onChange={(v) => updateField('offer_reversal_rate_threshold_percent', v)}
                />
                <NumericField
                  id="user-rev-threshold"
                  label="User Reversal Freeze Threshold"
                  hint="Range: 1 – 10 reversals (default 2)"
                  value={config.user_reversal_review_threshold}
                  min={1}
                  max={10}
                  disabled={!canManageSettings || loading}
                  onChange={(v) => updateField('user_reversal_review_threshold', v)}
                />
              </div>
            </div>
          ) : null}
        </div>

        {/* Group F — Real-Time Telegram Admin Alerts */}
        <div className="fintech-card overflow-hidden rounded-xl">
          <button
            type="button"
            onClick={() => toggleGroup('F')}
            className="flex w-full items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-4 text-left hover:bg-slate-800/20"
          >
            <div className="flex items-center gap-2.5">
              <BellRing className="h-4 w-4 text-emerald-400" />
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  Group F — Real-Time Telegram Admin Alerts
                </h2>
                <p className="text-xs text-slate-400">
                  Dispatch instant Telegram notifications on auto-escalations, payout holds, and kill-switches.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${
                  config.telegram_admin_alerts_enabled
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {config.telegram_admin_alerts_enabled ? 'ALERTS ON' : 'OFF'}
              </span>
              {openGroups.F ? (
                <ChevronUp className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              )}
            </div>
          </button>

          {openGroups.F ? (
            <div className="space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#060913] p-3.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-medium ${
                      secretsStatus.telegramBotConfigured
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                        : 'border-red-500/30 bg-red-500/10 text-red-300'
                    }`}
                  >
                    {secretsStatus.telegramBotConfigured
                      ? 'Telegram Bot Token Configured'
                      : 'Telegram Bot Not Configured'}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0B1120] px-2 py-0.5 font-mono text-slate-300">
                    Resolved Alert Recipients: {recipientCount}
                  </span>
                  {secretsStatus.envAlertChatIdsConfigured ? (
                    <span className="inline-flex items-center gap-1 rounded border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-blue-300">
                      Env Chat IDs Active
                    </span>
                  ) : null}
                </div>

                <button
                  type="button"
                  disabled={!canManageSettings || sendingTestAlert}
                  onClick={() => void handleSendTestAlert()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 text-xs font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/25 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>
                    {sendingTestAlert ? 'Sending Test...' : 'Send Test Telegram Alert'}
                  </span>
                </button>
              </div>

              <ToggleSwitch
                checked={config.telegram_admin_alerts_enabled}
                onChange={(v) => updateField('telegram_admin_alerts_enabled', v)}
                disabled={!canManageSettings || loading}
                label="Enable Real-Time Telegram Admin Alerts"
                description="Send real-time security alerts to configured Telegram user/group chat IDs."
                offWarning="Paused: fraud events are still recorded in the dashboard without Telegram push alerts."
              />

              <div>
                <label
                  htmlFor="telegram-alert-chat-ids"
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  Telegram Alert Chat IDs ({config.telegram_alert_chat_ids.length}/
                  {MAX_TELEGRAM_ALERT_CHAT_IDS})
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id="telegram-alert-chat-ids"
                    type="text"
                    disabled={!canManageSettings || loading}
                    value={chatIdInput}
                    onChange={(e) => {
                      setChatIdInput(e.target.value);
                      if (chatIdError) setChatIdError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',') {
                        e.preventDefault();
                        handleAddChatIds();
                      }
                    }}
                    placeholder="Enter numeric Chat ID(s), e.g. 123456789, -1001987654321"
                    className="h-10 min-w-[240px] flex-1 rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none disabled:opacity-50"
                  />
                  <button
                    type="button"
                    disabled={!canManageSettings || loading || !chatIdInput.trim()}
                    onClick={handleAddChatIds}
                    className="inline-flex h-10 items-center gap-1 rounded-lg border border-blue-500/40 bg-blue-500/15 px-3 text-xs font-semibold text-blue-200 hover:bg-blue-500/25 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Chat ID</span>
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Comma-separated numeric Telegram User or Group Chat IDs (5–20 digits, optional
                  leading &quot;-&quot; for supergroups, max {MAX_TELEGRAM_ALERT_CHAT_IDS}).
                </p>
                {chatIdError ? <p className="mt-1 text-xs text-red-400">{chatIdError}</p> : null}

                {config.telegram_alert_chat_ids.length > 0 ? (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {config.telegram_alert_chat_ids.map((chatId) => (
                      <span
                        key={chatId}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#060913] px-2.5 py-1 font-mono text-xs text-slate-200"
                      >
                        <span>{chatId}</span>
                        {canManageSettings ? (
                          <button
                            type="button"
                            aria-label={`Remove chat ID ${chatId}`}
                            onClick={() => handleRemoveChatId(chatId)}
                            className="rounded p-0.5 text-slate-400 hover:bg-red-500/20 hover:text-red-300"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        ) : null}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        {/* Sticky / Bottom Save Action */}
        <div className="flex items-center justify-end gap-3 pt-1">
          <button
            type="submit"
            disabled={!canManageSettings || saving || loading}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? 'Saving Policy...' : 'Save Anti-Fraud Policy'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
