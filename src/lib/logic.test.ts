import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccessRoute,
  canModifyAdmin,
  getVisibleAdvertiserTabs,
  hasPermission,
  ROLE_PERMISSION_MATRIX,
} from './rbac';
import {
  ALLOWED_SETTING_KEYS,
  buildCpaPostbackTemplateUrl,
  buildCsvContent,
  calculateCampaignUnitEconomicsPreview,
  coinsToUsd,
  computePlatformSolvency,
  DEFAULT_ANTI_FRAUD_CONFIG,
  DEFAULT_OFFERWALL_COMMISSION_CONFIG,
  escapeCsvCell,
  formatAmountByUnit,
  formatCoins,
  formatLedgerEntryLabel,
  formatMicroUsd,
  formatServerReportToCsv,
  formatUsd,
  formatUsdAsCoins,
  generateIdempotencyKey,
  getAdvertiserWalletMetrics,
  getFraudFlagCount,
  getTaskCompletedCount,
  getTaskRewardCoins,
  isAdvertiserTask,
  isFutureTimestamp,
  isImageUrl,
  isRejectedTelegramEmail,
  MAX_BATCH_REJECT_IDS,
  MAX_TELEGRAM_ALERT_CHAT_IDS,
  normalizeAllowedDevices,
  normalizeAntiFraudConfig,
  normalizeCpaNetwork,
  normalizeGatewayHealth,
  normalizeTaskCategory,
  parseAllowedCountriesInput,
  parseAutoTelegramProof,
  parseEffectiveIdleTimeoutMinutes,
  parseJobLengthMinutes,
  parseTelegramAlertChatIdsInput,
  StructuredApiError,
  TASK_CATEGORIES,
  toggleAllowedDeviceSelection,
  unwrapAdminApiResponse,
  usdToCoins,
  validateAdminSessionPolicy,
  validateAdvertiserBalanceAdjustment,
  validateAdvertiserBillingConfig,
  validateAntiFraudConfig,
  validateBalanceAdjustment,
  validateBatchRejectSelection,
  validateOfferwallCommissionConfig,
  validatePayoutConfig,
  validateRejectReason,
  validateTelegramAlertChatIds,
  validateTelegramChatId,
} from './formatters';

test('RBAC: super_admin has all permissions including manage_admins', () => {
  assert.equal(hasPermission('super_admin', 'manage_admins'), true);
  assert.equal(hasPermission('super_admin', 'manage_withdrawals'), true);
  assert.equal(hasPermission('admin', 'manage_admins'), false);
  assert.equal(hasPermission('admin', 'manage_settings'), true);
});

test('RBAC: finance_admin and moderator permissions match specification', () => {
  assert.equal(hasPermission('finance_admin', 'manage_withdrawals'), true);
  assert.equal(hasPermission('finance_admin', 'manage_balances'), true);
  assert.equal(hasPermission('finance_admin', 'manage_tasks'), false);
  assert.equal(hasPermission('moderator', 'review_submissions'), true);
  assert.equal(hasPermission('moderator', 'manage_withdrawals'), false);
  assert.equal(hasPermission('moderator', 'view_transactions'), false);
  assert.equal(hasPermission('finance', 'manage_balances'), false);
  assert.equal(hasPermission('support', 'manage_users'), false);
  assert.equal(hasPermission('support', 'review_submissions'), false);
  assert.equal(hasPermission('support', 'manage_tasks'), false);
  assert.equal(hasPermission('support', 'manage_support'), true);
  assert.equal(hasPermission('support', 'manage_balances'), false);
  assert.equal(hasPermission('support', 'view_transactions'), false);
  assert.equal(hasPermission('finance_admin', 'view_transactions'), true);
  assert.ok(ROLE_PERMISSION_MATRIX.finance.includes('view_audit_logs'));
});

test('RBAC: route guards block unauthorized roles', () => {
  assert.equal(canAccessRoute('super_admin', '/admins'), true);
  assert.equal(canAccessRoute('admin', '/admins'), false);
  assert.equal(canAccessRoute('finance', '/withdrawals'), true);
  assert.equal(canAccessRoute('finance', '/tasks'), false);
  assert.equal(canAccessRoute('moderator', '/security'), false);

  assert.equal(canAccessRoute('super_admin', '/support'), true);
  assert.equal(canAccessRoute('admin', '/support'), true);
  assert.equal(canAccessRoute('moderator', '/support'), true);
  assert.equal(canAccessRoute('support', '/support'), true);
  assert.equal(canAccessRoute('finance', '/support'), false);
  assert.equal(canAccessRoute('finance_admin', '/support'), false);

  assert.equal(canAccessRoute('super_admin', '/transactions'), true);
  assert.equal(canAccessRoute('admin', '/transactions'), true);
  assert.equal(canAccessRoute('finance', '/transactions'), true);
  assert.equal(canAccessRoute('finance_admin', '/transactions'), true);
  assert.equal(canAccessRoute('moderator', '/transactions'), false);
  assert.equal(canAccessRoute('support', '/transactions'), false);
});

test('RBAC: prevents self-demotion and self-suspension for super_admin', () => {
  const me = { id: 'adm-1', email: 'root@payvora.io', role: 'super_admin' as const };
  assert.equal(
    canModifyAdmin(me, { id: 'adm-1', email: 'root@payvora.io' }, 'admin', 'active').allowed,
    false,
  );
  assert.equal(
    canModifyAdmin(me, { id: 'adm-1', email: 'root@payvora.io' }, 'super_admin', 'suspended')
      .allowed,
    false,
  );
  assert.equal(
    canModifyAdmin(me, { id: 'adm-2', email: 'ops@payvora.io' }, 'admin', 'active').allowed,
    true,
  );
});

test('API envelope unwrapping returns data on success and throws StructuredApiError on failure', () => {
  const ok = unwrapAdminApiResponse({
    success: true,
    data: { totalUsers: 42 },
    timestamp: '2026-11-19T00:00:00Z',
  });
  assert.deepEqual(ok, { totalUsers: 42 });

  assert.throws(
    () =>
      unwrapAdminApiResponse(
        {
          success: false,
          error: 'Not an active administrator',
          code: 'FORBIDDEN_INACTIVE_ADMIN',
          timestamp: '2026-11-19T00:00:00Z',
        },
        403,
      ),
    (err: unknown) => {
      assert.ok(err instanceof StructuredApiError);
      assert.equal(err.code, 'FORBIDDEN_INACTIVE_ADMIN');
      assert.equal(err.status, 403);
      assert.equal(err.message, 'Not an active administrator');
      return true;
    },
  );
});

