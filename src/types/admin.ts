export type AdminRole =
  | 'super_admin'
  | 'admin'
  | 'finance_admin'
  | 'finance'
  | 'moderator'
  | 'support';

export type Permission =
  | 'view_dashboard'
  | 'manage_users'
  | 'manage_balances'
  | 'manage_tasks'
  | 'review_submissions'
  | 'manage_withdrawals'
  | 'view_transactions'
  | 'manage_settings'
  | 'view_audit_logs'
  | 'manage_admins'
  | 'manage_support';

export interface AdminProfile {
  id?: string;
  email: string;
  role: AdminRole;
  fullName?: string;
  full_name?: string;
  status?: 'active' | 'inactive' | 'suspended';
  created_at?: string;
  last_login_at?: string;
}

export interface DashboardStats {
  totalUsers: number;
  activeTasks: number;
  pendingWithdrawals: number;
  pendingSubmissions: number;
  totalTreasuryBalance: number;
  totalPlatformEarned: number;
  totalPaidOut: number;
  openDisputes?: number;
  openSupportMessages?: number;
}

export interface RecentTransaction {
  id: string;
  user_id?: string;
  username?: string;
  user_email?: string;
  telegram_id?: string | number;
  user?: {
    id?: string;
    username?: string | null;
    telegram_id?: string | number | null;
  };
  type: string;
  amount: number;
  status?: string;
  description?: string;
  reference?: string;
  reference_id?: string;
  created_at: string;
}

export interface DailySeriesEntry {
  date: string;
  credits: number;
  payouts: number;
  volume: number;
  count: number;
}

export interface UnitEconomics {
  userLiabilityUsd: number;
  pendingWithdrawalsUsd: number;
  advertiserEscrowAvailableUsd: number;
  advertiserEscrowReservedUsd: number;
  advertiserFeeRevenueUsd: number;
  advertiserReferralPendingUsd?: number;
  advertiserReferralAvailableUsd?: number;
  advertiserReferralTotalUsd?: number;
  advertiserNetFeeRevenueUsd?: number;
  offerwallGrossRevenueUsd?: number;
  offerwallNetMarginUsd: number;
  platformNetRevenueUsd: number;
  stalePendingAdvertiserSubs?: number;
}

export interface TopEarnerRecord {
  id: string;
  telegram_id?: string | number | null;
  username?: string | null;
  first_name?: string | null;
  wallet_balance: number;
  total_earned: number;
  status: 'active' | 'suspended' | string;
}

export type AdminSessionOverrideRole =
  | 'admin'
  | 'finance_admin'
  | 'finance'
  | 'moderator'
  | 'support';

export interface AdminSessionPolicy {
  super_admin_timeout_minutes: number;
  default_admin_timeout_minutes: number;
  role_overrides: Partial<Record<AdminSessionOverrideRole, number>>;
}

export type AdminSessionPolicyResponse = {
  effectiveIdleTimeoutMinutes: number;
} & Partial<AdminSessionPolicy>;

export interface GetAdminDataResponse {
  admin: AdminProfile;
  stats: DashboardStats;
  recentTransactions: RecentTransaction[];
  dailySeries?: DailySeriesEntry[];
  unitEconomics?: UnitEconomics | null;
  topEarners?: TopEarnerRecord[];
  days?: number;
  sessionPolicy?: AdminSessionPolicyResponse;
}

export interface PaginatedTransactionsResponse {
  transactions: RecentTransaction[];
  total: number;
  page: number;
  limit: number;
}

export interface UserReferralRecord {
  id: string;
  referrer_id?: string;
  referred_user_id: string;
  total_commission_earned?: number | null;
  created_at: string;
  referred?: {
    id: string;
    telegram_id?: string | number | null;
    username?: string | null;
    first_name?: string | null;
    status?: 'active' | 'suspended' | string;
  } | null;
}

export type FraudRiskLevel = 'low' | 'medium' | 'high' | 'critical' | 'whitelisted';

export interface UserRiskProfile {
  risk_score: number;
  risk_level: FraudRiskLevel | string;
  risk_reasons?: string[] | null;
  vpn_strikes_7d?: number | null;
  country_hops_7d?: number | null;
  reversals_30d?: number | null;
  fraud_whitelisted?: boolean | null;
  offer_cooldown_until?: string | null;
  withdrawals_frozen?: boolean | null;
  withdrawals_frozen_reason?: string | null;
}

export interface UserFraudEvent {
  id: string;
  event_type: string;
  context?: string | null;
  country_code?: string | null;
  prev_country_code?: string | null;
  risk_score?: number | null;
  details?: Record<string, unknown> | string | null;
  created_at: string;
}

export interface UserDetailsResponse {
  user: AppUser;
  transactions: RecentTransaction[];
  withdrawals: WithdrawalRecord[];
  submissions: TaskSubmission[];
  offerCompletions: OfferConversion[];
  referrals: UserReferralRecord[];
  referralsCount: number;
  riskProfile?: UserRiskProfile | null;
  recentFraudEvents?: UserFraudEvent[];
}

