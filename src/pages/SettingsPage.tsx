import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useUrlState } from '../hooks/useUrlState';
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Code2,
  Eye,
  EyeOff,
  Plus,
  RefreshCw,
  Save,
  Sliders,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { adminApi } from '../lib/adminApi';
import { hasPermission } from '../lib/rbac';
import {
  ALLOWED_SETTING_KEYS,
  calculateCampaignUnitEconomicsPreview,
  DEFAULT_OFFERWALL_COMMISSION_CONFIG,
  formatCoins,
  formatDateTime,
  formatMicroUsd,
  formatNumber,
  normalizeGatewayHealth,
  StructuredApiError,
  usdToCoins,
  validateAdvertiserBillingConfig,
  validateOfferwallCommissionConfig,
  validatePayoutConfig,
  type IntegrationHealthInput,
} from '../lib/formatters';
import { AccessDenied } from '../components/ui/AccessDenied';
import { MfaEnrollmentCard } from '../components/auth/MfaEnrollmentCard';
import { SessionTimeoutPolicyCard } from '../components/auth/SessionTimeoutPolicyCard';
import { AdvertiserDepositGatewaysCard } from '../components/advertisers/AdvertiserDepositGatewaysCard';
import { Modal } from '../components/ui/Modal';
import { StatusBadge } from '../components/ui/StatusBadge';
import { TableSkeleton } from '../components/ui/Skeletons';
import type {
  AppSettingItem,
  SystemHealthIntegrations,
  SystemHealthResponse,
  TelegramWebhookProbe,
} from '../types/admin';

const STRUCTURED_SETTING_KEYS = new Set<string>(ALLOWED_SETTING_KEYS);

const PAYOUT_METHODS = [
  { key: 'usdt', label: 'USDT (TRC20)' },
  { key: 'usdt_bep20', label: 'USDT (BEP20)' },
  { key: 'trx', label: 'TRX (TRON)' },
] as const;

function asPlainObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return { ...(value as Record<string, unknown>) };
  }
  return {};
}

function serializeSettingDraft(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  return JSON.stringify(value, null, 2);
}

const ADVERTISER_NUMERIC_FIELDS = [
  'platform_fee_percent',
  'advertiser_referral_commission_percent',
  'min_deposit_usd',
  'max_deposit_usd',
  'min_task_reward_usd',
  'max_task_reward_usd',
  'min_task_slots',
  'max_task_slots',
  'underpayment_tolerance_percent',
  'sla_auto_approve_hours',
  'invoice_expiry_minutes',
] as const;

function normalizeAdvertiserConfigForSave(
  rawObj: Record<string, unknown>,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...rawObj };
  for (const field of ADVERTISER_NUMERIC_FIELDS) {
    const val = next[field];
    if (typeof val === 'string') {
      const trimmed = val.trim();
      next[field] = trimmed === '' ? Number.NaN : Number(trimmed);
    }
  }
  return next;
}

function parseFlexibleSettingValue(raw: string, originalValue?: unknown): {
  valid: boolean;
  value?: unknown;
  error?: string;
} {
  const trimmed = raw.trim();

  // Try parsing JSON first for objects, arrays, booleans, numbers, null, or quoted strings
  if (
    trimmed === 'true' ||
    trimmed === 'false' ||
    trimmed === 'null' ||
    trimmed.startsWith('{') ||
    trimmed.startsWith('[') ||
    trimmed.startsWith('"') ||
    /^-?\d+(\.\d+)?$/.test(trimmed)
  ) {
    try {
      return { valid: true, value: JSON.parse(trimmed) };
    } catch {
      return { valid: false, error: 'Invalid JSON syntax.' };
    }
  }

  // If original value was non-string (object/array/boolean/number) and input isn't valid JSON, reject
  if (originalValue !== undefined && typeof originalValue !== 'string') {
    try {
      return { valid: true, value: JSON.parse(trimmed) };
    } catch {
      return { valid: false, error: 'This setting expects a valid JSON value.' };
    }
  }

  return { valid: true, value: raw };
}

const SETTING_SECTION_ANCHORS: Record<string, string> = {
  payout_config: 'payouts',
  referral_config: 'referrals',
  advertiser_config: 'advertisers',
  offerwall_commission_config: 'offers',
  maintenance_mode: 'maintenance',
  daily_checkin_config: 'daily-checkin',
  anti_fraud_config: 'anti-fraud',
};

const SETTINGS_NAV_LINKS = [
  { id: 'diagnostics', label: 'Diagnostics' },
  { id: 'payouts', label: 'Payouts' },
  { id: 'referrals', label: 'Referrals' },
  { id: 'advertisers', label: 'Advertisers' },
  { id: 'offers', label: 'Offers' },
  { id: 'maintenance', label: 'Maintenance' },
  { id: 'session-policy', label: 'Session Policy' },
];

