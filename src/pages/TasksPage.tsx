import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Bot,
  Check,
  CheckCircle2,
  ExternalLink,
  Eye,
  Image as ImageIcon,
  Link2,
  Lock,
  Monitor,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { adminApi } from '../lib/adminApi';
import { SUPABASE_URL } from '../lib/supabase';
import { hasPermission } from '../lib/rbac';
import {
  buildCpaPostbackTemplateUrl,
  coinsToUsd,
  formatCoins,
  formatDateTime,
  formatNumber,
  formatUsd,
  getTaskCompletedCount,
  getTaskRewardCoins,
  isAdvertiserTask,
  isImageUrl,
  isSafeHttpUrl,
  MAX_BATCH_REJECT_IDS,
  normalizeCpaNetwork,
  normalizeAllowedDevices,
  normalizeTaskCategory,
  parseAutoTelegramProof,
  parseJobLengthMinutes,
  TARGET_DEVICE_OPTIONS,
  TASK_CATEGORIES,
  toggleAllowedDeviceSelection,
  type TargetDeviceOption,
  type TaskCategoryOption,
  validateBatchRejectSelection,
  validateTelegramChatId,
} from '../lib/formatters';
import {
  formatCountryLabel,
  getCountryFlag,
  getCountryName,
  isInternationalSelection,
  normalizeSelectedCountries,
} from '../lib/countries';
import { AccessDenied } from '../components/ui/AccessDenied';
import { CopyButton } from '../components/ui/CopyButton';
import { CountryMultiSelect } from '../components/ui/CountryMultiSelect';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Pagination } from '../components/ui/Pagination';
import { Modal } from '../components/ui/Modal';
import { TableSkeleton } from '../components/ui/Skeletons';
import { EntityTimelinePanel } from '../components/traceability/EntityTimelinePanel';
import { AdminNotesPanel } from '../components/traceability/AdminNotesPanel';
import type { MicroTask, TaskSubmission, TaskVerificationType } from '../types/admin';

const DEFAULT_MANUAL_PROOF_INSTRUCTIONS = 'Upload a screenshot showing task completion';
const DEFAULT_AUTO_PROOF_INSTRUCTIONS =
  'Join the Telegram channel/group and tap Verify in Payvora for instant approval.';
const DEFAULT_CPA_PROOF_INSTRUCTIONS =
  'Complete the partner offer via the tracking link for instant automatic S2S credit.';

type TasksSubTab = 'tasks' | 'submissions';
type SubmissionFilter = 'pending' | 'approved' | 'rejected' | 'all';
type TaskStatusFilter = 'all' | 'active' | 'paused' | 'completed' | 'archived';

function getDeviceBadgeLabel(device: string): string {
  const normalized = device.trim().toLowerCase();
  return TARGET_DEVICE_OPTIONS.find((opt) => opt.value === normalized)?.badge ?? normalized;
}

function isRestrictedDevices(raw: string[] | null | undefined): boolean {
  const normalized = normalizeAllowedDevices(raw);
  return !(normalized.length === 1 && normalized[0] === 'all');
}

function formatJobLengthForInput(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '2';
  const parsed = parseJobLengthMinutes(raw);
  return parsed !== undefined ? String(parsed) : String(raw);
}