export interface AppUser {
  id: string;
  telegram_id?: string | number | null;
  username?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  balance?: number;
  wallet_balance?: number;
  total_earned?: number;
  status: 'active' | 'suspended' | 'under_review' | string;
  suspension_reason?: string | null;
  suspension_type?: 'temporary' | 'permanent' | 'under_review' | string | null;
  suspension_case_id?: string | null;
  suspended_until?: string | null;
  suspension_appeal_allowed?: boolean | null;
  suspension_notes?: string | null;
  referral_code?: string | null;
  referred_by?: string | null;
  last_country_code?: string | null;
  last_device?: 'android' | 'ios' | 'desktop' | null;
  last_device_updated_at?: string | null;
  fraud_whitelisted?: boolean | null;
  withdrawals_frozen?: boolean | null;
  withdrawals_frozen_reason?: string | null;
  offer_cooldown_until?: string | null;
  created_at: string;
  last_active_at?: string | null;
}

export interface PaginatedUsersResponse {
  users: AppUser[];
  total: number;
  page: number;
  limit: number;
}

export interface WithdrawalRecord {
  id: string;
  user_id: string;
  username?: string | null;
  first_name?: string | null;
  telegram_id?: string | number | null;
  amount: number;
  fee?: number;
  net_amount?: number;
  method: string;
  destination_address?: string;
  wallet_address?: string;
  status: 'pending' | 'processing' | 'completed' | 'rejected';
  tx_hash?: string | null;
  admin_note?: string | null;
  rejection_reason?: string | null;
  created_at?: string;
  requested_at?: string;
  processed_at?: string | null;
  processed_by?: string | null;
  risk_score?: number | null;
  risk_level?: FraudRiskLevel | string | null;
  risk_reasons?: string[] | null;
  fraud_whitelisted?: boolean | null;
  shared_wallet_user_count?: number | null;
  recent_vpn_blocks?: number | null;
  user?: {
    id: string;
    username?: string | null;
    first_name?: string | null;
    telegram_id?: string | number | null;
    balance?: number;
    wallet_balance?: number;
  };
}

export interface PaginatedWithdrawalsResponse {
  withdrawals: WithdrawalRecord[];
  total: number;
  page: number;
  limit: number;
}

export type TaskVerificationType =
  | 'manual_screenshot'
  | 'auto_telegram_join'
  | 'auto_cpa_postback';

export interface MicroTask {
  id: string;
  title: string;
  description: string;
  category: string;
  reward: number;
  reward_coins?: number | null;
  max_completions: number;
  current_completions?: number;
  completions_count?: number;
  target_url: string;
  job_length?: string | number;
  proof_instructions?: string;
  verification_type?: TaskVerificationType;
  verification_chat_id?: string | null;
  cpa_network?: string | null;
  allowed_countries?: string[] | string | null;
  allowed_devices?: string[] | null;
  status: 'active' | 'paused' | 'completed' | 'archived';
  source_type?: 'platform' | 'admin' | 'advertiser' | string;
  advertiser_id?: string | null;
  funding_source?: string | null;
  review_owner_type?: string | null;
  created_at: string;
}

export interface TaskSubmission {
  id: string;
  task_id: string;
  user_id: string;
  task_title?: string;
  task_reward?: number;
  task_reward_coins?: number | null;
  username?: string | null;
  first_name?: string | null;
  telegram_id?: string | number | null;
  proof_text?: string | null;
  proof_data?: string | null;
  proof_url?: string | null;
  proof_signed_url?: string | null;
  proof_hash?: string | null;
  is_duplicate_proof?: boolean;
  duplicate_hash_count?: number;
  status: 'pending' | 'approved' | 'rejected';
  admin_comment?: string | null;
  submitted_at?: string;
  created_at?: string;
  reviewed_at?: string | null;
  task?: {
    id: string;
    title: string;
    reward: number;
    reward_coins?: number | null;
    category?: string;
    source_type?: 'platform' | 'admin' | 'advertiser' | string;
    advertiser_id?: string | null;
    funding_source?: string | null;
    review_owner_type?: string | null;
  };
  user?: {
    id: string;
    username?: string | null;
    first_name?: string | null;
    telegram_id?: string | number | null;
  };
}

export interface PaginatedSubmissionsResponse {
  submissions: TaskSubmission[];
  total: number;
  page: number;
  limit: number;
}

export interface OfferProviderRuntimeStatus {
  configuredForApi: boolean;
  configuredForPostback: boolean;
  supportsCustomListing: boolean;
  supportsHostedWall: boolean;
  supportsReversal: boolean;
  missingSecrets: string[];
}