export function SettingsPage() {
  const { admin } = useAuth();
  const { pushToast } = useToast();
  const { section: urlSection, setSection } = useUrlState();
  const location = useLocation();

  const permitted = hasPermission(admin?.role, 'manage_settings');
  const [settings, setSettings] = useState<AppSettingItem[]>([]);
  const [rawDrafts, setRawDrafts] = useState<Record<string, string>>({});
  const [structuredDrafts, setStructuredDrafts] = useState<Record<string, Record<string, unknown>>>(
    {},
  );
  const [descriptions, setDescriptions] = useState<Record<string, string>>({});
  const [rawModeKeys, setRawModeKeys] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [advConfigError, setAdvConfigError] = useState<string | null>(null);

  // Integrations & Webhook Health Monitor
  const [systemHealth, setSystemHealth] = useState<SystemHealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [probingWebhooks, setProbingWebhooks] = useState(false);

  // Create Setting Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newKey, setNewKey] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newValueRaw, setNewValueRaw] = useState('{\n  \n}');
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newOverrideProviderKey, setNewOverrideProviderKey] = useState('');
  const [newOverridePercent, setNewOverridePercent] = useState('');

  const availableSettingKeys = useMemo(() => {
    const existing = new Set(settings.map((s) => s.key));
    return ALLOWED_SETTING_KEYS.filter((k) => !existing.has(k));
  }, [settings]);

  const loadSettings = useCallback(async () => {
    if (!permitted) return;
    setLoading(true);
    setAdvConfigError(null);
    try {
      const res = await adminApi.getSettings();
      const list = res.settings ?? [];
      setSettings(list);

      const initialRaw: Record<string, string> = {};
      const initialStructured: Record<string, Record<string, unknown>> = {};
      const initialDesc: Record<string, string> = {};

      for (const s of list) {
        initialRaw[s.key] = serializeSettingDraft(s.value);
        initialDesc[s.key] = s.description ?? '';
        if (STRUCTURED_SETTING_KEYS.has(s.key)) {
          initialStructured[s.key] = asPlainObject(s.value);
        }
      }
      setRawDrafts(initialRaw);
      setStructuredDrafts(initialStructured);
      setDescriptions(initialDesc);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load settings',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [permitted, pushToast]);

  const loadSystemHealth = useCallback(
    async (probeWebhooks: boolean) => {
      if (!permitted) return;
      if (probeWebhooks) {
        setProbingWebhooks(true);
      } else {
        setHealthLoading(true);
      }
      try {
        const res = await adminApi.getSystemHealth({ probeWebhooks });
        setSystemHealth(res);
        if (probeWebhooks) {
          pushToast({
            variant: 'success',
            title: 'Live Telegram webhooks probed',
            description: 'Updated worker and advertiser bot webhook telemetry.',
          });
        }
      } catch (err) {
        pushToast({
          variant: 'error',
          title: 'Failed to load integrations health',
          description: err instanceof Error ? err.message : undefined,
        });
      } finally {
        setHealthLoading(false);
        setProbingWebhooks(false);
      }
    },
    [permitted, pushToast],
  );

  useEffect(() => {
    void loadSettings();
    void loadSystemHealth(false);
  }, [loadSettings, loadSystemHealth]);

  useEffect(() => {
    const targetId = urlSection || location.hash.replace(/^#/, '');
    if (!targetId || loading) return;
    const timer = window.setTimeout(() => {
      const el =
        document.getElementById(targetId) ||
        document.getElementById(`setting-${targetId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 100);
    return () => window.clearTimeout(timer);
  }, [urlSection, location.hash, loading]);

  if (!permitted) {
    return <AccessDenied role={admin?.role} required="System Settings" />;
  }

  function updateStructuredField(key: string, field: string, value: unknown) {
    if (key === 'advertiser_config') {
      setAdvConfigError(null);
    }
    setStructuredDrafts((prev) => {
      const nextObj = { ...(prev[key] ?? {}), [field]: value };
      setRawDrafts((rawPrev) => ({
        ...rawPrev,
        [key]: JSON.stringify(nextObj, null, 2),
      }));
      return { ...prev, [key]: nextObj };
    });
  }

  function toggleRawMode(item: AppSettingItem) {
    const isCurrentlyRaw = Boolean(rawModeKeys[item.key]);
    if (isCurrentlyRaw) {
      // Switching Raw -> Structured: sync parsed JSON if valid
      const parsed = parseFlexibleSettingValue(rawDrafts[item.key] ?? '', item.value);
      if (parsed.valid && parsed.value && typeof parsed.value === 'object' && !Array.isArray(parsed.value)) {
        setStructuredDrafts((prev) => ({
          ...prev,
          [item.key]: parsed.value as Record<string, unknown>,
        }));
      }
    } else {
      // Switching Structured -> Raw: format structured object into JSON draft
      const obj = structuredDrafts[item.key] ?? asPlainObject(item.value);
      setRawDrafts((prev) => ({
        ...prev,
        [item.key]: JSON.stringify(obj, null, 2),
      }));
    }
    setRawModeKeys((prev) => ({ ...prev, [item.key]: !isCurrentlyRaw }));
  }

  async function handleSaveSetting(item: AppSettingItem) {
    if (savingKey) return;
    const isStructured = STRUCTURED_SETTING_KEYS.has(item.key) && !rawModeKeys[item.key];

    let valueToSave: unknown;
    if (isStructured) {
      valueToSave = structuredDrafts[item.key] ?? asPlainObject(item.value);
    } else {
      const parsed = parseFlexibleSettingValue(rawDrafts[item.key] ?? '', item.value);
      if (!parsed.valid) {
        pushToast({
          variant: 'error',
          title: 'Invalid JSON value',
          description: parsed.error || `Setting "${item.key}" requires valid JSON.`,
        });
        return;
      }
      valueToSave = parsed.value;
    }

    if (item.key === 'payout_config') {
      if (!valueToSave || typeof valueToSave !== 'object' || Array.isArray(valueToSave)) {
        pushToast({
          variant: 'error',
          title: 'Invalid payout config',
          description: 'payout_config must be a valid JSON object.',
        });
        return;
      }
      const payoutObj = asPlainObject(valueToSave);
      const payoutCheck = validatePayoutConfig(payoutObj);
      if (!payoutCheck.valid) {
        pushToast({
          variant: 'error',
          title: 'Invalid minimum withdrawal',
          description: payoutCheck.error,
        });
        return;
      }
      valueToSave = {
        ...payoutObj,
        min_withdrawal: Number(payoutObj.min_withdrawal),
      };
    }

    if (item.key === 'offerwall_commission_config') {
      if (!valueToSave || typeof valueToSave !== 'object' || Array.isArray(valueToSave)) {
        pushToast({
          variant: 'error',
          title: 'Invalid offerwall commission config',
          description: 'offerwall_commission_config must be a valid JSON object.',
        });
        return;
      }
      const owObj = asPlainObject(valueToSave);
      const owCheck = validateOfferwallCommissionConfig(owObj);
      if (!owCheck.valid) {
        pushToast({
          variant: 'error',
          title: owCheck.title ?? 'Invalid commission configuration',
          description: owCheck.error,
        });
        return;
      }
      const normalizedOverrides: Record<string, number> = {};
      if (
        owObj.provider_user_share_overrides &&
        typeof owObj.provider_user_share_overrides === 'object' &&
        !Array.isArray(owObj.provider_user_share_overrides)
      ) {
        for (const [k, v] of Object.entries(
          owObj.provider_user_share_overrides as Record<string, unknown>,
        )) {
          normalizedOverrides[k] = Number(v);
        }
      }
      valueToSave = {
        ...owObj,
        default_user_share_percent: Number(owObj.default_user_share_percent),
        min_user_reward_usd: Number(owObj.min_user_reward_usd),
        max_user_reward_usd: Number(owObj.max_user_reward_usd),
        provider_user_share_overrides: normalizedOverrides,
      };
    }

    if (item.key === 'advertiser_config') {
      if (!valueToSave || typeof valueToSave !== 'object' || Array.isArray(valueToSave)) {
        const msg = 'advertiser_config must be a valid JSON object.';
        setAdvConfigError(msg);
        pushToast({
          variant: 'error',
          title: 'Invalid Advertiser Config',
          description: msg,
        });
        return;
      }
      const normalizedConfig = normalizeAdvertiserConfigForSave(asPlainObject(valueToSave));
      const validation = validateAdvertiserBillingConfig(normalizedConfig);
      if (!validation.valid) {
        const msg = validation.error ?? 'Invalid advertiser billing configuration.';
        setAdvConfigError(msg);
        pushToast({
          variant: 'error',
          title: validation.code ?? 'Invalid Advertiser Config',
          description: msg,
        });
        return;
      }
      valueToSave = normalizedConfig;
      setAdvConfigError(null);
    }

    const nextDesc = (descriptions[item.key] ?? '').trim();

    setSavingKey(item.key);
    try {
      await adminApi.updateSetting({
        key: item.key,
        value: valueToSave,
        description: nextDesc || undefined,
      });
      pushToast({
        variant: 'success',
        title: 'Setting saved',
        description: item.key,
      });
      await loadSettings();
    } catch (err) {
      if (item.key === 'advertiser_config') {
        if (err instanceof StructuredApiError) {
          setAdvConfigError(err.code ? `${err.code}: ${err.message}` : err.message);
        } else if (err instanceof Error) {
          setAdvConfigError(err.message);
        }
      }
      pushToast({
        variant: 'error',
        title:
          err instanceof StructuredApiError && err.code
            ? `Failed to update setting (${err.code})`
            : 'Failed to update setting',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingKey(null);
    }
  }

  async function handleCreateSetting(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;
    setCreateError(null);

    const trimmedKey = newKey.trim();
    if (!(ALLOWED_SETTING_KEYS as readonly string[]).includes(trimmedKey)) {
      setCreateError('Select one of the allowed runtime setting keys.');
      return;
    }

    const parsed = parseFlexibleSettingValue(newValueRaw);
    if (!parsed.valid) {
      setCreateError(parsed.error ?? 'Enter valid JSON or primitive value.');
      return;
    }

    let valueToCreate = parsed.value;
    if (trimmedKey === 'payout_config') {
      if (!valueToCreate || typeof valueToCreate !== 'object' || Array.isArray(valueToCreate)) {
        setCreateError('payout_config must be a JSON object.');
        return;
      }
      const payoutCheck = validatePayoutConfig(asPlainObject(valueToCreate));
      if (!payoutCheck.valid) {
        setCreateError(payoutCheck.error ?? 'Invalid payout configuration.');
        return;
      }
    }
    if (trimmedKey === 'offerwall_commission_config') {
      if (!valueToCreate || typeof valueToCreate !== 'object' || Array.isArray(valueToCreate)) {
        setCreateError('offerwall_commission_config must be a JSON object.');
        return;
      }
      const owCheck = validateOfferwallCommissionConfig(asPlainObject(valueToCreate));
      if (!owCheck.valid) {
        setCreateError(owCheck.error ?? 'Invalid offerwall commission configuration.');
        return;
      }
    }
    if (trimmedKey === 'advertiser_config') {
      if (!valueToCreate || typeof valueToCreate !== 'object' || Array.isArray(valueToCreate)) {
        setCreateError('advertiser_config must be a JSON object.');
        return;
      }
      const normalized = normalizeAdvertiserConfigForSave(asPlainObject(valueToCreate));
      const validation = validateAdvertiserBillingConfig(normalized);
      if (!validation.valid) {
        setCreateError(validation.error ?? 'Invalid advertiser billing configuration.');
        return;
      }
      valueToCreate = normalized;
    }

    setCreating(true);
    try {
      await adminApi.updateSetting({
        key: trimmedKey,
        value: valueToCreate,
        description: newDescription.trim() || undefined,
      });
      pushToast({
        variant: 'success',
        title: 'Setting created',
        description: trimmedKey,
      });
      setCreateOpen(false);
      setNewKey('');
      setNewDescription('');
      setNewValueRaw('{\n  \n}');
      await loadSettings();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to create setting.';
      setCreateError(message);
      pushToast({
        variant: 'error',
        title: 'Create setting failed',
        description: message,
      });
    } finally {
      setCreating(false);
    }
  }

  function renderStructuredEditor(item: AppSettingItem) {
    const obj = structuredDrafts[item.key] ?? asPlainObject(item.value);

    if (item.key === 'payout_config') {
      const methods = Array.isArray(obj.supported_methods)
        ? (obj.supported_methods as string[])
        : [];
      const toggleMethod = (m: string) => {
        const exists = methods.includes(m);
        const next = exists ? methods.filter((x) => x !== m) : [...methods, m];
        updateStructuredField(item.key, 'supported_methods', next);
      };
      return (
        <div className="space-y-3 rounded-lg border border-slate-800 bg-[#060913] p-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="set-min-withdrawal"
                className="mb-1 block font-medium text-slate-300"
              >
                Min Withdrawal (USD)
              </label>
              <input
                id="set-min-withdrawal"
                type="number"
                min="0.05"
                max="1000"
                step="0.01"
                value={
                  obj.min_withdrawal === '' || obj.min_withdrawal === undefined || obj.min_withdrawal === null
                    ? ''
                    : Number.isFinite(Number(obj.min_withdrawal))
                      ? String(obj.min_withdrawal)
                      : ''
                }
                onChange={(e) => {
                  const raw = e.target.value;
                  updateStructuredField(
                    item.key,
                    'min_withdrawal',
                    raw === '' ? '' : Number.isFinite(Number(raw)) ? Number(raw) : raw,
                  );
                }}
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
              />
              <p className="mt-1 text-[11px] text-slate-400">Allowed: $0.05 – $1,000.00</p>
            </div>
            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-[#0B1120] px-3 py-2">
              <span className="font-medium text-slate-200">Withdrawals Enabled</span>
              <input
                type="checkbox"
                checked={Boolean(obj.withdrawals_enabled)}
                onChange={(e) =>
                  updateStructuredField(item.key, 'withdrawals_enabled', e.target.checked)
                }
                className="h-4 w-4 accent-blue-600"
              />
            </label>
          </div>

          <div>
            <p className="mb-2 font-medium text-slate-300">Supported Methods</p>
            <div className="flex flex-wrap gap-2">
              {PAYOUT_METHODS.map((pm) => {
                const active = methods.includes(pm.key);
                return (
                  <label
                    key={pm.key}
                    className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 transition-colors ${
                      active
                        ? 'border-blue-500/40 bg-blue-500/10 text-blue-200'
                        : 'border-slate-800 bg-[#0B1120] text-slate-400'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => toggleMethod(pm.key)}
                      className="h-3.5 w-3.5 accent-blue-600"
                    />
                    <span className="font-mono text-[11px]">{pm.label}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      );
    }

    if (item.key === 'referral_config') {
      const commissionBasis =
        typeof obj.commission_basis === 'string' && obj.commission_basis.trim()
          ? obj.commission_basis
          : 'payvora_profit';
      return (
        <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-800 bg-[#060913] p-4 text-xs sm:grid-cols-3">
          <label className="flex cursor-pointer items-center justify-between self-end rounded-lg border border-slate-800 bg-[#0B1120] px-3 py-2">
            <span className="font-medium text-slate-200">Worker Referral Program Active</span>
            <input
              type="checkbox"
              checked={Boolean(obj.active)}
              onChange={(e) => updateStructuredField(item.key, 'active', e.target.checked)}
              className="h-4 w-4 accent-blue-600"
            />
          </label>
          <div>
            <label htmlFor="set-ref-comm" className="mb-1 block font-medium text-slate-300">
              Worker Referral Commission (%)
            </label>
            <input
              id="set-ref-comm"
              type="number"
              min="0"
              max="100"
              step="0.5"
              value={Number(obj.commission_percent ?? 0)}
              onChange={(e) =>
                updateStructuredField(
                  item.key,
                  'commission_percent',
                  Number.parseFloat(e.target.value) || 0,
                )
              }
              className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              Applied automatically on qualifying worker earnings.
            </p>
          </div>
          <div>
            <label htmlFor="set-ref-basis" className="mb-1 block font-medium text-slate-300">
              Commission Basis
            </label>
            <select
              id="set-ref-basis"
              value={commissionBasis}
              onChange={(e) => updateStructuredField(item.key, 'commission_basis', e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 text-xs text-slate-100"
            >
              <option value="payvora_profit">Payvora Profit (Net Margin)</option>
              <option value="user_reward">Worker Reward</option>
            </select>
          </div>
        </div>
      );
    }

    if (item.key === 'offerwall_commission_config') {
      const readNumStr = (field: string, fallback: number): string => {
        const val = obj[field];
        if (val === undefined || val === null) return String(fallback);
        if (typeof val === 'string') return val;
        return Number.isFinite(Number(val)) ? String(val) : '';
      };
      const shareRaw = readNumStr(
        'default_user_share_percent',
        DEFAULT_OFFERWALL_COMMISSION_CONFIG.default_user_share_percent,
      );
      const minRaw = readNumStr(
        'min_user_reward_usd',
        DEFAULT_OFFERWALL_COMMISSION_CONFIG.min_user_reward_usd,
      );
      const maxRaw = readNumStr(
        'max_user_reward_usd',
        DEFAULT_OFFERWALL_COMMISSION_CONFIG.max_user_reward_usd,
      );
      const minRewardNum = minRaw === '' ? 0 : Number(minRaw);
      const maxRewardNum = maxRaw === '' ? 0 : Number(maxRaw);
      const overridesObj = asPlainObject(obj.provider_user_share_overrides);
      const overrideEntries = Object.entries(overridesObj);

      const handleOwNumeric = (field: string, raw: string) => {
        if (raw === '') {
          updateStructuredField(item.key, field, '');
          return;
        }
        const parsed = Number(raw);
        updateStructuredField(
          item.key,
          field,
          Number.isFinite(parsed) && !raw.endsWith('.') ? parsed : raw,
        );
      };

      const handleAddOverride = () => {
        const pKey = newOverrideProviderKey.trim().toLowerCase();
        const pPct = Number(newOverridePercent);
        if (!pKey || !/^[a-z0-9_-]+$/.test(pKey)) {
          pushToast({
            variant: 'error',
            title: 'Invalid provider key',
            description: 'Use lowercase letters, numbers, underscores, or hyphens.',
          });
          return;
        }
        if (!Number.isFinite(pPct) || pPct < 10 || pPct > 100) {
          pushToast({
            variant: 'error',
            title: 'Invalid share override',
            description: 'Provider share override must be between 10% and 100%.',
          });
          return;
        }
        updateStructuredField(item.key, 'provider_user_share_overrides', {
          ...overridesObj,
          [pKey]: pPct,
        });
        setNewOverrideProviderKey('');
        setNewOverridePercent('');
      };

      return (
        <div className="space-y-4 rounded-lg border border-slate-800 bg-[#060913] p-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="set-ow-share" className="mb-1 block font-medium text-slate-300">
                Default User Share (%)
              </label>
              <input
                id="set-ow-share"
                type="number"
                min="10"
                max="100"
                step="0.5"
                value={shareRaw}
                onChange={(e) => handleOwNumeric('default_user_share_percent', e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
              />
              <p className="mt-1 text-[11px] text-slate-400">Allowed: 10% – 100% (default 60%)</p>
            </div>
            <div>
              <label htmlFor="set-ow-min" className="mb-1 block font-medium text-slate-300">
                Min User Reward (USD)
              </label>
              <input
                id="set-ow-min"
                type="number"
                min="0.001"
                max="10"
                step="0.001"
                value={minRaw}
                onChange={(e) => handleOwNumeric('min_user_reward_usd', e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                $0.001 – $10 · Eq:{' '}
                {formatCoins(usdToCoins(Number.isFinite(minRewardNum) ? minRewardNum : 0))}
              </p>
            </div>
            <div>
              <label htmlFor="set-ow-max" className="mb-1 block font-medium text-slate-300">
                Max User Reward (USD)
              </label>
              <input
                id="set-ow-max"
                type="number"
                min="10"
                max="5000"
                step="1"
                value={maxRaw}
                onChange={(e) => handleOwNumeric('max_user_reward_usd', e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                $10 – $5,000 · Eq:{' '}
                {formatCoins(usdToCoins(Number.isFinite(maxRewardNum) ? maxRewardNum : 0))}
              </p>
            </div>
          </div>

          <div className="space-y-2.5 border-t border-slate-800/80 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium text-slate-300">Provider Share Overrides (%)</p>
              <Link
                to="/offers"
                className="text-[11px] font-medium text-blue-400 hover:text-blue-300"
              >
                Manage in Offers → Commission
              </Link>
            </div>

            {overrideEntries.length > 0 ? (
              <div className="space-y-1.5">
                {overrideEntries.map(([providerKey, val]) => (
                  <div
                    key={providerKey}
                    className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0B1120] px-2.5 py-1.5"
                  >
                    <span className="min-w-[100px] flex-1 font-mono text-[11px] text-slate-200">
                      {providerKey}
                    </span>
                    <input
                      type="number"
                      min="10"
                      max="100"
                      step="0.5"
                      aria-label={`Share override percent for ${providerKey}`}
                      value={
                        val === '' || val === undefined || val === null ? '' : String(val)
                      }
                      onChange={(e) => {
                        const raw = e.target.value;
                        updateStructuredField(item.key, 'provider_user_share_overrides', {
                          ...overridesObj,
                          [providerKey]:
                            raw === '' ? '' : Number.isFinite(Number(raw)) ? Number(raw) : raw,
                        });
                      }}
                      className="h-7 w-24 rounded border border-slate-700 bg-[#060913] px-2 font-mono text-[11px] text-slate-100"
                    />
                    <span className="text-[11px] text-slate-500">%</span>
                    <button
                      type="button"
                      aria-label={`Remove override for ${providerKey}`}
                      onClick={() => {
                        const next = { ...overridesObj };
                        delete next[providerKey];
                        updateStructuredField(item.key, 'provider_user_share_overrides', next);
                      }}
                      className="rounded p-1 text-slate-400 hover:bg-red-500/10 hover:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                No per-provider overrides configured. All providers inherit the global share.
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                type="text"
                value={newOverrideProviderKey}
                onChange={(e) => setNewOverrideProviderKey(e.target.value)}
                placeholder="provider_key (e.g. cpagrip)"
                className="h-8 min-w-[150px] flex-1 rounded-md border border-slate-800 bg-[#0B1120] px-2.5 font-mono text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
              <input
                type="number"
                min="10"
                max="100"
                step="0.5"
                value={newOverridePercent}
                onChange={(e) => setNewOverridePercent(e.target.value)}
                placeholder="Share %"
                className="h-8 w-24 rounded-md border border-slate-800 bg-[#0B1120] px-2.5 font-mono text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleAddOverride}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-blue-500/40 bg-blue-500/10 px-2.5 text-[11px] font-medium text-blue-200 hover:bg-blue-500/20"
              >
                <Plus className="h-3 w-3" />
                <span>Add Override</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (item.key === 'daily_checkin_config') {
      return (
        <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-800 bg-[#060913] p-4 text-xs sm:grid-cols-3">
          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-[#0B1120] px-3 py-2">
            <span className="font-medium text-slate-200">Check-In Enabled</span>
            <input
              type="checkbox"
              checked={Boolean(obj.enabled)}
              onChange={(e) => updateStructuredField(item.key, 'enabled', e.target.checked)}
              className="h-4 w-4 accent-blue-600"
            />
          </label>
          <div>
            <label htmlFor="set-checkin-usd" className="mb-1 block font-medium text-slate-300">
              Reward (USD)
            </label>
            <input
              id="set-checkin-usd"
              type="number"
              min="0"
              step="0.001"
              value={Number(obj.reward_usd ?? 0)}
              onChange={(e) =>
                updateStructuredField(
                  item.key,
                  'reward_usd',
                  Number.parseFloat(e.target.value) || 0,
                )
              }
              className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              1,000 Coins = $1.00 USD · Eq: {formatCoins(usdToCoins(Number(obj.reward_usd ?? 0)))}
            </p>
          </div>
          <div>
            <label htmlFor="set-checkin-pts" className="mb-1 block font-medium text-slate-300">
              Points
            </label>
            <input
              id="set-checkin-pts"
              type="number"
              min="0"
              step="1"
              value={Number(obj.points ?? 0)}
              onChange={(e) =>
                updateStructuredField(
                  item.key,
                  'points',
                  Number.parseInt(e.target.value, 10) || 0,
                )
              }
              className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
            />
          </div>
        </div>
      );
    }

    if (item.key === 'maintenance_mode') {
      return (
        <div className="space-y-3 rounded-lg border border-slate-800 bg-[#060913] p-4 text-xs">
          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-[#0B1120] px-3 py-2">
            <span className="font-medium text-slate-200">Maintenance Mode Enabled</span>
            <input
              type="checkbox"
              checked={Boolean(obj.enabled)}
              onChange={(e) => updateStructuredField(item.key, 'enabled', e.target.checked)}
              className="h-4 w-4 accent-amber-500"
            />
          </label>
          <div>
            <label htmlFor="set-maint-msg" className="mb-1 block font-medium text-slate-300">
              Maintenance Banner Message
            </label>
            <textarea
              id="set-maint-msg"
              rows={2}
              value={String(obj.message ?? '')}
              onChange={(e) => updateStructuredField(item.key, 'message', e.target.value)}
              placeholder="Payvora is undergoing scheduled maintenance..."
              className="w-full rounded-lg border border-slate-800 bg-[#0B1120] p-2.5 text-xs text-slate-100"
            />
          </div>
        </div>
      );
    }

    if (item.key === 'anti_fraud_config') {
      const boolFlags: { field: string; label: string }[] = [
        { field: 'vpn_detection_enabled', label: 'VPN Detection Enabled' },
        { field: 'block_vpn_on_offers', label: 'Block VPN on Offers' },
        { field: 'block_vpn_on_tasks', label: 'Block VPN on Tasks' },
        { field: 'block_vpn_on_checkin', label: 'Block VPN on Check-In' },
        { field: 'block_vpn_on_withdraw', label: 'Block VPN on Withdraw' },
        { field: 'block_vpn_on_auth', label: 'Block VPN on Auth' },
        { field: 'block_hosting_ips', label: 'Block Hosting / Cloud ASNs' },
        { field: 'strict_fail_closed', label: 'Strict Fail-Closed Mode' },
      ];
      return (
        <div className="space-y-3 rounded-lg border border-slate-800 bg-[#060913] p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-[11px] text-blue-200">
            <span>
              Auto-escalation, country-hopping guard, risk scoring thresholds, reversal kill-switches,
              and Telegram alerts are managed in the Anti-Fraud Control Center.
            </span>
            <Link
              to="/security"
              className="font-semibold text-sky-300 hover:text-sky-200 hover:underline whitespace-nowrap"
            >
              Open Anti-Fraud &amp; Automation Control Center →
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="set-af-maxwd" className="mb-1 block font-medium text-slate-300">
                Max Daily Withdrawals
              </label>
              <input
                id="set-af-maxwd"
                type="number"
                min="1"
                max="50"
                value={Number(obj.max_daily_withdrawals ?? 3)}
                onChange={(e) => {
                  const parsed = Number.parseInt(e.target.value, 10);
                  const clamped = Number.isFinite(parsed)
                    ? Math.min(50, Math.max(1, parsed))
                    : 1;
                  updateStructuredField(item.key, 'max_daily_withdrawals', clamped);
                }}
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="set-af-risk" className="mb-1 block font-medium text-slate-300">
                VPN Risk Threshold (20–100)
              </label>
              <input
                id="set-af-risk"
                type="number"
                min="20"
                max="100"
                value={Number(obj.vpn_risk_threshold ?? 66)}
                onChange={(e) =>
                  updateStructuredField(
                    item.key,
                    'vpn_risk_threshold',
                    Number.parseInt(e.target.value, 10) || 66,
                  )
                }
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {boolFlags.map((bf) => (
              <label
                key={bf.field}
                className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-[#0B1120] px-3 py-2"
              >
                <span className="text-slate-200">{bf.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(obj[bf.field])}
                  onChange={(e) => updateStructuredField(item.key, bf.field, e.target.checked)}
                  className="h-4 w-4 accent-blue-600"
                />
              </label>
            ))}
          </div>
        </div>
      );
    }

    if (item.key === 'advertiser_config') {
      const readInputStr = (field: string, fallback: number | string) => {
        const val = obj[field];
        if (val === undefined || val === null) return String(fallback);
        return String(val);
      };
      const handleNumericInput = (field: string, raw: string) => {
        if (raw === '') {
          updateStructuredField(item.key, field, '');
          return;
        }
        const parsed = Number(raw);
        if (
          Number.isFinite(parsed) &&
          !raw.endsWith('.') &&
          !/\.\d*0$/.test(raw)
        ) {
          updateStructuredField(item.key, field, parsed);
        } else {
          updateStructuredField(item.key, field, raw);
        }
      };

      const normalizedObj = normalizeAdvertiserConfigForSave(obj);
      const liveValidation = validateAdvertiserBillingConfig(normalizedObj);
      const minSlotsNum = Number(normalizedObj.min_task_slots ?? 10);
      const minTaskUsdNum = Number(normalizedObj.min_task_reward_usd ?? 0.05);
      const maxTaskUsdNum = Number(normalizedObj.max_task_reward_usd ?? 50);
      const feePctNum = Number(normalizedObj.platform_fee_percent ?? 5);
      const refPctNum = Number(normalizedObj.advertiser_referral_commission_percent ?? 10);

      const previewSlots = Number.isFinite(minSlotsNum) && minSlotsNum > 0 ? minSlotsNum : 10;
      const previewReward =
        Number.isFinite(minTaskUsdNum) && minTaskUsdNum > 0 ? minTaskUsdNum : 0.05;
      const previewEconomics = calculateCampaignUnitEconomicsPreview({
        slots: previewSlots,
        rewardPerTaskUsd: previewReward,
        platformFeePercent: Number.isFinite(feePctNum) ? feePctNum : 5,
        referralCommissionPercent: Number.isFinite(refPctNum) ? refPctNum : 10,
      });

      const activeErrorMessage =
        advConfigError ?? (!liveValidation.valid ? liveValidation.error ?? null : null);

      return (
        <div className="space-y-3 rounded-lg border border-slate-800 bg-[#060913] p-4 text-xs">
          {activeErrorMessage ? (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{activeErrorMessage}</span>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="set-adv-fee" className="mb-1 block font-medium text-slate-300">
                Platform Fee (%)
              </label>
              <input
                id="set-adv-fee"
                type="number"
                min="0"
                max="50"
                step="0.1"
                value={readInputStr('platform_fee_percent', 5)}
                onChange={(e) => handleNumericInput('platform_fee_percent', e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
              />
              <p className="mt-1 text-[11px] text-slate-400">Upfront fee: 0% – 50%</p>
            </div>
            <div>
              <label htmlFor="set-adv-refpct" className="mb-1 block font-medium text-slate-300">
                Advertiser Referral (%)
              </label>
              <input
                id="set-adv-refpct"
                type="number"
                min="0"
                max="50"
                step="0.5"
                value={readInputStr('advertiser_referral_commission_percent', 10)}
                onChange={(e) =>
                  handleNumericInput('advertiser_referral_commission_percent', e.target.value)
                }
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
              />
              <p className="mt-1 text-[11px] text-slate-400">Share of fee (0% – 50%)</p>
            </div>
            <div>
              <label htmlFor="set-adv-mindep" className="mb-1 block font-medium text-slate-300">
                Min Deposit (USD)
              </label>
              <input
                id="set-adv-mindep"
                type="number"
                min="0.5"
                step="0.5"
                value={readInputStr('min_deposit_usd', 5)}
                onChange={(e) => handleNumericInput('min_deposit_usd', e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
              />
              <p className="mt-1 text-[11px] text-slate-400">Minimum $0.50</p>
            </div>
            <div>
              <label htmlFor="set-adv-maxdep" className="mb-1 block font-medium text-slate-300">
                Max Deposit (USD)
              </label>
              <input
                id="set-adv-maxdep"
                type="number"
                min="1"
                step="1"
                value={readInputStr('max_deposit_usd', 5000)}
                onChange={(e) => handleNumericInput('max_deposit_usd', e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="set-adv-minreward" className="mb-1 block font-medium text-slate-300">
                Min Task Reward (USD)
              </label>
              <input
                id="set-adv-minreward"
                type="number"
                min="0.05"
                max="500"
                step="0.01"
                value={readInputStr('min_task_reward_usd', 0.05)}
                onChange={(e) => handleNumericInput('min_task_reward_usd', e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
              />
              <p className="mt-1 text-[11px] text-amber-300/90">
                Min $0.05 USD (MIN_REWARD_VIOLATION) · Eq:{' '}
                {formatCoins(usdToCoins(Number.isFinite(minTaskUsdNum) ? minTaskUsdNum : 0))}
              </p>
            </div>
            <div>
              <label htmlFor="set-adv-maxreward" className="mb-1 block font-medium text-slate-300">
                Max Task Reward (USD)
              </label>
              <input
                id="set-adv-maxreward"
                type="number"
                min={Number.isFinite(minTaskUsdNum) ? minTaskUsdNum : 0.05}
                max="500"
                step="0.01"
                value={readInputStr('max_task_reward_usd', 50)}
                onChange={(e) => handleNumericInput('max_task_reward_usd', e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
              />
              <p className="mt-1 text-[11px] text-amber-300/90">
                Eq: {formatCoins(usdToCoins(Number.isFinite(maxTaskUsdNum) ? maxTaskUsdNum : 0))}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="set-adv-minslots" className="mb-1 block font-medium text-slate-300">
                Min Task Slots
              </label>
              <input
                id="set-adv-minslots"
                type="number"
                min="10"
                max="100000"
                step="1"
                value={readInputStr('min_task_slots', 10)}
                onChange={(e) => handleNumericInput('min_task_slots', e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Min 10 tasks (MIN_SLOTS_VIOLATION)
              </p>
            </div>
            <div>
              <label htmlFor="set-adv-maxslots" className="mb-1 block font-medium text-slate-300">
                Max Task Slots
              </label>
              <input
                id="set-adv-maxslots"
                type="number"
                min={Number.isFinite(minSlotsNum) && minSlotsNum >= 10 ? minSlotsNum : 10}
                max="100000"
                step="1"
                value={readInputStr('max_task_slots', 10000)}
                onChange={(e) => handleNumericInput('max_task_slots', e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="set-adv-underpay" className="mb-1 block font-medium text-slate-300">
                Underpayment Tolerance (%)
              </label>
              <input
                id="set-adv-underpay"
                type="number"
                min="0"
                max="20"
                step="0.5"
                value={readInputStr('underpayment_tolerance_percent', 1)}
                onChange={(e) =>
                  handleNumericInput('underpayment_tolerance_percent', e.target.value)
                }
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="set-adv-sla" className="mb-1 block font-medium text-slate-300">
                Auto-Approve SLA (Hours)
              </label>
              <input
                id="set-adv-sla"
                type="number"
                min="24"
                max="336"
                step="1"
                value={readInputStr('sla_auto_approve_hours', 72)}
                onChange={(e) => handleNumericInput('sla_auto_approve_hours', e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
              />
              <p className="mt-1 text-[11px] text-slate-400">Allowed: 24–336 hrs (default 72)</p>
            </div>
            <div>
              <label htmlFor="set-adv-expiry" className="mb-1 block font-medium text-slate-300">
                Invoice Expiry (Minutes)
              </label>
              <input
                id="set-adv-expiry"
                type="number"
                min="5"
                step="5"
                value={readInputStr('invoice_expiry_minutes', 60)}
                onChange={(e) => handleNumericInput('invoice_expiry_minutes', e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="set-adv-support" className="mb-1 block font-medium text-slate-300">
                Support Handle
              </label>
              <input
                id="set-adv-support"
                type="text"
                value={String(obj.support_handle ?? '@PayvoraSupport')}
                onChange={(e) =>
                  updateStructuredField(item.key, 'support_handle', e.target.value)
                }
                placeholder="@PayvoraSupport"
                className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100"
              />
            </div>
            <label className="flex cursor-pointer items-center justify-between self-end rounded-lg border border-slate-800 bg-[#0B1120] px-3 py-2">
              <span className="font-medium text-slate-200">Auto-Credit Overpayments</span>
              <input
                type="checkbox"
                checked={Boolean(obj.auto_credit_overpayments)}
                onChange={(e) =>
                  updateStructuredField(item.key, 'auto_credit_overpayments', e.target.checked)
                }
                className="h-4 w-4 accent-blue-600"
              />
            </label>
          </div>

          <div className="rounded-lg border border-blue-500/25 bg-[#0B1120] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-sky-300">
                Unit Economics Formula Preview
              </span>
              <span className="font-mono text-[11px] text-slate-400">
                Sample Minimum Campaign: {formatNumber(previewSlots)} tasks &times;{' '}
                {formatMicroUsd(previewReward, 4)}
              </span>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              <div>
                <p className="text-[10px] text-slate-400">Worker Pool</p>
                <p className="mt-0.5 font-mono text-xs font-semibold text-slate-100">
                  {formatMicroUsd(previewEconomics.workerPoolUsd, 6)}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400">
                  Platform Fee ({Number.isFinite(feePctNum) ? feePctNum : 5}%)
                </p>
                <p className="mt-0.5 font-mono text-xs font-semibold text-amber-300">
                  {formatMicroUsd(previewEconomics.platformFeeUsd, 6)}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400">Advertiser Charged</p>
                <p className="mt-0.5 font-mono text-xs font-semibold text-sky-300">
                  {formatMicroUsd(previewEconomics.advertiserTotalUsd, 6)}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400">
                  Referrer ({Number.isFinite(refPctNum) ? refPctNum : 10}% of Fee)
                </p>
                <p className="mt-0.5 font-mono text-xs font-semibold text-emerald-300">
                  {formatMicroUsd(previewEconomics.referralCommissionUsd, 6)}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400">Payvora Net Revenue</p>
                <p className="mt-0.5 font-mono text-xs font-semibold text-emerald-400">
                  {formatMicroUsd(previewEconomics.payvoraNetRevenueUsd, 6)}
                </p>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return null;
  }

  const integrationItems: {
    key: keyof SystemHealthIntegrations;
    label: string;
    subtitle: string;
  }[] = [
    {
      key: 'telegramWorkerBot',
      label: 'Worker Telegram Bot',
      subtitle: 'Mini App auth & user notifications',
    },
    {
      key: 'telegramAdvertiserBot',
      label: 'Advertiser Telegram Bot',
      subtitle: 'Advertiser deposits & proof reviews',
    },
    {
      key: 'nowpayments',
      label: 'NOWPayments Gateway',
      subtitle: 'Crypto invoice & IPN signature verification',
    },
    {
      key: 'faucetpay',
      label: 'FaucetPay Gateway',
      subtitle: 'Micro-wallet deposits & IPN verification',
    },
    {
      key: 'antiFraud',
      label: 'Anti-Fraud Intelligence',
      subtitle: 'ProxyCheck / IPAPI risk screening',
    },
    {
      key: 'securityAndCron',
      label: 'Security & SLA Cron',
      subtitle: 'Automated 72h SLA & background workers',
    },
  ];

  function renderWebhookProbeCard(title: string, probe: TelegramWebhookProbe | null | undefined) {
    if (!probe) {
      return (
        <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-slate-200">{title}</span>
            <StatusBadge status="paused" labelOverride="Not Probed" />
          </div>
          <p className="mt-1.5 text-[11px] text-slate-400">
            Click &ldquo;Probe Live Telegram Webhooks&rdquo; to verify webhook host and pending
            update queue.
          </p>
        </div>
      );
    }

    const hasError = Boolean(probe.lastErrorMessage);
    const badgeStatus = !probe.ok ? 'unconfigured' : hasError ? 'degraded' : 'healthy';
    const badgeLabel = !probe.ok
      ? 'Probe Failed'
      : hasError
        ? 'Warning'
        : 'Webhook Healthy';

    return (
      <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bot className="h-3.5 w-3.5 text-sky-400" />
            <span className="font-semibold text-slate-100">{title}</span>
          </div>
          <StatusBadge status={badgeStatus} labelOverride={badgeLabel} />
        </div>
        <div className="mt-2.5 grid grid-cols-2 gap-2 font-mono text-[11px]">
          <div>
            <span className="text-slate-500">Host: </span>
            <span className="text-slate-200">{probe.webhookHost || '—'}</span>
          </div>
          <div>
            <span className="text-slate-500">Pending Updates: </span>
            <span
              className={
                (probe.pendingUpdateCount ?? 0) > 20 ? 'text-amber-300' : 'text-emerald-300'
              }
            >
              {probe.pendingUpdateCount !== null && probe.pendingUpdateCount !== undefined
                ? formatNumber(probe.pendingUpdateCount)
                : '0'}
            </span>
          </div>
        </div>
        {probe.lastErrorMessage ? (
          <div className="mt-2 flex items-start gap-1.5 rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="break-words">{probe.lastErrorMessage}</span>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100">System Settings</h1>
          <p className="mt-1 text-sm text-slate-400">
            Configure runtime keys in <span className="font-mono">app_settings</span> using
            structured controls or raw JSON/primitive values.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setCreateError(null);
            setNewKey(availableSettingKeys[0] ?? '');
            setCreateOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add Setting Key</span>
        </button>
      </div>

      {/* Section Quick-Jump Bar */}
      <nav
        aria-label="Settings sections"
        className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800/80 bg-[#0B1120] p-1.5"
      >
        {SETTINGS_NAV_LINKS.map((item) => {
          const active = urlSection === item.id || location.hash === `#${item.id}`;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSection(item.id);
                const el = document.getElementById(item.id);
                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                active
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Integrations & Webhook Health Monitor */}
      <div id="diagnostics" className="fintech-card scroll-mt-20 space-y-4 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-4">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-blue-500/30 bg-blue-600/15 text-sky-400">
              <Activity className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Integrations & Webhook Health
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Live readiness status for Telegram bots, crypto gateways, anti-fraud providers, and
                SLA cron tasks.
                {systemHealth?.checkedAt ? (
                  <span className="ml-2 font-mono text-[11px] text-slate-500">
                    Checked {formatDateTime(systemHealth.checkedAt)}
                  </span>
                ) : null}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={probingWebhooks || healthLoading}
            onClick={() => void loadSystemHealth(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/35 bg-blue-500/10 px-3.5 py-2 text-xs font-semibold text-blue-300 transition-colors hover:bg-blue-500/20 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${probingWebhooks ? 'animate-spin' : ''}`} />
            <span>
              {probingWebhooks ? 'Probing Webhooks...' : 'Probe Live Telegram Webhooks'}
            </span>
          </button>
        </div>

        {healthLoading ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {integrationItems.map((item) => (
              <div
                key={item.key}
                className="h-20 animate-pulse rounded-lg border border-slate-800 bg-[#060913]"
              />
            ))}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {integrationItems.map((item) => {
                const rawEntry = systemHealth?.integrations?.[item.key] as IntegrationHealthInput;
                const isGateway = item.key === 'nowpayments' || item.key === 'faucetpay';
                const gatewayHealth = normalizeGatewayHealth(rawEntry);
                const configured = gatewayHealth.configured;
                const missingHints = [...(gatewayHealth.missingHints ?? [])];

                if (
                  item.key === 'faucetpay' &&
                  !configured &&
                  rawEntry &&
                  typeof rawEntry === 'object' &&
                  ('merchantUsernameConfigured' in rawEntry ||
                    'merchantApiKeyConfigured' in rawEntry)
                ) {
                  if (!rawEntry.merchantUsernameConfigured) {
                    missingHints.push('Merchant Username');
                  }
                  if (!rawEntry.merchantApiKeyConfigured) {
                    missingHints.push('Merchant API Key');
                  }
                  if (!rawEntry.ipnSecretConfigured) {
                    missingHints.push('IPN Secret');
                  }
                }

                const isPartial =
                  Boolean(gatewayHealth.partial) ||
                  (item.key === 'faucetpay' &&
                    !configured &&
                    missingHints.length > 0 &&
                    missingHints.length < 3);
                const showVisibility = isGateway && gatewayHealth.enabled !== undefined;

                return (
                  <div
                    key={item.key}
                    className="flex items-start justify-between gap-3 rounded-lg border border-slate-800 bg-[#060913] p-3.5"
                  >
                    <div>
                      <p className="text-xs font-semibold text-slate-100">{item.label}</p>
                      <p className="mt-0.5 text-[11px] text-slate-400">{item.subtitle}</p>
                      {missingHints.length > 0 ? (
                        <p className="mt-1 text-[11px] text-amber-300/90">
                          Missing: {missingHints.join(', ')}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                          isPartial
                            ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                            : configured
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                              : 'border-red-500/30 bg-red-500/10 text-red-300'
                        }`}
                      >
                        {isPartial ? (
                          <AlertTriangle className="h-3 w-3" />
                        ) : configured ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <XCircle className="h-3 w-3" />
                        )}
                        <span>
                          {isPartial ? 'Partial' : configured ? 'Configured' : 'Missing'}
                        </span>
                      </span>

                      {showVisibility ? (
                        <span
                          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                            gatewayHealth.enabled
                              ? 'border-blue-500/30 bg-blue-500/10 text-sky-300'
                              : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                          }`}
                        >
                          {gatewayHealth.enabled ? (
                            <>
                              <Eye className="h-2.5 w-2.5" />
                              <span>Visible in Bot</span>
                            </>
                          ) : (
                            <>
                              <EyeOff className="h-2.5 w-2.5" />
                              <span>Hidden by Admin</span>
                            </>
                          )}
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {renderWebhookProbeCard(
                'Worker Bot Webhook Probe',
                systemHealth?.webhooks?.workerBot,
              )}
              {renderWebhookProbeCard(
                'Advertiser Bot Webhook Probe',
                systemHealth?.webhooks?.advertiserBot,
              )}
            </div>
          </>
        )}
      </div>

      {/* Advertiser Deposit Gateways Panel */}
      <AdvertiserDepositGatewaysCard
        onSaved={() => {
          void loadSystemHealth(false);
          void loadSettings();
        }}
      />

      {/* Two-Factor Authentication Enrollment */}
      <MfaEnrollmentCard />

      {/* Super Admin Session Idle Timeout Policy */}
      <div id="session-policy" className="scroll-mt-20">
        <SessionTimeoutPolicyCard />
      </div>

      <div className="fintech-card overflow-hidden rounded-xl">
        {loading ? (
          <TableSkeleton rows={6} cols={4} />
        ) : settings.filter((item) => item.key !== 'admin_session_policy').length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-400">
            No settings entries returned.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/70">
            {settings
              .filter((item) => item.key !== 'admin_session_policy')
              .map((item) => {
              const supportsStructured = STRUCTURED_SETTING_KEYS.has(item.key);
              const isRawMode = !supportsStructured || Boolean(rawModeKeys[item.key]);
              const isMultiline =
                (rawDrafts[item.key] ?? '').includes('\n') || typeof item.value === 'object';
              const anchorId = SETTING_SECTION_ANCHORS[item.key] ?? `setting-${item.key}`;
              const isTargeted = urlSection === anchorId || urlSection === item.key;

              return (
                <div
                  key={item.key}
                  id={anchorId}
                  className={`scroll-mt-20 grid grid-cols-1 gap-4 p-5 lg:grid-cols-12 lg:items-start ${
                    isTargeted ? 'bg-blue-500/[0.06] ring-1 ring-inset ring-blue-500/30' : ''
                  }`}
                >
                  <div className="space-y-2 lg:col-span-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-mono text-sm font-semibold text-slate-100">{item.key}</p>
                      {supportsStructured ? (
                        <button
                          type="button"
                          onClick={() => toggleRawMode(item)}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                        >
                          {isRawMode ? (
                            <>
                              <Sliders className="h-3 w-3" />
                              <span>Friendly UI</span>
                            </>
                          ) : (
                            <>
                              <Code2 className="h-3 w-3" />
                              <span>Raw JSON</span>
                            </>
                          )}
                        </button>
                      ) : null}
                    </div>
                    <input
                      type="text"
                      aria-label={`Description for ${item.key}`}
                      value={descriptions[item.key] ?? ''}
                      onChange={(e) =>
                        setDescriptions((prev) => ({ ...prev, [item.key]: e.target.value }))
                      }
                      placeholder="Setting description (optional)"
                      className="h-8 w-full rounded border border-slate-800/80 bg-[#060913] px-2.5 text-xs text-slate-300 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                    />
                    {item.updated_at ? (
                      <p className="font-mono text-[11px] text-slate-500">
                        Updated {formatDateTime(item.updated_at)}
                      </p>
                    ) : null}
                  </div>

                  <div className="lg:col-span-6">
                    {!isRawMode ? (
                      renderStructuredEditor(item)
                    ) : (
                      <div className="space-y-2">
                        {item.key === 'advertiser_config' && advConfigError ? (
                          <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                            <span>{advConfigError}</span>
                          </div>
                        ) : null}
                        {isMultiline ? (
                          <textarea
                            rows={5}
                            aria-label={`Value for ${item.key}`}
                            value={rawDrafts[item.key] ?? ''}
                            onChange={(e) => {
                              if (item.key === 'advertiser_config') setAdvConfigError(null);
                              setRawDrafts((prev) => ({ ...prev, [item.key]: e.target.value }));
                            }}
                            className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                          />
                        ) : (
                          <input
                            type="text"
                            aria-label={`Value for ${item.key}`}
                            value={rawDrafts[item.key] ?? ''}
                            onChange={(e) => {
                              if (item.key === 'advertiser_config') setAdvConfigError(null);
                              setRawDrafts((prev) => ({ ...prev, [item.key]: e.target.value }));
                            }}
                            className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                          />
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end lg:col-span-2">
                    <button
                      type="button"
                      disabled={savingKey === item.key}
                      onClick={() => void handleSaveSetting(item)}
                      className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>{savingKey === item.key ? 'Saving...' : 'Save'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add Setting Key Modal */}
      <Modal
        open={createOpen}
        title="Add Runtime Setting Key"
        subtitle="Creates or updates an entry in app_settings."
        onClose={() => {
          if (!creating) {
            setCreateOpen(false);
            setCreateError(null);
          }
        }}
        busy={creating}
      >
        <form onSubmit={(e) => void handleCreateSetting(e)} className="space-y-4">
          {availableSettingKeys.length === 0 ? (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
              All 7 backend-allowed runtime setting keys already exist in{' '}
              <span className="font-mono">app_settings</span>. Edit any existing key directly from
              the list below.
            </div>
          ) : (
            <div>
              <label htmlFor="new-setting-key" className="mb-1 block text-xs font-medium text-slate-300">
                Setting Key <span className="text-red-400">*</span>
              </label>
              <select
                id="new-setting-key"
                required
                value={newKey}
                onChange={(e) => {
                  setNewKey(e.target.value);
                  if (createError) setCreateError(null);
                }}
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              >
                {availableSettingKeys.map((key) => (
                  <option key={key} value={key}>
                    {key}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[11px] text-slate-400">
                Restricted to the 7 setting keys accepted by <span className="font-mono">admin_api</span>.
              </p>
            </div>
          )}

          <div>
            <label htmlFor="new-setting-desc" className="mb-1 block text-xs font-medium text-slate-300">
              Description
            </label>
            <input
              id="new-setting-desc"
              type="text"
              disabled={availableSettingKeys.length === 0}
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Optional description for this runtime setting"
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none disabled:opacity-50"
            />
          </div>

          <div>
            <label htmlFor="new-setting-val" className="mb-1 block text-xs font-medium text-slate-300">
              Value (JSON object, array, boolean, number, or string)
            </label>
            <textarea
              id="new-setting-val"
              required
              disabled={availableSettingKeys.length === 0}
              rows={5}
              value={newValueRaw}
              onChange={(e) => {
                setNewValueRaw(e.target.value);
                if (createError) setCreateError(null);
              }}
              placeholder='{"enabled": true}'
              className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none disabled:opacity-50"
            />
          </div>

          {createError ? (
            <div className="rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-300">
              {createError}
            </div>
          ) : null}

          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              disabled={creating}
              onClick={() => {
                setCreateOpen(false);
                setCreateError(null);
              }}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating || availableSettingKeys.length === 0}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {creating ? 'Saving...' : 'Create Setting'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
