import { isSupabaseConfigured, SUPABASE_ANON_KEY, SUPABASE_URL, supabase } from './supabase';
import { StructuredApiError, unwrapAdminApiResponse } from './formatters';
import type {
  AddAdminNoteResponse,
  AdjustAdvertiserBalanceResponse,
  AdminNotesResponse,
  AdminReportType,
  AdminTeamMember,
  AdvertiserAnalytics,
  AdvertiserCampaignRecord,
  AdvertiserCampaignStatus,
  AdvertiserDepositSettingsResponse,
  AdvertiserDetailsResponse,
  AdvertiserRecord,
  AdvertiserReferralAnalyticsResponse,
  AdvertiserReviewLog,
  AdvertiserStatus,
  AdvertiserSubmissionRecord,
  AntiFraudConfig,
  AntiFraudResponse,
  AntiFraudSecretsStatus,
  ApiEnvelope,
  AppSettingItem,
  AppUser,
  BatchRejectSubmissionsResponse,
  BroadcastTarget,
  CascadeFreezeAdvertiserResponse,
  ClearIpRiskCacheResponse,
  DepositInvoice,
  EntityTargetType,
  EntityTimelineResponse,
  ExportAdminReportResponse,
  FraudRadarResponse,
  GetAdminDataResponse,
  GetFraudRiskQueueResponse,
  MicroTask,
  OfferAnalytics,
  OfferCommissionConfig,
  OfferConversionsResponse,
  OfferDispute,
  OfferProvider,
  OfferProvidersResponse,
  OverrideAdvertiserSubmissionResponse,
  PaginatedAdvertisersResponse,
  PaginatedAuditLogsResponse,
  PaginatedOffersResponse,
  PaginatedSubmissionsResponse,
  PaginatedSupportMessagesResponse,
  PaginatedTransactionsResponse,
  PaginatedUsersResponse,
  PaginatedWithdrawalsResponse,
  PaymentReconciliationLog,
  PaymentWebhookLog,
  ProviderSyncLog,
  RefundAdvertiserCampaignFeeResponse,
  RevokeUserSessionsResponse,
  SendAdminBroadcastResponse,
  SupportMessage,
  SupportMessageStatus,
  SuspendFraudClusterResponse,
  SystemHealthResponse,
  TaskVerificationType,
  TestTelegramAdminAlertResponse,
  UpdateAdvertiserDepositSettingsResponse,
  UserDetailsResponse,
  VerifyUserChannelStatusResponse,
} from '../types/admin';

let unauthorizedHandler: (() => void) | null = null;
let mfaRequiredHandler: (() => void) | null = null;
let idleTimeoutHandler: (() => void) | null = null;
let inFlightRefreshPromise: Promise<string | null> | null = null;

async function getSupersededAal2Token(failedToken: string): Promise<string | null> {
  try {
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();
    const storedToken = session?.access_token;
    if (sessionError || !storedToken || storedToken === failedToken) {
      return null;
    }
    const { data: aalData, error: aalError } =
      await supabase.auth.mfa.getAuthenticatorAssuranceLevel(storedToken);
    if (!aalError && aalData?.currentLevel === 'aal2') {
      return storedToken;
    }
    return null;
  } catch {
    return null;
  }
}

async function refreshSessionSingleFlight(): Promise<string | null> {
  if (!inFlightRefreshPromise) {
    inFlightRefreshPromise = (async () => {
      try {
        const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession();
        if (refreshError || !refreshed.session?.access_token) {
          return null;
        }
        return refreshed.session.access_token;
      } catch {
        return null;
      } finally {
        inFlightRefreshPromise = null;
      }
    })();
  }
  return inFlightRefreshPromise;
}

export function registerUnauthorizedHandler(handler: () => void): () => void {
  unauthorizedHandler = handler;
  return () => {
    if (unauthorizedHandler === handler) {
      unauthorizedHandler = null;
    }
  };
}