export interface OfferProvider {
  provider_key: string;
  display_name: string;
  integration_type: string;
  status: string;
  is_visible?: boolean;
  api_enabled: boolean;
  custom_listing_enabled: boolean;
  sync_enabled: boolean;
  commission_override_percent: number | null;
  hosted_wall_url_template: string | null;
  metadata?: Record<string, unknown> | null;
  last_sync_at: string | null;
  last_sync_status: string | null;
  last_error: string | null;
  runtimeStatus: OfferProviderRuntimeStatus;
}

export interface OfferCommissionConfig {
  default_user_share_percent: number;
  min_user_reward_usd: number;
  max_user_reward_usd: number;
  provider_user_share_overrides: Record<string, number>;
}

export interface OfferProvidersResponse {
  providers: OfferProvider[];
  commissionConfig: OfferCommissionConfig;
}

export interface ProviderSyncLog {
  id: string;
  provider_key: string;
  sync_status?: string;
  status?: string;
  offers_received?: number;
  offers_fetched?: number;
  offers_created?: number;
  offers_updated?: number;
  offers_upserted?: number;
  offers_deactivated?: number;
  duration_ms?: number;
  error_message?: string | null;
  started_at?: string | null;
  finished_at?: string | null;
  created_at?: string;
}

export interface AdminOffer {
  id: string;
  provider_key: string;
  external_offer_id?: string;
  title: string;
  description?: string | null;
  category?: string | null;
  provider_payout_usd?: number;
  provider_reward?: number;
  user_reward_usd?: number;
  user_reward?: number;
  user_reward_coins?: number | null;
  countries?: string[] | null;
  devices?: string[] | null;
  image_url?: string | null;
  is_active: boolean;
  is_featured: boolean;
  clicks_count?: number;
  conversions_count?: number;
  updated_at?: string;
}

export interface PaginatedOffersResponse {
  offers: AdminOffer[];
  total: number;
  page: number;
  limit: number;
}

export interface OfferConversion {
  id: string;
  offer_id?: string;
  offer_title?: string;
  provider_key: string;
  user_id: string;
  username?: string | null;
  provider_payout_usd?: number;
  provider_reward?: number;
  user_reward_usd?: number;
  user_reward?: number;
  user_reward_coins?: number | null;
  net_margin_usd?: number;
  payvora_commission?: number;
  status: string;
  is_reversed?: boolean;
  transaction_id?: string | null;
  created_at: string;
}

export interface ProviderPostback {
  id: string;
  provider_key: string;
  external_tx_id?: string | null;
  external_transaction_id?: string | null;
  signature_valid: boolean | null;
  processing_status: string;
  payout_usd?: number | null;
  error_message?: string | null;
  ip_address?: string | null;
  created_at?: string;
  received_at?: string;
}

export interface OfferConversionsResponse {
  conversions: OfferConversion[];
  postbacks: ProviderPostback[];
}

export interface OfferDispute {
  id: string;
  user_id: string;
  username?: string | null;
  telegram_id?: string | number | null;
  offer_id?: string | null;
  offer_title?: string | null;
  provider_key?: string | null;
  expected_reward_usd?: number | null;
  expected_reward_coins?: number | null;
  description?: string | null;
  reason?: string | null;
  proof_url?: string | null;
  status: 'open' | 'investigating' | 'resolved' | 'rejected';
  admin_note?: string | null;
  credited_amount?: number | null;
  created_at: string;
  resolved_at?: string | null;
}

export interface TopReversedOffer {
  offer_id: string;
  title: string;
  is_active: boolean;
  total_conversions: number;
  reversed_count: number;
  reversal_rate_percent: number;
}

export interface OfferAnalytics {
  activeOffers: number;
  totalClicks: number;
  totalConversions: number;
  reversalRatePercent: number;
  totalProviderPayout: number;
  totalUserRewards: number;
  totalNetMargin: number;
  openDisputes: number;
  topReversedOffers?: TopReversedOffer[];
}

export type VpnAutoSuspendMode = 'under_review' | 'temporary_24h';

export interface AntiFraudConfig {
  // Group A — Core VPN & Context Blocking
  vpn_detection_enabled: boolean;
  max_daily_withdrawals: number;
  block_vpn_on_offers: boolean;
  block_vpn_on_tasks: boolean;
  block_vpn_on_checkin: boolean;
  block_vpn_on_withdraw: boolean;
  block_vpn_on_auth: boolean;
  block_hosting_ips: boolean;
  vpn_risk_threshold: number;
  strict_fail_closed: boolean;
  // Group B — VPN Auto-Escalation
  auto_escalate_vpn_enabled: boolean;
  vpn_cooldown_strikes_24h: number;
  vpn_cooldown_minutes: number;
  vpn_auto_suspend_strikes_24h: number;
  vpn_auto_suspend_mode: VpnAutoSuspendMode;
  // Group C — Country-Hopping / Impossible Travel Guard
  country_hopping_detection_enabled: boolean;
  country_hopping_block_enabled: boolean;
  country_hopping_window_hours: number;
  country_hopping_distinct_24h_limit: number;
  // Group D — Dynamic Risk Score & Payout Protection
  risk_scoring_enabled: boolean;
  auto_hold_high_risk_withdrawals: boolean;
  high_risk_threshold: number;
  // Group E — Offer Reversal Kill-Switch & Chargeback Hold
  auto_pause_high_reversal_offers: boolean;
  offer_reversal_min_conversions: number;
  offer_reversal_rate_threshold_percent: number;
  auto_flag_chargeback_users: boolean;
  user_reversal_review_threshold: number;
  // Group F — Real-Time Telegram Admin Alerts
  telegram_admin_alerts_enabled: boolean;
  telegram_alert_chat_ids: string[];
}

