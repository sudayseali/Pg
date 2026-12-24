import type {
  AdvertiserWallet,
  AntiFraudConfig,
  AntiFraudHealthStatus,
  ApiEnvelope,
  ExportAdminReportResponse,
  PaymentGatewayHealthStatus,
  SecurityAndCronHealthStatus,
  TelegramBotHealthStatus,
  VpnAutoSuspendMode,
} from '../types/admin';

export class StructuredApiError extends Error {
  code: string;
  status: number;
  timestamp?: string;

  constructor(message: string, code: string, status = 400, timestamp?: string) {
    super(message);
    this.name = 'StructuredApiError';
    this.code = code;
    this.status = status;
    this.timestamp = timestamp;
  }
}

export function unwrapAdminApiResponse<T>(envelope: ApiEnvelope<T>, httpStatus = 200): T {
  if (envelope && envelope.success === true) {
    return envelope.data;
  }
  const errCode = (envelope && 'code' in envelope && envelope.code) || 'UNKNOWN_API_ERROR';
  const errMessage =
    (envelope && 'error' in envelope && envelope.error) || 'Unexpected API error occurred.';
  const ts = envelope && 'timestamp' in envelope ? envelope.timestamp : undefined;
  throw new StructuredApiError(errMessage, errCode, httpStatus, ts);
}

export function getErrorMessage(err: unknown, fallback = 'Unexpected error occurred.'): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (typeof err === 'string' && err.trim()) {
    return err;
  }
  return fallback;
}

export function formatUsd(
  value: number | string | null | undefined,
  maxDecimals = 6,
): string {
  const numeric = typeof value === 'string' ? Number.parseFloat(value) : Number(value ?? 0);
  const safe = Number.isFinite(numeric) ? numeric : 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: Math.max(2, Math.min(8, maxDecimals)),
  }).format(safe);
}

export function formatMicroUsd(
  value: number | string | null | undefined,
  maxDecimals = 8,
): string {
  return formatUsd(value, maxDecimals);
}

export const COINS_PER_USD = 1000;

export function usdToCoins(value: number | string | null | undefined): number {
  const numeric = typeof value === 'string' ? Number.parseFloat(value) : Number(value ?? 0);
  const safe = Number.isFinite(numeric) ? numeric : 0;
  return Math.round(safe * COINS_PER_USD);
}

export function coinsToUsd(coins: number | string | null | undefined): number {
  const numeric = typeof coins === 'string' ? Number.parseFloat(coins) : Number(coins ?? 0);
  const safe = Number.isFinite(numeric) ? numeric : 0;
  return Number((safe / COINS_PER_USD).toFixed(4));
}

export function formatCoins(coins: number | string | null | undefined): string {
  const numeric = typeof coins === 'string' ? Number.parseFloat(coins) : Number(coins ?? 0);
  const safe = Number.isFinite(numeric) ? Math.round(numeric) : 0;
  return `${new Intl.NumberFormat('en-US').format(safe)} Coins`;
}

export function formatUsdAsCoins(usd: number | string | null | undefined): string {
  return formatCoins(usdToCoins(usd));
}

export type DisplayCurrencyUnit = 'usd' | 'coins';

export function formatAmountByUnit(
  usd: number | string | null | undefined,
  unit: DisplayCurrencyUnit,
  maxDecimals = 6,
): string {
  return unit === 'coins' ? formatUsdAsCoins(usd) : formatUsd(usd, maxDecimals);
}

const LEDGER_ENTRY_LABELS: Record<string, string> = {
  deposit: 'Crypto Deposit',
  campaign_reserve: 'Campaign Escrow Reserve',
  campaign_payout: 'Worker Task Payout',
  campaign_refund: 'Campaign Escrow Refund',
  fee_charge: 'Upfront Platform Fee',
  fee_refund: 'Platform Fee Refund',
  admin_credit: 'Admin Manual Credit',
  admin_debit: 'Admin Manual Debit',
  admin_adjustment: 'Admin Adjustment',
};

