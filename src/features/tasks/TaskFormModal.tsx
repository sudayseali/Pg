import React, { useEffect, useState } from 'react';
import { Check, Lock } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../lib/adminApi';
import { SUPABASE_URL } from '../../lib/supabase';
import {
  buildCpaPostbackTemplateUrl,
  coinsToUsd,
  formatCoins,
  formatNumber,
  formatUsd,
  getTaskRewardCoins,
  isAdvertiserTask,
  isSafeHttpUrl,
  normalizeAllowedDevices,
  normalizeCpaNetwork,
  normalizeTaskCategory,
  parseJobLengthMinutes,
  TARGET_DEVICE_OPTIONS,
  TASK_CATEGORIES,
  toggleAllowedDeviceSelection,
  type TargetDeviceOption,
  type TaskCategoryOption,
  validateTelegramChatId,
} from '../../lib/formatters';
import { normalizeSelectedCountries } from '../../lib/countries';
import { CopyButton } from '../../components/ui/CopyButton';
import { CountryMultiSelect } from '../../components/ui/CountryMultiSelect';
import { Modal } from '../../components/ui/Modal';
import type { MicroTask, TaskVerificationType } from '../../types/admin';
import {
  DEFAULT_AUTO_PROOF_INSTRUCTIONS,
  DEFAULT_CPA_PROOF_INSTRUCTIONS,
  DEFAULT_MANUAL_PROOF_INSTRUCTIONS,
  formatJobLengthForInput,
} from './taskConstants';

interface TaskFormState {
  title: string;
  description: string;
  category: TaskCategoryOption;
  reward: string;
  maxCompletions: string;
  targetUrl: string;
  jobLength: string;
  proofInstructions: string;
  verificationType: TaskVerificationType;
  verificationChatId: string;
  cpaNetwork: string;
  allowedCountries: string[];
  allowedDevices: TargetDeviceOption[];
  status: 'active' | 'paused' | 'completed' | 'archived';
}

const INITIAL_CREATE_STATE: TaskFormState = {
  title: '',
  description: '',
  category: 'Social',
  reward: '250',
  maxCompletions: '100',
  targetUrl: '',
  jobLength: '2',
  proofInstructions: DEFAULT_MANUAL_PROOF_INSTRUCTIONS,
  verificationType: 'manual_screenshot',
  verificationChatId: '',
  cpaNetwork: 'cpa',
  allowedCountries: ['International'],
  allowedDevices: ['all'],
  status: 'active',
};

interface TaskFormModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  task?: MicroTask | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function TaskFormModal({ open, mode, task, onClose, onSaved }: TaskFormModalProps) {
  const { pushToast } = useToast();
  const isEdit = mode === 'edit';
  const isEscrowLocked = isEdit && isAdvertiserTask(task);

