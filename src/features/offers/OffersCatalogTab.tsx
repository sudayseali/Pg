import { useCallback, useEffect, useState } from 'react';
import { Search, Star, X } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../lib/adminApi';
import { formatCoins, formatUsd, usdToCoins } from '../../lib/formatters';
import { EntityRefLink } from '../../components/ui/EntityRefLink';
import { Pagination } from '../../components/ui/Pagination';
import { TableSkeleton } from '../../components/ui/Skeletons';
import type { AdminOffer } from '../../types/admin';

interface OffersCatalogTabProps {
  canManageSettings: boolean;
  urlQuery: string;
  onQueryChange: (q: string) => void;
  focusId: string;
  onClearFocusId: () => void;
}

export function OffersCatalogTab({
  canManageSettings,
  urlQuery,
  onQueryChange,
  focusId,
  onClearFocusId,
}: OffersCatalogTabProps) {
  const { pushToast } = useToast();
  const [offers, setOffers] = useState<AdminOffer[]>([]);
  const [offerPage, setOfferPage] = useState(1);
  const [offerTotal, setOfferTotal] = useState(0);
  const [offerSearch, setOfferSearch] = useState(urlQuery);
  const [offerCategory, setOfferCategory] = useState('');
  const [offersLoading, setOffersLoading] = useState(false);

  useEffect(() => {
    setOfferSearch(urlQuery);
    setOfferPage(1);
  }, [urlQuery]);

  const loadOffers = useCallback(async () => {
    setOffersLoading(true);
    try {
      const effectiveSearch = offerSearch.trim() || (focusId ? focusId.trim() : '');
      const res = await adminApi.getAdminOffers({
        page: offerPage,
        limit: 20,
        category: offerCategory.trim() || undefined,
        search: effectiveSearch || undefined,
      });
      setOffers(res.offers ?? []);
      setOfferTotal(res.total ?? 0);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load offers catalog',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setOffersLoading(false);
    }
  }, [offerPage, offerCategory, offerSearch, focusId, pushToast]);

  useEffect(() => {
    void loadOffers();
  }, [loadOffers]);

  async function handleToggleOfferFlag(
    offer: AdminOffer,
    field: 'isActive' | 'isFeatured',
    nextValue: boolean,
  ) {
    if (!canManageSettings) return;
    try {
      await adminApi.updateAdminOffer({
        offerId: offer.id,
        [field]: nextValue,
      });
      setOffers((prev) =>
        prev.map((item) =>
          item.id === offer.id
            ? {
                ...item,
                is_active: field === 'isActive' ? nextValue : item.is_active,
                is_featured: field === 'isFeatured' ? nextValue : item.is_featured,
              }
            : item,
        ),
      );
      pushToast({
        variant: 'success',
        title: `Offer ${field === 'isActive' ? (nextValue ? 'activated' : 'disabled') : nextValue ? 'featured' : 'unfeatured'}`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Offer update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  return (
    <div className="space-y-4">
      {focusId ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-500/35 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200">
          <span>
            Focused offer reference:{' '}
            <span className="font-mono font-semibold text-sky-100">{focusId}</span>
          </span>
          <button
            type="button"
            onClick={onClearFocusId}
            className="inline-flex items-center gap-1 rounded border border-sky-500/40 px-2 py-1 text-[11px] font-medium text-sky-100 hover:bg-sky-500/20"
          >
            <X className="h-3 w-3" />
            Clear focus
          </button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={offerSearch}
            onChange={(e) => {
              const next = e.target.value;
              setOfferSearch(next);
              onQueryChange(next);
              setOfferPage(1);
            }}
            placeholder="Search synced offers by title or provider..."
            className="h-10 w-full rounded-lg border border-slate-800 bg-[#0B1120] pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>
        <input
          type="text"
          value={offerCategory}
          onChange={(e) => {
            setOfferCategory(e.target.value);
            setOfferPage(1);
          }}
          placeholder="Filter category (e.g. game, survey)"
          className="h-10 w-56 rounded-lg border border-slate-800 bg-[#0B1120] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
        />
      </div>

      <div className="overflow-hidden fintech-card rounded-xl">
        {offersLoading ? (
          <TableSkeleton rows={6} cols={6} />
        ) : offers.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-400">
            No synced offers match your filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800/80 bg-[#060913] text-xs font-medium text-slate-400">
                <tr>
                  <th className="px-5 py-3">Offer</th>
                  <th className="px-5 py-3">Provider / Category</th>
                  <th className="px-5 py-3 text-right">Provider Payout</th>
                  <th className="px-5 py-3 text-right">User Reward</th>
                  <th className="px-5 py-3 text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {offers.map((offer) => {
                  const isFocused = Boolean(
                    focusId &&
                      (offer.id === focusId || offer.external_offer_id === focusId),
                  );
                  return (
                    <tr
                      key={offer.id}
                      className={
                        isFocused
                          ? 'bg-sky-500/10 ring-1 ring-inset ring-sky-500/40'
                          : 'hover:bg-slate-800/30'
                      }
                    >
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-slate-100">{offer.title}</p>
                        <p className="mt-0.5 max-w-md truncate text-xs text-slate-400">
                          {offer.description || offer.external_offer_id}
                        </p>
                        <div className="mt-1">
                          <EntityRefLink type="offer" id={offer.id} />
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-300">
                        <span className="font-mono">{offer.provider_key}</span>
                        {offer.category ? ` · ${offer.category}` : ''}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono tabular-nums text-slate-300">
                        {formatUsd(offer.provider_payout_usd ?? offer.provider_reward ?? 0)}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono tabular-nums">
                        <p className="font-semibold text-amber-300">
                          {formatCoins(
                            offer.user_reward_coins ??
                              usdToCoins(offer.user_reward_usd ?? offer.user_reward ?? 0),
                          )}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {formatUsd(offer.user_reward_usd ?? offer.user_reward ?? 0)}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={!canManageSettings}
                            onClick={() =>
                              void handleToggleOfferFlag(offer, 'isFeatured', !offer.is_featured)
                            }
                            className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-medium ${
                              offer.is_featured
                                ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                                : 'border-slate-700 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <Star className="h-3 w-3" />
                            <span>{offer.is_featured ? 'Featured' : 'Feature'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={!canManageSettings}
                            onClick={() =>
                              void handleToggleOfferFlag(offer, 'isActive', !offer.is_active)
                            }
                            className={`rounded border px-2.5 py-1 text-xs font-medium ${
                              offer.is_active
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                : 'border-slate-700 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {offer.is_active ? 'Active' : 'Inactive'}
                          </button>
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
          page={offerPage}
          limit={20}
          total={offerTotal}
          onPageChange={setOfferPage}
          disabled={offersLoading}
        />
      </div>
    </div>
  );
}
