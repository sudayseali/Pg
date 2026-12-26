import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowLeftRight,
  ArrowUpRight,
  Bell,
  Briefcase,
  CheckSquare,
  ChevronDown,
  FileText,
  Home,
  Inbox,
  KeyRound,
  Layers,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  MessageSquareWarning,
  Radio,
  RefreshCw,
  Search,
  Settings,
  Share2,
  Shield,
  UserCog,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  canAccessRoute,
  getVisibleAdvertiserTabs,
  hasPermission,
  ROLE_LABELS,
  type AdvertiserTabId,
} from '../../lib/rbac';
import { formatNumber } from '../../lib/formatters';
import { BrandMark } from '../ui/BrandMark';
import { Modal } from '../ui/Modal';
import { MfaEnrollmentCard } from '../auth/MfaEnrollmentCard';
import { QuickJumpPalette, type QuickJumpRouteItem } from './QuickJumpPalette';

interface NavItem {
  to: string;
  pathname: string;
  matchTab?: string;
  matchTabs?: string[];
  isDefaultTab?: boolean;
  advertiserTab?: AdvertiserTabId;
  label: string;
  icon: typeof LayoutDashboard;
  badge?: number;
  keywords?: string;
}

interface NavGroup {
  heading: string;
  items: NavItem[];
}