export interface AntiFraudSecretsStatus {
  proxycheckConfigured: boolean;
  ipapiConfigured: boolean;
  anyConfigured: boolean;
  telegramBotConfigured?: boolean;
  envAlertChatIdsConfigured?: boolean;
  resolvedAlertRecipientsCount?: number;
}

export interface VpnBlockEventDetails {
  riskScore?: number | null;
  risk_score?: number | null;
  countryCode?: string | null;
  country?: string | null;
  context?: string | null;
  reason?: string | null;
}

export interface VpnBlockEvent {
  id: string;
  user_id?: string | null;
  username?: string | null;
  ip_address?: string | null;
  action_type?: string | null;
  provider?: string | null;
  risk_score?: number | null;
  reason?: string | null;
  country?: string | null;
  details?: VpnBlockEventDetails | null;
  created_at: string;
}

export interface AntiFraudResponse {
  config: Partial<AntiFraudConfig>;
  secretsStatus: AntiFraudSecretsStatus;
  recentVpnBlocks: VpnBlockEvent[];
}

export interface TestTelegramAdminAlertResponse {
  sent: boolean;
  recipientCount: number;
  message?: string;
}

export interface FraudRiskQueueSummary {
  vpnBlocks24h: number;
  autoEscalated24h: number;
  activeCooldowns: number;
  frozenWithdrawalsUsers: number;
  highRiskUsersCount: number;
}

export interface FraudRiskQueueUser {
  user_id: string;
  telegram_id?: string | number | null;
  username?: string | null;
  first_name?: string | null;
  status: string;
  wallet_balance?: number | null;
  last_country_code?: string | null;
  offer_cooldown_until?: string | null;
  withdrawals_frozen?: boolean;
  withdrawals_frozen_reason?: string | null;
  fraud_whitelisted?: boolean;
  risk_score: number;
  risk_level: FraudRiskLevel | string;
  vpn_strikes_7d?: number;
  country_hops_7d?: number;
  reversals_30d?: number;
  shared_ip_count?: number;
  shared_wallet_count?: number;
  reused_proof_count?: number;
  risk_reasons?: string[];
}

export interface GetFraudRiskQueueResponse {
  summary: FraudRiskQueueSummary;
  users: FraudRiskQueueUser[];
}

export interface AppSettingItem {
  key: string;
  value: unknown;
  description?: string | null;
  updated_at?: string;
}

export interface AuditLogEntry {
  id: string;
  actor_id?: string | null;
  admin_id?: string;
  admin_email?: string | null;
  admin_name?: string | null;
  admin_role?: string | null;
  action: string;
  target_type?: string | null;
  target_id?: string | null;
  details?: Record<string, unknown> | unknown;
  ip_address?: string | null;
  created_at: string;
}

export interface PaginatedAuditLogsResponse {
  logs: AuditLogEntry[];
  total: number;
  page: number;
  limit: number;
}

export interface AdminTeamMember {
  id: string;
  email: string;
  full_name?: string | null;
  role: AdminRole;
  status: 'active' | 'suspended';
  created_at?: string;
  last_login_at?: string | null;
}

export interface ApiEnvelopeSuccess<T> {
  success: true;
  data: T;
  timestamp: string;
}

export interface ApiEnvelopeError {
  success: false;
  error: string;
  code: string;
  timestamp: string;
}

export type ApiEnvelope<T> = ApiEnvelopeSuccess<T> | ApiEnvelopeError;

export type SupportMessageStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export interface SupportMessage {
  id: string;
  user_id?: string | null;
  telegram_id?: string | number | null;
  username?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  case_id?: string | null;
  category: string;
  subject: string;
  message: string;
  status: SupportMessageStatus;
  admin_reply?: string | null;
  replied_by?: string | null;
  replied_at?: string | null;
  created_at: string;
  updated_at?: string | null;
  user?: {
    id?: string;
    telegram_id?: string | number | null;
    username?: string | null;
    first_name?: string | null;
    last_name?: string | null;
  } | null;
}

export interface PaginatedSupportMessagesResponse {
  messages: SupportMessage[];
  total: number;
  openCount: number;
  page: number;
  limit: number;
}

// ==========================================
// User Session Revocation
// ==========================================