export function registerMfaRequiredHandler(handler: () => void): () => void {
  mfaRequiredHandler = handler;
  return () => {
    if (mfaRequiredHandler === handler) {
      mfaRequiredHandler = null;
    }
  };
}

export function registerIdleTimeoutHandler(handler: () => void): () => void {
  idleTimeoutHandler = handler;
  return () => {
    if (idleTimeoutHandler === handler) {
      idleTimeoutHandler = null;
    }
  };
}

async function executeAdminFetch<T>(
  action: string,
  payload: Record<string, unknown>,
  accessToken: string,
): Promise<{ status: number; data?: T; error?: StructuredApiError }> {
  const response = await fetch(`${SUPABASE_URL}/functions/v1/admin_api`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: SUPABASE_ANON_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action, ...payload }),
  });

  let parsed: ApiEnvelope<T>;
  try {
    parsed = (await response.json()) as ApiEnvelope<T>;
  } catch {
    return {
      status: response.status,
      error: new StructuredApiError(
        `Admin API returned an invalid response (HTTP ${response.status}).`,
        response.status === 401 ? 'INVALID_TOKEN' : 'INVALID_RESPONSE',
        response.status,
      ),
    };
  }

  try {
    const data = unwrapAdminApiResponse(parsed, response.status);
    return { status: response.status, data };
  } catch (err) {
    return {
      status: response.status,
      error:
        err instanceof StructuredApiError
          ? err
          : new StructuredApiError('Unexpected API error occurred.', 'UNKNOWN_API_ERROR', response.status),
    };
  }
}

export async function callAdminApi<T>(
  action: string,
  payload: Record<string, unknown> = {},
  accessTokenOverride?: string,
): Promise<T> {
  if (!isSupabaseConfigured()) {
    throw new StructuredApiError(
      'Supabase configuration missing. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
      'SUPABASE_NOT_CONFIGURED',
      503,
    );
  }

  const overrideToken = accessTokenOverride?.trim() || undefined;
  let accessToken = overrideToken;

  if (!accessToken) {
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

    if (sessionError || !session?.access_token) {
      if (unauthorizedHandler) unauthorizedHandler();
      throw new StructuredApiError(
        'Your administrator session has expired. Please sign in again.',
        'INVALID_TOKEN',
        401,
      );
    }

    accessToken = session.access_token;
  }

  const initial = await executeAdminFetch<T>(action, payload, accessToken);
  if (!initial.error && initial.data !== undefined) {
    return initial.data;
  }

  if (initial.error?.code === 'SESSION_IDLE_TIMEOUT') {
    if (idleTimeoutHandler) {
      idleTimeoutHandler();
    } else if (unauthorizedHandler) {
      unauthorizedHandler();
    }
    throw initial.error;
  }

  const isInitialMfaRequired = initial.error?.code === 'FORBIDDEN_MFA_REQUIRED';
  const isInitialUnauthorized =
    initial.status === 401 || initial.error?.code === 'INVALID_TOKEN';

  if (!isInitialUnauthorized && !isInitialMfaRequired) {
    throw initial.error!;
  }

  const supersededAal2Token = await getSupersededAal2Token(accessToken);
  const retryAccessToken = supersededAal2Token ?? (await refreshSessionSingleFlight());

  if (!retryAccessToken) {
    const activeAal2Token = await getSupersededAal2Token(accessToken);
    if (!activeAal2Token) {
      if (isInitialMfaRequired) {
        if (mfaRequiredHandler) mfaRequiredHandler();
      } else if (unauthorizedHandler) {
        unauthorizedHandler();
      }
    }
    throw initial.error!;
  }

  const retried = await executeAdminFetch<T>(action, payload, retryAccessToken);
  if (!retried.error && retried.data !== undefined) {
    return retried.data;
  }

  if (retried.error?.code === 'SESSION_IDLE_TIMEOUT') {
    if (idleTimeoutHandler) {
      idleTimeoutHandler();
    } else if (unauthorizedHandler) {
      unauthorizedHandler();
    }
    throw retried.error;
  }

  if (retried.error?.code === 'FORBIDDEN_MFA_REQUIRED') {
    const activeAal2Token = await getSupersededAal2Token(retryAccessToken);
    if (!activeAal2Token && mfaRequiredHandler) {
      mfaRequiredHandler();
    }
    throw retried.error;
  }

  if (
    retried.error?.code === 'FORBIDDEN_NOT_ADMIN' ||
    retried.error?.code === 'FORBIDDEN_INACTIVE_ADMIN'
  ) {
    if (unauthorizedHandler) {
      unauthorizedHandler();
    }
  } else if (retried.status === 401 || retried.error?.code === 'INVALID_TOKEN') {
    const activeAal2Token = await getSupersededAal2Token(retryAccessToken);
    if (!activeAal2Token && unauthorizedHandler) {
      unauthorizedHandler();
    }
  }

  throw retried.error!;
}

