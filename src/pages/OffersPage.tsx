import { useAuth } from '../context/AuthContext';
import { hasPermission } from '../lib/rbac';
import { useUrlState } from '../hooks/useUrlState';
import { AccessDenied } from '../components/ui/AccessDenied';
import { TabBar, type TabBarItem } from '../components/shared/TabBar';
import { OffersAnalyticsTab } from '../features/offers/OffersAnalyticsTab';
import { OfferProvidersTab } from '../features/offers/OfferProvidersTab';
import { OffersCatalogTab } from '../features/offers/OffersCatalogTab';
import { OfferConversionsTab } from '../features/offers/OfferConversionsTab';
import { OfferDisputesTab } from '../features/offers/OfferDisputesTab';

type OffersSubTab = 'analytics' | 'providers' | 'catalog' | 'conversions' | 'disputes';

export function OffersPage() {
  const { admin } = useAuth();
  const { tab, id, status, q, setTab, clearId, setStatus, setQuery } = useUrlState();

  const canViewDashboard = hasPermission(admin?.role, 'view_dashboard');
  const canManageSettings = hasPermission(admin?.role, 'manage_settings');
  const canReviewDisputes = hasPermission(admin?.role, 'review_submissions');
  const canManageBalances = hasPermission(admin?.role, 'manage_balances');

  if (!canViewDashboard && !canManageSettings && !canReviewDisputes) {
    return <AccessDenied role={admin?.role} required="Offers Marketplace Ops" />;
  }

  const tabs: TabBarItem<OffersSubTab>[] = [
    ...(canViewDashboard
      ? [
          { id: 'analytics' as const, label: 'Analytics & Commission' },
          { id: 'providers' as const, label: 'Partner Providers & Sync' },
          { id: 'catalog' as const, label: 'Offers Catalog' },
          { id: 'conversions' as const, label: 'Conversions & Postbacks' },
        ]
      : []),
    ...(canReviewDisputes ? [{ id: 'disputes' as const, label: 'Disputes' }] : []),
  ];

  const validTabIds = new Set<string>(tabs.map((t) => t.id));
  const defaultTab: OffersSubTab = tabs[0]?.id ?? 'analytics';
  const activeTab: OffersSubTab = validTabIds.has(tab) ? (tab as OffersSubTab) : defaultTab;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-100">
          Offers Marketplace Operations
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Manage offerwall partners, Mini App visibility, commission splits, live sync pipelines,
          postbacks, and disputes.
        </p>
      </div>

      <TabBar
        tabs={tabs}
        activeTab={activeTab}
        onChange={(nextTab) => setTab(nextTab, { id: null, status: null, q: null })}
        ariaLabel="Offers operations tabs"
      />

      {activeTab === 'analytics' && canViewDashboard ? (
        <OffersAnalyticsTab canManageSettings={canManageSettings} />
      ) : null}

      {activeTab === 'providers' && canViewDashboard ? (
        <OfferProvidersTab canManageSettings={canManageSettings} />
      ) : null}

      {activeTab === 'catalog' && canViewDashboard ? (
        <OffersCatalogTab
          canManageSettings={canManageSettings}
          urlQuery={q}
          onQueryChange={setQuery}
          focusId={id}
          onClearFocusId={clearId}
        />
      ) : null}

      {activeTab === 'conversions' && canViewDashboard ? <OfferConversionsTab /> : null}

      {activeTab === 'disputes' && canReviewDisputes ? (
        <OfferDisputesTab
          canManageBalances={canManageBalances}
          urlStatus={status}
          onStatusChange={setStatus}
          focusId={id}
          onClearFocusId={clearId}
        />
      ) : null}
    </div>
  );
}
