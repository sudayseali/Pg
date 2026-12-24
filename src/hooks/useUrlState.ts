import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

export type UrlStateKey = 'tab' | 'id' | 'status' | 'q' | 'section';

export function useUrlState() {
  const [searchParams, setSearchParams] = useSearchParams();

  const tab = searchParams.get('tab') ?? '';
  const id = searchParams.get('id') ?? '';
  const status = searchParams.get('status') ?? '';
  const q = searchParams.get('q') ?? '';
  const section = searchParams.get('section') ?? '';

  const getParam = useCallback((key: string) => searchParams.get(key) ?? '', [searchParams]);

  const setParams = useCallback(
    (updates: Record<string, string | null | undefined>, options?: { replace?: boolean }) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          let changed = false;
          for (const [key, value] of Object.entries(updates)) {
            const current = next.get(key);
            const normalized = value === null || value === undefined ? '' : String(value).trim();
            if (!normalized) {
              if (current !== null) {
                next.delete(key);
                changed = true;
              }
            } else if (current !== normalized) {
              next.set(key, normalized);
              changed = true;
            }
          }
          return changed ? next : prev;
        },
        { replace: options?.replace ?? true },
      );
    },
    [setSearchParams],
  );

  const setTab = useCallback(
    (nextTab: string, extraUpdates?: Record<string, string | null | undefined>) => {
      setParams({ tab: nextTab, ...(extraUpdates ?? {}) }, { replace: true });
    },
    [setParams],
  );

  const setId = useCallback(
    (nextId: string | null | undefined) => {
      setParams({ id: nextId ?? null }, { replace: true });
    },
    [setParams],
  );

  const clearId = useCallback(() => {
    setParams({ id: null }, { replace: true });
  }, [setParams]);

  const setStatus = useCallback(
    (nextStatus: string | null | undefined) => {
      setParams({ status: nextStatus || null }, { replace: true });
    },
    [setParams],
  );

  const setQuery = useCallback(
    (nextQuery: string | null | undefined) => {
      setParams({ q: nextQuery || null }, { replace: true });
    },
    [setParams],
  );

  const setSection = useCallback(
    (nextSection: string | null | undefined) => {
      setParams({ section: nextSection || null }, { replace: true });
    },
    [setParams],
  );

  return {
    searchParams,
    tab,
    id,
    status,
    q,
    section,
    getParam,
    setParams,
    setTab,
    setId,
    clearId,
    setStatus,
    setQuery,
    setSection,
  };
}