  const [form, setForm] = useState<TaskFormState>(INITIAL_CREATE_STATE);
  const [saving, setSaving] = useState(false);
  const [showAutoProofField, setShowAutoProofField] = useState(false);
  const [chatIdError, setChatIdError] = useState<string | null>(null);
  const [targetUrlError, setTargetUrlError] = useState<string | null>(null);
  const [countriesError, setCountriesError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setChatIdError(null);
    setTargetUrlError(null);
    setCountriesError(null);
    setShowAutoProofField(false);

    if (isEdit && task) {
      setForm({
        title: task.title ?? '',
        description: task.description ?? '',
        category: normalizeTaskCategory(task.category),
        reward:
          (task.reward_coins !== null && task.reward_coins !== undefined) ||
          task.reward !== undefined
            ? String(getTaskRewardCoins(task))
            : '250',
        maxCompletions: String(task.max_completions ?? 100),
        targetUrl: task.target_url ?? '',
        jobLength: formatJobLengthForInput(task.job_length),
        proofInstructions:
          task.proof_instructions ??
          (task.verification_type === 'auto_telegram_join'
            ? DEFAULT_AUTO_PROOF_INSTRUCTIONS
            : task.verification_type === 'auto_cpa_postback'
              ? DEFAULT_CPA_PROOF_INSTRUCTIONS
              : DEFAULT_MANUAL_PROOF_INSTRUCTIONS),
        verificationType: task.verification_type ?? 'manual_screenshot',
        verificationChatId: task.verification_chat_id ?? '',
        cpaNetwork: normalizeCpaNetwork(task.cpa_network),
        allowedCountries: normalizeSelectedCountries(task.allowed_countries),
        allowedDevices: normalizeAllowedDevices(task.allowed_devices),
        status: task.status ?? 'active',
      });
    } else {
      setForm(INITIAL_CREATE_STATE);
    }
  }, [open, isEdit, task]);

  function handleVerificationTypeChange(nextType: TaskVerificationType) {
    setChatIdError(null);
    setTargetUrlError(null);
    setForm((prev) => {
      const trimmedProof = prev.proofInstructions.trim();
      const isDefaultProof =
        !trimmedProof ||
        trimmedProof === DEFAULT_MANUAL_PROOF_INSTRUCTIONS ||
        trimmedProof === DEFAULT_AUTO_PROOF_INSTRUCTIONS ||
        trimmedProof === DEFAULT_CPA_PROOF_INSTRUCTIONS;

      let nextInstructions = prev.proofInstructions;
      if (isDefaultProof) {
        if (nextType === 'auto_telegram_join') {
          nextInstructions = DEFAULT_AUTO_PROOF_INSTRUCTIONS;
        } else if (nextType === 'auto_cpa_postback') {
          nextInstructions = DEFAULT_CPA_PROOF_INSTRUCTIONS;
        } else {
          nextInstructions = DEFAULT_MANUAL_PROOF_INSTRUCTIONS;
        }
      }

      const nextCategory =
        !isEdit && nextType === 'auto_cpa_postback' && prev.category === 'Social'
          ? 'Apps'
          : prev.category;

      return {
        ...prev,
        verificationType: nextType,
        category: nextCategory,
        cpaNetwork: prev.cpaNetwork.trim() || 'cpa',
        proofInstructions: nextInstructions,
      };
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (isEdit && !task) return;

    setChatIdError(null);
    setTargetUrlError(null);
    setCountriesError(null);

    const rewardCoinsNum = Number(form.reward.trim());
    const maxNum = Number.parseInt(form.maxCompletions, 10);

    if (
      !form.title.trim() ||
      !form.description.trim() ||
      !form.targetUrl.trim() ||
      (!isEscrowLocked &&
        (!form.reward.trim() ||
          !Number.isFinite(rewardCoinsNum) ||
          !Number.isFinite(maxNum) ||
          maxNum <= 0))
    ) {
      pushToast({
        variant: 'error',
        title: 'Invalid task fields',
        description:
          'Provide a valid title, description, target URL, reward (Coins), and max completions.',
      });
      return;
    }

    if (
      !isEscrowLocked &&
      (!Number.isInteger(rewardCoinsNum) || rewardCoinsNum < 1 || rewardCoinsNum > 100000)
    ) {
      pushToast({
        variant: 'error',
        title: 'Invalid task reward',
        description: 'Task reward must be a whole number between 1 and 100,000 Coins ($0.001 – $100).',
      });
      return;
    }

    if (
      !isEscrowLocked &&
      form.verificationType === 'auto_cpa_postback' &&
      !isSafeHttpUrl(form.targetUrl)
    ) {
      const msg = 'Enter a valid http:// or https:// tracking URL for CPA postback offers.';
      setTargetUrlError(msg);
      pushToast({
        variant: 'error',
        title: 'Invalid CPA Target URL',
        description: msg,
      });
      return;
    }

    const normalizedCountries = normalizeSelectedCountries(form.allowedCountries);

    let normalizedChatId: string | null = null;
    if (!isEscrowLocked && form.verificationType === 'auto_telegram_join') {
      const chatValidation = validateTelegramChatId(form.verificationChatId);
      if (!chatValidation.valid || !chatValidation.normalized) {
        setChatIdError(chatValidation.error ?? 'Invalid Telegram Chat ID.');
        return;
      }
      normalizedChatId = chatValidation.normalized;
    }

    const parsedMinutes = parseJobLengthMinutes(form.jobLength);
    const normalizedCpaNetwork =
      !isEscrowLocked && form.verificationType === 'auto_cpa_postback'
        ? normalizeCpaNetwork(form.cpaNetwork)
        : undefined;

    setSaving(true);
    try {
      if (isEdit && task) {
        await adminApi.updateTask({
          taskId: task.id,
          title: form.title.trim(),
          description: form.description.trim(),
          category: normalizeTaskCategory(form.category),
          ...(isEscrowLocked
            ? {}
            : {
                rewardCoins: rewardCoinsNum,
                rewardUnit: 'coins' as const,
                maxCompletions: maxNum,
                verificationType: form.verificationType,
                verificationChatId: normalizedChatId,
                ...(normalizedCpaNetwork ? { cpaNetwork: normalizedCpaNetwork } : {}),
              }),
          targetUrl: form.targetUrl.trim(),
          jobLength: parsedMinutes ?? (form.jobLength.trim() || undefined),
          proofInstructions: form.proofInstructions.trim() || undefined,
          allowedCountries: normalizedCountries,
          allowedDevices: normalizeAllowedDevices(form.allowedDevices),
          status: form.status,
        });
        pushToast({
          variant: 'success',
          title: 'Micro-task updated',
          description: form.title.trim(),
        });
      } else {
        const createRes = await adminApi.createTask({
          title: form.title.trim(),
          description: form.description.trim(),
          category: normalizeTaskCategory(form.category),
          rewardCoins: rewardCoinsNum,
          rewardUnit: 'coins',
          maxCompletions: maxNum,
          targetUrl: form.targetUrl.trim(),
          jobLength: parsedMinutes ?? (form.jobLength.trim() || undefined),
          proofInstructions: form.proofInstructions.trim() || undefined,
          verificationType: form.verificationType,
          verificationChatId: normalizedChatId ?? undefined,
          ...(normalizedCpaNetwork ? { cpaNetwork: normalizedCpaNetwork } : {}),
          allowedCountries: normalizedCountries,
          allowedDevices: normalizeAllowedDevices(form.allowedDevices),
        });
        const alertedCount = createRes.alertedUsers;
        pushToast({
          variant: 'success',
          title: 'Micro-task created',
          description:
            typeof alertedCount === 'number'
              ? `Published with ${formatCoins(rewardCoinsNum)} reward · ${formatNumber(alertedCount)} user${alertedCount === 1 ? '' : 's'} notified via Telegram`
              : `Published with ${formatCoins(rewardCoinsNum)} reward and Telegram alert triggered.`,
        });
      }
      onClose();
      await onSaved();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: isEdit ? 'Failed to update task' : 'Could not create task',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  }

  const idPrefix = isEdit ? 'edit-task' : 'task';

  return (
    <Modal
      open={open}
      title={isEdit ? 'Edit Micro-Task' : 'Create Micro-Task'}
      subtitle={
        isEdit
          ? task?.title
          : 'New tasks broadcast an alert to Telegram users immediately.'
      }
      onClose={() => {
        if (!saving) onClose();
      }}
      busy={saving}
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {isEscrowLocked ? (
          <div className="rounded-lg border border-indigo-500/35 bg-indigo-500/10 p-3 text-xs text-indigo-200">
            <div className="flex items-start gap-2">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-300" />
              <p>
                <span className="font-semibold">Escrow-Backed Advertiser Task:</span> Reward, Max
                Completions, and Verification Mode are locked to protect reserved funds. You can
                safely update copy, category, country targeting, URL, or status. To cancel and
                refund remaining escrow, use <span className="font-semibold">Advertisers → Campaigns</span>.
              </p>
            </div>
          </div>
        ) : null}

        <div>
          <label htmlFor={`${idPrefix}-title`} className="mb-1 block text-xs font-medium text-slate-300">
            Task Title
          </label>
          <input
            id={`${idPrefix}-title`}
            required
            type="text"
            value={form.title}
            onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
            placeholder={isEdit ? undefined : 'Follow Payvora Official Channel'}
            className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
          />
        </div>

        <div className={isEdit ? 'grid grid-cols-2 gap-3' : ''}>
          <div>
            <label
              htmlFor={`${idPrefix}-verification-mode`}
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              Verification Mode {isEscrowLocked ? '(Locked)' : ''}
            </label>
            <select
              id={`${idPrefix}-verification-mode`}
              disabled={isEscrowLocked}
              value={form.verificationType}
              onChange={(e) =>
                handleVerificationTypeChange(e.target.value as TaskVerificationType)
              }
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            >
              <option value="manual_screenshot">Manual Screenshot (Social / Web)</option>
              <option value="auto_telegram_join">Auto Telegram Join (Bot Check)</option>
              <option value="auto_cpa_postback">Auto CPA Postback (S2S Tracking)</option>
            </select>
          </div>

          {isEdit ? (
            <div>
              <label htmlFor="edit-task-status" className="mb-1 block text-xs font-medium text-slate-300">
                Task Status
              </label>
              <select
                id="edit-task-status"
                value={form.status}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    status: e.target.value as 'active' | 'paused' | 'completed' | 'archived',
                  }))
                }
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
              >
                <option value="active">Active</option>
                <option value="paused">Paused</option>
                <option value="completed">Completed</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          ) : null}
        </div>

        {form.verificationType === 'auto_telegram_join' ? (
          <div className="space-y-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3.5">
            <label
              htmlFor={`${idPrefix}-chat-id`}
              className="block text-xs font-medium text-emerald-300"
            >
              Telegram Channel / Group ID {isEscrowLocked ? '(Locked)' : ''}
            </label>
            <input
              id={`${idPrefix}-chat-id`}
              required
              disabled={isEscrowLocked}
              type="text"
              value={form.verificationChatId}
              onChange={(e) => {
                setForm((p) => ({ ...p, verificationChatId: e.target.value }));
                if (chatIdError) setChatIdError(null);
              }}
              placeholder="@PayvoraCommunity or -1001234567890"
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            />
            {chatIdError ? <p className="text-xs text-red-400">{chatIdError}</p> : null}
            {!isEdit ? (
              <p className="text-[11px] leading-relaxed text-slate-400">
                The Payvora Telegram Bot must be added as an{' '}
                <span className="font-semibold text-slate-200">Administrator</span> in that
                channel/group for automatic <span className="font-mono">getChatMember</span> checks
                to work. Private <span className="font-mono">t.me/+...</span> invite links require
                the numeric <span className="font-mono">-100...</span> chat ID here alongside the
                invite link in Target URL.
              </p>
            ) : null}
          </div>
        ) : null}

        {!isEscrowLocked && form.verificationType === 'auto_cpa_postback' ? (
          <div className="space-y-3 rounded-lg border border-violet-500/25 bg-violet-500/5 p-3.5">
            <div>
              <label
                htmlFor={`${idPrefix}-cpa-network`}
                className="mb-1 block text-xs font-medium text-violet-300"
              >
                CPA Network Identifier
              </label>
              <input
                id={`${idPrefix}-cpa-network`}
                type="text"
                maxLength={32}
                value={form.cpaNetwork}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    cpaNetwork: e.target.value
                      .toLowerCase()
                      .replace(/[^a-z0-9_-]/g, '')
                      .slice(0, 32),
                  }))
                }
                onBlur={() =>
                  setForm((p) => ({
                    ...p,
                    cpaNetwork: normalizeCpaNetwork(p.cpaNetwork),
                  }))
                }
                placeholder="mylead, cpagrip, adscend (default: cpa)"
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-violet-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Lowercase letters, numbers, <span className="font-mono">_</span>, or{' '}
                <span className="font-mono">-</span> (max 32 characters).
              </p>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#060913] p-2.5">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-300">
                  Partner Postback URL Template
                </span>
                <CopyButton
                  value={buildCpaPostbackTemplateUrl(SUPABASE_URL, form.cpaNetwork)}
                  label="Copy partner postback URL template"
                />
              </div>
              <p className="select-all break-all font-mono text-[11px] text-violet-200">
                {buildCpaPostbackTemplateUrl(SUPABASE_URL, form.cpaNetwork)}
              </p>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
                Replace <span className="font-mono text-slate-200">YOUR_CPA_SECRET</span> with
                your server <span className="font-mono text-slate-200">CPA_SECRET</span> before
                pasting into your affiliate network dashboard.
              </p>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={`${idPrefix}-category`} className="mb-1 block text-xs font-medium text-slate-300">
              Category (Mini App Tab)
            </label>
            <select
              id={`${idPrefix}-category`}
              required
              value={form.category}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  category: normalizeTaskCategory(e.target.value),
                }))
              }
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            >
              {TASK_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${idPrefix}-length`} className="mb-1 block text-xs font-medium text-slate-300">
              Est. Duration (Minutes)
            </label>
            <input
              id={`${idPrefix}-length`}
              type="number"
              min="1"
              value={form.jobLength}
              onChange={(e) => setForm((p) => ({ ...p, jobLength: e.target.value }))}
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={`${idPrefix}-reward`} className="mb-1 block text-xs font-medium text-slate-300">
              Reward (Coins) {isEscrowLocked ? '(Escrow Locked)' : ''}
            </label>
            <input
              id={`${idPrefix}-reward`}
              required
              disabled={isEscrowLocked}
              type="number"
              step="1"
              min="1"
              max="100000"
              value={form.reward}
              onChange={(e) => setForm((p) => ({ ...p, reward: e.target.value }))}
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-sm text-slate-100 focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              1 – 100,000 Coins (1,000 Coins = $1 · {formatUsd(coinsToUsd(form.reward))})
            </p>
          </div>
          <div>
            <label htmlFor={`${idPrefix}-max`} className="mb-1 block text-xs font-medium text-slate-300">
              Max Completions {isEscrowLocked ? '(Escrow Locked)' : ''}
            </label>
            <input
              id={`${idPrefix}-max`}
              required
              disabled={isEscrowLocked}
              type="number"
              min="1"
              value={form.maxCompletions}
              onChange={(e) => setForm((p) => ({ ...p, maxCompletions: e.target.value }))}
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-sm text-slate-100 focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`${idPrefix}-countries`} className="mb-1 block text-xs font-medium text-slate-300">
              Allowed Countries
            </label>
            <CountryMultiSelect
              id={`${idPrefix}-countries`}
              value={form.allowedCountries}
              onChange={(next) => {
                setForm((p) => ({ ...p, allowedCountries: next }));
                if (countriesError) setCountriesError(null);
              }}
              error={countriesError}
            />
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              Select worldwide access or pick one or more target countries.
            </p>
          </div>

          <div>
            <p className="mb-1 block text-xs font-medium text-slate-300">Target Devices</p>
            <div
              role="group"
              aria-label={isEdit ? 'Edit Target Devices' : 'Target Devices'}
              className="flex flex-wrap gap-1.5 rounded-lg border border-slate-800 bg-[#060913] p-2"
            >
              {TARGET_DEVICE_OPTIONS.map((opt) => {
                const selected = form.allowedDevices.includes(opt.value);
                return (
                  <label
                    key={opt.value}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                      selected
                        ? 'border-sky-500/50 bg-sky-500/15 text-sky-200'
                        : 'border-slate-800 bg-[#0B1120] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() =>
                        setForm((p) => ({
                          ...p,
                          allowedDevices: toggleAllowedDeviceSelection(
                            p.allowedDevices,
                            opt.value,
                          ),
                        }))
                      }
                      className="sr-only"
                    />
                    {selected ? <Check className="h-3 w-3 shrink-0" aria-hidden="true" /> : null}
                    <span>{opt.badge}</span>
                  </label>
                );
              })}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              Select one or more devices. Choosing All Devices clears specific limits.
            </p>
          </div>
        </div>

        <div>
          <label htmlFor={`${idPrefix}-url`} className="mb-1 block text-xs font-medium text-slate-300">
            Target URL
          </label>
          <input
            id={`${idPrefix}-url`}
            required
            type="url"
            value={form.targetUrl}
            onChange={(e) => {
              setForm((p) => ({ ...p, targetUrl: e.target.value }));
              if (targetUrlError) setTargetUrlError(null);
            }}
            placeholder={
              isEdit
                ? undefined
                : form.verificationType === 'auto_cpa_postback'
                  ? 'https://partner.com/offer?aff_sub={click_id}'
                  : 'https://t.me/payvora'
            }
            className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
          />
          {targetUrlError ? <p className="mt-1 text-xs text-red-400">{targetUrlError}</p> : null}
          {!isEscrowLocked && form.verificationType === 'auto_cpa_postback' ? (
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              Paste a tracking link with <span className="font-mono text-slate-200">{'{click_id}'}</span>,{' '}
              <span className="font-mono text-slate-200">{'{subid}'}</span>, or{' '}
              <span className="font-mono text-slate-200">{'{aff_sub}'}</span> (e.g.{' '}
              <span className="font-mono text-slate-300">
                https://partner.com/offer?aff_sub={'{click_id}'}
              </span>
              ), or paste a plain CPA link and Payvora will automatically append{' '}
              <span className="font-mono text-slate-200">?subid=pvt_...</span> per user click.
            </p>
          ) : null}
        </div>

        <div>
          <label htmlFor={`${idPrefix}-desc`} className="mb-1 block text-xs font-medium text-slate-300">
            Description <span className="text-red-400">*</span>
          </label>
          <textarea
            id={`${idPrefix}-desc`}
            required
            rows={2}
            value={form.description}
            onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
            placeholder={isEdit ? undefined : 'Clear instructions describing what the user must complete'}
            className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
          />
        </div>

        {isEdit || form.verificationType === 'manual_screenshot' || showAutoProofField ? (
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor={`${idPrefix}-proof`} className="text-xs font-medium text-slate-300">
                Proof Instructions
              </label>
              {!isEdit && form.verificationType !== 'manual_screenshot' ? (
                <button
                  type="button"
                  onClick={() => setShowAutoProofField(false)}
                  className="text-[11px] text-slate-400 hover:text-slate-200"
                >
                  Hide
                </button>
              ) : null}
            </div>
            <input
              id={`${idPrefix}-proof`}
              type="text"
              value={form.proofInstructions}
              onChange={(e) => setForm((p) => ({ ...p, proofInstructions: e.target.value }))}
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>
        ) : (
          <div className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#060913] px-3 py-2 text-xs text-slate-400">
            <span>
              {form.verificationType === 'auto_cpa_postback'
                ? 'S2S postback prompt defaulted automatically.'
                : 'Bot verification prompt defaulted automatically.'}
            </span>
            <button
              type="button"
              onClick={() => setShowAutoProofField(true)}
              className="font-medium text-blue-400 hover:text-blue-300"
            >
              Customize hint
            </button>
          </div>
        )}

        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
          >
            {saving
              ? isEdit
                ? 'Saving...'
                : 'Publishing...'
              : isEdit
                ? 'Save Task Changes'
                : 'Publish Task'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