export function formatLedgerEntryLabel(entryType: string | null | undefined): string {
  if (!entryType) return '—';
  const key = entryType.trim().toLowerCase();
  if (LEDGER_ENTRY_LABELS[key]) return LEDGER_ENTRY_LABELS[key];
  return key
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export interface AdvertiserBillingValidationResult {
  valid: boolean;
  code?: 'MIN_SLOTS_VIOLATION' | 'MIN_REWARD_VIOLATION' | 'INVALID_ADVERTISER_CONFIG';
  error?: string;
}

export function validateAdvertiserBillingConfig(
  config: Record<string, unknown>,
): AdvertiserBillingValidationResult {
  const minSlots = Number(config.min_task_slots);
  const maxSlots = Number(config.max_task_slots);
  const minReward = Number(config.min_task_reward_usd);
  const maxReward = Number(config.max_task_reward_usd);
  const feePct = Number(config.platform_fee_percent);
  const refPct =
    config.advertiser_referral_commission_percent !== undefined
      ? Number(config.advertiser_referral_commission_percent)
      : 10;
  const slaHours =
    config.sla_auto_approve_hours !== undefined ? Number(config.sla_auto_approve_hours) : 72;

  if (!Number.isFinite(minSlots) || minSlots < 10 || !Number.isInteger(minSlots)) {
    return {
      valid: false,
      code: 'MIN_SLOTS_VIOLATION',
      error: 'Minimum Task Slots must be an integer of at least 10 (MIN_SLOTS_VIOLATION).',
    };
  }
  if (!Number.isFinite(maxSlots) || maxSlots < minSlots || maxSlots > 100000) {
    return {
      valid: false,
      code: 'INVALID_ADVERTISER_CONFIG',
      error: `Max Task Slots must be between ${minSlots} and 100,000.`,
    };
  }
  if (!Number.isFinite(minReward) || minReward < 0.05) {
    return {
      valid: false,
      code: 'MIN_REWARD_VIOLATION',
      error: 'Minimum Reward per Task must be at least $0.05 USD (MIN_REWARD_VIOLATION).',
    };
  }
  if (!Number.isFinite(maxReward) || maxReward < minReward || maxReward > 500) {
    return {
      valid: false,
      code: 'INVALID_ADVERTISER_CONFIG',
      error: `Max Task Reward must be between $${minReward.toFixed(2)} and $500.00.`,
    };
  }
  if (!Number.isFinite(feePct) || feePct < 0 || feePct > 50) {
    return {
      valid: false,
      code: 'INVALID_ADVERTISER_CONFIG',
      error: 'Platform Fee (%) must be between 0% and 50%.',
    };
  }
  if (!Number.isFinite(refPct) || refPct < 0 || refPct > 50) {
    return {
      valid: false,
      code: 'INVALID_ADVERTISER_CONFIG',
      error: 'Advertiser Referral Commission (%) must be between 0% and 50%.',
    };
  }
  if (!Number.isFinite(slaHours) || slaHours < 24 || slaHours > 336) {
    return {
      valid: false,
      code: 'INVALID_ADVERTISER_CONFIG',
      error: 'Auto-Approve SLA (Hours) must be between 24 and 336 hours.',
    };
  }

  return { valid: true };
}

export interface CampaignUnitEconomicsPreview {
  workerPoolUsd: number;
  platformFeeUsd: number;
  advertiserTotalUsd: number;
  referralCommissionUsd: number;
  payvoraNetRevenueUsd: number;
}

export function calculateCampaignUnitEconomicsPreview(params: {
  slots: number;
  rewardPerTaskUsd: number;
  platformFeePercent: number;
  referralCommissionPercent: number;
}): CampaignUnitEconomicsPreview {
  const safeSlots = Math.max(0, Number.isFinite(params.slots) ? params.slots : 0);
  const safeReward = Math.max(0, Number.isFinite(params.rewardPerTaskUsd) ? params.rewardPerTaskUsd : 0);
  const safeFeePct = Math.max(0, Number.isFinite(params.platformFeePercent) ? params.platformFeePercent : 0);
  const safeRefPct = Math.max(
    0,
    Number.isFinite(params.referralCommissionPercent) ? params.referralCommissionPercent : 0,
  );

  const round8 = (n: number) => Number(n.toFixed(8));
  const workerPoolUsd = round8(safeSlots * safeReward);
  const platformFeeUsd = round8(workerPoolUsd * (safeFeePct / 100));
  const advertiserTotalUsd = round8(workerPoolUsd + platformFeeUsd);
  const referralCommissionUsd = round8(platformFeeUsd * (safeRefPct / 100));
  const payvoraNetRevenueUsd = round8(platformFeeUsd - referralCommissionUsd);

  return {
    workerPoolUsd,
    platformFeeUsd,
    advertiserTotalUsd,
    referralCommissionUsd,
    payvoraNetRevenueUsd,
  };
}

export function getFraudFlagCount(flags: unknown): number {
  if (typeof flags === 'number' && Number.isFinite(flags)) {
    return Math.max(0, Math.floor(flags));
  }
  if (typeof flags === 'string' && flags.trim()) {
    const parsed = Number(flags.trim());
    return Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : 0;
  }
  if (Array.isArray(flags)) {
    return flags.length;
  }
  if (flags && typeof flags === 'object') {
    return Object.keys(flags as Record<string, unknown>).length;
  }
  return 0;
}

export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const trimmed = str.trimStart();
  const isFormulaRisk = /^[=+\-@\t\r]/.test(str) || /^[=+\-@\t\r]/.test(trimmed);
  const safeStr = isFormulaRisk ? `'${str}` : str;
  if (/[",\n\r]/.test(safeStr)) {
    return `"${safeStr.replace(/"/g, '""')}"`;
  }
  return safeStr;
}

export function buildCsvContent(headers: string[], rows: unknown[][]): string {
  return [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ].join('\n');
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function stringifyReportCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

export function formatServerReportToCsv(res: ExportAdminReportResponse): {
  csv: string;
  rowCount: number;
} {
  if (Array.isArray(res.rows) && res.rows.length > 0) {
    const headerSet = new Set<string>();
    for (const row of res.rows) {
      if (row && typeof row === 'object') {
        for (const key of Object.keys(row)) {
          headerSet.add(key);
        }
      }
    }
    const headers = Array.from(headerSet);
    if (headers.length > 0) {
      const matrix = res.rows.map((row) =>
        headers.map((h) => stringifyReportCell((row as Record<string, unknown>)[h])),
      );
      return { csv: buildCsvContent(headers, matrix), rowCount: res.rows.length };
    }
  }

  if (res.intelligence && typeof res.intelligence === 'object') {
    const rows: unknown[][] = [];
    for (const [section, payload] of Object.entries(res.intelligence)) {
      if (Array.isArray(payload)) {
        if (payload.length === 0) {
          rows.push([section, 0, 'none', '']);
        } else {
          payload.forEach((item, idx) => {
            rows.push([section, idx + 1, section, stringifyReportCell(item)]);
          });
        }
      } else {
        rows.push([section, 1, typeof payload, stringifyReportCell(payload)]);
      }
    }
    return {
      csv: buildCsvContent(['Section', 'Index', 'Type', 'Data'], rows),
      rowCount: rows.length,
    };
  }

  if (typeof res.csv === 'string' && res.csv.trim()) {
    return { csv: res.csv, rowCount: Math.max(0, res.csv.split('\n').length - 1) };
  }

  return {
    csv: buildCsvContent(['ReportType', 'ExportedAt', 'Count'], [
      [res.reportType ?? 'report', res.exportedAt ?? res.generatedAt ?? '', res.count ?? 0],
    ]),
    rowCount: 0,
  };
}

export function formatNumber(value: number | string | null | undefined): string {
  const numeric = typeof value === 'string' ? Number.parseFloat(value) : Number(value ?? 0);
  const safe = Number.isFinite(numeric) ? numeric : 0;
  return new Intl.NumberFormat('en-US').format(safe);
}

export function formatPercent(value: number | string | null | undefined): string {
  const numeric = typeof value === 'string' ? Number.parseFloat(value) : Number(value ?? 0);
  const safe = Number.isFinite(numeric) ? numeric : 0;
  return `${safe.toFixed(1)}%`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function truncateMiddle(value: string | null | undefined, start = 8, end = 6): string {
  if (!value) return '—';
  if (value.length <= start + end + 3) return value;
  return `${value.slice(0, start)}...${value.slice(-end)}`;
}

export function isRejectedTelegramEmail(email: string): boolean {
  return email.trim().toLowerCase().endsWith('@telegram.local');
}

export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isImageUrl(url: string | null | undefined): boolean {
  if (!isSafeHttpUrl(url)) return false;
  const normalized = url!.trim().toLowerCase();
  const pathPart = normalized.split('?')[0];
  if (/\.(png|jpe?g|webp|gif|bmp|avif|svg)$/.test(pathPart)) {
    return true;
  }
  // Signed Supabase Storage URLs for proof images
  if (
    normalized.includes('/storage/v1/object/sign/') &&
    (normalized.includes('proof') ||
      normalized.includes('submission') ||
      normalized.includes('token='))
  ) {
    return true;
  }
  return false;
}

export function validateRejectReason(reason: string): { valid: boolean; error?: string } {
  const trimmed = reason.trim();
  if (trimmed.length < 3) {
    return { valid: false, error: 'Rejection reason must be at least 3 characters.' };
  }
  return { valid: true };
}

export function validateBalanceAdjustment(
  amountRaw: string | number,
  reason: string,
): { valid: boolean; amount?: number; error?: string } {
  const amount = typeof amountRaw === 'string' ? Number.parseFloat(amountRaw) : amountRaw;
  if (!Number.isFinite(amount) || amount <= 0) {
    return { valid: false, error: 'Adjustment amount must be greater than $0.00.' };
  }
  if (reason.trim().length < 3) {
    return { valid: false, error: 'Audit reason must be at least 3 characters.' };
  }
  return { valid: true, amount };
}

export function validateAdvertiserBalanceAdjustment(
  amountRaw: string | number,
  reason: string,
): { valid: boolean; amount?: number; error?: string } {
  const amount = typeof amountRaw === 'string' ? Number.parseFloat(amountRaw) : amountRaw;
  if (!Number.isFinite(amount) || amount < 0.001 || amount > 10000) {
    return {
      valid: false,
      error: 'Advertiser adjustment amount must be between $0.001 and $10,000.00.',
    };
  }
  if (reason.trim().length < 3) {
    return { valid: false, error: 'Audit reason must be at least 3 characters.' };
  }
  return { valid: true, amount };
}

export const MAX_BATCH_REJECT_IDS = 25;

export function validateBatchRejectSelection(
  submissionIds: string[],
  reason: string,
): { valid: boolean; error?: string } {
  if (!Array.isArray(submissionIds) || submissionIds.length === 0) {
    return { valid: false, error: 'Select at least 1 pending platform submission to reject.' };
  }
  if (submissionIds.length > MAX_BATCH_REJECT_IDS) {
    return {
      valid: false,
      error: `Batch rejection is capped at ${MAX_BATCH_REJECT_IDS} submissions per request.`,
    };
  }
  if (reason.trim().length < 3) {
    return { valid: false, error: 'Rejection reason must be at least 3 characters.' };
  }
  return { valid: true };
}

export interface PlatformSolvencyMetrics {
  treasuryBalanceUsd: number;
  totalLiabilitiesUsd: number;
  surplusOrDeficitUsd: number;
  isSolvent: boolean;
  coveragePercent: number;
}

export function computePlatformSolvency(params: {
  treasuryBalanceUsd: number;
  userLiabilityUsd: number;
  pendingWithdrawalsUsd: number;
  advertiserEscrowAvailableUsd: number;
  advertiserEscrowReservedUsd: number;
}): PlatformSolvencyMetrics {
  const treasury = Math.max(0, Number.isFinite(params.treasuryBalanceUsd) ? params.treasuryBalanceUsd : 0);
  const liabilities =
    Math.max(0, Number(params.userLiabilityUsd) || 0) +
    Math.max(0, Number(params.pendingWithdrawalsUsd) || 0) +
    Math.max(0, Number(params.advertiserEscrowAvailableUsd) || 0) +
    Math.max(0, Number(params.advertiserEscrowReservedUsd) || 0);
  const surplusOrDeficitUsd = Number((treasury - liabilities).toFixed(6));
  const coveragePercent =
    liabilities <= 0 ? 100 : Number(((treasury / liabilities) * 100).toFixed(2));
  return {
    treasuryBalanceUsd: treasury,
    totalLiabilitiesUsd: Number(liabilities.toFixed(6)),
    surplusOrDeficitUsd,
    isSolvent: treasury + 1e-6 >= liabilities,
    coveragePercent,
  };
}

export function generateIdempotencyKey(prefix = 'bal'): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  const key = `${prefix}-${randomPart}`;
  return key.length >= 8 ? key : `${key}-00000000`;
}

export function getTaskCompletedCount(task: {
  current_completions?: number | null;
  completions_count?: number | null;
}): number {
  return task.current_completions ?? task.completions_count ?? 0;
}

export function getTaskRewardCoins(task: {
  reward_coins?: number | null;
  reward?: number | string | null;
}): number {
  if (typeof task.reward_coins === 'number' && Number.isFinite(task.reward_coins)) {
    return Math.round(task.reward_coins);
  }
  const usd = typeof task.reward === 'string' ? Number.parseFloat(task.reward) : Number(task.reward ?? 0);
  return Number.isFinite(usd) ? Math.round(usd * COINS_PER_USD) : 0;
}

export function isAdvertiserTask(
  task: { source_type?: string | null } | null | undefined,
): boolean {
  return (task?.source_type ?? '').trim().toLowerCase() === 'advertiser';
}

export function getAdvertiserWalletMetrics(
  wallet: AdvertiserWallet | AdvertiserWallet[] | null | undefined,
): {
  available_balance: number;
  reserved_balance: number;
  total_deposited: number;
  total_spent: number;
} {
  const row = Array.isArray(wallet) ? wallet[0] : wallet;
  return {
    available_balance: Number(row?.available_balance ?? 0) || 0,
    reserved_balance: Number(row?.reserved_balance ?? 0) || 0,
    total_deposited: Number(row?.total_deposited ?? 0) || 0,
    total_spent: Number(row?.total_spent ?? 0) || 0,
  };
}

export function validateTelegramChatId(chatIdRaw: string): {
  valid: boolean;
  normalized?: string;
  error?: string;
} {
  const trimmed = chatIdRaw.trim();
  if (!trimmed) {
    return {
      valid: false,
      error: 'Telegram Channel / Group ID is required for Instant Bot Verify tasks.',
    };
  }

  const lower = trimmed.toLowerCase();
  if (lower.includes('t.me/+') || lower.includes('t.me/joinchat/')) {
    return {
      valid: false,
      error:
        'Private invite links (t.me/+... or t.me/joinchat/...) cannot be used as the Chat ID. Enter the numeric -100... chat ID here and put the invite link in Target URL.',
    };
  }

  if (/^-\d{5,}$/.test(trimmed) || /^@[a-zA-Z0-9_]{4,}$/.test(trimmed)) {
    return { valid: true, normalized: trimmed };
  }

  return {
    valid: false,
    error: 'Enter a valid @channel_username or numeric chat ID (e.g. -1001234567890).',
  };
}

export function normalizeCpaNetwork(raw?: string | null): string {
  const cleaned = (raw ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
  return cleaned || 'cpa';
}

export function buildCpaPostbackTemplateUrl(
  supabaseUrl: string,
  cpaNetwork?: string | null,
): string {
  const base = supabaseUrl.trim().replace(/\/+$/, '') || 'https://<your-project>.supabase.co';
  const network = normalizeCpaNetwork(cpaNetwork);
  return `${base}/functions/v1/cpa_postback?secret=YOUR_CPA_SECRET&subid={subid}&tx_id={tx_id}&payout={payout}&network=${encodeURIComponent(network)}`;
}

export function parseJobLengthMinutes(raw: string | number | undefined): number | undefined {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : undefined;
  }
  if (!raw) return undefined;
  const match = raw.trim().match(/\d+/);
  if (!match) return undefined;
  const parsed = Number.parseInt(match[0], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export interface AutoTelegramProofInfo {
  isAuto: boolean;
  metadata?: string;
  chatId?: string;
  memberStatus?: string;
}

export function parseAutoTelegramProof(
  proofValue: string | null | undefined,
): AutoTelegramProofInfo {
  if (!proofValue) return { isAuto: false };
  const trimmed = proofValue.trim();
  if (!trimmed.startsWith('auto_telegram_join:')) {
    return { isAuto: false };
  }

  const remainder = trimmed.slice('auto_telegram_join:'.length).trim();
  if (!remainder) {
    return { isAuto: true };
  }

  const parts = remainder
    .split(/[:|]/)
    .map((p) => p.trim())
    .filter(Boolean);

  let chatId: string | undefined;
  let memberStatus: string | undefined;

  for (const part of parts) {
    if (part.startsWith('status=')) {
      memberStatus = part.slice('status='.length);
    } else if (part.startsWith('chat=')) {
      chatId = part.slice('chat='.length);
    } else if (!chatId && (part.startsWith('@') || /^-?\d{5,}$/.test(part))) {
      chatId = part;
    } else if (!memberStatus) {
      memberStatus = part;
    }
  }

  return {
    isAuto: true,
    metadata: remainder,
    chatId,
    memberStatus,
  };
}

export const TASK_CATEGORIES = [
  'Social',
  'Reviews',
  'Apps',
  'Sign Up',
  'YouTube',
  'TikTok',
  'Instagram',
  'Facebook',
  'LinkedIn',
  'Reddit',
  'X (Twitter)',
  'Telegram',
  'Other',
] as const;
export type TaskCategoryOption = (typeof TASK_CATEGORIES)[number];

export function normalizeTaskCategory(category: string | null | undefined): TaskCategoryOption {
  const raw = (category ?? '').trim().toLowerCase();
  const clean = raw.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  if (clean === 'social') return 'Social';
  if (clean === 'reviews' || clean === 'review') return 'Reviews';
  if (clean === 'apps' || clean === 'app') return 'Apps';
  if (clean === 'sign up' || clean === 'signup') return 'Sign Up';
  if (clean === 'youtube' || clean === 'yt') return 'YouTube';
  if (clean === 'tiktok' || clean === 'tik tok') return 'TikTok';
  if (clean === 'instagram' || clean === 'ig') return 'Instagram';
  if (clean === 'facebook' || clean === 'fb') return 'Facebook';
  if (clean === 'linkedin') return 'LinkedIn';
  if (clean === 'reddit') return 'Reddit';
  if (clean === 'x' || clean === 'twitter' || clean === 'x (twitter)' || clean === 'x twitter') {
    return 'X (Twitter)';
  }
  if (clean === 'telegram' || clean === 'tg') return 'Telegram';
  return 'Other';
}

export function parseAllowedCountriesInput(raw: string): {
  valid: boolean;
  countries: string[];
  error?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed || /^international$/i.test(trimmed)) {
    return { valid: true, countries: ['International'] };
  }

  const tokens = trimmed
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    return { valid: true, countries: ['International'] };
  }

  if (tokens.some((t) => /^international$/i.test(t))) {
    if (tokens.length === 1) {
      return { valid: true, countries: ['International'] };
    }
    return {
      valid: false,
      countries: [],
      error: 'Use either "International" alone or comma-separated 2-letter ISO country codes (e.g. US, GB, CA, DE).',
    };
  }

  const normalized: string[] = [];
  for (const token of tokens) {
    const upper = token.toUpperCase();
    if (!/^[A-Z]{2}$/.test(upper)) {
      return {
        valid: false,
        countries: [],
        error: `Invalid country code "${token}". Use "International" or 2-letter ISO codes (e.g. US, GB, CA, DE).`,
      };
    }
    if (!normalized.includes(upper)) {
      normalized.push(upper);
    }
  }

  return { valid: true, countries: normalized };
}

export type IntegrationHealthInput =
  | boolean
  | PaymentGatewayHealthStatus
  | TelegramBotHealthStatus
  | AntiFraudHealthStatus
  | SecurityAndCronHealthStatus
  | null
  | undefined;

export function normalizeGatewayHealth(
  entry: IntegrationHealthInput,
): { configured: boolean; partial?: boolean; enabled?: boolean; missingHints?: string[] } {
  if (typeof entry === 'boolean') {
    return { configured: entry };
  }
  if (!entry || typeof entry !== 'object') {
    return { configured: false };
  }

  // Telegram Bot health object
  if ('botTokenConfigured' in entry || 'webhookSecretConfigured' in entry) {
    const bot = entry as TelegramBotHealthStatus;
    const hasToken = Boolean(bot.botTokenConfigured);
    const hasSecret = Boolean(bot.webhookSecretConfigured);
    const missingHints: string[] = [];
    if (!hasToken) missingHints.push('Bot Token');
    if (!hasSecret) missingHints.push('Webhook Secret');
    const configured = hasToken && hasSecret;
    const partial = (hasToken || hasSecret) && !configured;
    return {
      configured,
      ...(partial ? { partial: true } : {}),
      ...(missingHints.length > 0 ? { missingHints } : {}),
    };
  }

  // Anti-Fraud health object
  if (
    'anyConfigured' in entry ||
    'proxycheckConfigured' in entry ||
    'ipapiConfigured' in entry
  ) {
    const af = entry as AntiFraudHealthStatus;
    const hasProxy = Boolean(af.proxycheckConfigured);
    const hasIpapi = Boolean(af.ipapiConfigured);
    const configured = Boolean(af.anyConfigured ?? (hasProxy || hasIpapi));
    const missingHints: string[] = [];
    if (!configured) {
      missingHints.push('ProxyCheck / IPAPI');
    }
    return {
      configured,
      ...(missingHints.length > 0 ? { missingHints } : {}),
    };
  }

  // Security & Cron health object
  if (
    'syncCronSecretConfigured' in entry ||
    'customJwtSecretConfigured' in entry ||
    'adminAllowedOriginsConfigured' in entry
  ) {
    const sec = entry as SecurityAndCronHealthStatus;
    const hasCron = Boolean(sec.syncCronSecretConfigured);
    const hasJwt = Boolean(sec.customJwtSecretConfigured);
    const hasOrigins = Boolean(sec.adminAllowedOriginsConfigured);
    const missingHints: string[] = [];
    if (!hasCron) missingHints.push('Cron Secret');
    if (!hasJwt) missingHints.push('JWT Secret');
    if (!hasOrigins) missingHints.push('Allowed Origins');
    const configured = hasCron && hasJwt && hasOrigins;
    const partial = (hasCron || hasJwt || hasOrigins) && !configured;
    return {
      configured,
      ...(partial ? { partial: true } : {}),
      ...(missingHints.length > 0 ? { missingHints } : {}),
    };
  }

  const gw = entry as PaymentGatewayHealthStatus;
  const enabled = typeof gw.enabled === 'boolean' ? gw.enabled : undefined;
  if (typeof gw.configured === 'boolean') {
    return { configured: gw.configured, enabled };
  }

  if (
    gw.merchantUsernameConfigured !== undefined ||
    gw.merchantApiKeyConfigured !== undefined
  ) {
    return {
      configured: Boolean(
        gw.merchantUsernameConfigured &&
          gw.merchantApiKeyConfigured &&
          gw.ipnSecretConfigured,
      ),
      enabled,
    };
  }

  if (gw.apiKeyConfigured !== undefined || gw.ipnSecretConfigured !== undefined) {
    const coreConfigured = Boolean(gw.apiKeyConfigured && gw.ipnSecretConfigured);
    if (gw.apiUrlConfigured === false && coreConfigured) {
      return {
        configured: true,
        partial: true,
        enabled,
        missingHints: ['API URL'],
      };
    }
    return {
      configured: coreConfigured,
      enabled,
    };
  }

  return { configured: false, enabled };
}

export const ALLOWED_SETTING_KEYS = [
  'advertiser_config',
  'referral_config',
  'payout_config',
  'daily_checkin_config',
  'anti_fraud_config',
  'maintenance_mode',
  'offerwall_commission_config',
] as const;
export type AllowedSettingKey = (typeof ALLOWED_SETTING_KEYS)[number];

export const DEFAULT_IDLE_TIMEOUT_MINUTES = 30;

export const ADMIN_SESSION_OVERRIDE_ROLES = [
  'admin',
  'finance_admin',
  'finance',
  'moderator',
  'support',
] as const;

export function parseEffectiveIdleTimeoutMinutes(
  raw: unknown,
  fallback = DEFAULT_IDLE_TIMEOUT_MINUTES,
): number {
  const num = typeof raw === 'string' ? Number(raw.trim()) : Number(raw);
  if (!Number.isFinite(num) || num < 1) {
    return fallback;
  }
  return Math.round(num);
}

export function validateAdminSessionPolicy(input: {
  super_admin_timeout_minutes: unknown;
  default_admin_timeout_minutes: unknown;
  role_overrides?: Record<string, unknown>;
}): {
  valid: boolean;
  value?: {
    super_admin_timeout_minutes: number;
    default_admin_timeout_minutes: number;
    role_overrides: Partial<Record<(typeof ADMIN_SESSION_OVERRIDE_ROLES)[number], number>>;
  };
  error?: string;
} {
  const parseStrictInt = (raw: unknown): number | null => {
    if (raw === '' || raw === null || raw === undefined) return null;
    const str = String(raw).trim();
    if (!/^\d+$/.test(str)) return null;
    const parsed = Number.parseInt(str, 10);
    return Number.isSafeInteger(parsed) ? parsed : null;
  };

  const superAdminMins = parseStrictInt(input.super_admin_timeout_minutes);
  if (superAdminMins === null || superAdminMins < 5 || superAdminMins > 120) {
    return {
      valid: false,
      error: 'Super Admin timeout must be a whole number between 5 and 120 minutes.',
    };
  }

  const defaultAdminMins = parseStrictInt(input.default_admin_timeout_minutes);
  if (defaultAdminMins === null || defaultAdminMins < 5 || defaultAdminMins > 240) {
    return {
      valid: false,
      error: 'Default admin timeout must be a whole number between 5 and 240 minutes.',
    };
  }

  const role_overrides: Partial<Record<(typeof ADMIN_SESSION_OVERRIDE_ROLES)[number], number>> = {};
  const rawOverrides = input.role_overrides ?? {};
  for (const role of ADMIN_SESSION_OVERRIDE_ROLES) {
    const rawVal = rawOverrides[role];
    if (rawVal === undefined || rawVal === null || String(rawVal).trim() === '') {
      continue;
    }
    const parsed = parseStrictInt(rawVal);
    if (parsed === null || parsed < 5 || parsed > 240) {
      return {
        valid: false,
        error: `Override for "${role}" must be a whole number between 5 and 240 minutes (or blank to inherit default).`,
      };
    }
    role_overrides[role] = parsed;
  }

  return {
    valid: true,
    value: {
      super_admin_timeout_minutes: superAdminMins,
      default_admin_timeout_minutes: defaultAdminMins,
      role_overrides,
    },
  };
}

export const TARGET_DEVICE_OPTIONS = [
  { value: 'all', label: 'All Devices', badge: 'All Devices' },
  { value: 'mobile', label: 'Mobile (Android & iOS)', badge: 'Mobile' },
  { value: 'android', label: 'Android Only', badge: 'Android' },
  { value: 'ios', label: 'Apple / iOS Only', badge: 'iOS' },
  { value: 'desktop', label: 'Desktop Only', badge: 'Desktop' },
] as const;
export type TargetDeviceOption = (typeof TARGET_DEVICE_OPTIONS)[number]['value'];

export function normalizeAllowedDevices(
  raw: string[] | null | undefined,
): TargetDeviceOption[] {
  if (!Array.isArray(raw) || raw.length === 0) return ['all'];
  const validSet = new Set<string>(TARGET_DEVICE_OPTIONS.map((opt) => opt.value));
  const cleaned = raw
    .map((d) => String(d ?? '').trim().toLowerCase())
    .filter((d): d is TargetDeviceOption => validSet.has(d));
  if (cleaned.length === 0 || cleaned.includes('all')) return ['all'];
  return Array.from(new Set(cleaned));
}

export function toggleAllowedDeviceSelection(
  current: string[] | null | undefined,
  toggled: TargetDeviceOption,
): TargetDeviceOption[] {
  if (toggled === 'all') return ['all'];
  const normalized = normalizeAllowedDevices(current);
  const specific = normalized.includes('all') ? [] : [...normalized];
  if (specific.includes(toggled)) {
    const next = specific.filter((item) => item !== toggled);
    return next.length > 0 ? next : ['all'];
  }
  return Array.from(new Set([...specific, toggled]));
}

export const DEFAULT_OFFERWALL_COMMISSION_CONFIG = {
  default_user_share_percent: 60,
  min_user_reward_usd: 0.001,
  max_user_reward_usd: 500,
  provider_user_share_overrides: {} as Record<string, number>,
};

export function validatePayoutConfig(config: Record<string, unknown>): {
  valid: boolean;
  error?: string;
} {
  const rawMin = config.min_withdrawal;
  const minVal =
    typeof rawMin === 'string'
      ? rawMin.trim() === ''
        ? Number.NaN
        : Number(rawMin)
      : Number(rawMin);

  if (!Number.isFinite(minVal) || minVal < 0.05 || minVal > 1000) {
    return {
      valid: false,
      error: 'Min Withdrawal must be a number between $0.05 and $1,000.00.',
    };
  }
  return { valid: true };
}

export function validateOfferwallCommissionConfig(config: {
  default_user_share_percent?: unknown;
  min_user_reward_usd?: unknown;
  max_user_reward_usd?: unknown;
  provider_user_share_overrides?: unknown;
}): {
  valid: boolean;
  title?: string;
  error?: string;
} {
  const parseNum = (val: unknown): number => {
    if (typeof val === 'string') {
      return val.trim() === '' ? Number.NaN : Number(val);
    }
    return Number(val);
  };

  const sharePct = parseNum(config.default_user_share_percent);
  if (!Number.isFinite(sharePct) || sharePct < 10 || sharePct > 100) {
    return {
      valid: false,
      title: 'Invalid default user share',
      error: 'Default User Share must be between 10% and 100% (10% minimum).',
    };
  }

  const minReward = parseNum(config.min_user_reward_usd);
  if (!Number.isFinite(minReward) || minReward < 0.001 || minReward > 10) {
    return {
      valid: false,
      title: 'Invalid minimum user reward',
      error: 'Min User Reward must be between $0.001 and $10.00.',
    };
  }

  const maxReward = parseNum(config.max_user_reward_usd);
  if (!Number.isFinite(maxReward) || maxReward < 10 || maxReward > 5000) {
    return {
      valid: false,
      title: 'Invalid maximum user reward',
      error: 'Max User Reward must be between $10.00 and $5,000.00.',
    };
  }

  if (maxReward < minReward) {
    return {
      valid: false,
      title: 'Invalid maximum user reward',
      error: 'Max User Reward must be greater than or equal to Min User Reward.',
    };
  }

  if (
    config.provider_user_share_overrides &&
    typeof config.provider_user_share_overrides === 'object' &&
    !Array.isArray(config.provider_user_share_overrides)
  ) {
    for (const [providerKey, rawOverride] of Object.entries(
      config.provider_user_share_overrides as Record<string, unknown>,
    )) {
      const overridePct = parseNum(rawOverride);
      if (!Number.isFinite(overridePct) || overridePct < 10 || overridePct > 100) {
        return {
          valid: false,
          title: `Invalid ${providerKey} share override`,
          error: 'Partner commission share overrides must be between 10% and 100% (10% minimum).',
        };
      }
    }
  }

  return { valid: true };
}

export const DEFAULT_ANTI_FRAUD_CONFIG: AntiFraudConfig = {
  // Group A — Core VPN & Context Blocking
  vpn_detection_enabled: false,
  max_daily_withdrawals: 3,
  block_vpn_on_offers: true,
  block_vpn_on_tasks: true,
  block_vpn_on_checkin: false,
  block_vpn_on_withdraw: true,
  block_vpn_on_auth: false,
  block_hosting_ips: true,
  vpn_risk_threshold: 66,
  strict_fail_closed: false,
  // Group B — VPN Auto-Escalation
  auto_escalate_vpn_enabled: true,
  vpn_cooldown_strikes_24h: 3,
  vpn_cooldown_minutes: 120,
  vpn_auto_suspend_strikes_24h: 5,
  vpn_auto_suspend_mode: 'under_review',
  // Group C — Country-Hopping / Impossible Travel Guard
  country_hopping_detection_enabled: true,
  country_hopping_block_enabled: false,
  country_hopping_window_hours: 2,
  country_hopping_distinct_24h_limit: 3,
  // Group D — Dynamic Risk Score & Payout Protection
  risk_scoring_enabled: true,
  auto_hold_high_risk_withdrawals: false,
  high_risk_threshold: 60,
  // Group E — Offer Reversal Kill-Switch & Chargeback Hold
  auto_pause_high_reversal_offers: true,
  offer_reversal_min_conversions: 5,
  offer_reversal_rate_threshold_percent: 40,
  auto_flag_chargeback_users: true,
  user_reversal_review_threshold: 2,
  // Group F — Real-Time Telegram Admin Alerts
  telegram_admin_alerts_enabled: false,
  telegram_alert_chat_ids: [],
};

export const TELEGRAM_ALERT_CHAT_ID_REGEX = /^-?\d{5,20}$/;
export const MAX_TELEGRAM_ALERT_CHAT_IDS = 10;

export function parseTelegramAlertChatIdsInput(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );
}

export function validateTelegramAlertChatIds(ids: unknown): {
  valid: boolean;
  normalized: string[];
  error?: string;
} {
  if (ids === undefined || ids === null) {
    return { valid: true, normalized: [] };
  }
  if (!Array.isArray(ids)) {
    return {
      valid: false,
      normalized: [],
      error: 'Telegram Alert Chat IDs must be an array of numeric chat IDs.',
    };
  }
  const normalized: string[] = [];
  for (const item of ids) {
    const trimmed = String(item ?? '').trim();
    if (!trimmed) continue;
    if (!TELEGRAM_ALERT_CHAT_ID_REGEX.test(trimmed)) {
      return {
        valid: false,
        normalized: [],
        error: `Invalid Telegram Chat ID "${trimmed}". Must be numeric (5–20 digits, optional leading "-").`,
      };
    }
    if (!normalized.includes(trimmed)) {
      normalized.push(trimmed);
    }
  }
  if (normalized.length > MAX_TELEGRAM_ALERT_CHAT_IDS) {
    return {
      valid: false,
      normalized: [],
      error: `Maximum ${MAX_TELEGRAM_ALERT_CHAT_IDS} Telegram alert chat IDs allowed.`,
    };
  }
  return { valid: true, normalized };
}

export function normalizeAntiFraudConfig(
  raw: Partial<AntiFraudConfig> | Record<string, unknown> | null | undefined,
): AntiFraudConfig {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const boolVal = (field: keyof AntiFraudConfig, fallback: boolean): boolean =>
    typeof src[field] === 'boolean' ? (src[field] as boolean) : fallback;
  const numVal = (field: keyof AntiFraudConfig, fallback: number): number => {
    const n = Number(src[field]);
    return src[field] !== undefined && src[field] !== null && src[field] !== '' && Number.isFinite(n)
      ? n
      : fallback;
  };
  const suspendMode: VpnAutoSuspendMode =
    src.vpn_auto_suspend_mode === 'temporary_24h' ? 'temporary_24h' : 'under_review';
  const rawIds = Array.isArray(src.telegram_alert_chat_ids)
    ? src.telegram_alert_chat_ids.map((v) => String(v ?? '').trim()).filter(Boolean)
    : DEFAULT_ANTI_FRAUD_CONFIG.telegram_alert_chat_ids;

  return {
    vpn_detection_enabled: boolVal('vpn_detection_enabled', DEFAULT_ANTI_FRAUD_CONFIG.vpn_detection_enabled),
    max_daily_withdrawals: numVal('max_daily_withdrawals', DEFAULT_ANTI_FRAUD_CONFIG.max_daily_withdrawals),
    block_vpn_on_offers: boolVal('block_vpn_on_offers', DEFAULT_ANTI_FRAUD_CONFIG.block_vpn_on_offers),
    block_vpn_on_tasks: boolVal('block_vpn_on_tasks', DEFAULT_ANTI_FRAUD_CONFIG.block_vpn_on_tasks),
    block_vpn_on_checkin: boolVal('block_vpn_on_checkin', DEFAULT_ANTI_FRAUD_CONFIG.block_vpn_on_checkin),
    block_vpn_on_withdraw: boolVal('block_vpn_on_withdraw', DEFAULT_ANTI_FRAUD_CONFIG.block_vpn_on_withdraw),
    block_vpn_on_auth: boolVal('block_vpn_on_auth', DEFAULT_ANTI_FRAUD_CONFIG.block_vpn_on_auth),
    block_hosting_ips: boolVal('block_hosting_ips', DEFAULT_ANTI_FRAUD_CONFIG.block_hosting_ips),
    vpn_risk_threshold: numVal('vpn_risk_threshold', DEFAULT_ANTI_FRAUD_CONFIG.vpn_risk_threshold),
    strict_fail_closed: boolVal('strict_fail_closed', DEFAULT_ANTI_FRAUD_CONFIG.strict_fail_closed),

    auto_escalate_vpn_enabled: boolVal(
      'auto_escalate_vpn_enabled',
      DEFAULT_ANTI_FRAUD_CONFIG.auto_escalate_vpn_enabled,
    ),
    vpn_cooldown_strikes_24h: numVal(
      'vpn_cooldown_strikes_24h',
      DEFAULT_ANTI_FRAUD_CONFIG.vpn_cooldown_strikes_24h,
    ),
    vpn_cooldown_minutes: numVal('vpn_cooldown_minutes', DEFAULT_ANTI_FRAUD_CONFIG.vpn_cooldown_minutes),
    vpn_auto_suspend_strikes_24h: numVal(
      'vpn_auto_suspend_strikes_24h',
      DEFAULT_ANTI_FRAUD_CONFIG.vpn_auto_suspend_strikes_24h,
    ),
    vpn_auto_suspend_mode: suspendMode,

    country_hopping_detection_enabled: boolVal(
      'country_hopping_detection_enabled',
      DEFAULT_ANTI_FRAUD_CONFIG.country_hopping_detection_enabled,
    ),
    country_hopping_block_enabled: boolVal(
      'country_hopping_block_enabled',
      DEFAULT_ANTI_FRAUD_CONFIG.country_hopping_block_enabled,
    ),
    country_hopping_window_hours: numVal(
      'country_hopping_window_hours',
      DEFAULT_ANTI_FRAUD_CONFIG.country_hopping_window_hours,
    ),
    country_hopping_distinct_24h_limit: numVal(
      'country_hopping_distinct_24h_limit',
      DEFAULT_ANTI_FRAUD_CONFIG.country_hopping_distinct_24h_limit,
    ),

    risk_scoring_enabled: boolVal('risk_scoring_enabled', DEFAULT_ANTI_FRAUD_CONFIG.risk_scoring_enabled),
    auto_hold_high_risk_withdrawals: boolVal(
      'auto_hold_high_risk_withdrawals',
      DEFAULT_ANTI_FRAUD_CONFIG.auto_hold_high_risk_withdrawals,
    ),
    high_risk_threshold: numVal('high_risk_threshold', DEFAULT_ANTI_FRAUD_CONFIG.high_risk_threshold),

    auto_pause_high_reversal_offers: boolVal(
      'auto_pause_high_reversal_offers',
      DEFAULT_ANTI_FRAUD_CONFIG.auto_pause_high_reversal_offers,
    ),
    offer_reversal_min_conversions: numVal(
      'offer_reversal_min_conversions',
      DEFAULT_ANTI_FRAUD_CONFIG.offer_reversal_min_conversions,
    ),
    offer_reversal_rate_threshold_percent: numVal(
      'offer_reversal_rate_threshold_percent',
      DEFAULT_ANTI_FRAUD_CONFIG.offer_reversal_rate_threshold_percent,
    ),
    auto_flag_chargeback_users: boolVal(
      'auto_flag_chargeback_users',
      DEFAULT_ANTI_FRAUD_CONFIG.auto_flag_chargeback_users,
    ),
    user_reversal_review_threshold: numVal(
      'user_reversal_review_threshold',
      DEFAULT_ANTI_FRAUD_CONFIG.user_reversal_review_threshold,
    ),

    telegram_admin_alerts_enabled: boolVal(
      'telegram_admin_alerts_enabled',
      DEFAULT_ANTI_FRAUD_CONFIG.telegram_admin_alerts_enabled,
    ),
    telegram_alert_chat_ids: Array.from(new Set(rawIds)),
  };
}

export function validateAntiFraudConfig(
  config: Partial<AntiFraudConfig> | Record<string, unknown>,
): { valid: boolean; error?: string } {
  const c = config as Record<string, unknown>;
  const numericBounds: {
    field: keyof AntiFraudConfig;
    label: string;
    min: number;
    max: number;
    integer?: boolean;
  }[] = [
    { field: 'vpn_risk_threshold', label: 'VPN Risk Score Threshold', min: 20, max: 100, integer: true },
    { field: 'max_daily_withdrawals', label: 'Max Daily Withdrawals', min: 1, max: 50, integer: true },
    { field: 'vpn_cooldown_strikes_24h', label: 'VPN Cooldown Strikes (24h)', min: 2, max: 20, integer: true },
    { field: 'vpn_cooldown_minutes', label: 'VPN Cooldown Duration (minutes)', min: 15, max: 1440, integer: true },
    { field: 'vpn_auto_suspend_strikes_24h', label: 'VPN Auto-Suspend Strikes (24h)', min: 3, max: 50, integer: true },
    { field: 'country_hopping_window_hours', label: 'Country-Hopping Window (hours)', min: 1, max: 24, integer: true },
    { field: 'country_hopping_distinct_24h_limit', label: 'Distinct Countries Limit (24h)', min: 2, max: 10, integer: true },
    { field: 'high_risk_threshold', label: 'High Risk Withdrawal Threshold', min: 20, max: 95, integer: true },
    { field: 'offer_reversal_min_conversions', label: 'Offer Reversal Min Conversions', min: 3, max: 50, integer: true },
    { field: 'offer_reversal_rate_threshold_percent', label: 'Offer Reversal Rate Threshold (%)', min: 15, max: 90, integer: false },
    { field: 'user_reversal_review_threshold', label: 'User Reversal Review Threshold', min: 1, max: 10, integer: true },
  ];

  for (const rule of numericBounds) {
    const raw = c[rule.field];
    const val = typeof raw === 'string' ? (raw.trim() === '' ? Number.NaN : Number(raw)) : Number(raw);
    if (!Number.isFinite(val) || val < rule.min || val > rule.max) {
      return {
        valid: false,
        error: `${rule.label} must be between ${rule.min} and ${rule.max}.`,
      };
    }
    if (rule.integer && !Number.isInteger(val)) {
      return {
        valid: false,
        error: `${rule.label} must be a whole number between ${rule.min} and ${rule.max}.`,
      };
    }
  }

  if (
    c.vpn_auto_suspend_mode !== 'under_review' &&
    c.vpn_auto_suspend_mode !== 'temporary_24h'
  ) {
    return {
      valid: false,
      error: 'VPN Auto-Suspend Mode must be "under_review" or "temporary_24h".',
    };
  }

  const chatCheck = validateTelegramAlertChatIds(c.telegram_alert_chat_ids);
  if (!chatCheck.valid) {
    return { valid: false, error: chatCheck.error };
  }

  return { valid: true };
}

export function isFutureTimestamp(iso: string | null | undefined, nowMs = Date.now()): boolean {
  if (!iso) return false;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms > nowMs;
}


