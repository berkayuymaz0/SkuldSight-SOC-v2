// Dashboard storage okuma + chrome.storage.onChanged aboneliği.

import { useCallback, useEffect, useMemo, useState } from 'react';

import { parseFeedItem } from '@/shared/feeds/parse-feed-item';
import { BATCH_HISTORY_KEY } from '@/shared/storage-keys';
import { storageGet } from '@/shared/storage-gateway';
import { normalizeExternalHttpUrl } from '@/shared/safe-external-url';
import { readScanEventLog, SCAN_EVENTS_KEY } from '@/shared/scan-events';
import { STORAGE_KEYS } from '@/shared/core';
import { getActiveOptionsTab, onOptionsTabChange } from '../../tabs';
import { shouldHandleDashboardStorage } from './dashboard-storage-gate';
import { buildDashboardSelectors, type DashboardSelectors } from './selectors';
import { resolveTimeRange, type TimeRangeId } from './time-range';

const DASHBOARD_KEYS = [
  STORAGE_KEYS.analytics,
  BATCH_HISTORY_KEY,
  STORAGE_KEYS.newsCache,
] as const;

const STORAGE_REFRESH_DEBOUNCE_MS = 200;

export interface DashboardDataState {
  loading: boolean;
  /** True after the first successful (or failed) initial fetch finishes. */
  hasLoaded: boolean;
  selectors: DashboardSelectors;
  news: Array<{ title: string; link: string; pubDate: string; source: string }>;
  refresh: () => void;
  rangeId: TimeRangeId;
  setRangeId: (id: TimeRangeId) => void;
}

interface RawSnapshot {
  eventsRaw: unknown;
  analyticsRaw: unknown;
  batchesRaw: unknown;
  newsRaw: unknown;
}

const EMPTY_SNAPSHOT: RawSnapshot = {
  eventsRaw: [],
  analyticsRaw: null,
  batchesRaw: [],
  newsRaw: [],
};

function parseNews(raw: unknown): Array<{ title: string; link: string; pubDate: string; source: string }> {
  if (!Array.isArray(raw)) return [];
  return raw
    .flatMap((item) => {
      const parsed = parseFeedItem(item);
      if (!parsed) {
        return [];
      }
      const link = normalizeExternalHttpUrl(parsed.link);
      if (!link || link === '#') {
        return [];
      }
      return [
        {
          title: parsed.title,
          link,
          pubDate: parsed.pubDate,
          source: parsed.source,
        },
      ];
    })
    .slice(0, 5);
}

async function fetchDashboardSnapshot(): Promise<RawSnapshot> {
  const [data, events] = await Promise.all([
    storageGet([...DASHBOARD_KEYS]),
    readScanEventLog(storageGet),
  ]);
  return {
    eventsRaw: events,
    analyticsRaw: data[STORAGE_KEYS.analytics],
    batchesRaw: data[BATCH_HISTORY_KEY],
    newsRaw: data[STORAGE_KEYS.newsCache],
  };
}

export function useDashboardData(): DashboardDataState {
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [rangeId, setRangeId] = useState<TimeRangeId>('7d');
  const [snapshot, setSnapshot] = useState<RawSnapshot>(EMPTY_SNAPSHOT);

  const refresh = useCallback(() => {
    setLoading(true);
    void fetchDashboardSnapshot()
      .then((next) => {
        setSnapshot(next);
      })
      .catch((err) => {
        console.error('[SkuldSight:dashboard:load]', err);
      })
      .finally(() => {
        setLoading(false);
        setHasLoaded(true);
      });
  }, []);

  useEffect(() => {
    let cancelled = false;
    let requestId = 0;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const applySnapshot = (next: RawSnapshot, id: number) => {
      if (!cancelled && id === requestId) setSnapshot(next);
    };

    const load = (opts?: { showLoading?: boolean }) => {
      const id = ++requestId;
      if (opts?.showLoading) setLoading(true);
      void fetchDashboardSnapshot()
        .then((next) => applySnapshot(next, id))
        .catch((err) => {
          console.error('[SkuldSight:dashboard:load]', err);
        })
        .finally(() => {
          // Always clear loading when this request is still current — a later
          // background refresh bumps requestId and must not leave the initial
          // showLoading:true paint stuck (opts?.showLoading would skip forever).
          if (!cancelled && id === requestId) {
            setLoading(false);
            setHasLoaded(true);
          }
        });
    };

    load({ showLoading: true });

    const onChanged = (
      changes: { [key: string]: chrome.storage.StorageChange },
      area: string,
    ) => {
      if (area !== 'local') return;
      // Pause storage churn while Analytics tab is hidden.
      if (!shouldHandleDashboardStorage(getActiveOptionsTab())) return;
      if (
        changes[SCAN_EVENTS_KEY] ||
        changes[STORAGE_KEYS.analytics] ||
        changes[BATCH_HISTORY_KEY] ||
        changes[STORAGE_KEYS.newsCache]
      ) {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          load();
        }, STORAGE_REFRESH_DEBOUNCE_MS);
      }
    };
    chrome.storage.onChanged.addListener(onChanged);
    const offTab = onOptionsTabChange((tab) => {
      if (!cancelled && tab === 'analytics') {
        load();
      }
    });
    return () => {
      cancelled = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      chrome.storage.onChanged.removeListener(onChanged);
      offTab();
    };
  }, []);

  const selectors = useMemo(
    () =>
      buildDashboardSelectors({
        eventsRaw: snapshot.eventsRaw,
        analyticsRaw: snapshot.analyticsRaw,
        batchesRaw: snapshot.batchesRaw,
        // Resolved per snapshot: a window fixed at page open would keep growing.
        range: resolveTimeRange(rangeId),
      }),
    [snapshot, rangeId],
  );

  const news = useMemo(() => parseNews(snapshot.newsRaw), [snapshot.newsRaw]);

  return {
    loading,
    hasLoaded,
    selectors,
    news,
    refresh,
    rangeId,
    setRangeId,
  };
}