test('Validation: rejects @telegram.local emails and validates reject reasons & balances', () => {
  assert.equal(isRejectedTelegramEmail('123456@telegram.local'), true);
  assert.equal(isRejectedTelegramEmail('USER@TELEGRAM.LOCAL '), true);
  assert.equal(isRejectedTelegramEmail('admin@payvora.io'), false);

  assert.equal(validateRejectReason('ab').valid, false);
  assert.equal(validateRejectReason('Invalid TRC20 wallet').valid, true);

  assert.equal(validateBalanceAdjustment('0', 'Bonus').valid, false);
  assert.equal(validateBalanceAdjustment('-5', 'Bonus').valid, false);
  assert.equal(validateBalanceAdjustment('12.50', 'ok').valid, false);
  assert.deepEqual(validateBalanceAdjustment('12.50', 'Manual dispute credit'), {
    valid: true,
    amount: 12.5,
  });
  assert.deepEqual(validateBalanceAdjustment('0.001', 'Micro-task payout credit'), {
    valid: true,
    amount: 0.001,
  });
});

test('Idempotency key and image detection behave deterministically', () => {
  const key = generateIdempotencyKey('bal');
  assert.ok(key.length >= 8);
  assert.ok(key.startsWith('bal-'));

  assert.equal(isImageUrl('https://cdn.example.com/proof.png?token=abc'), true);
  assert.equal(
    isImageUrl('https://ovrjbuwfmfjcrhwmrrba.supabase.co/storage/v1/object/sign/proofs/abc?token=xyz'),
    true,
  );
  assert.equal(isImageUrl('javascript:alert(1)'), false);
  assert.equal(isImageUrl('https://example.com/task-link'), false);

  assert.equal(formatUsd(1250.5), '$1,250.50');
  assert.equal(formatUsd(0.001), '$0.001');
  assert.equal(formatUsd(0.0015), '$0.0015');
});

test('Micro-task current_completions fallback prefers current_completions over completions_count', () => {
  assert.equal(getTaskCompletedCount({ current_completions: 18, completions_count: 12 }), 18);
  assert.equal(getTaskCompletedCount({ current_completions: 0, completions_count: 5 }), 0);
  assert.equal(getTaskCompletedCount({ completions_count: 9 }), 9);
  assert.equal(getTaskCompletedCount({}), 0);
});

test('auto_telegram_join chat ID validation accepts @username and -100... IDs, rejects private invite links', () => {
  assert.deepEqual(validateTelegramChatId('@PayvoraCommunity'), {
    valid: true,
    normalized: '@PayvoraCommunity',
  });
  assert.deepEqual(validateTelegramChatId(' -1001234567890 '), {
    valid: true,
    normalized: '-1001234567890',
  });

  const privateInvite = validateTelegramChatId('https://t.me/+AbCdEf123456');
  assert.equal(privateInvite.valid, false);
  assert.match(privateInvite.error ?? '', /-100/);

  const joinchatInvite = validateTelegramChatId('t.me/joinchat/AAAAAE');
  assert.equal(joinchatInvite.valid, false);
  assert.equal(validateTelegramChatId('').valid, false);
  assert.equal(validateTelegramChatId('invalid-channel').valid, false);
});

test('Job length parser and auto_telegram_join proof parser extract structured metadata', () => {
  assert.equal(parseJobLengthMinutes('2 mins'), 2);
  assert.equal(parseJobLengthMinutes('15'), 15);
  assert.equal(parseJobLengthMinutes(5), 5);
  assert.equal(parseJobLengthMinutes(''), undefined);

  assert.deepEqual(parseAutoTelegramProof('Uploaded screenshot'), { isAuto: false });
  const parsed = parseAutoTelegramProof('auto_telegram_join:@PayvoraCommunity:member');
  assert.equal(parsed.isAuto, true);
  assert.equal(parsed.chatId, '@PayvoraCommunity');
  assert.equal(parsed.memberStatus, 'member');

  const parsedKv = parseAutoTelegramProof('auto_telegram_join:chat=-1001234567890|status=administrator');
  assert.equal(parsedKv.isAuto, true);
  assert.equal(parsedKv.chatId, '-1001234567890');
  assert.equal(parsedKv.memberStatus, 'administrator');
});

import {
  buildActivitySeriesFromDaily,
  buildDailyActivitySeries,
  buildSmoothSvgPath,
  getTransactionBadgeMeta,
} from './activityChart';

test('Activity chart aggregates credits vs payouts accurately across 7D window', () => {
  const refNow = new Date('2026-11-21T12:00:00Z');
  const summary = buildDailyActivitySeries(
    [
      {
        id: 'tx-1',
        type: 'withdrawal',
        amount: -50,
        created_at: '2026-11-21T10:00:00Z',
      },
      {
        id: 'tx-2',
        type: 'task_reward',
        amount: 12.5,
        created_at: '2026-11-21T08:00:00Z',
      },
      {
        id: 'tx-3',
        type: 'offer_reward',
        amount: 25,
        created_at: '2026-11-19T14:00:00Z',
      },
      {
        id: 'tx-old',
        type: 'task_reward',
        amount: 100,
        created_at: '2026-10-01T14:00:00Z',
      },
    ],
    '7D',
    refNow,
  );

  assert.equal(summary.points.length, 7);
  assert.equal(summary.hasAnyActivity, true);
  assert.equal(summary.totalRevenue, 37.5);
  assert.equal(summary.totalPayouts, 50);
  assert.equal(summary.maxValue, 50);

  const nov21 = summary.points[6];
  assert.equal(nov21.dateKey, '2026-11-21');
  assert.equal(nov21.revenue, 12.5);
  assert.equal(nov21.payouts, 50);
});

test('SVG path generator and transaction badge classifier produce deterministic outputs', () => {
  const path = buildSmoothSvgPath([
    { x: 0, y: 100 },
    { x: 50, y: 40 },
    { x: 100, y: 20 },
  ]);
  assert.ok(path.startsWith('M 0.00 100.00 C'));

  assert.deepEqual(getTransactionBadgeMeta('withdrawal', -50), {
    label: 'Withdrawal',
    tone: 'blue',
    isOutflow: true,
  });
  assert.deepEqual(getTransactionBadgeMeta('task_reward', 1.2), {
    label: 'Task Reward',
    tone: 'emerald',
    isOutflow: false,
  });
  assert.deepEqual(getTransactionBadgeMeta('offer_reward', 2.5), {
    label: 'Offer Reward',
    tone: 'violet',
    isOutflow: false,
  });
});

test('Activity chart preserves 4-decimal precision for micro-task credits and fractional payouts', () => {
  const refNow = new Date('2026-11-29T12:00:00Z');
  const summary = buildDailyActivitySeries(
    [
      { id: 't1', type: 'task_reward', amount: 0.001, created_at: '2026-11-29T08:00:00Z' },
      { id: 't2', type: 'offer_reward', amount: 0.0025, created_at: '2026-11-29T09:00:00Z' },
      { id: 'w1', type: 'withdrawal', amount: -1.005, created_at: '2026-11-29T10:00:00Z' },
    ],
    '7D',
    refNow,
  );

  assert.equal(summary.totalRevenue, 0.0035);
  assert.equal(summary.totalPayouts, 1.005);
  const today = summary.points[6];
  assert.equal(today.revenue, 0.0035);
  assert.equal(today.payouts, 1.005);
});

