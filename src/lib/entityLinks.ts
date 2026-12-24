import { canAccessRoute } from './rbac';
import type { AdminRole } from '../types/admin';

const TYPE_ALIASES: Record<string, string> = {
  user: 'user',
  users: 'user',
  app_user: 'user',
  app_users: 'user',
  withdrawal: 'withdrawal',
  withdrawals: 'withdrawal',
  transaction: 'transaction',
  transactions: 'transaction',
  wallet_transaction: 'transaction',
  task: 'task',
  tasks: 'task',
  micro_task: 'task',
  micro_tasks: 'task',
  submission: 'submission',
  submissions: 'submission',
  task_submission: 'submission',
  task_submissions: 'submission',
  offer: 'offer',
  offers: 'offer',
  dispute: 'dispute',
  disputes: 'dispute',
  offer_dispute: 'dispute',
  offer_disputes: 'dispute',
  advertiser: 'advertiser',
  advertisers: 'advertiser',
  campaign: 'campaign',
  campaigns: 'campaign',
  advertiser_campaign: 'campaign',
  advertiser_campaigns: 'campaign',
  deposit: 'deposit',
  deposits: 'deposit',
  invoice: 'invoice',
  invoices: 'invoice',
  advertiser_deposit: 'deposit',
  advertiser_deposits: 'deposit',
  support: 'support_message',
  support_message: 'support_message',
  support_messages: 'support_message',
  ticket: 'support_message',
  setting: 'setting',
  settings: 'setting',
  app_setting: 'setting',
  app_settings: 'setting',
  admin: 'admin',
  admins: 'admin',
  admin_user: 'admin',
  admin_users: 'admin',
};

export const ENTITY_TYPE_LABELS: Record<string, string> = {
  user: 'user',
  withdrawal: 'withdrawal',
  transaction: 'tx',
  task: 'task',
  submission: 'sub',
  offer: 'offer',
  dispute: 'dispute',
  advertiser: 'advertiser',
  campaign: 'campaign',
  deposit: 'deposit',
  invoice: 'invoice',
  support_message: 'support',
  setting: 'setting',
  admin: 'admin',
};

export function normalizeEntityType(type: string | null | undefined): string {
  const cleaned = String(type ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  return TYPE_ALIASES[cleaned] ?? cleaned;
}

export function getEntityHref(
  type: string,
  id: string,
  extra?: Record<string, string>,
  role?: AdminRole | null,
): string | null {
  const normalizedType = normalizeEntityType(type);
  const cleanId = String(id ?? '').trim();
  if (!normalizedType || !cleanId) return null;

  let pathname = '';
  const params = new URLSearchParams();

  switch (normalizedType) {
    case 'user':
      pathname = '/users';
      params.set('id', cleanId);
      break;
    case 'withdrawal':
      pathname = '/withdrawals';
      params.set('id', cleanId);
      break;
    case 'transaction':
      pathname = '/transactions';
      params.set('q', cleanId);
      break;
    case 'task':
      pathname = '/tasks';
      params.set('tab', 'tasks');
      params.set('id', cleanId);
      break;
    case 'submission':
      pathname = '/tasks';
      params.set('tab', 'submissions');
      params.set('id', cleanId);
      break;
    case 'offer':
      pathname = '/offers';
      params.set('tab', 'catalog');
      params.set('id', cleanId);
      break;
    case 'dispute':
      pathname = '/offers';
      params.set('tab', 'disputes');
      params.set('id', cleanId);
      break;
    case 'advertiser':
      pathname = '/advertisers';
      params.set('tab', 'advertisers');
      params.set('id', cleanId);
      break;
    case 'campaign':
      pathname = '/advertisers';
      params.set('tab', 'campaigns');
      params.set('id', cleanId);
      break;
    case 'deposit':
    case 'invoice':
      pathname = '/advertisers';
      params.set('tab', 'deposits');
      params.set('id', cleanId);
      break;
    case 'support_message':
      pathname = '/support';
      params.set('tab', 'inbox');
      params.set('id', cleanId);
      break;
    case 'setting':
      pathname = '/settings';
      params.set('section', cleanId);
      break;
    case 'admin':
      pathname = '/admins';
      params.set('id', cleanId);
      break;
    default:
      return null;
  }

  if (role !== undefined && !canAccessRoute(role, pathname)) {
    return null;
  }

  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        params.set(k, String(v));
      }
    }
  }

  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