export function TasksPage() {
  const { admin, refreshAdminData } = useAuth();
  const { pushToast } = useToast();

  const canManageTasks = hasPermission(admin?.role, 'manage_tasks');
  const canReviewSubmissions = hasPermission(admin?.role, 'review_submissions');
  const canViewAuditLogs = hasPermission(admin?.role, 'view_audit_logs');

  const [subTab, setSubTab] = useState<TasksSubTab>(
    canReviewSubmissions ? 'submissions' : 'tasks',
  );

  // Task traceability modal
  const [detailTask, setDetailTask] = useState<MicroTask | null>(null);
  const [taskDetailTab, setTaskDetailTab] = useState<'overview' | 'timeline' | 'notes'>('overview');

  // Tasks state
  const [tasks, setTasks] = useState<MicroTask[]>([]);
  const [tasksTotal, setTasksTotal] = useState(0);
  const [taskSearchInput, setTaskSearchInput] = useState('');
  const [taskSearch, setTaskSearch] = useState('');
  const [taskStatusFilter, setTaskStatusFilter] = useState<TaskStatusFilter>('all');
  const [taskPage, setTaskPage] = useState(1);
  const taskLimit = 15;
  const [tasksLoading, setTasksLoading] = useState(false);

  // Create Task state
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [taskForm, setTaskForm] = useState<{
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
  }>({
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
  });
  const [showAutoProofField, setShowAutoProofField] = useState(false);
  const [chatIdError, setChatIdError] = useState<string | null>(null);
  const [targetUrlError, setTargetUrlError] = useState<string | null>(null);
  const [countriesError, setCountriesError] = useState<string | null>(null);

  // Edit Task state
  const [editTarget, setEditTarget] = useState<MicroTask | null>(null);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState<{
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
  }>({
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
  });
  const [editChatIdError, setEditChatIdError] = useState<string | null>(null);
  const [editTargetUrlError, setEditTargetUrlError] = useState<string | null>(null);
  const [editCountriesError, setEditCountriesError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<MicroTask | null>(null);
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Submissions state
  const [subFilter, setSubFilter] = useState<SubmissionFilter>('pending');
  const [subOnlyDuplicates, setSubOnlyDuplicates] = useState(false);
  const [subSearchInput, setSubSearchInput] = useState('');
  const [subSearch, setSubSearch] = useState('');
  const [subTaskFilter, setSubTaskFilter] = useState<{ id: string; title?: string } | null>(null);
  const [subPage, setSubPage] = useState(1);
  const subLimit = 15;
  const [submissions, setSubmissions] = useState<TaskSubmission[]>([]);
  const [subTotal, setSubTotal] = useState(0);
  const [subsLoading, setSubsLoading] = useState(false);
  const [selectedSub, setSelectedSub] = useState<TaskSubmission | null>(null);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [brokenImgIds, setBrokenImgIds] = useState<Record<string, boolean>>({});
  const [selectedBatchIds, setSelectedBatchIds] = useState<string[]>([]);
  const [batchRejectOpen, setBatchRejectOpen] = useState(false);
  const [batchRejectReason, setBatchRejectReason] = useState('');
  const [batchRejectError, setBatchRejectError] = useState<string | null>(null);
  const [batchRejecting, setBatchRejecting] = useState(false);

  const loadTasks = useCallback(async () => {
    if (!canManageTasks) return;
    setTasksLoading(true);
    try {
      const res = await adminApi.getTasks({
        search: taskSearch.trim() || undefined,
        status: taskStatusFilter,
        page: taskPage,
        limit: taskLimit,
      });
      const fetched = res.tasks ?? [];
      if (typeof res.total === 'number') {
        setTasks(fetched);
        setTasksTotal(res.total);
      } else {
        const q = taskSearch.trim().toLowerCase();
        const filtered = fetched.filter((t) => {
          const matchesStatus = taskStatusFilter === 'all' || t.status === taskStatusFilter;
          const matchesQuery =
            !q ||
            t.title.toLowerCase().includes(q) ||
            t.description.toLowerCase().includes(q) ||
            (t.category || '').toLowerCase().includes(q);
          return matchesStatus && matchesQuery;
        });
        setTasksTotal(filtered.length);
        const start = (taskPage - 1) * taskLimit;
        setTasks(filtered.slice(start, start + taskLimit));
      }
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load micro-tasks',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setTasksLoading(false);
    }
  }, [canManageTasks, taskSearch, taskStatusFilter, taskPage, pushToast]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = subSearchInput.trim();
      setSubSearch((prev) => {
        if (prev === next) return prev;
        setSubPage(1);
        setSelectedBatchIds([]);
        return next;
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [subSearchInput]);

  const loadSubmissions = useCallback(async () => {
    if (!canReviewSubmissions) return;
    setSubsLoading(true);
    try {
      const res = await adminApi.getSubmissions({
        status: subFilter,
        page: subPage,
        limit: subLimit,
        onlyDuplicates: subOnlyDuplicates || undefined,
        taskId: subTaskFilter?.id || undefined,
        search: subSearch || undefined,
      });
      const list = res.submissions ?? [];
      setSubmissions(list);
      setSubTotal(res.total ?? 0);
      setSelectedBatchIds((prev) =>
        prev.filter((id) =>
          list.some((s) => s.id === id && s.status === 'pending' && !isAdvertiserTask(s.task)),
        ),
      );
      if (list.length > 0) {
        setSelectedSub((prev) => list.find((s) => s.id === prev?.id) ?? list[0]);
      } else {
        setSelectedSub(null);
      }
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load submissions',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubsLoading(false);
    }
  }, [
    canReviewSubmissions,
    subFilter,
    subPage,
    subOnlyDuplicates,
    subTaskFilter?.id,
    subSearch,
    pushToast,
  ]);

  useEffect(() => {
    if (subTab === 'tasks') void loadTasks();
    else void loadSubmissions();
  }, [subTab, loadTasks, loadSubmissions]);

  const submitReviewDecision = useCallback(
    async (decision: 'approved' | 'rejected') => {
      if (!selectedSub || reviewing || isAdvertiserTask(selectedSub.task)) return;
      if (selectedSub.status !== 'pending') return;
      setReviewing(true);
      try {
        await adminApi.reviewSubmission({
          submissionId: selectedSub.id,
          decision,
          comment: reviewComment.trim() || undefined,
        });
        pushToast({
          variant: 'success',
          title: decision === 'approved' ? 'Submission approved' : 'Submission rejected',
          description:
            decision === 'approved'
              ? 'User credited (+10% referrer commission applied) and notified via Telegram.'
              : 'User notified via Telegram.',
        });
        setReviewComment('');
        await Promise.all([loadSubmissions(), refreshAdminData()]);
      } catch (err) {
        pushToast({
          variant: 'error',
          title: 'Review failed',
          description: err instanceof Error ? err.message : undefined,
        });
      } finally {
        setReviewing(false);
      }
    },
    [selectedSub, reviewing, reviewComment, pushToast, loadSubmissions, refreshAdminData],
  );

  useEffect(() => {
    if (
      subTab !== 'submissions' ||
      !canReviewSubmissions ||
      submissions.length === 0 ||
      createOpen ||
      Boolean(editTarget) ||
      Boolean(deleteTarget) ||
      Boolean(detailTask) ||
      batchRejectOpen
    ) {
      return;
    }

    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const currentIdx = selectedSub
          ? submissions.findIndex((item) => item.id === selectedSub.id)
          : -1;
        const nextIdx =
          e.key === 'ArrowDown'
            ? currentIdx < 0
              ? 0
              : Math.min(submissions.length - 1, currentIdx + 1)
            : currentIdx <= 0
              ? 0
              : currentIdx - 1;
        const nextSub = submissions[nextIdx];
        if (nextSub && nextSub.id !== selectedSub?.id) {
          setSelectedSub(nextSub);
          setReviewComment('');
        }
        return;
      }

      if (
        !selectedSub ||
        selectedSub.status !== 'pending' ||
        isAdvertiserTask(selectedSub.task)
      ) {
        return;
      }

      const key = e.key.toLowerCase();
      if (key === 'a') {
        e.preventDefault();
        void submitReviewDecision('approved');
      } else if (key === 'r') {
        e.preventDefault();
        const inputEl = document.getElementById('submission-comment') as HTMLTextAreaElement | null;
        inputEl?.focus();
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    subTab,
    canReviewSubmissions,
    submissions,
    selectedSub,
    createOpen,
    editTarget,
    deleteTarget,
    detailTask,
    batchRejectOpen,
    submitReviewDecision,
  ]);

  if (!canManageTasks && !canReviewSubmissions) {
    return <AccessDenied role={admin?.role} required="Tasks & Proof Submissions" />;
  }

  function handleVerificationTypeChange(nextType: TaskVerificationType) {
    setChatIdError(null);
    setTargetUrlError(null);
    setTaskForm((prev) => {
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
        nextType === 'auto_cpa_postback' && prev.category === 'Social' ? 'Apps' : prev.category;

      return {
        ...prev,
        verificationType: nextType,
        category: nextCategory,
        cpaNetwork: prev.cpaNetwork.trim() || 'cpa',
        proofInstructions: nextInstructions,
      };
    });
  }

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;
    setChatIdError(null);
    setTargetUrlError(null);
    setCountriesError(null);

    const rewardCoinsNum = Number(taskForm.reward.trim());
    const maxNum = Number.parseInt(taskForm.maxCompletions, 10);
    if (
      !taskForm.title.trim() ||
      !taskForm.description.trim() ||
      !taskForm.targetUrl.trim() ||
      !taskForm.reward.trim() ||
      !Number.isFinite(rewardCoinsNum) ||
      !Number.isFinite(maxNum) ||
      maxNum <= 0
    ) {
      pushToast({
        variant: 'error',
        title: 'Invalid task fields',
        description:
          'Provide a valid title, description, target URL, reward (Coins), and max completions.',
      });
      return;
    }

    if (!Number.isInteger(rewardCoinsNum) || rewardCoinsNum < 1 || rewardCoinsNum > 100000) {
      pushToast({
        variant: 'error',
        title: 'Invalid task reward',
        description: 'Task reward must be a whole number between 1 and 100,000 Coins ($0.001 – $100).',
      });
      return;
    }

    if (taskForm.verificationType === 'auto_cpa_postback' && !isSafeHttpUrl(taskForm.targetUrl)) {
      const msg = 'Enter a valid http:// or https:// tracking URL for CPA postback offers.';
      setTargetUrlError(msg);
      pushToast({
        variant: 'error',
        title: 'Invalid CPA Target URL',
        description: msg,
      });
      return;
    }

    const normalizedCountries = normalizeSelectedCountries(taskForm.allowedCountries);

    let normalizedChatId: string | undefined;
    if (taskForm.verificationType === 'auto_telegram_join') {
      const chatValidation = validateTelegramChatId(taskForm.verificationChatId);
      if (!chatValidation.valid || !chatValidation.normalized) {
        setChatIdError(chatValidation.error ?? 'Invalid Telegram Chat ID.');
        return;
      }
      normalizedChatId = chatValidation.normalized;
    }

    const parsedMinutes = parseJobLengthMinutes(taskForm.jobLength);
    const normalizedCpaNetwork =
      taskForm.verificationType === 'auto_cpa_postback'
        ? normalizeCpaNetwork(taskForm.cpaNetwork)
        : undefined;

    setCreating(true);
    try {
      const createRes = await adminApi.createTask({
        title: taskForm.title.trim(),
        description: taskForm.description.trim(),
        category: normalizeTaskCategory(taskForm.category),
        rewardCoins: rewardCoinsNum,
        rewardUnit: 'coins',
        maxCompletions: maxNum,
        targetUrl: taskForm.targetUrl.trim(),
        jobLength: parsedMinutes ?? (taskForm.jobLength.trim() || undefined),
        proofInstructions: taskForm.proofInstructions.trim() || undefined,
        verificationType: taskForm.verificationType,
        verificationChatId: normalizedChatId,
        ...(normalizedCpaNetwork ? { cpaNetwork: normalizedCpaNetwork } : {}),
        allowedCountries: normalizedCountries,
        allowedDevices: normalizeAllowedDevices(taskForm.allowedDevices),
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
      setCreateOpen(false);
      setShowAutoProofField(false);
      setChatIdError(null);
      setTargetUrlError(null);
      setCountriesError(null);
      setTaskForm({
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
      });
      await Promise.all([loadTasks(), refreshAdminData()]);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Could not create task',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setCreating(false);
    }
  }

  async function handleTaskStatus(
    task: MicroTask,
    status: 'active' | 'paused' | 'completed' | 'archived',
  ) {
    try {
      await adminApi.updateTaskStatus({ taskId: task.id, status });
      pushToast({
        variant: 'success',
        title: `Task ${status}`,
        description: task.title,
      });
      await Promise.all([loadTasks(), refreshAdminData()]);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Status update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  async function handleDeleteTask() {
    if (!deleteTarget || deletingTaskId || !canManageTasks || isAdvertiserTask(deleteTarget)) {
      return;
    }
    const target = deleteTarget;
    setDeletingTaskId(target.id);
    setDeleteError(null);
    try {
      const res = await adminApi.deleteTask({ taskId: target.id });
      const removedId = res.deletedTaskId || target.id;
      setTasks((prev) => prev.filter((item) => item.id !== removedId));
      setDeleteTarget(null);
      pushToast({
        variant: 'success',
        title: 'Micro-task permanently deleted',
        description:
          res.message ||
          `Removed "${target.title}" and ${res.deletedSubmissionsCount ?? 0} linked submission record(s).`,
      });
      await Promise.all([loadTasks(), refreshAdminData()]);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to delete task.';
      setDeleteError(message);
      pushToast({
        variant: 'error',
        title: 'Failed to delete task',
        description: message,
      });
    } finally {
      setDeletingTaskId(null);
    }
  }

  function openEditTaskModal(task: MicroTask) {
    setEditChatIdError(null);
    setEditTargetUrlError(null);
    setEditCountriesError(null);
    setEditTarget(task);
    setEditForm({
      title: task.title ?? '',
      description: task.description ?? '',
      category: normalizeTaskCategory(task.category),
      reward:
        task.reward_coins !== null && task.reward_coins !== undefined || task.reward !== undefined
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
  }

  async function handleUpdateTask(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget || editing) return;
    setEditChatIdError(null);
    setEditTargetUrlError(null);
    setEditCountriesError(null);

    const isEscrowLocked = isAdvertiserTask(editTarget);
    const rewardCoinsNum = Number(editForm.reward.trim());
    const maxNum = Number.parseInt(editForm.maxCompletions, 10);
    if (
      !editForm.title.trim() ||
      !editForm.description.trim() ||
      !editForm.targetUrl.trim() ||
      (!isEscrowLocked &&
        (!editForm.reward.trim() ||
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
      editForm.verificationType === 'auto_cpa_postback' &&
      !isSafeHttpUrl(editForm.targetUrl)
    ) {
      const msg = 'Enter a valid http:// or https:// tracking URL for CPA postback offers.';
      setEditTargetUrlError(msg);
      pushToast({
        variant: 'error',
        title: 'Invalid CPA Target URL',
        description: msg,
      });
      return;
    }

    const normalizedCountries = normalizeSelectedCountries(editForm.allowedCountries);

    let normalizedChatId: string | null = null;
    if (!isEscrowLocked && editForm.verificationType === 'auto_telegram_join') {
      const chatValidation = validateTelegramChatId(editForm.verificationChatId);
      if (!chatValidation.valid || !chatValidation.normalized) {
        setEditChatIdError(chatValidation.error ?? 'Invalid Telegram Chat ID.');
        return;
      }
      normalizedChatId = chatValidation.normalized;
    }

    const parsedMinutes = parseJobLengthMinutes(editForm.jobLength);
    const normalizedCpaNetwork =
      !isEscrowLocked && editForm.verificationType === 'auto_cpa_postback'
        ? normalizeCpaNetwork(editForm.cpaNetwork)
        : undefined;

    setEditing(true);
    try {
      await adminApi.updateTask({
        taskId: editTarget.id,
        title: editForm.title.trim(),
        description: editForm.description.trim(),
        category: normalizeTaskCategory(editForm.category),
        ...(isEscrowLocked
          ? {}
          : {
              rewardCoins: rewardCoinsNum,
              rewardUnit: 'coins' as const,
              maxCompletions: maxNum,
              verificationType: editForm.verificationType,
              verificationChatId: normalizedChatId,
              ...(normalizedCpaNetwork ? { cpaNetwork: normalizedCpaNetwork } : {}),
            }),
        targetUrl: editForm.targetUrl.trim(),
        jobLength: parsedMinutes ?? (editForm.jobLength.trim() || undefined),
        proofInstructions: editForm.proofInstructions.trim() || undefined,
        allowedCountries: normalizedCountries,
        allowedDevices: normalizeAllowedDevices(editForm.allowedDevices),
        status: editForm.status,
      });
      pushToast({
        variant: 'success',
        title: 'Micro-task updated',
        description: editForm.title.trim(),
      });
      setEditTarget(null);
      await Promise.all([loadTasks(), refreshAdminData()]);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to update task',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setEditing(false);
    }
  }

  async function handleReview(decision: 'approved' | 'rejected') {
    await submitReviewDecision(decision);
  }

  function toggleBatchSelection(submissionId: string) {
    setSelectedBatchIds((prev) => {
      if (prev.includes(submissionId)) {
        return prev.filter((id) => id !== submissionId);
      }
      if (prev.length >= MAX_BATCH_REJECT_IDS) {
        pushToast({
          variant: 'info',
          title: `Batch limit reached (${MAX_BATCH_REJECT_IDS})`,
          description: `You can reject up to ${MAX_BATCH_REJECT_IDS} pending platform submissions at a time.`,
        });
        return prev;
      }
      return [...prev, submissionId];
    });
  }

  async function handleBatchReject(e: React.FormEvent) {
    e.preventDefault();
    if (batchRejecting) return;
    const validation = validateBatchRejectSelection(selectedBatchIds, batchRejectReason);
    if (!validation.valid) {
      setBatchRejectError(validation.error ?? 'Invalid batch rejection request.');
      return;
    }

    setBatchRejectError(null);
    setBatchRejecting(true);
    try {
      const res = await adminApi.batchRejectSubmissions({
        submissionIds: selectedBatchIds,
        reason: batchRejectReason.trim(),
      });
      pushToast({
        variant: 'success',
        title: `Rejected ${res.rejectedCount} submission(s)`,
        description:
          res.skippedCount > 0
            ? `${res.skippedCount} skipped (non-pending or advertiser escrow protected).`
            : 'Users notified via Telegram.',
      });
      setBatchRejectOpen(false);
      setBatchRejectReason('');
      setSelectedBatchIds([]);
      await Promise.all([loadSubmissions(), refreshAdminData()]);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Batch rejection failed.';
      setBatchRejectError(message);
      pushToast({
        variant: 'error',
        title: 'Batch rejection failed',
        description: message,
      });
    } finally {
      setBatchRejecting(false);
    }
  }

  const autoProof = parseAutoTelegramProof(selectedSub?.proof_text ?? selectedSub?.proof_data);
  const rawProofText = selectedSub?.proof_text || selectedSub?.proof_data || '';
  const proofSource =
    selectedSub?.proof_signed_url || selectedSub?.proof_url || rawProofText;
  const showImagePreview =
    selectedSub &&
    !autoProof.isAuto &&
    !brokenImgIds[selectedSub.id] &&
    (isImageUrl(selectedSub.proof_signed_url) ||
      isImageUrl(selectedSub.proof_url) ||
      isImageUrl(rawProofText));
  const previewImageUrl = isImageUrl(selectedSub?.proof_signed_url)
    ? selectedSub?.proof_signed_url
    : isImageUrl(selectedSub?.proof_url)
      ? selectedSub?.proof_url
      : isImageUrl(rawProofText)
        ? rawProofText
        : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100">
            Micro-Tasks & Proof Verification
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Publish Telegram micro-tasks, monitor slot capacity, and verify user proof submissions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0B1120] p-1">
            {canReviewSubmissions ? (
              <button
                type="button"
                onClick={() => setSubTab('submissions')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  subTab === 'submissions'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                Proof Submissions
              </button>
            ) : null}
            {canManageTasks ? (
              <button
                type="button"
                onClick={() => setSubTab('tasks')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  subTab === 'tasks'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                Micro-Tasks
              </button>
            ) : null}
          </div>

          {canManageTasks && subTab === 'tasks' ? (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create Task</span>
            </button>
          ) : null}
        </div>
      </div>

      {subTab === 'tasks' && canManageTasks ? (
        <div className="space-y-4">
          <div className="fintech-card flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5">
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#060913] p-1">
              {(['all', 'active', 'paused', 'completed', 'archived'] as TaskStatusFilter[]).map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      setTaskStatusFilter(st);
                      setTaskPage(1);
                    }}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                      taskStatusFilter === st
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {st}
                  </button>
                ),
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setTaskPage(1);
                setTaskSearch(taskSearchInput.trim());
              }}
              className="flex items-center gap-2"
            >
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  aria-label="Search micro-tasks"
                  value={taskSearchInput}
                  onChange={(e) => {
                    const next = e.target.value;
                    setTaskSearchInput(next);
                    if (!next.trim() && taskSearch) {
                      setTaskSearch('');
                      setTaskPage(1);
                    }
                  }}
                  placeholder="Search title, category..."
                  className="h-9 w-56 rounded-lg border border-slate-800 bg-[#060913] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="h-9 rounded-lg border border-slate-700 bg-slate-800/80 px-3 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                Search
              </button>
            </form>
          </div>

          <div className="overflow-hidden fintech-card rounded-xl">
            {tasksLoading ? (
              <TableSkeleton rows={5} cols={6} />
            ) : tasks.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm text-slate-400">
                  {taskSearch || taskStatusFilter !== 'all'
                    ? 'No micro-tasks match your search or status filter.'
                    : 'No micro-tasks configured yet.'}
                </p>
                {!taskSearch && taskStatusFilter === 'all' ? (
                  <button
                    type="button"
                    onClick={() => setCreateOpen(true)}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Create First Task</span>
                  </button>
                ) : null}
              </div>
            ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-800/80 bg-[#060913] text-xs font-medium text-slate-400">
                  <tr>
                    <th className="px-5 py-3">Task</th>
                    <th className="px-5 py-3">Category</th>
                    <th className="px-5 py-3">Verification</th>
                    <th className="px-5 py-3 text-right">Reward</th>
                    <th className="px-5 py-3">Slot Progress</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {tasks.map((task) => {
                    const max = Math.max(1, task.max_completions || 1);
                    const completedCount = getTaskCompletedCount(task);
                    const pct = Math.min(100, Math.round((completedCount / max) * 100));
                    const isAutoJoin = task.verification_type === 'auto_telegram_join';
                    const isAutoCpa = task.verification_type === 'auto_cpa_postback';
                    const isAdvTask = isAdvertiserTask(task);
                    return (
                      <tr key={task.id} className="hover:bg-slate-800/30">
                        <td className="px-5 py-3.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-medium text-slate-100">{task.title}</p>
                            {isAdvTask ? (
                              <span className="inline-flex items-center gap-1 rounded border border-indigo-500/35 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-300 whitespace-nowrap">
                                <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                                <span>Advertiser Escrow</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded border border-slate-700/80 bg-slate-800/70 px-2 py-0.5 text-[11px] font-medium text-slate-300 whitespace-nowrap">
                                Platform Task
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 max-w-md truncate text-xs text-slate-400">
                            {task.description}
                          </p>
                        </td>
                        <td className="px-5 py-3.5 text-xs text-slate-300">
                          <p className="font-medium text-slate-200">
                            {normalizeTaskCategory(task.category)}
                          </p>
                          {(() => {
                            const countries = normalizeSelectedCountries(task.allowed_countries);
                            if (isInternationalSelection(countries)) {
                              return (
                                <p className="mt-0.5 text-[11px] text-slate-400">
                                  <span aria-hidden="true">🌍</span> International
                                </p>
                              );
                            }
                            const visible = countries.slice(0, 3);
                            const remaining = countries.length - visible.length;
                            return (
                              <div className="mt-1 flex flex-wrap items-center gap-1">
                                {visible.map((code) => (
                                  <span
                                    key={code}
                                    title={getCountryName(code)}
                                    className="inline-flex items-center gap-1 rounded border border-slate-700/80 bg-slate-900/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-200 whitespace-nowrap"
                                  >
                                    <span aria-hidden="true">{getCountryFlag(code)}</span>
                                    <span>{code}</span>
                                  </span>
                                ))}
                                {remaining > 0 ? (
                                  <span
                                    title={countries
                                      .slice(3)
                                      .map((code) => formatCountryLabel(code))
                                      .join(', ')}
                                    className="rounded border border-slate-800 bg-slate-950/70 px-1.5 py-0.5 text-[10px] text-slate-400 whitespace-nowrap"
                                  >
                                    +{remaining} more
                                  </span>
                                ) : null}
                              </div>
                            );
                          })()}
                          {isRestrictedDevices(task.allowed_devices) ? (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {normalizeAllowedDevices(task.allowed_devices).map((device) => (
                                <span
                                  key={device}
                                  className="inline-flex items-center gap-1 rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-300 whitespace-nowrap"
                                >
                                  {device === 'desktop' ? (
                                    <Monitor className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                  ) : (
                                    <Smartphone className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                  )}
                                  <span>{getDeviceBadgeLabel(device)}</span>
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-5 py-3.5">
                          {isAutoJoin ? (
                            <div>
                              <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-300 whitespace-nowrap">
                                <Bot className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>Instant Bot Verify</span>
                              </span>
                              {task.verification_chat_id ? (
                                <p className="mt-1 font-mono text-[11px] text-slate-400">
                                  {task.verification_chat_id}
                                </p>
                              ) : null}
                            </div>
                          ) : isAutoCpa ? (
                            <span className="inline-flex items-center gap-1.5 rounded-md border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 text-xs font-medium text-violet-300 whitespace-nowrap">
                              <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>Auto CPA · {normalizeCpaNetwork(task.cpa_network)}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-xs font-medium text-slate-300 whitespace-nowrap">
                              <ImageIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>Manual Screenshot</span>
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-emerald-400">
                          {formatCoins(getTaskRewardCoins(task))}
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="w-40">
                            <div className="flex justify-between font-mono text-xs tabular-nums text-slate-300">
                              <span>
                                {formatNumber(completedCount)} / {formatNumber(task.max_completions)}
                              </span>
                              <span>{pct}%</span>
                            </div>
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                              <div
                                className="h-full rounded-full bg-blue-500"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <StatusBadge status={task.status} />
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setDetailTask(task);
                                setTaskDetailTab('overview');
                              }}
                              title="Inspect timeline and admin notes"
                              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#060913] px-2 py-1 text-xs font-medium text-slate-200 hover:border-blue-500/50 hover:text-sky-300"
                            >
                              <Eye className="h-3 w-3" />
                              <span>Inspect</span>
                            </button>

                            {canReviewSubmissions ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setSubTaskFilter({ id: task.id, title: task.title });
                                  setSubFilter('all');
                                  setSubPage(1);
                                  setSelectedBatchIds([]);
                                  setSubTab('submissions');
                                }}
                                title="Filter submissions for this task"
                                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#060913] px-2 py-1 text-xs font-medium text-slate-300 hover:border-blue-500/50 hover:text-sky-300"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                <span>Proofs</span>
                              </button>
                            ) : null}

                            <button
                              type="button"
                              onClick={() => openEditTaskModal(task)}
                              title="Edit task"
                              className="inline-flex items-center gap-1 rounded border border-blue-500/35 bg-blue-500/10 px-2 py-1 text-xs font-medium text-blue-300 hover:bg-blue-500/20"
                            >
                              <Pencil className="h-3 w-3" />
                              <span>Edit</span>
                            </button>

                            {task.status === 'active' ? (
                              <button
                                type="button"
                                onClick={() => void handleTaskStatus(task, 'paused')}
                                title="Pause task"
                                className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
                              >
                                <Pause className="h-3 w-3" />
                                <span>Pause</span>
                              </button>
                            ) : task.status === 'paused' ? (
                              <button
                                type="button"
                                onClick={() => void handleTaskStatus(task, 'active')}
                                title="Activate task"
                                className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-xs text-emerald-300 hover:bg-emerald-500/20"
                              >
                                <Play className="h-3 w-3" />
                                <span>Activate</span>
                              </button>
                            ) : null}

                            {task.status !== 'completed' && task.status !== 'archived' ? (
                              <button
                                type="button"
                                onClick={() => void handleTaskStatus(task, 'completed')}
                                title="Mark completed"
                                className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                <span>Complete</span>
                              </button>
                            ) : null}

                            {task.status !== 'archived' ? (
                              <button
                                type="button"
                                onClick={() => void handleTaskStatus(task, 'archived')}
                                title="Archive task"
                                className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-xs text-slate-400 hover:bg-slate-800 hover:text-amber-300"
                              >
                                <Archive className="h-3 w-3" />
                                <span>Archive</span>
                              </button>
                            ) : null}

                            {canManageTasks ? (
                              <button
                                type="button"
                                disabled={deletingTaskId === task.id || isAdvTask}
                                onClick={() => {
                                  if (isAdvTask) return;
                                  setDeleteError(null);
                                  setDeleteTarget(task);
                                }}
                                title={
                                  isAdvTask
                                    ? 'Escrow-backed advertiser tasks must be paused or cancelled from Advertisers -> Campaigns.'
                                    : 'Permanently delete task'
                                }
                                className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-xs font-medium transition-colors ${
                                  isAdvTask
                                    ? 'cursor-not-allowed border-slate-800 bg-slate-900/60 text-slate-600'
                                    : 'border-red-500/35 bg-red-500/10 text-red-300 hover:border-red-500/60 hover:bg-red-500/20 hover:text-red-200 disabled:opacity-50'
                                }`}
                              >
                                <Trash2 className="h-3 w-3" />
                                <span>Delete</span>
                              </button>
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
            <Pagination
              page={taskPage}
              limit={taskLimit}
              total={tasksTotal}
              onPageChange={setTaskPage}
              disabled={tasksLoading}
            />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0B1120] p-1">
                {(['pending', 'approved', 'rejected', 'all'] as SubmissionFilter[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => {
                      setSubFilter(f);
                      setSubPage(1);
                      setSelectedBatchIds([]);
                    }}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                      subFilter === f
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>

              <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-slate-800 bg-[#0B1120] px-3 text-xs font-medium text-slate-200 hover:border-slate-700">
                <input
                  type="checkbox"
                  checked={subOnlyDuplicates}
                  onChange={(e) => {
                    setSubOnlyDuplicates(e.target.checked);
                    setSubPage(1);
                    setSelectedBatchIds([]);
                  }}
                  className="h-3.5 w-3.5 accent-amber-500"
                />
                <span>Only Duplicates</span>
              </label>

              <div className="relative w-56 sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="search"
                  value={subSearchInput}
                  onChange={(e) => setSubSearchInput(e.target.value)}
                  placeholder="Search user, TG ID, or proof..."
                  aria-label="Search task submissions"
                  className="h-9 w-full rounded-lg border border-slate-800 bg-[#0B1120] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>

              {subTaskFilter ? (
                <span className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 px-2.5 text-xs text-blue-200">
                  <span className="max-w-[160px] truncate">
                    Task: <span className="font-mono">{subTaskFilter.title || subTaskFilter.id.slice(0, 8)}</span>
                  </span>
                  <button
                    type="button"
                    aria-label="Clear task filter"
                    onClick={() => {
                      setSubTaskFilter(null);
                      setSubPage(1);
                      setSelectedBatchIds([]);
                    }}
                    className="rounded p-0.5 text-blue-300 hover:bg-blue-500/20 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ) : null}
            </div>

            {selectedBatchIds.length > 0 ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedBatchIds([])}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
                >
                  Clear Selection
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBatchRejectError(null);
                    setBatchRejectReason('');
                    setBatchRejectOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-3.5 py-1.5 text-xs font-semibold text-red-200 transition-colors hover:bg-red-500/25"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>
                    Batch Reject Selected ({selectedBatchIds.length}/{MAX_BATCH_REJECT_IDS})
                  </span>
                </button>
              </div>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Queue List */}
            <div className="overflow-hidden fintech-card rounded-xl lg:col-span-7">
              {subsLoading ? (
                <TableSkeleton rows={6} cols={4} />
              ) : submissions.length === 0 ? (
                <div className="px-6 py-12 text-center text-sm text-slate-400">
                  No {subFilter === 'all' ? '' : subFilter} proof submissions found.
                </div>
              ) : (
                <div className="divide-y divide-slate-800/60">
                  {submissions.map((sub) => {
                    const isSelected = selectedSub?.id === sub.id;
                    const userLabel =
                      sub.username || sub.user?.username
                        ? `@${sub.username || sub.user?.username}`
                        : sub.first_name || sub.user?.first_name || 'User';
                    const taskTitle = sub.task_title || sub.task?.title || 'Micro-Task';
                    const rewardCoins =
                      sub.task_reward_coins ??
                      sub.task?.reward_coins ??
                      Math.round(Number(sub.task_reward ?? sub.task?.reward ?? 0) * 1000);
                    const isAdvSub = isAdvertiserTask(sub.task);
                    const canBatchSelect = !isAdvSub && sub.status === 'pending';
                    const isBatchChecked = selectedBatchIds.includes(sub.id);

                    return (
                      <div
                        key={sub.id}
                        className={`flex w-full items-center gap-3 px-4 py-3.5 transition-colors ${
                          isSelected ? 'bg-blue-600/10' : 'hover:bg-slate-800/40'
                        }`}
                      >
                        {canBatchSelect ? (
                          <input
                            type="checkbox"
                            checked={isBatchChecked}
                            onChange={() => toggleBatchSelection(sub.id)}
                            aria-label={`Select submission ${taskTitle} for batch rejection`}
                            className="h-4 w-4 shrink-0 cursor-pointer accent-red-500"
                          />
                        ) : (
                          <span className="h-4 w-4 shrink-0" aria-hidden="true" />
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSub(sub);
                            setReviewComment('');
                          }}
                          className="flex min-w-0 flex-1 items-center justify-between gap-4 text-left"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate text-sm font-medium text-slate-100">
                                {taskTitle}
                              </p>
                              {isAdvSub ? (
                                <span className="inline-flex items-center rounded border border-indigo-500/35 bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-medium text-indigo-300 whitespace-nowrap">
                                  Advertiser Task
                                </span>
                              ) : null}
                              {sub.is_duplicate_proof ? (
                                <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 whitespace-nowrap">
                                  <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
                                  <span>
                                    Reused Screenshot (×{sub.duplicate_hash_count ?? 2})
                                  </span>
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-0.5 text-xs text-slate-400">
                              {userLabel} · {formatDateTime(sub.submitted_at ?? sub.created_at)}
                              {sub.proof_hash ? (
                                <span className="ml-2 font-mono text-[10px] text-slate-500">
                                  #{sub.proof_hash.slice(0, 12)}
                                </span>
                              ) : null}
                            </p>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="font-mono text-xs font-semibold tabular-nums text-emerald-400">
                              {formatCoins(rewardCoins)}
                            </span>
                            <StatusBadge status={sub.status} />
                          </div>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
              <Pagination
                page={subPage}
                limit={subLimit}
                total={subTotal}
                onPageChange={setSubPage}
                disabled={subsLoading}
              />
            </div>

            {/* Side-by-Side Proof Viewer */}
            <div className="fintech-card rounded-xl p-5 lg:col-span-5">
              {selectedSub ? (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3 border-b border-slate-800/80 pb-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-semibold text-slate-100">
                          {selectedSub.task_title || selectedSub.task?.title || 'Proof Review'}
                        </h2>
                        {isAdvertiserTask(selectedSub.task) ? (
                          <span className="inline-flex items-center rounded border border-indigo-500/35 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-300">
                            Advertiser Task
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-xs text-slate-400">
                        Submitted {formatDateTime(selectedSub.submitted_at ?? selectedSub.created_at)} ·{' '}
                        <span className="font-mono font-semibold text-emerald-400">
                          {formatCoins(
                            selectedSub.task_reward_coins ??
                              selectedSub.task?.reward_coins ??
                              Math.round(
                                Number(selectedSub.task_reward ?? selectedSub.task?.reward ?? 0) *
                                  1000,
                              ),
                          )}
                        </span>
                      </p>
                    </div>
                    <StatusBadge status={selectedSub.status} />
                  </div>

                  {selectedSub.is_duplicate_proof ? (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/15 p-3 text-xs text-amber-200">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
                          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>
                            Reused Screenshot (×{selectedSub.duplicate_hash_count ?? 2})
                          </span>
                        </span>
                        {selectedSub.proof_hash ? (
                          <span className="rounded border border-amber-500/30 bg-black/30 px-2 py-0.5 font-mono text-[11px] text-amber-200">
                            Hash: {selectedSub.proof_hash.slice(0, 12)}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-[11px] text-amber-200/85">
                        This proof image hash matches multiple submissions. Verify carefully before
                        approving.
                      </p>
                    </div>
                  ) : selectedSub.proof_hash ? (
                    <div className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#060913] px-3 py-1.5 text-[11px] text-slate-400">
                      <span>Proof SHA Hash</span>
                      <span className="font-mono text-slate-300">
                        {selectedSub.proof_hash.slice(0, 12)}
                      </span>
                    </div>
                  ) : null}

                  {/* Proof Media / Text */}
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-4">
                    <p className="mb-2 text-xs font-medium text-slate-400">Submitted Proof</p>
                    {autoProof.isAuto ? (
                      <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs">
                        <div className="flex items-center gap-2 font-semibold text-emerald-300">
                          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
                          <span>Auto-Verified via Telegram Bot (getChatMember)</span>
                        </div>
                        <div className="mt-2.5 space-y-1 text-slate-200">
                          {autoProof.chatId ? (
                            <p>
                              <span className="text-slate-400">Channel / Chat: </span>
                              <span className="font-mono text-emerald-200">{autoProof.chatId}</span>
                            </p>
                          ) : null}
                          {autoProof.memberStatus ? (
                            <p>
                              <span className="text-slate-400">Member Status: </span>
                              <span className="font-mono text-emerald-200">
                                {autoProof.memberStatus}
                              </span>
                            </p>
                          ) : null}
                          {autoProof.metadata && !autoProof.chatId && !autoProof.memberStatus ? (
                            <p className="font-mono break-all text-emerald-200">
                              {autoProof.metadata}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    ) : showImagePreview && previewImageUrl ? (
                      <div className="space-y-3">
                        <img
                          src={previewImageUrl}
                          alt="User task completion proof"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setBrokenImgIds((prev) => ({ ...prev, [selectedSub.id]: true }))
                          }
                          className="max-h-72 w-full rounded-lg border border-slate-800 object-contain bg-black/40"
                        />
                        <a
                          href={previewImageUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>Open Original Signed Image</span>
                        </a>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {rawProofText ? (
                          <p className="whitespace-pre-wrap break-words text-sm text-slate-200">
                            {rawProofText}
                          </p>
                        ) : null}
                        {isSafeHttpUrl(proofSource) ? (
                          <a
                            href={proofSource}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300"
                          >
                            <ImageIcon className="h-3.5 w-3.5" />
                            <span>Open Proof Link</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : !rawProofText ? (
                          <p className="text-xs text-slate-500">No proof payload provided.</p>
                        ) : null}
                      </div>
                    )}
                  </div>

                  {isAdvertiserTask(selectedSub.task) ? (
                    <div className="rounded-lg border border-indigo-500/35 bg-indigo-500/10 p-3.5 text-xs text-indigo-200">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-100">
                          <Bot className="h-4 w-4 text-indigo-300" />
                          <span>Managed by Advertiser Bot</span>
                        </span>
                        <span className="rounded border border-indigo-400/30 bg-indigo-500/20 px-2 py-0.5 text-[11px] font-medium text-indigo-200">
                          Read-Only
                        </span>
                      </div>
                      <p className="mt-1.5 text-indigo-200/85">
                        Submissions for escrow-backed advertiser tasks are approved or rejected
                        exclusively by the owning advertiser inside the Advertiser Bot.
                      </p>
                    </div>
                  ) : selectedSub.status === 'pending' ? (
                    <div className="space-y-3 border-t border-slate-800/80 pt-4">
                      <div>
                        <label
                          htmlFor="submission-comment"
                          className="mb-1.5 block text-xs font-medium text-slate-300"
                        >
                          Reviewer Comment (Optional)
                        </label>
                        <textarea
                          id="submission-comment"
                          rows={2}
                          value={reviewComment}
                          onChange={(e) => setReviewComment(e.target.value)}
                          placeholder="Verification note sent to user on rejection or approval"
                          className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <button
                          type="button"
                          disabled={reviewing}
                          onClick={() => void handleReview('approved')}
                          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
                        >
                          <Check className="h-4 w-4" />
                          <span>{reviewing ? 'Saving...' : 'Approve & Credit'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={reviewing}
                          onClick={() => void handleReview('rejected')}
                          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 text-xs font-semibold text-red-300 transition-colors hover:bg-red-500/20 disabled:opacity-50"
                        >
                          <X className="h-4 w-4" />
                          <span>Reject Proof</span>
                        </button>
                      </div>
                      <p className="text-center font-mono text-[11px] text-slate-500">
                        Keyboard shortcuts: <span className="text-slate-300">A</span> Approve ·{' '}
                        <span className="text-slate-300">R</span> Focus Note ·{' '}
                        <span className="text-slate-300">&uarr;/&darr;</span> Navigate
                      </p>
                    </div>
                  ) : selectedSub.admin_comment ? (
                    <div className="rounded-lg border border-slate-800 bg-[#060913] p-3 text-xs text-slate-300">
                      <span className="font-medium text-slate-400">Admin Note: </span>
                      {selectedSub.admin_comment}
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="py-16 text-center text-sm text-slate-500">
                  Select a submission from the queue to inspect proof details.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create Task Modal */}
      <Modal
        open={createOpen}
        title="Create Micro-Task"
        subtitle="New tasks broadcast an alert to Telegram users immediately."
        onClose={() => setCreateOpen(false)}
        busy={creating}
      >
        <form onSubmit={(e) => void handleCreateTask(e)} className="space-y-4">
          <div>
            <label htmlFor="task-title" className="mb-1 block text-xs font-medium text-slate-300">
              Task Title
            </label>
            <input
              id="task-title"
              required
              type="text"
              value={taskForm.title}
              onChange={(e) => setTaskForm((p) => ({ ...p, title: e.target.value }))}
              placeholder="Follow Payvora Official Channel"
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="task-verification-mode"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              Verification Mode
            </label>
            <select
              id="task-verification-mode"
              value={taskForm.verificationType}
              onChange={(e) =>
                handleVerificationTypeChange(e.target.value as TaskVerificationType)
              }
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            >
              <option value="manual_screenshot">Manual Screenshot (Social / Web)</option>
              <option value="auto_telegram_join">Auto Telegram Join (Bot Check)</option>
              <option value="auto_cpa_postback">Auto CPA Postback (S2S Tracking)</option>
            </select>
          </div>

          {taskForm.verificationType === 'auto_telegram_join' ? (
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3.5 space-y-2">
              <label
                htmlFor="task-chat-id"
                className="block text-xs font-medium text-emerald-300"
              >
                Telegram Channel / Group ID
              </label>
              <input
                id="task-chat-id"
                required
                type="text"
                value={taskForm.verificationChatId}
                onChange={(e) => {
                  setTaskForm((p) => ({ ...p, verificationChatId: e.target.value }));
                  if (chatIdError) setChatIdError(null);
                }}
                placeholder="@PayvoraCommunity or -1001234567890"
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              {chatIdError ? <p className="text-xs text-red-400">{chatIdError}</p> : null}
              <p className="text-[11px] leading-relaxed text-slate-400">
                The Payvora Telegram Bot must be added as an{' '}
                <span className="font-semibold text-slate-200">Administrator</span> in that
                channel/group for automatic <span className="font-mono">getChatMember</span> checks
                to work. Private <span className="font-mono">t.me/+...</span> invite links require
                the numeric <span className="font-mono">-100...</span> chat ID here alongside the
                invite link in Target URL.
              </p>
            </div>
          ) : null}

          {taskForm.verificationType === 'auto_cpa_postback' ? (
            <div className="space-y-3 rounded-lg border border-violet-500/25 bg-violet-500/5 p-3.5">
              <div>
                <label
                  htmlFor="task-cpa-network"
                  className="mb-1 block text-xs font-medium text-violet-300"
                >
                  CPA Network Identifier
                </label>
                <input
                  id="task-cpa-network"
                  type="text"
                  maxLength={32}
                  value={taskForm.cpaNetwork}
                  onChange={(e) =>
                    setTaskForm((p) => ({
                      ...p,
                      cpaNetwork: e.target.value
                        .toLowerCase()
                        .replace(/[^a-z0-9_-]/g, '')
                        .slice(0, 32),
                    }))
                  }
                  onBlur={() =>
                    setTaskForm((p) => ({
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
                    value={buildCpaPostbackTemplateUrl(SUPABASE_URL, taskForm.cpaNetwork)}
                    label="Copy partner postback URL template"
                  />
                </div>
                <p className="select-all break-all font-mono text-[11px] text-violet-200">
                  {buildCpaPostbackTemplateUrl(SUPABASE_URL, taskForm.cpaNetwork)}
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
              <label htmlFor="task-category" className="mb-1 block text-xs font-medium text-slate-300">
                Category (Mini App Tab)
              </label>
              <select
                id="task-category"
                required
                value={taskForm.category}
                onChange={(e) =>
                  setTaskForm((p) => ({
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
              <label htmlFor="task-length" className="mb-1 block text-xs font-medium text-slate-300">
                Est. Duration (Minutes)
              </label>
              <input
                id="task-length"
                type="number"
                min="1"
                value={taskForm.jobLength}
                onChange={(e) => setTaskForm((p) => ({ ...p, jobLength: e.target.value }))}
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="task-reward" className="mb-1 block text-xs font-medium text-slate-300">
                Reward (Coins)
              </label>
              <input
                id="task-reward"
                required
                type="number"
                step="1"
                min="1"
                max="100000"
                value={taskForm.reward}
                onChange={(e) => setTaskForm((p) => ({ ...p, reward: e.target.value }))}
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                1 – 100,000 Coins (1,000 Coins = $1 · {formatUsd(coinsToUsd(taskForm.reward))})
              </p>
            </div>
            <div>
              <label htmlFor="task-max" className="mb-1 block text-xs font-medium text-slate-300">
                Max Completions
              </label>
              <input
                id="task-max"
                required
                type="number"
                min="1"
                value={taskForm.maxCompletions}
                onChange={(e) => setTaskForm((p) => ({ ...p, maxCompletions: e.target.value }))}
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="task-countries" className="mb-1 block text-xs font-medium text-slate-300">
                Allowed Countries
              </label>
              <CountryMultiSelect
                id="task-countries"
                value={taskForm.allowedCountries}
                onChange={(next) => {
                  setTaskForm((p) => ({ ...p, allowedCountries: next }));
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
                aria-label="Target Devices"
                className="flex flex-wrap gap-1.5 rounded-lg border border-slate-800 bg-[#060913] p-2"
              >
                {TARGET_DEVICE_OPTIONS.map((opt) => {
                  const selected = taskForm.allowedDevices.includes(opt.value);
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
                          setTaskForm((p) => ({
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
            <label htmlFor="task-url" className="mb-1 block text-xs font-medium text-slate-300">
              Target URL
            </label>
            <input
              id="task-url"
              required
              type="url"
              value={taskForm.targetUrl}
              onChange={(e) => {
                setTaskForm((p) => ({ ...p, targetUrl: e.target.value }));
                if (targetUrlError) setTargetUrlError(null);
              }}
              placeholder={
                taskForm.verificationType === 'auto_cpa_postback'
                  ? 'https://partner.com/offer?aff_sub={click_id}'
                  : 'https://t.me/payvora'
              }
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            />
            {targetUrlError ? <p className="mt-1 text-xs text-red-400">{targetUrlError}</p> : null}
            {taskForm.verificationType === 'auto_cpa_postback' ? (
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
            <label htmlFor="task-desc" className="mb-1 block text-xs font-medium text-slate-300">
              Description <span className="text-red-400">*</span>
            </label>
            <textarea
              id="task-desc"
              required
              rows={2}
              value={taskForm.description}
              onChange={(e) => setTaskForm((p) => ({ ...p, description: e.target.value }))}
              placeholder="Clear instructions describing what the user must complete"
              className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {taskForm.verificationType === 'manual_screenshot' || showAutoProofField ? (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="task-proof" className="text-xs font-medium text-slate-300">
                  Proof Instructions
                </label>
                {taskForm.verificationType !== 'manual_screenshot' ? (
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
                id="task-proof"
                type="text"
                value={taskForm.proofInstructions}
                onChange={(e) => setTaskForm((p) => ({ ...p, proofInstructions: e.target.value }))}
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
          ) : (
            <div className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#060913] px-3 py-2 text-xs text-slate-400">
              <span>
                {taskForm.verificationType === 'auto_cpa_postback'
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
              disabled={creating}
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {creating ? 'Publishing...' : 'Publish Task'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Permanent Task Deletion Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        title="Delete Micro-Task Permanently"
        subtitle={deleteTarget?.title}
        onClose={() => {
          if (!deletingTaskId) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
        busy={Boolean(deletingTaskId)}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-xs leading-relaxed text-red-200">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              <div className="space-y-1.5">
                <p className="font-semibold text-red-100">
                  This action permanently deletes the micro-task and cannot be undone.
                </p>
                <p className="text-red-200/90">
                  All pending and linked submission records as well as uploaded proof screenshots
                  associated with this task will be permanently removed.
                </p>
                <p className="text-slate-300">
                  Users&apos; already-credited wallet balances and past transaction history will
                  remain intact.
                </p>
              </div>
            </div>
          </div>

          {deleteTarget ? (
            <div className="rounded-lg border border-slate-800 bg-[#060913] px-3.5 py-2.5 text-xs text-slate-300">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Task Reward</span>
                <span className="font-mono font-semibold text-emerald-400">
                  {formatCoins(getTaskRewardCoins(deleteTarget))}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="text-slate-400">Completions</span>
                <span className="font-mono text-slate-200">
                  {formatNumber(getTaskCompletedCount(deleteTarget))} /{' '}
                  {formatNumber(deleteTarget.max_completions)}
                </span>
              </div>
            </div>
          ) : null}

          {deleteError ? (
            <div className="rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-300">
              {deleteError}
            </div>
          ) : null}

          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              disabled={Boolean(deletingTaskId)}
              onClick={() => {
                setDeleteTarget(null);
                setDeleteError(null);
              }}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={Boolean(deletingTaskId)}
              onClick={() => void handleDeleteTask()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-500 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{deletingTaskId ? 'Deleting...' : 'Delete Permanently'}</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* Edit Micro-Task Modal */}
      <Modal
        open={Boolean(editTarget)}
        title="Edit Micro-Task"
        subtitle={editTarget?.title}
        onClose={() => {
          if (!editing) {
            setEditTarget(null);
            setEditChatIdError(null);
            setEditCountriesError(null);
          }
        }}
        busy={editing}
      >
        <form onSubmit={(e) => void handleUpdateTask(e)} className="space-y-4">
          {isAdvertiserTask(editTarget) ? (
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
            <label htmlFor="edit-task-title" className="mb-1 block text-xs font-medium text-slate-300">
              Task Title
            </label>
            <input
              id="edit-task-title"
              required
              type="text"
              value={editForm.title}
              onChange={(e) => setEditForm((p) => ({ ...p, title: e.target.value }))}
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="edit-task-verification-mode"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Verification Mode {isAdvertiserTask(editTarget) ? '(Locked)' : ''}
              </label>
              <select
                id="edit-task-verification-mode"
                disabled={isAdvertiserTask(editTarget)}
                value={editForm.verificationType}
                onChange={(e) => {
                  const nextType = e.target.value as TaskVerificationType;
                  setEditChatIdError(null);
                  setEditTargetUrlError(null);
                  setEditForm((p) => {
                    const trimmedProof = p.proofInstructions.trim();
                    const isDefaultProof =
                      !trimmedProof ||
                      trimmedProof === DEFAULT_MANUAL_PROOF_INSTRUCTIONS ||
                      trimmedProof === DEFAULT_AUTO_PROOF_INSTRUCTIONS ||
                      trimmedProof === DEFAULT_CPA_PROOF_INSTRUCTIONS;
                    let nextInstructions = p.proofInstructions;
                    if (isDefaultProof) {
                      if (nextType === 'auto_telegram_join') {
                        nextInstructions = DEFAULT_AUTO_PROOF_INSTRUCTIONS;
                      } else if (nextType === 'auto_cpa_postback') {
                        nextInstructions = DEFAULT_CPA_PROOF_INSTRUCTIONS;
                      } else {
                        nextInstructions = DEFAULT_MANUAL_PROOF_INSTRUCTIONS;
                      }
                    }
                    return {
                      ...p,
                      verificationType: nextType,
                      cpaNetwork: p.cpaNetwork.trim() || 'cpa',
                      proofInstructions: nextInstructions,
                    };
                  });
                }}
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              >
                <option value="manual_screenshot">Manual Screenshot (Social / Web)</option>
                <option value="auto_telegram_join">Auto Telegram Join (Bot Check)</option>
                <option value="auto_cpa_postback">Auto CPA Postback (S2S Tracking)</option>
              </select>
            </div>
            <div>
              <label htmlFor="edit-task-status" className="mb-1 block text-xs font-medium text-slate-300">
                Task Status
              </label>
              <select
                id="edit-task-status"
                value={editForm.status}
                onChange={(e) =>
                  setEditForm((p) => ({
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
          </div>

          {editForm.verificationType === 'auto_telegram_join' ? (
            <div className="space-y-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3.5">
              <label
                htmlFor="edit-task-chat-id"
                className="block text-xs font-medium text-emerald-300"
              >
                Telegram Channel / Group ID {isAdvertiserTask(editTarget) ? '(Locked)' : ''}
              </label>
              <input
                id="edit-task-chat-id"
                required
                disabled={isAdvertiserTask(editTarget)}
                type="text"
                value={editForm.verificationChatId}
                onChange={(e) => {
                  setEditForm((p) => ({ ...p, verificationChatId: e.target.value }));
                  if (editChatIdError) setEditChatIdError(null);
                }}
                placeholder="@PayvoraCommunity or -1001234567890"
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              />
              {editChatIdError ? <p className="text-xs text-red-400">{editChatIdError}</p> : null}
            </div>
          ) : null}

          {!isAdvertiserTask(editTarget) && editForm.verificationType === 'auto_cpa_postback' ? (
            <div className="space-y-3 rounded-lg border border-violet-500/25 bg-violet-500/5 p-3.5">
              <div>
                <label
                  htmlFor="edit-task-cpa-network"
                  className="mb-1 block text-xs font-medium text-violet-300"
                >
                  CPA Network Identifier
                </label>
                <input
                  id="edit-task-cpa-network"
                  type="text"
                  maxLength={32}
                  value={editForm.cpaNetwork}
                  onChange={(e) =>
                    setEditForm((p) => ({
                      ...p,
                      cpaNetwork: e.target.value
                        .toLowerCase()
                        .replace(/[^a-z0-9_-]/g, '')
                        .slice(0, 32),
                    }))
                  }
                  onBlur={() =>
                    setEditForm((p) => ({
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
                    value={buildCpaPostbackTemplateUrl(SUPABASE_URL, editForm.cpaNetwork)}
                    label="Copy partner postback URL template"
                  />
                </div>
                <p className="select-all break-all font-mono text-[11px] text-violet-200">
                  {buildCpaPostbackTemplateUrl(SUPABASE_URL, editForm.cpaNetwork)}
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
              <label htmlFor="edit-task-category" className="mb-1 block text-xs font-medium text-slate-300">
                Category (Mini App Tab)
              </label>
              <select
                id="edit-task-category"
                required
                value={editForm.category}
                onChange={(e) =>
                  setEditForm((p) => ({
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
              <label htmlFor="edit-task-length" className="mb-1 block text-xs font-medium text-slate-300">
                Est. Duration (Minutes)
              </label>
              <input
                id="edit-task-length"
                type="number"
                min="1"
                value={editForm.jobLength}
                onChange={(e) => setEditForm((p) => ({ ...p, jobLength: e.target.value }))}
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="edit-task-reward" className="mb-1 block text-xs font-medium text-slate-300">
                Reward (Coins) {isAdvertiserTask(editTarget) ? '(Escrow Locked)' : ''}
              </label>
              <input
                id="edit-task-reward"
                required
                disabled={isAdvertiserTask(editTarget)}
                type="number"
                step="1"
                min="1"
                max="100000"
                value={editForm.reward}
                onChange={(e) => setEditForm((p) => ({ ...p, reward: e.target.value }))}
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-sm text-slate-100 focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                1 – 100,000 Coins (1,000 Coins = $1 · {formatUsd(coinsToUsd(editForm.reward))})
              </p>
            </div>
            <div>
              <label htmlFor="edit-task-max" className="mb-1 block text-xs font-medium text-slate-300">
                Max Completions {isAdvertiserTask(editTarget) ? '(Escrow Locked)' : ''}
              </label>
              <input
                id="edit-task-max"
                required
                disabled={isAdvertiserTask(editTarget)}
                type="number"
                min="1"
                value={editForm.maxCompletions}
                onChange={(e) => setEditForm((p) => ({ ...p, maxCompletions: e.target.value }))}
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-sm text-slate-100 focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="edit-task-countries" className="mb-1 block text-xs font-medium text-slate-300">
                Allowed Countries
              </label>
              <CountryMultiSelect
                id="edit-task-countries"
                value={editForm.allowedCountries}
                onChange={(next) => {
                  setEditForm((p) => ({ ...p, allowedCountries: next }));
                  if (editCountriesError) setEditCountriesError(null);
                }}
                error={editCountriesError}
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Select worldwide access or pick one or more target countries.
              </p>
            </div>

            <div>
              <p className="mb-1 block text-xs font-medium text-slate-300">Target Devices</p>
              <div
                role="group"
                aria-label="Edit Target Devices"
                className="flex flex-wrap gap-1.5 rounded-lg border border-slate-800 bg-[#060913] p-2"
              >
                {TARGET_DEVICE_OPTIONS.map((opt) => {
                  const selected = editForm.allowedDevices.includes(opt.value);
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
                          setEditForm((p) => ({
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
              <p className="mt-1 text-[11px] text-slate-400">
                Select one or more devices. Choosing All Devices clears specific limits.
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="edit-task-url" className="mb-1 block text-xs font-medium text-slate-300">
              Target URL
            </label>
            <input
              id="edit-task-url"
              required
              type="url"
              value={editForm.targetUrl}
              onChange={(e) => {
                setEditForm((p) => ({ ...p, targetUrl: e.target.value }));
                if (editTargetUrlError) setEditTargetUrlError(null);
              }}
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            />
            {editTargetUrlError ? (
              <p className="mt-1 text-xs text-red-400">{editTargetUrlError}</p>
            ) : null}
            {!isAdvertiserTask(editTarget) && editForm.verificationType === 'auto_cpa_postback' ? (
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
            <label htmlFor="edit-task-desc" className="mb-1 block text-xs font-medium text-slate-300">
              Description <span className="text-red-400">*</span>
            </label>
            <textarea
              id="edit-task-desc"
              required
              rows={2}
              value={editForm.description}
              onChange={(e) => setEditForm((p) => ({ ...p, description: e.target.value }))}
              className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="edit-task-proof" className="mb-1 block text-xs font-medium text-slate-300">
              Proof Instructions
            </label>
            <input
              id="edit-task-proof"
              type="text"
              value={editForm.proofInstructions}
              onChange={(e) => setEditForm((p) => ({ ...p, proofInstructions: e.target.value }))}
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={editing}
              onClick={() => {
                setEditTarget(null);
                setEditChatIdError(null);
                setEditTargetUrlError(null);
                setEditCountriesError(null);
              }}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={editing}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {editing ? 'Saving...' : 'Save Task Changes'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Task Traceability & Admin Notes Modal */}
      <Modal
        open={Boolean(detailTask)}
        title={detailTask?.title || 'Task Details & Traceability'}
        subtitle={detailTask ? `Task ID: ${detailTask.id}` : undefined}
        onClose={() => setDetailTask(null)}
        maxWidthClass="max-w-4xl"
      >
        {detailTask ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#060913] p-1">
              {(
                [
                  { id: 'overview', label: 'Task Overview' },
                  ...(canViewAuditLogs ? [{ id: 'timeline' as const, label: 'Timeline' }] : []),
                  { id: 'notes', label: 'Admin Notes' },
                ] as { id: 'overview' | 'timeline' | 'notes'; label: string }[]
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTaskDetailTab(t.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    taskDetailTab === t.id
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {taskDetailTab === 'overview' ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                    <p className="text-[11px] text-slate-400">Worker Reward</p>
                    <p className="mt-1 font-mono text-lg font-bold text-emerald-400">
                      {formatCoins(getTaskRewardCoins(detailTask))}
                    </p>
                    <p className="mt-0.5 font-mono text-xs text-slate-400">
                      {formatUsd(detailTask.reward)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                    <p className="text-[11px] text-slate-400">Slot Completions</p>
                    <p className="mt-1 font-mono text-lg font-bold text-slate-100">
                      {formatNumber(getTaskCompletedCount(detailTask))} /{' '}
                      {formatNumber(detailTask.max_completions)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5">
                    <p className="text-[11px] text-slate-400">Status & Source</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <StatusBadge status={detailTask.status} />
                      <span className="font-mono text-xs text-slate-300">
                        {detailTask.source_type || 'platform'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-800 bg-[#060913] p-4 text-xs sm:grid-cols-2">
                  <div>
                    <span className="text-slate-400">Category: </span>
                    <span className="text-slate-200">{normalizeTaskCategory(detailTask.category)}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Verification: </span>
                    <span className="font-mono text-slate-200">
                      {detailTask.verification_type || 'manual_screenshot'}
                    </span>
                  </div>
                  {detailTask.verification_type === 'auto_cpa_postback' ? (
                    <div>
                      <span className="text-slate-400">CPA Network: </span>
                      <span className="font-mono text-violet-300">
                        {normalizeCpaNetwork(detailTask.cpa_network)}
                      </span>
                    </div>
                  ) : null}
                  {detailTask.verification_chat_id ? (
                    <div>
                      <span className="text-slate-400">Telegram Chat ID: </span>
                      <span className="font-mono text-slate-200">
                        {detailTask.verification_chat_id}
                      </span>
                    </div>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-slate-400">Allowed Countries:</span>
                    {(() => {
                      const countries = normalizeSelectedCountries(detailTask.allowed_countries);
                      if (isInternationalSelection(countries)) {
                        return <span className="text-slate-200">🌍 International</span>;
                      }
                      return countries.map((code) => (
                        <span
                          key={code}
                          title={getCountryName(code)}
                          className="inline-flex items-center gap-1 rounded border border-slate-700/80 bg-slate-900/90 px-1.5 py-0.5 text-[11px] text-slate-200 whitespace-nowrap"
                        >
                          <span aria-hidden="true">{getCountryFlag(code)}</span>
                          <span className="font-mono text-[10px]">{code}</span>
                        </span>
                      ));
                    })()}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-slate-400">Target Devices:</span>
                    {isRestrictedDevices(detailTask.allowed_devices) ? (
                      normalizeAllowedDevices(detailTask.allowed_devices).map((device) => (
                        <span
                          key={device}
                          className="inline-flex items-center gap-1 rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[11px] font-medium text-sky-300 whitespace-nowrap"
                        >
                          {device === 'desktop' ? (
                            <Monitor className="h-3 w-3 shrink-0" aria-hidden="true" />
                          ) : (
                            <Smartphone className="h-3 w-3 shrink-0" aria-hidden="true" />
                          )}
                          <span>{getDeviceBadgeLabel(device)}</span>
                        </span>
                      ))
                    ) : (
                      <span className="text-slate-200">All Devices</span>
                    )}
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-slate-400">Target URL: </span>
                    {isSafeHttpUrl(detailTask.target_url) ? (
                      <a
                        href={detailTask.target_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-sky-300 hover:underline break-all"
                      >
                        <span>{detailTask.target_url}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    ) : (
                      <span className="font-mono text-slate-300">{detailTask.target_url}</span>
                    )}
                  </div>
                  <div className="sm:col-span-2">
                    <p className="text-slate-400">Description</p>
                    <p className="mt-1 whitespace-pre-wrap text-slate-200">
                      {detailTask.description || '—'}
                    </p>
                  </div>
                  {detailTask.proof_instructions ? (
                    <div className="sm:col-span-2">
                      <p className="text-slate-400">Proof Instructions</p>
                      <p className="mt-1 text-slate-200">{detailTask.proof_instructions}</p>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}

            {taskDetailTab === 'timeline' && canViewAuditLogs ? (
              <EntityTimelinePanel targetType="task" targetId={detailTask.id} />
            ) : null}

            {taskDetailTab === 'notes' ? (
              <AdminNotesPanel targetType="task" targetId={detailTask.id} />
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Batch Reject Pending Platform Submissions Modal */}
      <Modal
        open={batchRejectOpen}
        title="Batch Reject Platform Submissions"
        subtitle={`Rejecting ${selectedBatchIds.length} selected pending platform submission(s) (max ${MAX_BATCH_REJECT_IDS}).`}
        onClose={() => {
          if (!batchRejecting) {
            setBatchRejectOpen(false);
            setBatchRejectError(null);
          }
        }}
        busy={batchRejecting}
      >
        <form onSubmit={(e) => void handleBatchReject(e)} className="space-y-4">
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            Only pending platform-task submissions are rejected here. Advertiser-funded escrow
            submissions are strictly protected and skipped automatically.
          </div>

          <div>
            <label
              htmlFor="batch-reject-reason"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Rejection Reason (Minimum 3 characters) <span className="text-red-400">*</span>
            </label>
            <textarea
              id="batch-reject-reason"
              required
              rows={3}
              value={batchRejectReason}
              onChange={(e) => {
                setBatchRejectReason(e.target.value);
                if (batchRejectError) setBatchRejectError(null);
              }}
              placeholder="Duplicate or invalid proof screenshot submitted."
              className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-red-500 focus:outline-none"
            />
            {batchRejectError ? (
              <p className="mt-1.5 text-xs text-red-400">{batchRejectError}</p>
            ) : null}
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={batchRejecting}
              onClick={() => {
                setBatchRejectOpen(false);
                setBatchRejectError(null);
              }}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={batchRejecting}
              className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
            >
              {batchRejecting
                ? 'Rejecting...'
                : `Confirm Reject (${selectedBatchIds.length})`}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
