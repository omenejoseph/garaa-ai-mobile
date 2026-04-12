import { useCallback, useEffect, useRef, useState } from 'react';

import { listConnections, type HouseholdConnectionRecord } from '@/src/services/connections-api';
import { useRequestGeneration } from '@/src/utils/request-generation';

const DEFAULT_PER_PAGE = 40;

function onlyAccepted(rows: HouseholdConnectionRecord[]): HouseholdConnectionRecord[] {
  return rows.filter((c) => c.status === 'accepted');
}

/**
 * Paginated accepted connections with optional server-side `search` (debounced).
 * Use for pickers and long lists — do not load all pages at once unless `bootstrapConnectionIds` requires it.
 */
export function useAcceptedConnectionsPaginated(
  householdId: string | null | undefined,
  opts?: {
    enabled?: boolean;
    perPage?: number;
    searchDebounceMs?: number;
    /** Load extra pages until these connection ids appear (e.g. pre-selected shares). */
    bootstrapConnectionIds?: string[];
  }
) {
  const enabled = opts?.enabled !== false && Boolean(householdId?.trim());
  const perPage = opts?.perPage ?? DEFAULT_PER_PAGE;
  const debounceMs = opts?.searchDebounceMs ?? 360;
  const bootstrapKey = opts?.bootstrapConnectionIds?.filter(Boolean).sort().join(',') ?? '';

  const [items, setItems] = useState<HouseholdConnectionRecord[]>([]);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pageRef = useRef(1);
  const itemsLenRef = useRef(0);
  const totalRef = useRef(0);
  const req = useRequestGeneration();
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const householdIdRef = useRef(householdId);
  householdIdRef.current = householdId;

  useEffect(() => {
    searchTimer.current = setTimeout(() => setDebouncedSearch(searchInput.trim()), debounceMs);
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, [searchInput, debounceMs]);

  const loadFirstPage = useCallback(async () => {
    if (!householdId?.trim() || !enabled) return;
    const gen = req.next();
    const hid = householdId.trim();
    setLoading(true);
    setError(null);
    pageRef.current = 1;
    try {
      const { connections, meta } = await listConnections(hid, {
        page: 1,
        perPage,
        search: debouncedSearch || undefined,
      });
      if (!req.isCurrent(gen) || householdIdRef.current !== hid) return;
      const acc = onlyAccepted(connections);
      setItems(acc);
      itemsLenRef.current = acc.length;
      setTotal(meta.total);
      totalRef.current = meta.total;
    } catch (e) {
      if (req.isCurrent(gen) && householdIdRef.current === hid) {
        setError(e instanceof Error ? e.message : 'Could not load.');
        setItems([]);
        itemsLenRef.current = 0;
        setTotal(0);
        totalRef.current = 0;
      }
    } finally {
      if (req.isCurrent(gen) && householdIdRef.current === hid) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [householdId, enabled, perPage, debouncedSearch, req]);

  useEffect(() => {
    void loadFirstPage();
  }, [loadFirstPage]);

  const loadMore = useCallback(async () => {
    if (!householdId?.trim() || !enabled || loading || loadingMore) return;
    if (totalRef.current > 0 && itemsLenRef.current >= totalRef.current) return;
    const hid = householdId.trim();
    const gen = req.next();
    setLoadingMore(true);
    const nextPage = pageRef.current + 1;
    try {
      const { connections, meta } = await listConnections(hid, {
        page: nextPage,
        perPage,
        search: debouncedSearch || undefined,
      });
      if (!req.isCurrent(gen) || householdIdRef.current !== hid) return;
      const accepted = onlyAccepted(connections);
      pageRef.current = nextPage;
      setTotal(meta.total);
      totalRef.current = meta.total;
      setItems((prev) => {
        const seen = new Set(prev.map((c) => c.id));
        const merged = [...prev];
        for (const c of accepted) {
          if (!seen.has(c.id)) {
            seen.add(c.id);
            merged.push(c);
          }
        }
        itemsLenRef.current = merged.length;
        return merged;
      });
    } catch {
      // keep previous items
    } finally {
      if (req.isCurrent(gen) && householdIdRef.current === hid) {
        setLoadingMore(false);
      }
    }
  }, [householdId, enabled, loading, loadingMore, perPage, debouncedSearch, req]);

  useEffect(() => {
    if (!bootstrapKey || !enabled || loading || loadingMore) return;
    const ids = bootstrapKey.split(',').filter(Boolean);
    if (ids.length === 0) return;
    const missing = ids.some((id) => !items.some((c) => c.id === id));
    if (!missing) return;
    if (totalRef.current > 0 && itemsLenRef.current >= totalRef.current) return;
    void loadMore();
  }, [bootstrapKey, items, enabled, loading, loadingMore, loadMore]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    void loadFirstPage();
  }, [loadFirstPage]);

  const hasMore = total > 0 && items.length < total;

  return {
    items,
    searchInput,
    setSearchInput,
    loading,
    loadingMore,
    refreshing,
    error,
    hasMore,
    total,
    loadMore,
    refresh,
  };
}