test('Task category normalization and Allowed Countries geo parser match Mini App contract', () => {
  assert.equal(normalizeTaskCategory('social'), 'Social');
  assert.equal(normalizeTaskCategory('Sign Up'), 'Sign Up');
  assert.equal(normalizeTaskCategory('sign_up'), 'Sign Up');
  assert.equal(normalizeTaskCategory('reviews'), 'Reviews');
  assert.equal(normalizeTaskCategory('apps'), 'Apps');
  assert.equal(normalizeTaskCategory('unknown_cat'), 'Other');

  assert.deepEqual(parseAllowedCountriesInput(''), {
    valid: true,
    countries: ['International'],
  });
  assert.deepEqual(parseAllowedCountriesInput('international'), {
    valid: true,
    countries: ['International'],
  });
  assert.deepEqual(parseAllowedCountriesInput('us, gb, ca, de, US'), {
    valid: true,
    countries: ['US', 'GB', 'CA', 'DE'],
  });
  assert.equal(parseAllowedCountriesInput('USA, GB').valid, false);
  assert.equal(parseAllowedCountriesInput('International, US').valid, false);
});

test('buildActivitySeriesFromDaily maps backend 14-day dailySeries directly with 4-decimal precision', () => {
  const series = buildActivitySeriesFromDaily(
    [
      { date: '2026-12-01', credits: 12.3456, payouts: 4.5, volume: 16.8456, count: 5 },
      { date: '2026-11-30', credits: 0.001, payouts: 1.005, volume: 1.006, count: 2 },
    ],
    '14D',
  );
  assert.equal(series.points.length, 2);
  assert.equal(series.points[0].dateKey, '2026-11-30');
  assert.equal(series.points[1].dateKey, '2026-12-01');
  assert.equal(series.totalRevenue, 12.3466);
  assert.equal(series.totalPayouts, 5.505);
  assert.equal(series.hasAnyActivity, true);
});

test('Coins helpers convert between USD and Coins accurately at 1,000 Coins = $1 USD', () => {
  assert.equal(usdToCoins(0.001), 1);
  assert.equal(usdToCoins(0.25), 250);
  assert.equal(usdToCoins('1.5'), 1500);
  assert.equal(usdToCoins(null), 0);

  assert.equal(coinsToUsd(1), 0.001);
  assert.equal(coinsToUsd(250), 0.25);
  assert.equal(coinsToUsd('1250'), 1.25);
  assert.equal(coinsToUsd(undefined), 0);

  assert.equal(formatCoins(250), '250 Coins');
  assert.equal(formatCoins(12500), '12,500 Coins');
  assert.equal(formatUsdAsCoins(0.05), '50 Coins');

  assert.equal(getTaskRewardCoins({ reward_coins: 350, reward: 0.25 }), 350);
  assert.equal(getTaskRewardCoins({ reward_coins: null, reward: 0.25 }), 250);
  assert.equal(getTaskRewardCoins({ reward: '0.001' }), 1);
  assert.equal(getTaskRewardCoins({}), 0);
});

test('Advertiser escrow task helpers detect source_type and normalize wallet arrays safely', () => {
  assert.equal(isAdvertiserTask({ source_type: 'advertiser' }), true);
  assert.equal(isAdvertiserTask({ source_type: ' ADVERTISER ' }), true);
  assert.equal(isAdvertiserTask({ source_type: 'platform' }), false);
  assert.equal(isAdvertiserTask({ source_type: 'admin' }), false);
  assert.equal(isAdvertiserTask({}), false);
  assert.equal(isAdvertiserTask(null), false);

  assert.deepEqual(
    getAdvertiserWalletMetrics({
      available_balance: 15.5,
      reserved_balance: 40,
      total_deposited: 100,
      total_spent: 44.5,
    }),
    {
      available_balance: 15.5,
      reserved_balance: 40,
      total_deposited: 100,
      total_spent: 44.5,
    },
  );

  assert.deepEqual(
    getAdvertiserWalletMetrics([
      {
        available_balance: 10.25,
        reserved_balance: 25,
        total_deposited: 50,
        total_spent: 14.75,
      },
    ]),
    {
      available_balance: 10.25,
      reserved_balance: 25,
      total_deposited: 50,
      total_spent: 14.75,
    },
  );

  assert.deepEqual(getAdvertiserWalletMetrics(null), {
    available_balance: 0,
    reserved_balance: 0,
    total_deposited: 0,
    total_spent: 0,
  });
});

test('RBAC: /advertisers route and tab visibility strictly enforce role permissions', () => {
  assert.equal(canAccessRoute('super_admin', '/advertisers'), true);
  assert.equal(canAccessRoute('admin', '/advertisers'), true);
  assert.equal(canAccessRoute('finance_admin', '/advertisers'), true);
  assert.equal(canAccessRoute('moderator', '/advertisers'), true);
  assert.equal(canAccessRoute('support', '/advertisers'), false);
  assert.equal(canAccessRoute(null, '/advertisers'), false);

  assert.deepEqual(getVisibleAdvertiserTabs('super_admin'), [
    'advertisers',
    'campaigns',
    'deposits',
    'submissions',
    'webhooks',
    'referrals',
  ]);
  assert.deepEqual(getVisibleAdvertiserTabs('admin'), [
    'advertisers',
    'campaigns',
    'deposits',
    'submissions',
    'webhooks',
    'referrals',
  ]);
  assert.deepEqual(getVisibleAdvertiserTabs('finance_admin'), ['deposits', 'webhooks', 'referrals']);
  assert.deepEqual(getVisibleAdvertiserTabs('finance'), ['deposits', 'webhooks', 'referrals']);
  assert.deepEqual(getVisibleAdvertiserTabs('moderator'), [
    'advertisers',
    'campaigns',
    'submissions',
  ]);
  assert.deepEqual(getVisibleAdvertiserTabs('support'), []);
  assert.deepEqual(getVisibleAdvertiserTabs(undefined), []);
});