export interface RevokeUserSessionsResponse {
  message: string;
  token_version: number;
}

// ==========================================
// Advertiser Ecosystem Types
// ==========================================

export type AdvertiserStatus = 'active' | 'suspended' | 'pending_review';

export type AdvertiserCampaignStatus =
  | 'active'
  | 'paused'
  | 'completed'
  | 'cancelled'
  | 'flagged'
  | 'suspended';

export interface AdvertiserAnalytics {
  totalAdvertisers: number;
  activeCampaigns: number;
  unresolvedDiscrepancies: number;
  totalAvailableUsd: number;
  totalReservedUsd: number;
  totalDepositedUsd: number;
  totalSpentUsd: number;
  advertiserFeeRevenueUsd?: number;
  advertiserFeeRefundedUsd?: number;
  advertiserReferralPendingUsd?: number;
  advertiserReferralAvailableUsd?: number;
  advertiserReferralReversedUsd?: number;
  advertiserReferralTotalUsd?: number;
  advertiserNetFeeRevenueUsd?: number;
  stalePendingSubmissions?: number;
  slaHours?: number;
}

export interface AdvertiserWallet {
  id?: string;
  advertiser_id?: string;
  available_balance: number;
  reserved_balance: number;
  total_deposited: number;
  total_spent: number;
  updated_at?: string;
}

export interface AdvertiserRecord {
  id: string;
  telegram_id: string | number;
  username?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  language_code?: string | null;
  referred_by_user_id?: string | null;
  status: AdvertiserStatus;
  fraud_flags?: number | null;
  suspicion_note?: string | null;
  created_at: string;
  last_active_at?: string | null;
  wallet?: AdvertiserWallet | AdvertiserWallet[] | null;
}

export interface PaginatedAdvertisersResponse {
  advertisers: AdvertiserRecord[];
  total: number;
  page: number;
  limit: number;
}

export interface AdvertiserLedgerEntry {
  id: string;
  advertiser_id?: string;
  entry_type?: string;
  type?: string;
  amount: number;
  balance_after?: number | null;
  description?: string | null;
  reference_id?: string | null;
  created_at: string;
}

export type DepositInvoiceStatus =
  | 'created'
  | 'waiting'
  | 'confirming'
  | 'confirmed'
  | 'sending'
  | 'partially_paid'
  | 'overpaid'
  | 'finished'
  | 'expired'
  | 'failed'
  | 'refunded'
  | 'chargeback';

export interface DepositInvoice {
  id: string;
  advertiser_id?: string;
  provider: 'nowpayments' | 'faucetpay' | string;
  external_order_id?: string | null;
  external_payment_id?: string | null;
  external_invoice_id?: string | null;
  expected_asset?: string | null;
  expected_network?: string | null;
  asset?: string | null;
  network?: string | null;
  expected_amount_usd?: number | null;
  received_amount_usd?: number | null;
  credited_amount_usd?: number | null;
  is_credited?: boolean;
  expected_amount_crypto?: number | null;
  received_amount_crypto?: number | null;
  tx_hash?: string | null;
  status: DepositInvoiceStatus | string;
  created_at: string;
  paid_at?: string | null;
  expires_at?: string | null;
  advertiser?: {
    id?: string;
    username?: string | null;
    first_name?: string | null;
    telegram_id?: string | number | null;
  } | null;
}

export interface PaymentReconciliationLog {
  id: string;
  invoice_id?: string | null;
  advertiser_id?: string | null;
  provider?: string | null;
  discrepancy_type: string;
  expected_usd?: number | null;
  received_usd?: number | null;
  credited_usd?: number | null;
  expected_asset?: string | null;
  received_asset?: string | null;
  expected_network?: string | null;
  received_network?: string | null;
  notes?: string | null;
  details?: string | null;
  resolved: boolean;
  policy_action?: string | null;
  resolved_by?: string | null;
  resolved_at?: string | null;
  resolution_note?: string | null;
  created_at: string;
}

export interface AdvertiserCampaignReferralCommission {
  id: string;
  referrer_user_id: string;
  commission_rate: number;
  commission_amount: number;
  payvora_net_revenue: number;
  reversed_amount: number;
  status: 'pending' | 'available' | 'reversed' | string;
  released_at?: string | null;
  reversed_at?: string | null;
  reversal_reason?: string | null;
}

