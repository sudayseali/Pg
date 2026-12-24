import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Eye,
  EyeOff,
  Globe,
  RefreshCw,
  Sliders,
} from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../lib/adminApi';
import { formatDateTime, formatNumber } from '../../lib/formatters';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { Modal } from '../../components/ui/Modal';
import { TableSkeleton } from '../../components/ui/Skeletons';
import type { OfferProvider, ProviderSyncLog } from '../../types/admin';

type ProviderVisibilityFilter = 'all' | 'visible' | 'hidden';

const PROVIDER_STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'paused', label: 'Paused' },
  { value: 'pending_approval', label: 'Pending Approval' },
  { value: 'disabled', label: 'Disabled' },
] as const;

function isProviderVisible(provider: OfferProvider): boolean {
  return provider.is_visible !== false;
}

interface OfferProvidersTabProps {
  canManageSettings: boolean;
}

export function OfferProvidersTab({ canManageSettings }: OfferProvidersTabProps) {
  const { pushToast } = useToast();
  const [providers, setProviders] = useState<OfferProvider[]>([]);
  const [syncLogs, setSyncLogs] = useState<ProviderSyncLog[]>([]);
  const [providersLoading, setProvidersLoading] = useState(false);
  const [providerVisibilityFilter, setProviderVisibilityFilter] =
    useState<ProviderVisibilityFilter>('all');
  const [visibilityBusyKey, setVisibilityBusyKey] = useState<string | null>(null);
  const [statusBusyKey, setStatusBusyKey] = useState<string | null>(null);
  const [syncCountry, setSyncCountry] = useState('US');
  const [syncingKey, setSyncingKey] = useState<string | null>(null);
  const [editingProvider, setEditingProvider] = useState<OfferProvider | null>(null);
  const [providerForm, setProviderForm] = useState({
    displayName: '',
    status: 'active',
    isVisible: true,
    apiEnabled: true,
    customListingEnabled: true,
    syncEnabled: true,
    commissionOverridePercent: '',
    hostedWallUrlTemplate: '',
    note: '',
  });
  const [savingProvider, setSavingProvider] = useState(false);

  const loadProvidersAndLogs = useCallback(async () => {
    setProvidersLoading(true);
    try {
      const [providersRes, logsRes] = await Promise.all([
        adminApi.getOfferProviders(),
        adminApi.getProviderSyncLogs({ limit: 25 }),
      ]);
      setProviders(providersRes.providers ?? []);
      setSyncLogs(logsRes.logs ?? []);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load partner providers',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setProvidersLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadProvidersAndLogs();
  }, [loadProvidersAndLogs]);

  async function handleTriggerSync(providerKey?: string) {
    if (!canManageSettings || syncingKey) return;
    setSyncingKey(providerKey ?? '__all__');
    try {
      await adminApi.triggerOfferSync({
        providerKey,
        country: syncCountry.trim() || undefined,
      });
      pushToast({
        variant: 'success',
        title: providerKey ? `Synced ${providerKey}` : 'Triggered sync for all enabled providers',
      });
      await loadProvidersAndLogs();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Sync failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSyncingKey(null);
    }
  }

  async function handleQuickToggleProvider(
    provider: OfferProvider,
    field: 'apiEnabled' | 'customListingEnabled' | 'syncEnabled',
    nextVal: boolean,
  ) {
    if (!canManageSettings) return;
    try {
      await adminApi.updateOfferProvider({
        providerKey: provider.provider_key,
        [field]: nextVal,
      });
      pushToast({
        variant: 'success',
        title: `${provider.display_name} updated`,
      });
      await loadProvidersAndLogs();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Provider update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  async function handleToggleProviderVisibility(provider: OfferProvider) {
    if (!canManageSettings || visibilityBusyKey === provider.provider_key) return;
    const prevRaw = provider.is_visible;
    const nextVisible = !isProviderVisible(provider);

    setVisibilityBusyKey(provider.provider_key);
    setProviders((prev) =>
      prev.map((item) =>
        item.provider_key === provider.provider_key
          ? { ...item, is_visible: nextVisible }
          : item,
      ),
    );

    try {
      await adminApi.updateOfferProvider({
        providerKey: provider.provider_key,
        isVisible: nextVisible,
      });
      pushToast({
        variant: 'success',
        title: `${provider.display_name} ${nextVisible ? 'shown on Mini App' : 'hidden from Mini App'}`,
      });
      await loadProvidersAndLogs();
    } catch (err) {
      setProviders((prev) =>
        prev.map((item) =>
          item.provider_key === provider.provider_key
            ? { ...item, is_visible: prevRaw }
            : item,
        ),
      );
      pushToast({
        variant: 'error',
        title: 'Visibility update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setVisibilityBusyKey(null);
    }
  }

  async function handleInlineProviderStatus(provider: OfferProvider, nextStatus: string) {
    if (!canManageSettings || statusBusyKey === provider.provider_key || provider.status === nextStatus) {
      return;
    }
    const prevStatus = provider.status;
    setStatusBusyKey(provider.provider_key);
    setProviders((prev) =>
      prev.map((item) =>
        item.provider_key === provider.provider_key ? { ...item, status: nextStatus } : item,
      ),
    );

    try {
      await adminApi.updateOfferProvider({
        providerKey: provider.provider_key,
        status: nextStatus,
      });
      pushToast({
        variant: 'success',
        title: `${provider.display_name} status updated`,
        description: `Integration status set to ${nextStatus.replace('_', ' ')}.`,
      });
      await loadProvidersAndLogs();
    } catch (err) {
      setProviders((prev) =>
        prev.map((item) =>
          item.provider_key === provider.provider_key ? { ...item, status: prevStatus } : item,
        ),
      );
      pushToast({
        variant: 'error',
        title: 'Status update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setStatusBusyKey(null);
    }
  }

  async function handleSaveProviderModal(e: React.FormEvent) {
    e.preventDefault();
    if (!editingProvider || savingProvider || !canManageSettings) return;

    const overrideNum =
      providerForm.commissionOverridePercent.trim() === ''
        ? null
        : Number.parseFloat(providerForm.commissionOverridePercent);

    if (overrideNum !== null && (!Number.isFinite(overrideNum) || overrideNum < 10 || overrideNum > 100)) {
      pushToast({
        variant: 'error',
        title: 'Invalid commission override',
        description: 'Partner commission override must be between 10% and 100% (10% minimum).',
      });
      return;
    }

    setSavingProvider(true);
    try {
      await adminApi.updateOfferProvider({
        providerKey: editingProvider.provider_key,
        displayName: providerForm.displayName.trim() || undefined,
        status: providerForm.status,
        isVisible: providerForm.isVisible,
        apiEnabled: providerForm.apiEnabled,
        customListingEnabled: providerForm.customListingEnabled,
        syncEnabled: providerForm.syncEnabled,
        commissionOverridePercent: overrideNum,
        hostedWallUrlTemplate: providerForm.hostedWallUrlTemplate.trim() || null,
        note: providerForm.note.trim() || undefined,
      });
      pushToast({
        variant: 'success',
        title: `${editingProvider.display_name} saved`,
      });
      setEditingProvider(null);
      await loadProvidersAndLogs();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to save provider',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingProvider(false);
    }
  }

  const visibleCount = providers.filter((item) => isProviderVisible(item)).length;
  const hiddenCount = providers.length - visibleCount;
  const filteredProviders = providers.filter((item) => {
    const visible = isProviderVisible(item);
    if (providerVisibilityFilter === 'visible') return visible;
    if (providerVisibilityFilter === 'hidden') return !visible;
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 fintech-card rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#060913] p-1">
            {(
              [
                { id: 'all', label: 'All', count: providers.length },
                { id: 'visible', label: 'Visible', count: visibleCount },
                { id: 'hidden', label: 'Hidden', count: hiddenCount },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setProviderVisibilityFilter(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  providerVisibilityFilter === tab.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {tab.label} ({tab.count})
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2.5">
            <label htmlFor="sync-country" className="text-xs font-medium text-slate-300">
              Sync Country
            </label>
            <input
              id="sync-country"
              type="text"
              maxLength={2}
              value={syncCountry}
              onChange={(e) => setSyncCountry(e.target.value.toUpperCase())}
              className="h-9 w-16 rounded-lg border border-slate-800 bg-[#060913] px-2.5 text-center font-mono text-xs uppercase text-slate-100"
            />
          </div>
        </div>

        {canManageSettings ? (
          <button
            type="button"
            disabled={Boolean(syncingKey)}
            onClick={() => void handleTriggerSync()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${syncingKey === '__all__' ? 'animate-spin' : ''}`}
            />
            <span>
              {syncingKey === '__all__' ? 'Syncing All...' : 'Sync All Enabled Providers'}
            </span>
          </button>
        ) : null}
      </div>

      <div className="overflow-hidden fintech-card rounded-xl">
        {providersLoading ? (
          <TableSkeleton rows={9} cols={6} />
        ) : filteredProviders.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-400">
            No {providerVisibilityFilter === 'all' ? '' : providerVisibilityFilter} offerwall
            partners found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800/80 bg-[#060913] text-xs font-medium text-slate-400">
                <tr>
                  <th className="px-5 py-3">Partner & Visibility</th>
                  <th className="px-5 py-3">Status & Readiness</th>
                  <th className="px-5 py-3">Toggles</th>
                  <th className="px-5 py-3 text-right">Share Override</th>
                  <th className="px-5 py-3">Last Sync</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredProviders.map((p) => {
                  const missing = p.runtimeStatus?.missingSecrets ?? [];
                  const visible = isProviderVisible(p);
                  const supportsHostedWall = Boolean(p.runtimeStatus?.supportsHostedWall);
                  const isVisBusy = visibilityBusyKey === p.provider_key;
                  const isStatusBusy = statusBusyKey === p.provider_key;
                  const normalizedStatus = PROVIDER_STATUS_OPTIONS.some(
                    (opt) => opt.value === p.status,
                  )
                    ? p.status
                    : 'disabled';

                  return (
                    <tr key={p.provider_key} className="hover:bg-slate-800/30">
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-slate-100">{p.display_name}</p>
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
                              visible
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                : 'border-slate-700 bg-slate-800/80 text-slate-300'
                            }`}
                          >
                            {visible ? (
                              <Eye className="h-3 w-3 shrink-0" />
                            ) : (
                              <EyeOff className="h-3 w-3 shrink-0" />
                            )}
                            <span>{visible ? 'Visible to Users' : 'Hidden from Users'}</span>
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-xs text-slate-400">
                          {p.provider_key} · {p.integration_type}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge status={p.status} />
                          {canManageSettings ? (
                            <select
                              aria-label={`${p.display_name} status`}
                              disabled={isStatusBusy}
                              value={normalizedStatus}
                              onChange={(e) =>
                                void handleInlineProviderStatus(p, e.target.value)
                              }
                              className="h-7 rounded-md border border-slate-700 bg-[#060913] px-2 text-[11px] text-slate-200 focus:border-blue-500 focus:outline-none disabled:opacity-50"
                            >
                              {PROVIDER_STATUS_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          ) : null}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] ${
                              supportsHostedWall
                                ? 'border-blue-500/30 bg-blue-500/10 text-blue-300'
                                : 'border-slate-700/80 bg-slate-800/50 text-slate-400'
                            }`}
                          >
                            <Globe className="h-3 w-3" />
                            <span>
                              {supportsHostedWall ? 'Hosted Wall Ready' : 'Hosted Wall Off'}
                            </span>
                          </span>
                          {missing.length > 0 ? (
                            <span className="inline-flex items-center gap-1 text-amber-300">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              <span>Missing: {missing.join(', ')}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-emerald-400">
                              <Check className="h-3.5 w-3.5" />
                              <span>Secrets configured</span>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap gap-2 text-xs">
                          <button
                            type="button"
                            disabled={!canManageSettings}
                            onClick={() =>
                              void handleQuickToggleProvider(p, 'apiEnabled', !p.api_enabled)
                            }
                            className={`rounded border px-2 py-1 font-medium transition-colors ${
                              p.api_enabled
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                : 'border-slate-700 bg-slate-800/50 text-slate-400'
                            }`}
                          >
                            API: {p.api_enabled ? 'On' : 'Off'}
                          </button>
                          <button
                            type="button"
                            disabled={!canManageSettings}
                            onClick={() =>
                              void handleQuickToggleProvider(
                                p,
                                'customListingEnabled',
                                !p.custom_listing_enabled,
                              )
                            }
                            className={`rounded border px-2 py-1 font-medium transition-colors ${
                              p.custom_listing_enabled
                                ? 'border-blue-500/30 bg-blue-500/10 text-blue-300'
                                : 'border-slate-700 bg-slate-800/50 text-slate-400'
                            }`}
                          >
                            Listing: {p.custom_listing_enabled ? 'On' : 'Off'}
                          </button>
                          <button
                            type="button"
                            disabled={!canManageSettings}
                            onClick={() =>
                              void handleQuickToggleProvider(p, 'syncEnabled', !p.sync_enabled)
                            }
                            className={`rounded border px-2 py-1 font-medium transition-colors ${
                              p.sync_enabled
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                : 'border-slate-700 bg-slate-800/50 text-slate-400'
                            }`}
                          >
                            Sync: {p.sync_enabled ? 'On' : 'Off'}
                          </button>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-slate-200">
                        {p.commission_override_percent !== null &&
                        p.commission_override_percent !== undefined
                          ? `${p.commission_override_percent}%`
                          : 'Default'}
                      </td>
                      <td className="px-5 py-3.5 text-xs">
                        <p className="font-mono tabular-nums text-slate-300">
                          {formatDateTime(p.last_sync_at)}
                        </p>
                        {p.last_error ? (
                          <p className="mt-0.5 max-w-[180px] truncate text-red-400">
                            {p.last_error}
                          </p>
                        ) : p.last_sync_status ? (
                          <p className="mt-0.5 text-slate-500">{p.last_sync_status}</p>
                        ) : null}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-2">
                          {canManageSettings ? (
                            <>
                              <button
                                type="button"
                                disabled={isVisBusy}
                                onClick={() => void handleToggleProviderVisibility(p)}
                                className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 whitespace-nowrap ${
                                  visible
                                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                                    : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                                }`}
                              >
                                {isVisBusy ? (
                                  <RefreshCw className="h-3 w-3 animate-spin" />
                                ) : visible ? (
                                  <EyeOff className="h-3 w-3" />
                                ) : (
                                  <Eye className="h-3 w-3" />
                                )}
                                <span>{visible ? 'Hide Partner' : 'Show Partner'}</span>
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(syncingKey)}
                                onClick={() => void handleTriggerSync(p.provider_key)}
                                className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                              >
                                <RefreshCw
                                  className={`h-3 w-3 ${syncingKey === p.provider_key ? 'animate-spin' : ''}`}
                                />
                                <span>Sync</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingProvider(p);
                                  const existingNote =
                                    p.metadata &&
                                    typeof p.metadata === 'object' &&
                                    typeof (p.metadata as Record<string, unknown>).note ===
                                      'string'
                                      ? String((p.metadata as Record<string, unknown>).note)
                                      : '';
                                  setProviderForm({
                                    displayName: p.display_name ?? '',
                                    status: normalizedStatus,
                                    isVisible: visible,
                                    apiEnabled: p.api_enabled,
                                    customListingEnabled: p.custom_listing_enabled,
                                    syncEnabled: p.sync_enabled,
                                    commissionOverridePercent:
                                      p.commission_override_percent !== null &&
                                      p.commission_override_percent !== undefined
                                        ? String(p.commission_override_percent)
                                        : '',
                                    hostedWallUrlTemplate: p.hosted_wall_url_template ?? '',
                                    note: existingNote,
                                  });
                                }}
                                className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
                              >
                                <Sliders className="h-3 w-3" />
                                <span>Configure</span>
                              </button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Sync Logs */}
      <div className="overflow-hidden fintech-card rounded-xl">
        <div className="border-b border-slate-800/80 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-100">Provider Sync Logs</h2>
        </div>
        {syncLogs.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-slate-400">
            No provider sync logs recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800/80 bg-[#060913] text-slate-400">
                <tr>
                  <th className="px-5 py-2.5">Provider</th>
                  <th className="px-5 py-2.5">Status</th>
                  <th className="px-5 py-2.5 text-right">Fetched / Upserted</th>
                  <th className="px-5 py-2.5 text-right">Duration</th>
                  <th className="px-5 py-2.5">Error</th>
                  <th className="px-5 py-2.5 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {syncLogs.map((log) => {
                  const syncStatus = log.sync_status ?? log.status ?? 'unknown';
                  const fetched = log.offers_received ?? log.offers_fetched ?? 0;
                  const upserted =
                    log.offers_upserted ??
                    (log.offers_created ?? 0) + (log.offers_updated ?? 0);
                  const computedDurationMs =
                    log.started_at && log.finished_at
                      ? Math.max(
                          0,
                          new Date(log.finished_at).getTime() -
                            new Date(log.started_at).getTime(),
                        )
                      : log.duration_ms;
                  const timestamp = log.started_at ?? log.finished_at ?? log.created_at;
                  return (
                    <tr key={log.id} className="hover:bg-slate-800/30">
                      <td className="px-5 py-2.5 font-mono text-slate-200">
                        {log.provider_key}
                      </td>
                      <td className="px-5 py-2.5">
                        <StatusBadge status={syncStatus} />
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono tabular-nums text-slate-300">
                        {formatNumber(fetched)} / {formatNumber(upserted)}
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono tabular-nums text-slate-400">
                        {computedDurationMs !== undefined && computedDurationMs !== null
                          ? `${formatNumber(computedDurationMs)}ms`
                          : '—'}
                      </td>
                      <td className="max-w-xs truncate px-5 py-2.5 text-red-400">
                        {log.error_message || '—'}
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono tabular-nums text-slate-400">
                        {formatDateTime(timestamp)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Provider Modal */}
      <Modal
        open={Boolean(editingProvider)}
        title={`Configure ${editingProvider?.display_name ?? 'Provider'}`}
        onClose={() => setEditingProvider(null)}
        busy={savingProvider}
      >
        <form onSubmit={(e) => void handleSaveProviderModal(e)} className="space-y-4">
          <div>
            <label
              htmlFor="prov-display-name"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              Display Name
            </label>
            <input
              id="prov-display-name"
              type="text"
              value={providerForm.displayName}
              onChange={(e) =>
                setProviderForm((f) => ({ ...f, displayName: e.target.value }))
              }
              placeholder="e.g. CPAGrip Offerwall"
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="prov-status" className="mb-1 block text-xs font-medium text-slate-300">
                Status
              </label>
              <select
                id="prov-status"
                value={providerForm.status}
                onChange={(e) => setProviderForm((f) => ({ ...f, status: e.target.value }))}
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100"
              >
                <option value="active">Active</option>
                <option value="paused">Paused</option>
                <option value="pending_approval">Pending Approval</option>
                <option value="disabled">Disabled</option>
              </select>
            </div>
            <div>
              <label htmlFor="prov-override" className="mb-1 block text-xs font-medium text-slate-300">
                Commission Override (%)
              </label>
              <input
                id="prov-override"
                type="number"
                min="10"
                max="100"
                step="0.5"
                placeholder="Use global default (min 10%)"
                value={providerForm.commissionOverridePercent}
                onChange={(e) =>
                  setProviderForm((f) => ({ ...f, commissionOverridePercent: e.target.value }))
                }
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-sm text-slate-100"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                10% minimum (allowed range: 10% – 100%).
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="prov-template" className="mb-1 block text-xs font-medium text-slate-300">
              Hosted Wall URL Template
            </label>
            <input
              id="prov-template"
              type="text"
              value={providerForm.hostedWallUrlTemplate}
              onChange={(e) =>
                setProviderForm((f) => ({ ...f, hostedWallUrlTemplate: e.target.value }))
              }
              placeholder="https://wall.provider.com/?uid={user_id}"
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="prov-note" className="mb-1 block text-xs font-medium text-slate-300">
              Internal Admin Note
            </label>
            <textarea
              id="prov-note"
              rows={2}
              value={providerForm.note}
              onChange={(e) => setProviderForm((f) => ({ ...f, note: e.target.value }))}
              placeholder="Internal ops note (not shown to users or advertisers)..."
              className="w-full rounded-lg border border-slate-800 bg-[#060913] p-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Internal only — never displayed as user-facing copy.
            </p>
          </div>

          <div className="space-y-2 rounded-lg border border-slate-800 bg-[#060913] p-3.5 text-xs">
            <label className="flex items-center justify-between gap-2">
              <span className="text-slate-200">Visible on User Mini App</span>
              <input
                type="checkbox"
                checked={providerForm.isVisible}
                onChange={(e) => setProviderForm((f) => ({ ...f, isVisible: e.target.checked }))}
                className="h-4 w-4 accent-blue-600"
              />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="text-slate-200">API Integration Enabled</span>
              <input
                type="checkbox"
                checked={providerForm.apiEnabled}
                onChange={(e) => setProviderForm((f) => ({ ...f, apiEnabled: e.target.checked }))}
                className="h-4 w-4 accent-blue-600"
              />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="text-slate-200">Custom Listing Enabled</span>
              <input
                type="checkbox"
                checked={providerForm.customListingEnabled}
                onChange={(e) =>
                  setProviderForm((f) => ({ ...f, customListingEnabled: e.target.checked }))
                }
                className="h-4 w-4 accent-blue-600"
              />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="text-slate-200">Scheduled Sync Enabled</span>
              <input
                type="checkbox"
                checked={providerForm.syncEnabled}
                onChange={(e) => setProviderForm((f) => ({ ...f, syncEnabled: e.target.checked }))}
                className="h-4 w-4 accent-blue-600"
              />
            </label>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={savingProvider}
              onClick={() => setEditingProvider(null)}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingProvider}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {savingProvider ? 'Saving...' : 'Save Configuration'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