export const adminApi = {
  // A. Dashboard Overview
  getAdminData: (
    params?: { days?: 7 | 14 | 30; passive?: boolean },
    accessTokenOverride?: string,
  ) => callAdminApi<GetAdminDataResponse>('get_admin_data', params ?? {}, accessTokenOverride),
  getDashboardStats: () => callAdminApi<GetAdminDataResponse>('get_dashboard_stats'),

  // B. User & Wallet Management
  getUsers: (params: {
    page: number;
    limit: number;
    search?: string;
    status?: 'all' | 'active' | 'suspended' | 'under_review';
  }) => callAdminApi<PaginatedUsersResponse>('get_users', params),

  getUserDetails: (params: { userId: string }) =>
    callAdminApi<UserDetailsResponse>('get_user_details', params),

  updateUserStatus: (params: {
    userId: string;
    status: 'active' | 'suspended' | 'under_review';
    reason: string;
    suspensionType?: 'temporary' | 'permanent' | 'under_review';
    durationDays?: number;
    suspendedUntil?: string;
    appealAllowed?: boolean;
    notes?: string;
  }) => callAdminApi<{ user: AppUser }>('update_user_status', params),

  adjustUserBalance: (params: {
    userId: string;
    amount: number;
    type: 'credit' | 'deduct';
    reason: string;
    idempotencyKey: string;
  }) => callAdminApi<{ balance?: number; transaction?: unknown }>('adjust_user_balance', params),

  revokeUserSessions: (params: { userId: string; reason?: string }) =>
    callAdminApi<RevokeUserSessionsResponse>('revoke_user_sessions', params),

  verifyUserChannelStatus: (params: { userId: string }) =>
    callAdminApi<VerifyUserChannelStatusResponse>('verify_user_channel_status', params),

  // C. Withdrawals & Transactions Ledger
  getTransactions: (params: {
    page: number;
    limit: number;
    search?: string;
    type?: string;
    status?: string;
    userId?: string;
  }) => callAdminApi<PaginatedTransactionsResponse>('get_transactions', params),

  getWithdrawals: (params: {
    status: 'pending' | 'processing' | 'completed' | 'rejected' | 'all';
    page: number;
    limit: number;
    method?: string;
    search?: string;
  }) => callAdminApi<PaginatedWithdrawalsResponse>('get_withdrawals', params),

  approveWithdrawal: (params: { withdrawalId: string; txHash?: string; note?: string }) =>
    callAdminApi<{ withdrawal: unknown }>('approve_withdrawal', params),

  rejectWithdrawal: (params: { withdrawalId: string; reason: string }) =>
    callAdminApi<{ withdrawal: unknown }>('reject_withdrawal', params),

  // D. Micro-Tasks & Proof Verification
  getTasks: (params?: {
    search?: string;
    status?: 'all' | 'active' | 'paused' | 'completed' | 'archived';
    page?: number;
    limit?: number;
  }) =>
    callAdminApi<{ tasks: MicroTask[]; total?: number; page?: number; limit?: number }>(
      'get_tasks',
      params ?? {},
    ),

  createTask: (params: {
    title: string;
    description: string;
    category: string;
    reward?: number;
    rewardCoins?: number;
    rewardUnit?: 'coins';
    maxCompletions: number;
    targetUrl: string;
    jobLength?: number | string;
    proofInstructions?: string;
    verificationType?: TaskVerificationType;
    verificationChatId?: string;
    cpaNetwork?: string;
    allowedCountries?: string[];
    allowedDevices?: string[];
  }) => callAdminApi<{ task: MicroTask; alertedUsers?: number }>('create_task', params),

  updateTask: (params: {
    taskId: string;
    title?: string;
    description?: string;
    category?: string;
    reward?: number;
    rewardCoins?: number;
    rewardUnit?: 'coins';
    maxCompletions?: number;
    targetUrl?: string;
    jobLength?: number | string;
    proofInstructions?: string;
    allowedCountries?: string[];
    allowedDevices?: string[];
    verificationType?: TaskVerificationType;
    verificationChatId?: string | null;
    cpaNetwork?: string | null;
    status?: 'active' | 'paused' | 'completed' | 'archived';
  }) => callAdminApi<{ task: MicroTask }>('update_task', params),

  updateTaskStatus: (params: {
    taskId: string;
    status: 'active' | 'paused' | 'completed' | 'archived';
  }) => callAdminApi<{ task: MicroTask }>('update_task_status', params),

  deleteTask: (params: { taskId: string }) =>
    callAdminApi<{
      message: string;
      deletedTaskId: string;
      deletedSubmissionsCount: number;
    }>('delete_task', params),

  getSubmissions: (params: {
    status: 'pending' | 'approved' | 'rejected' | 'all';
    page: number;
    limit: number;
    onlyDuplicates?: boolean;
    taskId?: string;
    userId?: string;
    search?: string;
  }) => callAdminApi<PaginatedSubmissionsResponse>('get_submissions', params),

  reviewSubmission: (params: {
    submissionId: string;
    decision: 'approved' | 'rejected';
    comment?: string;
  }) => callAdminApi<{ submission: unknown }>('review_submission', params),

  batchRejectSubmissions: (params: { submissionIds: string[]; reason: string }) => {
    if (!Array.isArray(params.submissionIds) || params.submissionIds.length === 0) {
      return Promise.reject(
        new StructuredApiError('Select at least 1 pending platform submission to reject.', 'INVALID_BATCH_SELECTION', 400),
      );
    }
    if (params.submissionIds.length > 25) {
      return Promise.reject(
        new StructuredApiError('Batch rejection is limited to 25 submissions per request.', 'BATCH_LIMIT_EXCEEDED', 400),
      );
    }
    if (params.reason.trim().length < 3) {
      return Promise.reject(
        new StructuredApiError('Rejection reason must be at least 3 characters.', 'INVALID_REASON', 400),
      );
    }
    return callAdminApi<BatchRejectSubmissionsResponse>('batch_reject_submissions', {
      submissionIds: params.submissionIds,
      reason: params.reason.trim(),
    });
  },

  // E. Custom Offers Engine & Partner Marketplace
  getOfferProviders: () => callAdminApi<OfferProvidersResponse>('get_offer_providers'),

  updateOfferProvider: (params: {
    providerKey: string;
    displayName?: string;
    status?: string;
    isVisible?: boolean;
    apiEnabled?: boolean;
    customListingEnabled?: boolean;
    syncEnabled?: boolean;
    commissionOverridePercent?: number | null;
    hostedWallUrlTemplate?: string | null;
    note?: string;
  }) => callAdminApi<{ provider: OfferProvider | unknown }>('update_offer_provider', params),

  updateCommissionConfig: (params: OfferCommissionConfig) =>
    callAdminApi<{ commissionConfig: OfferCommissionConfig }>('update_commission_config', {
      ...params,
    }),

  triggerOfferSync: (params: { providerKey?: string; country?: string }) =>
    callAdminApi<{ results?: unknown; synced?: number }>('trigger_offer_sync', params),

  getProviderSyncLogs: (params: { limit: number }) =>
    callAdminApi<{ logs: ProviderSyncLog[] }>('get_provider_sync_logs', params),

  getAdminOffers: (params: {
    page: number;
    limit: number;
    category?: string;
    search?: string;
  }) => callAdminApi<PaginatedOffersResponse>('get_admin_offers', params),

  updateAdminOffer: (params: { offerId: string; isActive?: boolean; isFeatured?: boolean }) =>
    callAdminApi<{ offer: unknown }>('update_admin_offer', params),

  getOfferConversions: (params: { limit: number }) =>
    callAdminApi<OfferConversionsResponse>('get_offer_conversions', params),

  getOfferDisputes: (params: {
    status: 'open' | 'investigating' | 'resolved' | 'rejected' | 'all';
  }) => callAdminApi<{ disputes: OfferDispute[] }>('get_offer_disputes', params),

  resolveOfferDispute: (params: {
    disputeId: string;
    status: 'open' | 'investigating' | 'resolved' | 'rejected';
    adminNote: string;
    creditAmount?: number;
  }) => callAdminApi<{ dispute: OfferDispute }>('resolve_offer_dispute', params),

  getOfferAnalytics: () => callAdminApi<{ analytics: OfferAnalytics }>('get_offer_analytics'),

  // F. Anti-Fraud, Automation & Risk Controls
  getAntiFraudConfig: () => callAdminApi<AntiFraudResponse>('get_anti_fraud_config'),

  updateAntiFraudConfig: (params: Partial<AntiFraudConfig>) =>
    callAdminApi<{ config: AntiFraudConfig; secretsStatus?: AntiFraudSecretsStatus }>(
      'update_anti_fraud_config',
      { ...params },
    ),

  testTelegramAdminAlert: () =>
    callAdminApi<TestTelegramAdminAlertResponse>('test_telegram_admin_alert', {}),

  getFraudRiskQueue: (params?: {
    limit?: number;
    minScore?: number;
    includeWhitelisted?: boolean;
  }) => callAdminApi<GetFraudRiskQueueResponse>('get_fraud_risk_queue', params ?? {}),

  whitelistUserFraud: (params: { userId: string; whitelisted: boolean; note?: string }) =>
    callAdminApi<{ user?: AppUser; message?: string }>('whitelist_user_fraud', params),

  setUserWithdrawalsFrozen: (params: { userId: string; frozen: boolean; reason?: string }) =>
    callAdminApi<{ user?: AppUser; message?: string }>('set_user_withdrawals_frozen', params),

  clearUserCooldown: (params: { userId: string }) =>
    callAdminApi<{ user?: AppUser; message?: string }>('clear_user_cooldown', params),

  // G. System Settings, Audit Logs & Admin Team
  getSettings: () => callAdminApi<{ settings: AppSettingItem[] }>('get_settings'),

  updateSetting: (params: { key: string; value: unknown; description?: string }) =>
    callAdminApi<{ message: string; value: unknown }>('update_setting', params),

  getAuditLogs: (params: {
    page: number;
    limit: number;
    search?: string;
    filterAction?: string;
    dateFrom?: string;
    dateTo?: string;
    actorId?: string;
    actorType?: string;
    targetType?: string;
    targetId?: string;
    ipAddress?: string;
  }) => callAdminApi<PaginatedAuditLogsResponse>('get_audit_logs', params),

  getAdmins: () => callAdminApi<{ admins: AdminTeamMember[] }>('get_admins'),

  createAdmin: (params: {
    email: string;
    fullName?: string;
    role: string;
    password?: string;
  }) => callAdminApi<{ admin: AdminTeamMember; message?: string }>('create_admin', params),

  updateAdminRole: (params: {
    targetAdminId: string;
    role: string;
    status: 'active' | 'suspended';
  }) => callAdminApi<{ admin: AdminTeamMember }>('update_admin_role', params),

  // H. Support Messages Inbox
  getSupportMessages: (params: {
    status?: 'all' | SupportMessageStatus;
    category?: string;
    search?: string;
    page: number;
    limit: number;
  }) => callAdminApi<PaginatedSupportMessagesResponse>('get_support_messages', params),

  replySupportMessage: (params: {
    messageId: string;
    status: SupportMessageStatus;
    adminReply: string;
  }) =>
    callAdminApi<{ message: SupportMessage; telegramNotified?: boolean }>(
      'reply_support_message',
      params,
    ),

  deleteSupportMessage: (params: { messageId: string }) =>
    callAdminApi<{ deletedMessageId?: string; message?: string }>(
      'delete_support_message',
      params,
    ),

  // I. Advertiser Ecosystem & Escrow Operations
  getAdvertiserAnalytics: () =>
    callAdminApi<{ analytics: AdvertiserAnalytics }>('get_advertiser_analytics'),

  getAdvertisers: (params: {
    page: number;
    limit: number;
    status?: 'all' | AdvertiserStatus;
    search?: string;
  }) => callAdminApi<PaginatedAdvertisersResponse>('get_advertisers', params),

  getAdvertiserDetails: (params: { advertiserId: string }) =>
    callAdminApi<AdvertiserDetailsResponse>('get_advertiser_details', params),

  updateAdvertiserStatus: (params: {
    advertiserId: string;
    status: AdvertiserStatus;
    reason?: string;
  }) => callAdminApi<{ advertiser: AdvertiserRecord }>('update_advertiser_status', params),

  getAdvertiserCampaigns: (params?: { status?: 'all' | AdvertiserCampaignStatus }) =>
    callAdminApi<{ campaigns: AdvertiserCampaignRecord[] }>(
      'get_advertiser_campaigns',
      params ?? {},
    ),

  updateAdvertiserCampaignStatus: (params: {
    campaignId: string;
    status: 'active' | 'paused' | 'cancelled' | 'suspended';
    reason?: string;
  }) =>
    callAdminApi<{ success?: boolean; refunded_amount?: number; campaign?: AdvertiserCampaignRecord }>(
      'update_advertiser_campaign_status',
      params,
    ),

  getAdvertiserDeposits: (params?: {
    status?: string;
    provider?: 'all' | 'nowpayments' | 'faucetpay';
  }) =>
    callAdminApi<{
      invoices: DepositInvoice[];
      reconciliations: PaymentReconciliationLog[];
    }>('get_advertiser_deposits', params ?? {}),

  getAdvertiserSubmissions: (params?: {
    advertiserId?: string;
    taskId?: string;
    status?: 'pending' | 'approved' | 'rejected' | 'all';
    slaOverdueOnly?: boolean;
    page?: number;
    limit?: number;
  }) =>
    callAdminApi<{
      submissions: AdvertiserSubmissionRecord[];
      reviews: AdvertiserReviewLog[];
      total?: number;
      page?: number;
      limit?: number;
      slaHours?: number;
      stalePendingSubmissions?: number;
    }>('get_advertiser_submissions', params ?? {}),

  resolveDepositDiscrepancy: (params: {
    logId: string;
    policyAction: 'credit_received' | 'dismiss';
    creditUsd?: number;
    note?: string;
  }) =>
    callAdminApi<{ reconciliation?: PaymentReconciliationLog; message?: string }>(
      'resolve_deposit_discrepancy',
      params,
    ),

  runAdvertiserSlaAutoApprove: (params?: { slaHours?: number; limit?: number }) =>
    callAdminApi<{ processedCount: number; message?: string }>(
      'run_advertiser_sla_auto_approve',
      params ?? {},
    ),

  getPaymentWebhookLogs: () =>
    callAdminApi<{ webhookLogs: PaymentWebhookLog[] }>('get_payment_webhook_logs'),

  getAdvertiserDepositSettings: () =>
    callAdminApi<AdvertiserDepositSettingsResponse>('get_advertiser_deposit_settings', {}),

  updateAdvertiserDepositSettings: (params: {
    enableNowpaymentsDeposit: boolean;
    enableFaucetpayDeposit: boolean;
    minDepositUsd: number;
    maxDepositUsd: number;
  }) =>
    callAdminApi<UpdateAdvertiserDepositSettingsResponse>(
      'update_advertiser_deposit_settings',
      params,
    ),

  getAdvertiserReferralAnalytics: (params?: {
    status?: 'all' | 'pending' | 'available' | 'reversed';
  }) =>
    callAdminApi<AdvertiserReferralAnalyticsResponse>(
      'get_advertiser_referral_analytics',
      params ?? {},
    ),

  refundAdvertiserCampaignFee: (params: {
    campaignId: string;
    refundFeeUsd?: number;
    reason: string;
  }) =>
    callAdminApi<RefundAdvertiserCampaignFeeResponse>(
      'refund_advertiser_campaign_fee',
      params,
    ),

  adjustAdvertiserBalance: (params: {
    advertiserId: string;
    amount: number;
    type: 'credit' | 'deduct';
    reason: string;
    idempotencyKey: string;
  }) =>
    callAdminApi<AdjustAdvertiserBalanceResponse>('adjust_advertiser_balance', params),

  overrideAdvertiserSubmission: (params: {
    submissionId: string;
    decision: 'approved' | 'rejected';
    reason: string;
  }) =>
    callAdminApi<OverrideAdvertiserSubmissionResponse>(
      'override_advertiser_submission',
      params,
    ),

  // J. Fraud Radar & IP Risk Cache
  getFraudRadar: () => callAdminApi<FraudRadarResponse>('get_fraud_radar', {}),

  suspendFraudCluster: (params: {
    userIds: string[];
    reason: string;
    appealAllowed?: boolean;
  }) => callAdminApi<SuspendFraudClusterResponse>('suspend_fraud_cluster', params),

  cascadeFreezeAdvertiser: (params: {
    advertiserId: string;
    reason: string;
    freeze?: boolean;
    alsoSuspendLinkedUser?: boolean;
  }) => callAdminApi<CascadeFreezeAdvertiserResponse>('cascade_freeze_advertiser', params),

  clearIpRiskCache: (params?: { ipHash?: string; clearExpiredOnly?: boolean }) =>
    callAdminApi<ClearIpRiskCacheResponse>('clear_ip_risk_cache', params ?? {}),

  exportAdminReport: (params: {
    reportType: AdminReportType;
    status?: string;
    dateFrom?: string;
    dateTo?: string;
    limit?: number;
  }) => callAdminApi<ExportAdminReportResponse>('export_admin_report', params),

  // K. Entity Traceability & Internal Admin Notes
  getEntityTimeline: (params: {
    targetType: EntityTargetType;
    targetId: string;
    limit?: number;
  }) => callAdminApi<EntityTimelineResponse>('get_entity_timeline', params),

  getAdminNotes: (params: { targetType: EntityTargetType; targetId: string }) =>
    callAdminApi<AdminNotesResponse>('get_admin_notes', params),

  addAdminNote: (params: {
    targetType: EntityTargetType;
    targetId: string;
    note: string;
    severity?: 'info' | 'warning' | 'strike';
    isStrike?: boolean;
  }) => callAdminApi<AddAdminNoteResponse>('add_admin_note', params),

  // L. Admin Broadcasts & System Health
  sendAdminBroadcast: (params: {
    target: BroadcastTarget;
    userId?: string;
    title: string;
    message: string;
    sendTelegram?: boolean;
  }) => callAdminApi<SendAdminBroadcastResponse>('send_admin_broadcast', params),

  getSystemHealth: (params?: { probeWebhooks?: boolean }) =>
    callAdminApi<SystemHealthResponse>('get_system_health', params ?? {}),
};