export interface AdvertiserCampaignRecord {
  id: string;
  advertiser_id: string;
  task_id?: string | null;
  title?: string | null;
  category?: string | null;
  billing_model?: 'upfront_fee' | 'legacy_per_completion' | string;
  status: AdvertiserCampaignStatus;
  gross_budget?: number;
  reserved_remaining?: number;
  spent_amount?: number;
  refunded_amount?: number;
  reward_per_worker?: number;
  total_slots?: number;
  platform_fee_rate?: number;
  platform_fee_amount?: number;
  refunded_fee_amount?: number;
  referral_commission_rate?: number;
  referral_commission_amount?: number;
  payvora_net_revenue?: number;
  worker_pool_amount?: number;
  total_budget_usd?: number;
  reserved_usd?: number;
  spent_usd?: number;
  platform_fee_usd?: number;
  reward_per_completion_usd?: number;
  reward_per_completion_coins?: number | null;
  max_completions?: number;
  current_completions?: number;
  flag_reason?: string | null;
  created_at: string;
  updated_at?: string | null;
  advertiser?: {
    id?: string;
    telegram_id?: string | number | null;
    username?: string | null;
    first_name?: string | null;
    referred_by_user_id?: string | null;
    status?: AdvertiserStatus;
  } | null;
  task?: MicroTask | null;
  referral_commission?: AdvertiserCampaignReferralCommission | null;
}

export interface AdvertiserReferralCommissionRecord {
  id: string;
  campaign_id?: string | null;
  advertiser_id?: string | null;
  referrer_user_id: string;
  commission_rate: number;
  commission_amount: number;
  payvora_net_revenue: number;
  reversed_amount: number;
  status: 'pending' | 'available' | 'reversed' | string;
  created_at: string;
  released_at?: string | null;
  reversed_at?: string | null;
  reversal_reason?: string | null;
  campaign?: {
    id?: string;
    title?: string | null;
    status?: string;
    billing_model?: string | null;
    platform_fee_amount?: number | null;
    refunded_fee_amount?: number | null;
  } | null;
  advertiser?: {
    id?: string;
    telegram_id?: string | number | null;
    username?: string | null;
    first_name?: string | null;
  } | null;
  referrer?: {
    id?: string;
    telegram_id?: string | number | null;
    username?: string | null;
    first_name?: string | null;
  } | null;
}

export interface AdvertiserReferralAnalyticsSummary {
  totalCommissionsUsd: number;
  pendingCommissionsUsd: number;
  availableCommissionsUsd: number;
  reversedCommissionsUsd: number;
  grossPlatformFeeUsd: number;
  payvoraNetFeeRevenueUsd: number;
  totalCount?: number;
}

export interface AdvertiserReferralAnalyticsResponse {
  summary: AdvertiserReferralAnalyticsSummary;
  commissions: AdvertiserReferralCommissionRecord[];
}

export interface RefundAdvertiserCampaignFeeResponse {
  success: boolean;
  campaign_id: string;
  refunded_fee_usd: number;
  reversed_referral_commission: number;
  available_balance: number;
  message?: string;
}

export interface AdvertiserNotificationRecord {
  id: string;
  advertiser_id?: string;
  event_key?: string | null;
  type?: string | null;
  title?: string | null;
  message_preview?: string | null;
  message?: string | null;
  error_message?: string | null;
  delivered?: boolean;
  created_at: string;
}

export interface AdvertiserDetailsResponse {
  advertiser: AdvertiserRecord;
  wallet: AdvertiserWallet | null;
  ledger: AdvertiserLedgerEntry[];
  invoices: DepositInvoice[];
  campaigns: AdvertiserCampaignRecord[];
  notifications: AdvertiserNotificationRecord[];
  referralCommissions?: AdvertiserReferralCommissionRecord[];
}

export interface AdvertiserReviewLog {
  id: string;
  submission_id?: string | null;
  campaign_id?: string | null;
  advertiser_id?: string | null;
  decision: string;
  reviewer_type?: 'advertiser' | 'system_sla' | string;
  reason?: string | null;
  created_at: string;
}

export interface AdvertiserSubmissionRecord {
  id: string;
  task_id: string;
  user_id: string;
  status: 'pending' | 'approved' | 'rejected' | string;
  proof_text?: string | null;
  proof_data?: string | null;
  proof_url?: string | null;
  proof_signed_url?: string | null;
  proof_hash?: string | null;
  is_duplicate_proof?: boolean;
  duplicate_hash_count?: number;
  hours_pending?: number;
  sla_remaining_hours?: number;
  sla_overdue?: boolean;
  submitted_at?: string;
  created_at?: string;
  reviewed_at?: string | null;
  task?: (MicroTask & { advertiser?: { id?: string; username?: string | null; telegram_id?: string | number | null } | null }) | null;
  user?: {
    id?: string;
    username?: string | null;
    first_name?: string | null;
    telegram_id?: string | number | null;
  } | null;
  advertiser?: {
    id?: string;
    username?: string | null;
    first_name?: string | null;
    telegram_id?: string | number | null;
  } | null;
}

export interface PaymentWebhookLog {
  id: string;
  provider: string;
  event_type?: string | null;
  external_id?: string | null;
  signature_valid: boolean | null;
  http_status?: number | null;
  verification_error?: string | null;
  ip_address?: string | null;
  payload_hash?: string | null;
  created_at: string;
}

// ==========================================
// Fraud Radar & IP Cache Types
// ==========================================