function getInitials(nameOrEmail: string): string {
  const clean = nameOrEmail.trim();
  if (!clean) return 'PA';
  const parts = clean.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function isNavItemActive(item: NavItem, currentPathname: string, currentTab: string): boolean {
  if (item.pathname === '/') {
    return currentPathname === '/';
  }
  if (currentPathname !== item.pathname) {
    return false;
  }
  if (!item.matchTab && (!item.matchTabs || item.matchTabs.length === 0)) {
    return true;
  }
  if (currentTab) {
    if (item.matchTabs?.includes(currentTab)) return true;
    return currentTab === item.matchTab;
  }
  return Boolean(item.isDefaultTab);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { admin, stats, openDisputesCount, openSupportCount, signOut, refreshAdminData } =
    useAuth();
  const location = useLocation();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [mfaModalOpen, setMfaModalOpen] = useState(false);

  const alertsRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (alertsRef.current && !alertsRef.current.contains(target)) setAlertsOpen(false);
      if (profileRef.current && !profileRef.current.contains(target)) setProfileMenuOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Global Quick-Jump keyboard shortcut: Cmd/Ctrl + K or "/"
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickJumpOpen((prev) => !prev);
      } else if (e.key === '/' && !isEditable && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setQuickJumpOpen(true);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const currentTab = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return params.get('tab') ?? '';
  }, [location.search]);

  const visibleAdvertiserTabs = useMemo(
    () => new Set(getVisibleAdvertiserTabs(admin?.role)),
    [admin?.role],
  );

  const canViewDashboard = hasPermission(admin?.role, 'view_dashboard');
  const canReviewSubmissions = hasPermission(admin?.role, 'review_submissions');
  const defaultTasksTab = canReviewSubmissions ? 'submissions' : 'tasks';
  const defaultOffersTab = canViewDashboard ? 'analytics' : 'disputes';

  const visibleGroups = useMemo(() => {
    const navGroups: NavGroup[] = [
      {
        heading: 'QUEUES',
        items: [
          {
            to: '/',
            pathname: '/',
            label: 'Overview',
            icon: LayoutDashboard,
            keywords: 'dashboard home summary metrics kpi',
          },
          {
            to: '/withdrawals',
            pathname: '/withdrawals',
            label: 'Withdrawals',
            icon: ArrowUpRight,
            badge: stats?.pendingWithdrawals ?? 0,
            keywords: 'payouts usdt trx approve reject queue',
          },
          {
            to: '/tasks?tab=submissions',
            pathname: '/tasks',
            matchTab: 'submissions',
            isDefaultTab: defaultTasksTab === 'submissions',
            label: 'Task Proofs',
            icon: CheckSquare,
            badge: stats?.pendingSubmissions ?? 0,
            keywords: 'submissions proofs review approve reject',
          },
          {
            to: '/offers?tab=disputes',
            pathname: '/offers',
            matchTab: 'disputes',
            isDefaultTab: defaultOffersTab === 'disputes',
            label: 'Offer Disputes',
            icon: MessageSquareWarning,
            badge: openDisputesCount,
            keywords: 'offerwall disputes appeals',
          },
          {
            to: '/support?tab=inbox',
            pathname: '/support',
            matchTab: 'inbox',
            isDefaultTab: true,
            label: 'Support Inbox',
            icon: Inbox,
            badge: openSupportCount,
            keywords: 'tickets messages support helpdesk',
          },
        ],
      },
      {
        heading: 'FINANCE',
        items: [
          {
            to: '/transactions',
            pathname: '/transactions',
            label: 'Transactions',
            icon: ArrowLeftRight,
            keywords: 'ledger history credits debits wallet',
          },
          {
            to: '/advertisers?tab=deposits',
            pathname: '/advertisers',
            matchTab: 'deposits',
            advertiserTab: 'deposits',
            label: 'Advertiser Deposits',
            icon: Wallet,
            keywords: 'invoices reconciliation nowpayments faucetpay',
          },
          {
            to: '/advertisers?tab=referrals',
            pathname: '/advertisers',
            matchTab: 'referrals',
            advertiserTab: 'referrals',
            label: 'Referrals',
            icon: Share2,
            keywords: 'affiliate commissions advertiser referrals',
          },
        ],
      },
      {
        heading: 'MARKETPLACE',
        items: [
          {
            to: '/tasks?tab=tasks',
            pathname: '/tasks',
            matchTab: 'tasks',
            isDefaultTab: defaultTasksTab === 'tasks',
            label: 'Tasks',
            icon: CheckSquare,
            keywords: 'micro tasks cpa telegram postback',
          },
          {
            to: '/offers',
            pathname: '/offers',
            matchTab: 'analytics',
            matchTabs: ['analytics', 'providers', 'catalog', 'conversions'],
            isDefaultTab: defaultOffersTab === 'analytics',
            label: 'Offers',
            icon: Layers,
            keywords: 'offerwall catalog providers conversions analytics',
          },
          {
            to: '/advertisers?tab=advertisers',
            pathname: '/advertisers',
            matchTab: 'advertisers',
            isDefaultTab: true,
            advertiserTab: 'advertisers',
            label: 'Advertisers',
            icon: Megaphone,
            keywords: 'brands sponsors balances',
          },
          {
            to: '/advertisers?tab=campaigns',
            pathname: '/advertisers',
            matchTab: 'campaigns',
            advertiserTab: 'campaigns',
            label: 'Campaigns',
            icon: Briefcase,
            keywords: 'escrow ads campaigns',
          },
        ],
      },
      {
        heading: 'TRUST & SAFETY',
        items: [
          {
            to: '/users',
            pathname: '/users',
            label: 'Users & Wallets',
            icon: Users,
            keywords: 'workers accounts balances bans telegram',
          },
          {
            to: '/security',
            pathname: '/security',
            label: 'Anti-Fraud & Risk',
            icon: Shield,
            keywords: 'vpn proxy risk queue fraud radar automation',
          },
          {
            to: '/audit-logs',
            pathname: '/audit-logs',
            label: 'Audit Logs',
            icon: FileText,
            keywords: 'traceability history admin actions',
          },
        ],
      },
      {
        heading: 'SYSTEM',
        items: [
          {
            to: '/support?tab=broadcast',
            pathname: '/support',
            matchTab: 'broadcast',
            label: 'Broadcasts',
            icon: Radio,
            keywords: 'announcements telegram broadcast',
          },
          {
            to: '/settings',
            pathname: '/settings',
            label: 'Settings',
            icon: Settings,
            keywords: 'config payouts maintenance session timeout 2fa mfa',
          },
          {
            to: '/admins',
            pathname: '/admins',
            label: 'Admin Team',
            icon: UserCog,
            keywords: 'roles permissions team rbac',
          },
        ],
      },
    ];

    return navGroups
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => {
          if (!canAccessRoute(admin?.role, item.pathname)) return false;
          if (item.advertiserTab && !visibleAdvertiserTabs.has(item.advertiserTab)) return false;
          return true;
        }),
      }))
      .filter((group) => group.items.length > 0);
  }, [
    admin?.role,
    defaultOffersTab,
    defaultTasksTab,
    openDisputesCount,
    openSupportCount,
    stats?.pendingSubmissions,
    stats?.pendingWithdrawals,
    visibleAdvertiserTabs,
  ]);

  const allVisibleItems = useMemo(
    () =>
      visibleGroups.flatMap((g) =>
        g.items.map((item) => ({ ...item, groupHeading: g.heading })),
      ),
    [visibleGroups],
  );

  const activeNavItem = allVisibleItems.find((item) =>
    isNavItemActive(item, location.pathname, currentTab),
  );
  const currentTitle =
    activeNavItem?.label ??
    allVisibleItems.find((item) => item.pathname === location.pathname)?.label ??
    'Console';

  const quickJumpRoutes: QuickJumpRouteItem[] = useMemo(
    () =>
      allVisibleItems.map((item) => ({
        to: item.to,
        label: item.label,
        group: item.groupHeading,
        icon: item.icon,
        keywords: item.keywords,
      })),
    [allVisibleItems],
  );

  const canViewWithdrawals = canAccessRoute(admin?.role, '/withdrawals');
  const canViewTasks = canAccessRoute(admin?.role, '/tasks');
  const canViewOffers = canAccessRoute(admin?.role, '/offers');
  const canViewSupport = canAccessRoute(admin?.role, '/support');
  const pendingWithdrawals = stats?.pendingWithdrawals ?? 0;
  const pendingSubmissions = stats?.pendingSubmissions ?? 0;
  const visibleWithdrawals = canViewWithdrawals ? pendingWithdrawals : 0;
  const visibleSubmissions = canViewTasks ? pendingSubmissions : 0;
  const visibleDisputes = canViewOffers ? openDisputesCount : 0;
  const visibleSupportAlerts = canViewSupport ? openSupportCount : 0;
  const hasAnyAccessibleQueue =
    canViewWithdrawals || canViewTasks || canViewOffers || canViewSupport;
  const totalAlerts =
    visibleWithdrawals + visibleSubmissions + visibleDisputes + visibleSupportAlerts;

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await refreshAdminData();
    } finally {
      setRefreshing(false);
    }
  }

  const displayName = admin?.fullName || admin?.full_name || admin?.email || 'Administrator';
  const roleLabel = admin?.role ? ROLE_LABELS[admin.role] : 'Unknown Role';
  const initials = getInitials(displayName);

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between border-r border-slate-800/75 bg-[#070C1B]">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex h-16 items-center justify-between border-b border-slate-800/75 px-5">
          <Link to="/" onClick={() => setMobileOpen(false)} className="flex items-center gap-3">
            <BrandMark size="sm" />
            <span className="text-base font-bold uppercase tracking-[0.06em] text-slate-50 whitespace-nowrap">
              PAYVORA
            </span>
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav aria-label="Primary Sidebar" className="space-y-5 p-3">
          {visibleGroups.map((group) => (
            <div key={group.heading}>
              <p className="mb-1.5 px-3 text-[10px] font-semibold tracking-wider text-slate-500">
                {group.heading}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = isNavItemActive(item, location.pathname, currentTab);
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={() => setMobileOpen(false)}
                      aria-current={active ? 'page' : undefined}
                      className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-[13px] font-medium transition-all whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                        active
                          ? 'bg-gradient-to-r from-blue-600 to-blue-500 text-white shadow-[0_6px_18px_-4px_rgba(37,99,235,0.55),inset_0_1px_0_rgba(255,255,255,0.22)]'
                          : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-100'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {typeof item.badge === 'number' && item.badge > 0 ? (
                        <span
                          className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                            active ? 'bg-white/20 text-white' : 'bg-amber-500/90 text-slate-950'
                          }`}
                        >
                          {item.badge}
                        </span>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      <div className="space-y-2.5 border-t border-slate-800/75 p-3.5">
        <div className="fintech-card rounded-xl p-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-blue-500 to-blue-600 font-mono text-xs font-bold text-white shadow-[0_2px_8px_rgba(37,99,235,0.4)]">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-slate-100">{roleLabel}</p>
              <p className="truncate text-[11px] text-slate-400">{admin?.email}</p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void signOut()}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-slate-800/90 bg-[#0B1224] px-3 text-xs font-semibold text-slate-200 transition-colors hover:border-slate-700 hover:bg-slate-800/80 hover:text-white whitespace-nowrap"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#050914] text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-[264px] shrink-0 lg:block">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-72 max-w-[85vw]">{sidebarContent}</aside>
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-800/75 bg-[#060B1A]/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-800 bg-[#0B1224] text-slate-300 hover:text-white lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm">
              <Link
                to="/"
                aria-label="Payvora Home"
                className="hidden text-slate-400 transition-colors hover:text-slate-100 sm:inline-flex"
              >
                <Home className="h-4 w-4" />
              </Link>
              <span className="hidden text-slate-400 sm:inline">Payvora</span>
              <span className="hidden text-slate-600 sm:inline" aria-hidden="true">
                /
              </span>
              <span className="truncate font-semibold tracking-tight text-slate-100">
                {currentTitle}
              </span>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {/* Quick-Jump Trigger */}
            <button
              type="button"
              onClick={() => setQuickJumpOpen(true)}
              aria-label="Open Quick-Jump palette"
              className="inline-flex h-9 items-center gap-2.5 rounded-full border border-slate-800 bg-[#0B1224] px-3 text-xs text-slate-400 transition-colors hover:border-slate-700 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 md:w-64 md:justify-between"
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span className="hidden truncate md:inline">Quick jump or paste ID...</span>
              </span>
              <kbd className="hidden rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-400 md:inline">
                ⌘K
              </kbd>
            </button>

            {/* Live Queue Alerts Popover */}
            <div ref={alertsRef} className="relative">
              <button
                type="button"
                onClick={() => setAlertsOpen((prev) => !prev)}
                aria-label="Open pending operations queues"
                aria-expanded={alertsOpen}
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-800 bg-[#0B1224] text-slate-300 transition-colors hover:border-slate-700 hover:text-white"
              >
                <Bell className="h-4 w-4" />
                {totalAlerts > 0 ? (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 font-mono text-[10px] font-bold text-white">
                    {totalAlerts > 99 ? '99+' : totalAlerts}
                  </span>
                ) : null}
              </button>

              {alertsOpen ? (
                <div className="absolute right-0 mt-2 w-72 overflow-hidden rounded-xl border border-slate-800 bg-[#0A1124] p-3 shadow-2xl">
                  <p className="text-xs font-semibold text-slate-100">Pending Review Queues</p>
                  {hasAnyAccessibleQueue ? (
                    <div className="mt-2.5 divide-y divide-slate-800/80 text-xs">
                      {canViewWithdrawals ? (
                        <Link
                          to="/withdrawals"
                          onClick={() => setAlertsOpen(false)}
                          className="flex items-center justify-between py-2 text-slate-300 hover:text-white"
                        >
                          <span>Pending Withdrawals</span>
                          <span className="font-mono font-semibold text-amber-300">
                            {formatNumber(pendingWithdrawals)}
                          </span>
                        </Link>
                      ) : null}
                      {canViewTasks ? (
                        <Link
                          to="/tasks?tab=submissions"
                          onClick={() => setAlertsOpen(false)}
                          className="flex items-center justify-between py-2 text-slate-300 hover:text-white"
                        >
                          <span>Pending Proof Reviews</span>
                          <span className="font-mono font-semibold text-sky-300">
                            {formatNumber(pendingSubmissions)}
                          </span>
                        </Link>
                      ) : null}
                      {canViewOffers ? (
                        <Link
                          to="/offers?tab=disputes"
                          onClick={() => setAlertsOpen(false)}
                          className="flex items-center justify-between py-2 text-slate-300 hover:text-white"
                        >
                          <span>Open Offer Disputes</span>
                          <span className="font-mono font-semibold text-rose-300">
                            {formatNumber(openDisputesCount)}
                          </span>
                        </Link>
                      ) : null}
                      {canViewSupport ? (
                        <Link
                          to="/support?tab=inbox"
                          onClick={() => setAlertsOpen(false)}
                          className="flex items-center justify-between py-2 text-slate-300 hover:text-white"
                        >
                          <span>Open Support Messages</span>
                          <span className="font-mono font-semibold text-amber-300">
                            {formatNumber(openSupportCount)}
                          </span>
                        </Link>
                      ) : null}
                    </div>
                  ) : (
                    <p className="mt-2.5 text-xs text-slate-400">
                      No review queues assigned to your role.
                    </p>
                  )}
                </div>
              ) : null}
            </div>

            {/* Primary Sync CTA */}
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void handleRefresh()}
              className="inline-flex h-9 shrink-0 items-center gap-2 rounded-xl border border-blue-400/25 bg-gradient-to-b from-blue-500 to-blue-600 px-3 text-xs font-semibold text-white shadow-[0_4px_14px_rgba(37,99,235,0.35),inset_0_1px_0_rgba(255,255,255,0.2)] transition-all hover:from-blue-400 hover:to-blue-600 disabled:opacity-50 whitespace-nowrap sm:px-3.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Sync Metrics</span>
            </button>

            {/* Admin Profile Dropdown */}
            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => setProfileMenuOpen((prev) => !prev)}
                aria-label="Administrator account menu"
                aria-expanded={profileMenuOpen}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-slate-800 bg-[#0B1224] pl-1 pr-2.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-700 hover:text-white"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-b from-blue-500 to-blue-600 font-mono text-[11px] font-bold text-white">
                  {initials}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              </button>

              {profileMenuOpen ? (
                <div className="absolute right-0 mt-2 w-60 overflow-hidden rounded-xl border border-slate-800 bg-[#0A1124] p-3 shadow-2xl">
                  <p className="truncate text-xs font-semibold text-slate-100">{displayName}</p>
                  <p className="truncate text-[11px] text-slate-400">{admin?.email}</p>
                  <p className="mt-1 text-[11px] font-medium text-blue-300">{roleLabel}</p>
                  <div className="mt-3 space-y-1 border-t border-slate-800 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setMfaModalOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-emerald-300 hover:bg-slate-800 hover:text-emerald-200"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>2FA Security</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        void signOut();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>

      <QuickJumpPalette
        open={quickJumpOpen}
        onClose={() => setQuickJumpOpen(false)}
        routes={quickJumpRoutes}
      />

      <Modal
        open={mfaModalOpen}
        title="Administrator Account Security"
        subtitle="Manage TOTP two-factor authentication for your admin session."
        onClose={() => setMfaModalOpen(false)}
        maxWidthClass="max-w-2xl"
      >
        <MfaEnrollmentCard />
      </Modal>
    </div>
  );
}