export interface QuickJumpSuggestion {
  id: string;
  label: string;
  subtitle: string;
  href: string;
  category: 'record' | 'route' | 'search';
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUP_REF_REGEX = /^SUP-[A-Z0-9-]+$/i;
const NUMERIC_ID_REGEX = /^\d{4,}$/;
const USERNAME_REGEX = /^@[a-zA-Z0-9_]{2,}$/;
const WALLET_OR_TX_REGEX = /^(T[1-9A-HJ-NP-Za-km-z]{25,}|0x[a-fA-F0-9]{10,}|[a-fA-F0-9]{32,})$/;

export function detectQuickJumpSuggestions(
  rawQuery: string,
  role?: AdminRole | null,
): QuickJumpSuggestion[] {
  const q = rawQuery.trim();
  if (!q) return [];

  const suggestions: QuickJumpSuggestion[] = [];
  const pushIfAllowed = (item: QuickJumpSuggestion) => {
    const pathname = item.href.split('?')[0];
    if (role !== undefined && !canAccessRoute(role, pathname)) return;
    suggestions.push(item);
  };

  if (SUP_REF_REGEX.test(q)) {
    pushIfAllowed({
      id: `sup-${q}`,
      label: `Open Support Ticket ${q.toUpperCase()}`,
      subtitle: 'Support Inbox search',
      href: `/support?tab=inbox&q=${encodeURIComponent(q)}`,
      category: 'record',
    });
  }

  if (NUMERIC_ID_REGEX.test(q) || USERNAME_REGEX.test(q)) {
    pushIfAllowed({
      id: `user-${q}`,
      label: `Find User ${q}`,
      subtitle: NUMERIC_ID_REGEX.test(q) ? 'Lookup by Telegram / numeric ID' : 'Lookup by @username',
      href: `/users?q=${encodeURIComponent(q)}`,
      category: 'record',
    });
    if (NUMERIC_ID_REGEX.test(q)) {
      pushIfAllowed({
        id: `wd-user-${q}`,
        label: `Withdrawals for ${q}`,
        subtitle: 'Search payout requests',
        href: `/withdrawals?q=${encodeURIComponent(q)}`,
        category: 'search',
      });
    }
  }

  if (WALLET_OR_TX_REGEX.test(q)) {
    pushIfAllowed({
      id: `wd-hash-${q}`,
      label: `Search Withdrawals: ${q.slice(0, 14)}${q.length > 14 ? '…' : ''}`,
      subtitle: 'Match wallet address or tx hash',
      href: `/withdrawals?q=${encodeURIComponent(q)}`,
      category: 'record',
    });
    pushIfAllowed({
      id: `tx-hash-${q}`,
      label: `Search Transactions: ${q.slice(0, 14)}${q.length > 14 ? '…' : ''}`,
      subtitle: 'Match ledger reference or hash',
      href: `/transactions?q=${encodeURIComponent(q)}`,
      category: 'record',
    });
  }

  if (UUID_REGEX.test(q)) {
    const short = q.slice(0, 8);
    pushIfAllowed({
      id: `uuid-user-${q}`,
      label: `Open User ${short}…`,
      subtitle: '/users',
      href: `/users?id=${encodeURIComponent(q)}`,
      category: 'record',
    });
    pushIfAllowed({
      id: `uuid-task-${q}`,
      label: `Open Task ${short}…`,
      subtitle: '/tasks?tab=tasks',
      href: `/tasks?tab=tasks&id=${encodeURIComponent(q)}`,
      category: 'record',
    });
    pushIfAllowed({
      id: `uuid-wd-${q}`,
      label: `Open Withdrawal ${short}…`,
      subtitle: '/withdrawals',
      href: `/withdrawals?id=${encodeURIComponent(q)}`,
      category: 'record',
    });
    pushIfAllowed({
      id: `uuid-adv-${q}`,
      label: `Open Advertiser ${short}…`,
      subtitle: '/advertisers?tab=advertisers',
      href: `/advertisers?tab=advertisers&id=${encodeURIComponent(q)}`,
      category: 'record',
    });
    pushIfAllowed({
      id: `uuid-audit-${q}`,
      label: `Search Audit Logs for ${short}…`,
      subtitle: '/audit-logs',
      href: `/audit-logs?q=${encodeURIComponent(q)}`,
      category: 'record',
    });
  }

  return suggestions;
}