export interface FraudClusterUser {
  id: string;
  username?: string | null;
  first_name?: string | null;
  telegram_id?: string | number | null;
  status?: string | null;
  wallet_balance?: number | null;
  last_country_code?: string | null;
}

export interface SharedWalletCluster {
  wallet_address: string;
  user_count: number;
  total_amount_usd: number;
  users: FraudClusterUser[];
}

export interface SharedIpCluster {
  ip_hash: string;
  user_count: number;
  last_seen_at: string;
  users: FraudClusterUser[];
}

export type CollusionType =
  | 'same_telegram_id'
  | 'referrer_self_task'
  | 'concentrated_activity'
  | string;

export interface AdvertiserWorkerCollusionRecord {
  advertiser_id: string;
  advertiser_telegram_id?: string | number | null;
  advertiser_username?: string | null;
  worker_id: string;
  worker_telegram_id?: string | number | null;
  worker_username?: string | null;
  worker_status?: string | null;
  collusion_type: CollusionType;
  submission_count: number;
  total_earned_usd: number;
}

export interface HighRejectionAdvertiser {
  advertiser_id: string;
  telegram_id?: string | number | null;
  username?: string | null;
  first_name?: string | null;
  status?: string | null;
  fraud_flags: number;
  total_reviewed: number;
  rejected_count: number;
  rejection_rate_percent: number;
}

export interface SuspiciousWorkerRecord {
  user_id: string;
  telegram_id?: string | number | null;
  username?: string | null;
  first_name?: string | null;
  status?: string | null;
  wallet_balance?: number | null;
  rejected_total: number;
  submitted_24h: number;
  vpn_blocks_7d: number;
}

export interface SuspiciousWorkUrlRecord {
  task_id: string;
  title: string;
  source_type?: string | null;
  advertiser_id?: string | null;
  target_url: string;
  reward: number;
  reward_coins?: number | null;
  status: string;
  risk_reason: 'raw_ip_url' | 'url_shortener' | string;
  created_at: string;
}

export interface ReusedProofCluster {
  proof_hash: string;
  user_count: number;
  submission_count: number;
  users: FraudClusterUser[];
}

export interface FlaggedIpCacheEntry {
  ip_hash: string;
  risk_score: number;
  country_code?: string | null;
  provider?: string | null;
  reason?: string | null;
  expires_at: string;
}

export interface FraudRadarResponse {
  sharedWallets: SharedWalletCluster[];
  sharedIpUsers?: SharedIpCluster[];
  advertiserWorkerCollusion?: AdvertiserWorkerCollusionRecord[];
  highRejectionAdvertisers?: HighRejectionAdvertiser[];
  suspiciousWorkers?: SuspiciousWorkerRecord[];
  suspiciousWorkUrls?: SuspiciousWorkUrlRecord[];
  reusedProofs: ReusedProofCluster[];
  flaggedAdvertisers: AdvertiserRecord[];
  flaggedIpCache: FlaggedIpCacheEntry[];
}

export interface SuspendFraudClusterResponse {
  suspendedCount: number;
  message?: string;
}

export interface CascadeFreezeAdvertiserResponse {
  advertiser?: AdvertiserRecord;
  frozen?: boolean;
  pausedCampaignsCount?: number;
  suspendedCampaignsCount?: number;
  linkedUserSuspended?: boolean;
  message?: string;
}

export interface ClearIpRiskCacheResponse {
  deletedCount?: number;
  message?: string;
}

export type AdminReportType =
  | 'withdrawals'
  | 'transactions'
  | 'advertiser_ledger'
  | 'audit_logs'
  | 'fraud_intelligence';

export interface ExportAdminReportResponse {
  reportType?: AdminReportType | string;
  exportedAt?: string;
  generatedAt?: string;
  count?: number;
  rows?: Record<string, unknown>[];
  intelligence?: Record<string, unknown>;
  csv?: string;
  data?: unknown;
  summary?: unknown;
  [key: string]: unknown;
}

export interface AdjustAdvertiserBalanceResponse {
  success?: boolean;
  available_balance?: number;
  wallet?: AdvertiserWallet;
  ledgerEntry?: AdvertiserLedgerEntry;
  message?: string;
}

export interface OverrideAdvertiserSubmissionResponse {
  success?: boolean;
  submission?: AdvertiserSubmissionRecord;
  review?: AdvertiserReviewLog;
  message?: string;
}

export interface BatchRejectSkippedItem {
  id: string;
  reason: string;
}

export interface BatchRejectSubmissionsResponse {
  rejectedCount: number;
  rejectedIds: string[];
  skippedCount: number;
  skipped: BatchRejectSkippedItem[];
}

export interface UserChannelVerificationResult {
  isMember: boolean;
  status?: string;
  error?: string;
}

export interface UserTaskChannelVerificationItem {
  submissionId: string;
  taskId: string;
  taskTitle: string;
  chatId: string;
  submittedAt: string;
  isMember: boolean;
  status?: string;
  error?: string;
}