test('CSV formula neutralization prefixes dangerous starting characters and quotes commas/newlines', () => {
  assert.equal(escapeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(escapeCsvCell('+123456'), "'+123456");
  assert.equal(escapeCsvCell('-SUM(A1:A2)'), "'-SUM(A1:A2)");
  assert.equal(escapeCsvCell('@malicious'), "'@malicious");
  assert.equal(escapeCsvCell('\t=1+1'), "'\t=1+1");
  assert.equal(escapeCsvCell('  =HYPERLINK("https://evil.test")'), `"'  =HYPERLINK(""https://evil.test"")"`);
  assert.equal(escapeCsvCell('safe, value'), '"safe, value"');

  const csv = buildCsvContent(['User', 'Amount'], [['=1+1', 12.5]]);
  assert.equal(csv, "User,Amount\n'=1+1,12.5");
});

test('Fraud flag counter handles integer fraud_flags, numeric strings, and null safely', () => {
  assert.equal(getFraudFlagCount(0), 0);
  assert.equal(getFraudFlagCount(3), 3);
  assert.equal(getFraudFlagCount('2'), 2);
  assert.equal(getFraudFlagCount(-1), 0);
  assert.equal(getFraudFlagCount(null), 0);
  assert.equal(getFraudFlagCount(undefined), 0);
});

test('formatAmountByUnit renders USD or Coins cleanly at 1,000 Coins = $1 USD', () => {
  assert.equal(formatAmountByUnit(1.25, 'usd'), '$1.25');
  assert.equal(formatAmountByUnit(1.25, 'coins'), '1,250 Coins');
  assert.equal(formatAmountByUnit(0.005, 'coins'), '5 Coins');
});

test('normalizeGatewayHealth handles boolean and object gateway health payloads accurately', () => {
  assert.deepEqual(normalizeGatewayHealth(true), { configured: true });
  assert.deepEqual(normalizeGatewayHealth(false), { configured: false });
  assert.deepEqual(normalizeGatewayHealth({ configured: true, enabled: false }), {
    configured: true,
    enabled: false,
  });
  assert.deepEqual(
    normalizeGatewayHealth({
      apiKeyConfigured: true,
      ipnSecretConfigured: true,
      enabled: true,
    }),
    { configured: true, enabled: true },
  );
  assert.deepEqual(
    normalizeGatewayHealth({
      merchantUsernameConfigured: true,
      merchantApiKeyConfigured: false,
      ipnSecretConfigured: true,
      enabled: false,
    }),
    { configured: false, enabled: false },
  );
  assert.deepEqual(normalizeGatewayHealth(undefined), { configured: false });
});

test('normalizeGatewayHealth handles nested Telegram bot, antiFraud, securityAndCron, and NOWPayments objects', () => {
  assert.deepEqual(
    normalizeGatewayHealth({ botTokenConfigured: true, webhookSecretConfigured: true }),
    { configured: true },
  );
  assert.deepEqual(
    normalizeGatewayHealth({ botTokenConfigured: true, webhookSecretConfigured: false }),
    { configured: false, partial: true, missingHints: ['Webhook Secret'] },
  );
  assert.deepEqual(
    normalizeGatewayHealth({ botTokenConfigured: false, webhookSecretConfigured: false }),
    { configured: false, missingHints: ['Bot Token', 'Webhook Secret'] },
  );

  assert.deepEqual(
    normalizeGatewayHealth({
      proxycheckConfigured: true,
      ipapiConfigured: false,
      anyConfigured: true,
    }),
    { configured: true },
  );
  assert.deepEqual(
    normalizeGatewayHealth({
      proxycheckConfigured: false,
      ipapiConfigured: false,
      anyConfigured: false,
    }),
    { configured: false, missingHints: ['ProxyCheck / IPAPI'] },
  );

  assert.deepEqual(
    normalizeGatewayHealth({
      syncCronSecretConfigured: true,
      customJwtSecretConfigured: true,
      adminAllowedOriginsConfigured: true,
    }),
    { configured: true },
  );
  assert.deepEqual(
    normalizeGatewayHealth({
      syncCronSecretConfigured: true,
      customJwtSecretConfigured: true,
      adminAllowedOriginsConfigured: false,
    }),
    { configured: false, partial: true, missingHints: ['Allowed Origins'] },
  );
  assert.deepEqual(
    normalizeGatewayHealth({
      syncCronSecretConfigured: false,
      customJwtSecretConfigured: false,
      adminAllowedOriginsConfigured: false,
    }),
    {
      configured: false,
      missingHints: ['Cron Secret', 'JWT Secret', 'Allowed Origins'],
    },
  );

  assert.deepEqual(
    normalizeGatewayHealth({
      apiKeyConfigured: true,
      ipnSecretConfigured: true,
      apiUrlConfigured: false,
      enabled: true,
    }),
    {
      configured: true,
      partial: true,
      enabled: true,
      missingHints: ['API URL'],
    },
  );
});

test('Micro-USD formatters preserve up to 8 decimal places without rounding to $0.00', () => {
  assert.equal(formatUsd(0.025), '$0.025');
  assert.equal(formatMicroUsd(0.0025), '$0.0025');
  assert.equal(formatMicroUsd(0.0225), '$0.0225');
  assert.equal(formatMicroUsd(0.00275), '$0.00275');
  assert.equal(formatMicroUsd(0.00001234, 8), '$0.00001234');
});

test('Ledger entry labels and transaction badge classifier handle advertiser referral & fee refund types', () => {
  assert.equal(formatLedgerEntryLabel('fee_charge'), 'Upfront Platform Fee');
  assert.equal(formatLedgerEntryLabel('fee_refund'), 'Platform Fee Refund');
  assert.equal(formatLedgerEntryLabel('campaign_reserve'), 'Campaign Escrow Reserve');

  assert.deepEqual(getTransactionBadgeMeta('advertiser_referral_commission', 0.0025), {
    label: 'Advertiser Referral',
    tone: 'emerald',
    isOutflow: false,
  });
  assert.deepEqual(getTransactionBadgeMeta('advertiser_referral_reversal', -0.0012), {
    label: 'Referral Reversal',
    tone: 'slate',
    isOutflow: true,
  });
  assert.deepEqual(getTransactionBadgeMeta('fee_refund', 0.025), {
    label: 'Fee Refund',
    tone: 'blue',
    isOutflow: false,
  });
});

test('Advertiser billing config validator enforces min_task_slots >= 10 and min_task_reward_usd >= $0.05', () => {
  const slotsFail = validateAdvertiserBillingConfig({
    min_task_slots: 9,
    max_task_slots: 10000,
    min_task_reward_usd: 0.05,
    max_task_reward_usd: 50,
    platform_fee_percent: 5,
    advertiser_referral_commission_percent: 10,
    sla_auto_approve_hours: 72,
  });
  assert.equal(slotsFail.valid, false);
  assert.equal(slotsFail.code, 'MIN_SLOTS_VIOLATION');

  const rewardFail = validateAdvertiserBillingConfig({
    min_task_slots: 10,
    max_task_slots: 10000,
    min_task_reward_usd: 0.04,
    max_task_reward_usd: 50,
    platform_fee_percent: 5,
    advertiser_referral_commission_percent: 10,
    sla_auto_approve_hours: 72,
  });
  assert.equal(rewardFail.valid, false);
  assert.equal(rewardFail.code, 'MIN_REWARD_VIOLATION');

  const valid = validateAdvertiserBillingConfig({
    min_task_slots: 10,
    max_task_slots: 10000,
    min_task_reward_usd: 0.05,
    max_task_reward_usd: 50,
    platform_fee_percent: 5,
    advertiser_referral_commission_percent: 10,
    sla_auto_approve_hours: 72,
  });
  assert.deepEqual(valid, { valid: true });
});

test('Campaign unit economics preview matches Payvora upfront fee and 10% referral commission model', () => {
  assert.deepEqual(
    calculateCampaignUnitEconomicsPreview({
      slots: 10,
      rewardPerTaskUsd: 0.05,
      platformFeePercent: 5,
      referralCommissionPercent: 10,
    }),
    {
      workerPoolUsd: 0.5,
      platformFeeUsd: 0.025,
      advertiserTotalUsd: 0.525,
      referralCommissionUsd: 0.0025,
      payvoraNetRevenueUsd: 0.0225,
    },
  );
});

test('Expanded TASK_CATEGORIES and normalizeTaskCategory support all social platforms', () => {
  assert.ok(TASK_CATEGORIES.includes('YouTube'));
  assert.ok(TASK_CATEGORIES.includes('TikTok'));
  assert.ok(TASK_CATEGORIES.includes('X (Twitter)'));
  assert.ok(TASK_CATEGORIES.includes('Telegram'));

  assert.equal(normalizeTaskCategory('youtube'), 'YouTube');
  assert.equal(normalizeTaskCategory('TikTok'), 'TikTok');
  assert.equal(normalizeTaskCategory('twitter'), 'X (Twitter)');
  assert.equal(normalizeTaskCategory('X (Twitter)'), 'X (Twitter)');
  assert.equal(normalizeTaskCategory('telegram'), 'Telegram');
  assert.equal(normalizeTaskCategory('instagram'), 'Instagram');
  assert.equal(normalizeTaskCategory('facebook'), 'Facebook');
  assert.equal(normalizeTaskCategory('linkedin'), 'LinkedIn');
  assert.equal(normalizeTaskCategory('reddit'), 'Reddit');
  assert.equal(normalizeTaskCategory('completely_unknown'), 'Other');
});

test('Batch reject validation enforces 1..25 limit and min 3-character reason', () => {
  assert.equal(MAX_BATCH_REJECT_IDS, 25);
  assert.equal(validateBatchRejectSelection([], 'Duplicate proof').valid, false);
  const tooMany = Array.from({ length: 26 }, (_, idx) => `sub-${idx}`);
  assert.equal(validateBatchRejectSelection(tooMany, 'Duplicate proof').valid, false);
  assert.equal(validateBatchRejectSelection(['sub-1', 'sub-2'], 'no').valid, false);
  assert.deepEqual(validateBatchRejectSelection(['sub-1', 'sub-2'], 'Blurred screenshot'), {
    valid: true,
  });
});

test('Advertiser balance adjustment validator enforces $0.001..$10,000 bounds and reason', () => {
  assert.equal(validateAdvertiserBalanceAdjustment('0.0005', 'Manual reconciliation').valid, false);
  assert.equal(validateAdvertiserBalanceAdjustment('10000.01', 'Manual reconciliation').valid, false);
  assert.equal(validateAdvertiserBalanceAdjustment('25', 'ok').valid, false);
  assert.deepEqual(validateAdvertiserBalanceAdjustment('25.5', 'Manual deposit credit'), {
    valid: true,
    amount: 25.5,
  });
});

test('Platform solvency guard computes surplus and deficit coverage accurately', () => {
  const solvent = computePlatformSolvency({
    treasuryBalanceUsd: 1500,
    userLiabilityUsd: 400,
    pendingWithdrawalsUsd: 100,
    advertiserEscrowAvailableUsd: 300,
    advertiserEscrowReservedUsd: 200,
  });
  assert.equal(solvent.totalLiabilitiesUsd, 1000);
  assert.equal(solvent.surplusOrDeficitUsd, 500);
  assert.equal(solvent.isSolvent, true);
  assert.equal(solvent.coveragePercent, 150);

  const deficit = computePlatformSolvency({
    treasuryBalanceUsd: 800,
    userLiabilityUsd: 500,
    pendingWithdrawalsUsd: 100,
    advertiserEscrowAvailableUsd: 200,
    advertiserEscrowReservedUsd: 200,
  });
  assert.equal(deficit.totalLiabilitiesUsd, 1000);
  assert.equal(deficit.surplusOrDeficitUsd, -200);
  assert.equal(deficit.isSolvent, false);
  assert.equal(deficit.coveragePercent, 80);
});

test('formatServerReportToCsv serializes rows and fraud intelligence sections with formula protection', () => {
  const rowReport = formatServerReportToCsv({
    reportType: 'withdrawals',
    count: 1,
    rows: [{ id: 'wd-1', user: '=CMD()', amount: 15 }],
  });
  assert.equal(rowReport.rowCount, 1);
  assert.equal(rowReport.csv, "id,user,amount\nwd-1,'=CMD(),15");

  const intelReport = formatServerReportToCsv({
    reportType: 'fraud_intelligence',
    intelligence: {
      sharedWallets: [{ wallet_address: 'T123', user_count: 3 }],
      reusedProofs: [],
    },
  });
  assert.equal(intelReport.rowCount, 2);
  assert.match(intelReport.csv, /sharedWallets/);
  assert.match(intelReport.csv, /reusedProofs/);
});

test('CPA postback helpers normalize cpaNetwork lowercase and build safe Partner Postback URL template', () => {
  assert.equal(normalizeCpaNetwork('  MyLead  '), 'mylead');
  assert.equal(normalizeCpaNetwork('my lead!@#_1-2'), 'mylead_1-2');
  assert.equal(normalizeCpaNetwork('!!!'), 'cpa');
  assert.equal(
    normalizeCpaNetwork('a'.repeat(50)),
    'a'.repeat(32),
  );
  assert.equal(normalizeCpaNetwork(''), 'cpa');
  assert.equal(normalizeCpaNetwork(null), 'cpa');

  assert.equal(
    buildCpaPostbackTemplateUrl('https://abcxyz.supabase.co/', 'CPAGrip'),
    'https://abcxyz.supabase.co/functions/v1/cpa_postback?secret=YOUR_CPA_SECRET&subid={subid}&tx_id={tx_id}&payout={payout}&network=cpagrip',
  );
  assert.equal(
    buildCpaPostbackTemplateUrl('', undefined),
    'https://<your-project>.supabase.co/functions/v1/cpa_postback?secret=YOUR_CPA_SECRET&subid={subid}&tx_id={tx_id}&payout={payout}&network=cpa',
  );
});

import {
  ALL_COUNTRIES,
  EU_TOP_CODES,
  formatCountryLabel,
  getCountryFlag,
  isInternationalSelection,
  normalizeSelectedCountries,
  TIER_1_CODES,
} from './countries';

test('normalizeSelectedCountries handles worldwide, deduping, casing, and comma strings', () => {
  assert.deepEqual(normalizeSelectedCountries([]), ['International']);
  assert.deepEqual(normalizeSelectedCountries(null), ['International']);
  assert.deepEqual(normalizeSelectedCountries(undefined), ['International']);
  assert.deepEqual(normalizeSelectedCountries(''), ['International']);
  assert.deepEqual(normalizeSelectedCountries('global'), ['International']);
  assert.deepEqual(normalizeSelectedCountries(['us', 'gb', 'US', 'ca']), ['US', 'GB', 'CA']);
  assert.deepEqual(normalizeSelectedCountries('us, gb, US'), ['US', 'GB']);
  assert.deepEqual(normalizeSelectedCountries(['International', 'US']), ['International']);
  assert.deepEqual(normalizeSelectedCountries(['global', 'DE']), ['International']);
  assert.deepEqual(normalizeSelectedCountries(['invalid', '123']), ['International']);

  assert.equal(isInternationalSelection(['International']), true);
  assert.equal(isInternationalSelection([]), true);
  assert.equal(isInternationalSelection(['US']), false);
});

test('ALL_COUNTRIES includes core ISO-3166 regions with flags, alphabetical sort, and presets', () => {
  const codeSet = new Set(ALL_COUNTRIES.map((c) => c.code));
  for (const required of ['US', 'GB', 'CA', 'AU', 'DE', 'FR', 'SO', 'KE', 'NG', 'IN', 'BR', 'AE', 'SA']) {
    assert.ok(codeSet.has(required), `Expected ${required} in ALL_COUNTRIES`);
  }
  assert.ok(ALL_COUNTRIES.length >= 200);
  assert.equal(codeSet.has('EU'), false);
  assert.equal(codeSet.has('UK'), false);

  for (let i = 1; i < ALL_COUNTRIES.length; i += 1) {
    assert.ok(
      ALL_COUNTRIES[i - 1].name.localeCompare(ALL_COUNTRIES[i].name, 'en') <= 0,
      `Expected alphabetical order at index ${i}`,
    );
  }

  for (const country of ALL_COUNTRIES) {
    assert.match(country.code, /^[A-Z]{2}$/);
    assert.ok(country.name.length > 0);
    assert.ok(country.flag.length > 0);
  }

  assert.deepEqual(TIER_1_CODES, ['US', 'GB', 'CA', 'AU', 'NZ']);
  assert.deepEqual(EU_TOP_CODES, ['DE', 'FR', 'NL', 'ES', 'IT', 'SE', 'NO']);
  assert.equal(formatCountryLabel('International'), '🌍 International');
  assert.equal(formatCountryLabel('us'), '🇺🇸 United States (US)');
  assert.equal(getCountryFlag('GB'), '🇬🇧');
});

test('normalizeAllowedDevices and toggleAllowedDeviceSelection preserve multi-device selections', () => {
  assert.deepEqual(normalizeAllowedDevices(null), ['all']);
  assert.deepEqual(normalizeAllowedDevices([]), ['all']);
  assert.deepEqual(normalizeAllowedDevices(['android', 'ios']), ['android', 'ios']);
  assert.deepEqual(normalizeAllowedDevices(['ANDROID', 'desktop', 'android', 'tablet']), [
    'android',
    'desktop',
  ]);
  assert.deepEqual(normalizeAllowedDevices(['android', 'all']), ['all']);

  assert.deepEqual(toggleAllowedDeviceSelection(['all'], 'android'), ['android']);
  assert.deepEqual(toggleAllowedDeviceSelection(['android'], 'ios'), ['android', 'ios']);
  assert.deepEqual(toggleAllowedDeviceSelection(['android', 'ios'], 'desktop'), [
    'android',
    'ios',
    'desktop',
  ]);
  assert.deepEqual(toggleAllowedDeviceSelection(['android', 'ios'], 'all'), ['all']);
  assert.deepEqual(toggleAllowedDeviceSelection(['android'], 'android'), ['all']);
  assert.deepEqual(toggleAllowedDeviceSelection(['android', 'desktop'], 'android'), ['desktop']);
});

test('ALLOWED_SETTING_KEYS matches exact backend whitelist of 7 keys', () => {
  assert.deepEqual([...ALLOWED_SETTING_KEYS], [
    'advertiser_config',
    'referral_config',
    'payout_config',
    'daily_checkin_config',
    'anti_fraud_config',
    'maintenance_mode',
    'offerwall_commission_config',
  ]);
  assert.equal(ALLOWED_SETTING_KEYS.length, 7);
});

test('validatePayoutConfig enforces min_withdrawal in [0.05, 1000] and rejects empty or NaN', () => {
  assert.equal(validatePayoutConfig({ min_withdrawal: '' }).valid, false);
  assert.equal(validatePayoutConfig({ min_withdrawal: Number.NaN }).valid, false);
  assert.equal(validatePayoutConfig({ min_withdrawal: 0 }).valid, false);
  assert.equal(validatePayoutConfig({ min_withdrawal: 0.04 }).valid, false);
  assert.equal(validatePayoutConfig({ min_withdrawal: 1000.01 }).valid, false);
  assert.equal(validatePayoutConfig({}).valid, false);

  assert.deepEqual(validatePayoutConfig({ min_withdrawal: 0.05 }), { valid: true });
  assert.deepEqual(validatePayoutConfig({ min_withdrawal: 5 }), { valid: true });
  assert.deepEqual(validatePayoutConfig({ min_withdrawal: 1000 }), { valid: true });
});

test('validateOfferwallCommissionConfig and default share match backend contract', () => {
  assert.equal(DEFAULT_OFFERWALL_COMMISSION_CONFIG.default_user_share_percent, 60);

  assert.equal(
    validateOfferwallCommissionConfig({
      default_user_share_percent: '',
      min_user_reward_usd: 0.001,
      max_user_reward_usd: 500,
    }).valid,
    false,
  );
  assert.equal(
    validateOfferwallCommissionConfig({
      default_user_share_percent: 9,
      min_user_reward_usd: 0.001,
      max_user_reward_usd: 500,
    }).valid,
    false,
  );
  assert.equal(
    validateOfferwallCommissionConfig({
      default_user_share_percent: 101,
      min_user_reward_usd: 0.001,
      max_user_reward_usd: 500,
    }).valid,
    false,
  );
  assert.equal(
    validateOfferwallCommissionConfig({
      default_user_share_percent: 60,
      min_user_reward_usd: 0.0005,
      max_user_reward_usd: 500,
    }).valid,
    false,
  );
  assert.equal(
    validateOfferwallCommissionConfig({
      default_user_share_percent: 60,
      min_user_reward_usd: 10.01,
      max_user_reward_usd: 500,
    }).valid,
    false,
  );
  assert.equal(
    validateOfferwallCommissionConfig({
      default_user_share_percent: 60,
      min_user_reward_usd: 0.001,
      max_user_reward_usd: 9.99,
    }).valid,
    false,
  );
  assert.equal(
    validateOfferwallCommissionConfig({
      default_user_share_percent: 60,
      min_user_reward_usd: 0.001,
      max_user_reward_usd: 5000.01,
    }).valid,
    false,
  );
  assert.equal(
    validateOfferwallCommissionConfig({
      default_user_share_percent: 60,
      min_user_reward_usd: 0.001,
      max_user_reward_usd: 500,
      provider_user_share_overrides: { cpx: 5 },
    }).valid,
    false,
  );
  assert.equal(
    validateOfferwallCommissionConfig({
      default_user_share_percent: 60,
      min_user_reward_usd: 0.001,
      max_user_reward_usd: 500,
      provider_user_share_overrides: { cpx: Number.NaN },
    }).valid,
    false,
  );

  assert.deepEqual(
    validateOfferwallCommissionConfig({
      default_user_share_percent: 60,
      min_user_reward_usd: 0.001,
      max_user_reward_usd: 500,
      provider_user_share_overrides: { cpx: 70, bitlabs: 50 },
    }),
    { valid: true },
  );
  assert.deepEqual(
    validateOfferwallCommissionConfig({
      default_user_share_percent: 100,
      min_user_reward_usd: 10,
      max_user_reward_usd: 10,
      provider_user_share_overrides: {},
    }),
    { valid: true },
  );
});

test('normalizeAntiFraudConfig hydrates defaults including vpn_risk_threshold=66 and all Groups A-F fields', () => {
  const hydrated = normalizeAntiFraudConfig(null);
  assert.deepEqual(hydrated, DEFAULT_ANTI_FRAUD_CONFIG);
  assert.equal(hydrated.vpn_risk_threshold, 66);

  const partial = normalizeAntiFraudConfig({
    vpn_detection_enabled: true,
    vpn_auto_suspend_mode: 'temporary_24h',
    telegram_alert_chat_ids: [' 123456789 ', '-1001234567890', '123456789'],
    high_risk_threshold: 75,
  });
  assert.equal(partial.vpn_detection_enabled, true);
  assert.equal(partial.vpn_auto_suspend_mode, 'temporary_24h');
  assert.deepEqual(partial.telegram_alert_chat_ids, ['123456789', '-1001234567890']);
  assert.equal(partial.high_risk_threshold, 75);
  assert.equal(partial.auto_pause_high_reversal_offers, true);

  const invalidModeFallback = normalizeAntiFraudConfig({
    vpn_auto_suspend_mode: 'permanent' as unknown as 'under_review',
  });
  assert.equal(invalidModeFallback.vpn_auto_suspend_mode, 'under_review');
});

test('validateAntiFraudConfig enforces all numeric bounds, suspend mode, and integer rules', () => {
  assert.deepEqual(validateAntiFraudConfig(DEFAULT_ANTI_FRAUD_CONFIG), { valid: true });

  const outOfRangeCases: Array<[keyof typeof DEFAULT_ANTI_FRAUD_CONFIG, unknown]> = [
    ['vpn_risk_threshold', 19],
    ['vpn_risk_threshold', 101],
    ['max_daily_withdrawals', 0],
    ['max_daily_withdrawals', 51],
    ['vpn_cooldown_strikes_24h', 1],
    ['vpn_cooldown_strikes_24h', 21],
    ['vpn_cooldown_minutes', 14],
    ['vpn_cooldown_minutes', 1441],
    ['vpn_auto_suspend_strikes_24h', 2],
    ['vpn_auto_suspend_strikes_24h', 51],
    ['country_hopping_window_hours', 0],
    ['country_hopping_window_hours', 25],
    ['country_hopping_distinct_24h_limit', 1],
    ['country_hopping_distinct_24h_limit', 11],
    ['high_risk_threshold', 19],
    ['high_risk_threshold', 96],
    ['offer_reversal_min_conversions', 2],
    ['offer_reversal_min_conversions', 51],
    ['offer_reversal_rate_threshold_percent', 14.9],
    ['offer_reversal_rate_threshold_percent', 90.1],
    ['user_reversal_review_threshold', 0],
    ['user_reversal_review_threshold', 11],
    ['vpn_cooldown_minutes', 60.5],
    ['vpn_auto_suspend_mode', 'ban_forever'],
  ];

  for (const [field, badVal] of outOfRangeCases) {
    const res = validateAntiFraudConfig({
      ...DEFAULT_ANTI_FRAUD_CONFIG,
      [field]: badVal,
    });
    assert.equal(res.valid, false, `Expected ${field}=${String(badVal)} to fail validation`);
  }

  // Reversal rate must be a whole integer matching backend clampInt parsing
  const fractionalRateResult = validateAntiFraudConfig({
    ...DEFAULT_ANTI_FRAUD_CONFIG,
    offer_reversal_rate_threshold_percent: 37.5,
  });
  assert.equal(fractionalRateResult.valid, false);
  assert.match(fractionalRateResult.error ?? '', /whole number/i);

  assert.deepEqual(
    validateAntiFraudConfig({
      ...DEFAULT_ANTI_FRAUD_CONFIG,
      offer_reversal_rate_threshold_percent: 37,
    }),
    { valid: true },
  );
});

test('Telegram alert chat IDs parser & validator enforce /^(-)?\\d{5,20}$/ and max 10 IDs', () => {
  assert.deepEqual(parseTelegramAlertChatIdsInput('123456, -1001234567890; 123456\n987654321'), [
    '123456',
    '-1001234567890',
    '987654321',
  ]);

  assert.deepEqual(validateTelegramAlertChatIds(['12345', '-1001234567890', '12345']), {
    valid: true,
    normalized: ['12345', '-1001234567890'],
  });

  assert.equal(validateTelegramAlertChatIds(['1234']).valid, false);
  assert.equal(validateTelegramAlertChatIds(['@channel']).valid, false);

  const elevenIds = Array.from({ length: MAX_TELEGRAM_ALERT_CHAT_IDS + 1 }, (_, i) =>
    String(100000 + i),
  );
  assert.equal(validateTelegramAlertChatIds(elevenIds).valid, false);
});

test('isFutureTimestamp accurately detects future vs past/invalid ISO timestamps', () => {
  const refNow = Date.parse('2026-12-22T00:00:00Z');
  assert.equal(isFutureTimestamp('2026-12-22T02:00:00Z', refNow), true);
  assert.equal(isFutureTimestamp('2026-12-21T23:59:59Z', refNow), false);
  assert.equal(isFutureTimestamp('2026-12-22T00:00:00Z', refNow), false);
  assert.equal(isFutureTimestamp(null, refNow), false);
  assert.equal(isFutureTimestamp('not-a-date', refNow), false);
});

test('parseEffectiveIdleTimeoutMinutes falls back safely to 30 for invalid values', () => {
  assert.equal(parseEffectiveIdleTimeoutMinutes(15), 15);
  assert.equal(parseEffectiveIdleTimeoutMinutes('45'), 45);
  assert.equal(parseEffectiveIdleTimeoutMinutes(0), 30);
  assert.equal(parseEffectiveIdleTimeoutMinutes(-5), 30);
  assert.equal(parseEffectiveIdleTimeoutMinutes(null), 30);
  assert.equal(parseEffectiveIdleTimeoutMinutes('invalid'), 30);
});

test('validateAdminSessionPolicy enforces integer bounds and optional role overrides', () => {
  assert.deepEqual(
    validateAdminSessionPolicy({
      super_admin_timeout_minutes: '15',
      default_admin_timeout_minutes: 60,
      role_overrides: {
        admin: '45',
        finance_admin: '',
        finance: '120',
        moderator: undefined,
        support: '  ',
      },
    }),
    {
      valid: true,
      value: {
        super_admin_timeout_minutes: 15,
        default_admin_timeout_minutes: 60,
        role_overrides: {
          admin: 45,
          finance: 120,
        },
      },
    },
  );

  assert.equal(
    validateAdminSessionPolicy({
      super_admin_timeout_minutes: 4,
      default_admin_timeout_minutes: 30,
    }).valid,
    false,
  );
  assert.equal(
    validateAdminSessionPolicy({
      super_admin_timeout_minutes: 121,
      default_admin_timeout_minutes: 30,
    }).valid,
    false,
  );
  assert.equal(
    validateAdminSessionPolicy({
      super_admin_timeout_minutes: 30.5,
      default_admin_timeout_minutes: 30,
    }).valid,
    false,
  );
  assert.equal(
    validateAdminSessionPolicy({
      super_admin_timeout_minutes: 30,
      default_admin_timeout_minutes: 241,
    }).valid,
    false,
  );
  assert.equal(
    validateAdminSessionPolicy({
      super_admin_timeout_minutes: 30,
      default_admin_timeout_minutes: 30,
      role_overrides: { support: 2 },
    }).valid,
    false,
  );
  assert.equal(
    validateAdminSessionPolicy({
      super_admin_timeout_minutes: 30,
      default_admin_timeout_minutes: 30,
      role_overrides: { moderator: '12.5' },
    }).valid,
    false,
  );
});

import { detectQuickJumpSuggestions, getEntityHref } from './entityLinks';

test('getEntityHref resolves all 13 entity types, aliases, and enforces RBAC', () => {
  assert.equal(getEntityHref('user', 'u-1', undefined, 'super_admin'), '/users?id=u-1');
  assert.equal(getEntityHref('app_users', 'u-1', undefined, 'super_admin'), '/users?id=u-1');
  assert.equal(getEntityHref('withdrawal', 'w-1', undefined, 'finance'), '/withdrawals?id=w-1');
  assert.equal(getEntityHref('transaction', 'tx-1', undefined, 'finance_admin'), '/transactions?q=tx-1');
  assert.equal(getEntityHref('task', 't-1', undefined, 'moderator'), '/tasks?tab=tasks&id=t-1');
  assert.equal(getEntityHref('task_submission', 's-1', undefined, 'moderator'), '/tasks?tab=submissions&id=s-1');
  assert.equal(getEntityHref('offer', 'o-1', undefined, 'admin'), '/offers?tab=catalog&id=o-1');
  assert.equal(getEntityHref('offer_dispute', 'd-1', undefined, 'admin'), '/offers?tab=disputes&id=d-1');
  assert.equal(getEntityHref('advertiser', 'a-1', undefined, 'admin'), '/advertisers?tab=advertisers&id=a-1');
  assert.equal(getEntityHref('campaign', 'c-1', undefined, 'admin'), '/advertisers?tab=campaigns&id=c-1');
  assert.equal(getEntityHref('deposit', 'dep-1', undefined, 'finance'), '/advertisers?tab=deposits&id=dep-1');
  assert.equal(getEntityHref('invoice', 'inv-1', undefined, 'finance'), '/advertisers?tab=deposits&id=inv-1');
  assert.equal(getEntityHref('support_message', 'm-1', undefined, 'support'), '/support?tab=inbox&id=m-1');
  assert.equal(getEntityHref('setting', 'payouts', undefined, 'super_admin'), '/settings?section=payouts');
  assert.equal(getEntityHref('admin', 'adm-1', undefined, 'super_admin'), '/admins?id=adm-1');

  // Extra query parameters are preserved
  assert.equal(
    getEntityHref('user', 'u-1', { tab: 'activity' }, 'super_admin'),
    '/users?id=u-1&tab=activity',
  );

  // Unknown or blank ID returns null
  assert.equal(getEntityHref('unknown', 'x-1', undefined, 'super_admin'), null);
  assert.equal(getEntityHref('user', '   ', undefined, 'super_admin'), null);

  // RBAC denials return null
  assert.equal(getEntityHref('admin', 'adm-1', undefined, 'admin'), null);
  assert.equal(getEntityHref('withdrawal', 'w-1', undefined, 'moderator'), null);
  assert.equal(getEntityHref('transaction', 'tx-1', undefined, 'support'), null);
  assert.equal(getEntityHref('support_message', 'm-1', undefined, 'finance'), null);
  assert.equal(getEntityHref('advertiser', 'a-1', undefined, 'support'), null);
});

test('detectQuickJumpSuggestions classifies SUP refs, TG IDs, usernames, hashes, and UUIDs with RBAC filtering', () => {
  const sup = detectQuickJumpSuggestions('SUP-2026-0042', 'support');
  assert.equal(sup.length, 1);
  assert.equal(sup[0].href, '/support?tab=inbox&q=SUP-2026-0042');
  assert.equal(detectQuickJumpSuggestions('SUP-2026-0042', 'finance').length, 0);

  const tg = detectQuickJumpSuggestions('123456789', 'super_admin');
  assert.ok(tg.some((s) => s.href === '/users?q=123456789'));
  assert.ok(tg.some((s) => s.href === '/withdrawals?q=123456789'));

  const handle = detectQuickJumpSuggestions('@payvora_user', 'admin');
  assert.ok(handle.some((s) => s.href === '/users?q=%40payvora_user'));
  assert.equal(detectQuickJumpSuggestions('@payvora_user', 'support').length, 0);

  const wallet = detectQuickJumpSuggestions('T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb', 'finance');
  assert.ok(wallet.some((s) => s.href.startsWith('/withdrawals?q=')));
  assert.ok(wallet.some((s) => s.href.startsWith('/transactions?q=')));

  const uuid = '550e8400-e29b-41d4-a716-446655440000';
  const uuidAdmin = detectQuickJumpSuggestions(uuid, 'super_admin');
  assert.ok(uuidAdmin.some((s) => s.href === `/users?id=${uuid}`));
  assert.ok(uuidAdmin.some((s) => s.href === `/tasks?tab=tasks&id=${uuid}`));
  assert.ok(uuidAdmin.some((s) => s.href === `/withdrawals?id=${uuid}`));
  assert.ok(uuidAdmin.some((s) => s.href === `/advertisers?tab=advertisers&id=${uuid}`));
  assert.ok(uuidAdmin.some((s) => s.href === `/audit-logs?q=${uuid}`));

  const uuidSupport = detectQuickJumpSuggestions(uuid, 'support');
  assert.equal(uuidSupport.some((s) => s.href.startsWith('/withdrawals')), false);
  assert.equal(uuidSupport.some((s) => s.href.startsWith('/advertisers')), false);
});