export interface VerifyUserChannelStatusResponse {
  userId: string;
  telegramId: number | string;
  requiredChannel: UserChannelVerificationResult;
  taskChannels: UserTaskChannelVerificationItem[];
  checkedAt: string;
}

// ==========================================
// Entity Traceability & Admin Notes Types
// ==========================================

export type EntityTargetType = 'user' | 'advertiser' | 'campaign' | 'task';

export type EntityTimelineSource =
  | 'audit'
  | 'transaction'
  | 'withdrawal'
  | 'submission'
  | 'ledger'
  | 'deposit'
  | 'campaign'
  | 'review'
  | 'admin_note';

export interface EntityTimelineEvent {
  source: EntityTimelineSource | string;
  event: string;
  meta: Record<string, unknown> | null;
  ip: string | null;
  created_at: string;
}

export interface EntityTimelineResponse {
  targetType: EntityTargetType | string;
  targetId: string;
  events: EntityTimelineEvent[];
}

export interface AdminNoteRecord {
  id: string;
  target_type?: EntityTargetType | string;
  target_id?: string;
  note: string;
  severity?: string | null;
  is_strike?: boolean | null;
  admin_id?: string | null;
  admin_email?: string | null;
  admin_name?: string | null;
  created_at: string;
}

export interface AdminNotesResponse {
  notes: AdminNoteRecord[];
}

export interface AddAdminNoteResponse {
  note?: AdminNoteRecord;
  message?: string;
}

// ==========================================
// Admin Broadcast Types
// ==========================================

export type BroadcastTarget = 'all_users' | 'specific_user' | 'all_advertisers';

export interface SendAdminBroadcastResponse {
  totalTargeted: number;
  notificationsStored: number;
  telegramDelivered: number;
}

// ==========================================
// System Health & Webhook Probe Types
// ==========================================

export interface TelegramBotHealthStatus {
  botTokenConfigured: boolean;
  webhookSecretConfigured: boolean;
}

export interface AntiFraudHealthStatus {
  proxycheckConfigured: boolean;
  ipapiConfigured: boolean;
  anyConfigured: boolean;
}

export interface SecurityAndCronHealthStatus {
  syncCronSecretConfigured: boolean;
  customJwtSecretConfigured: boolean;
  adminAllowedOriginsConfigured: boolean;
}

export interface PaymentGatewayHealthStatus {
  configured?: boolean;
  enabled?: boolean;
  apiKeyConfigured?: boolean;
  ipnSecretConfigured?: boolean;
  apiUrlConfigured?: boolean;
  merchantUsernameConfigured?: boolean;
  merchantApiKeyConfigured?: boolean;
}

export interface SystemHealthIntegrations {
  telegramWorkerBot: boolean | TelegramBotHealthStatus;
  telegramAdvertiserBot: boolean | TelegramBotHealthStatus;
  nowpayments: boolean | PaymentGatewayHealthStatus;
  faucetpay: boolean | PaymentGatewayHealthStatus;
  antiFraud: boolean | AntiFraudHealthStatus;
  securityAndCron: boolean | SecurityAndCronHealthStatus;
}

export interface TelegramWebhookProbe {
  ok: boolean;
  webhookHost?: string | null;
  pendingUpdateCount?: number | null;
  lastErrorMessage?: string | null;
}

export interface SystemHealthResponse {
  integrations: SystemHealthIntegrations;
  webhooks?: {
    workerBot?: TelegramWebhookProbe | null;
    advertiserBot?: TelegramWebhookProbe | null;
  } | null;
  checkedAt?: string;
}

// ==========================================
// Advertiser Deposit Gateways Settings
// ==========================================

export interface AdvertiserDepositConfig {
  enable_nowpayments_deposit: boolean;
  enable_faucetpay_deposit: boolean;
  min_deposit_usd: number;
  max_deposit_usd: number;
  platform_fee_percent: number;
  sla_auto_approve_hours: number;
  support_handle: string;
}

export interface NowpaymentsProviderStatus {
  enabled: boolean;
  apiKeyConfigured: boolean;
  ipnSecretConfigured: boolean;
  apiUrlConfigured: boolean;
}

export interface FaucetpayProviderStatus {
  enabled: boolean;
  merchantUsernameConfigured: boolean;
  merchantApiKeyConfigured: boolean;
  ipnSecretConfigured: boolean;
}

export interface AdvertiserDepositProvidersStatus {
  nowpayments: NowpaymentsProviderStatus;
  faucetpay: FaucetpayProviderStatus;
}

export interface AdvertiserDepositSettingsResponse {
  config: AdvertiserDepositConfig;
  providers: AdvertiserDepositProvidersStatus;
  updatedAt: string | null;
}

export interface UpdateAdvertiserDepositSettingsResponse {
  config: AdvertiserDepositConfig;
  message: string;
}
