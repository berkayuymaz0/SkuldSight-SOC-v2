// RSS haber feed'lerini çeker, parse eder ve önbelleğe yazar.

import { localStorage } from '@/services/storage';
import type { FeedItem } from '@/services/storage';
import { STORAGE_KEYS } from '@/shared/core';
import { APP_NAME, showNotification } from '@/services/notifications';
import { isNotifyNewsEnabled } from '@/services/settings-uimode';

import { buildSeenKeyMap, fetchTextWithTimeout, NEWS_FETCH_TIMEOUT_MS } from './cache';

/** Canonical HTTPS endpoints; Dark Reading RSS is behind Cloudflare (no usable XML for extensions). */
export const NEWS_FEED_URLS = [
  'https://www.bleepingcomputer.com/feed/',
  'https://cyberscoop.com/feed/',
  'https://krebsonsecurity.com/feed/',
  'https://www.securityweek.com/feed/',
  'https://feeds.feedburner.com/TheHackersNews',
] as const;

export const NEWS_CACHE_KEY = STORAGE_KEYS.newsCache;
export const NEWS_CACHE_AT_KEY = STORAGE_KEYS.newsFetchedAt;
export const NEWS_CACHE_TTL_MS = 10 * 60 * 1000;
export const NEWS_MAX_ITEMS = 20;
/** Limit parallel RSS fetches to reduce connection pressure on slow hosts. */
export const NEWS_FEED_FETCH_CONCURRENCY = 3;

export interface FeedPayload {
  ok: boolean;
  items: FeedItem[];
  fetchedAt: number;
  cached: boolean;
  stale?: boolean;
  warning?: string;
}

// RSS/Atom XML metnindeki entity ve CDATA bölümlerini düz metne çevirir.
function decodeXmlEntities(text: unknown): string {
  if (text == null) {
    return '';
  }
  return String(text)
    .replace(/<!\[CDATA\[(.*?)\]\]>/gs, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#8217;/g, "'")
    .replace(/&#8216;/g, "'")
    .replace(/&#8220;/g, '"')
    .replace(/&#8221;/g, '"')
    .replace(/&#8230;/g, '...')
    .replace(/&#(\d+);/g, (_, n: string) => {
      const num = Number(n);
      return Number.isFinite(num) ? String.fromCharCode(num) : '';
    });
}

// RSS item bloğundan belirtilen etiketin iç metnini ayıklar.
function extractRssTag(block: string, tagName: string): string {
  const re = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)</${tagName}>`, 'i');
  const m = String(block || '').match(re);
  return m ? decodeXmlEntities(m[1]).replace(/<[^>]+>/g, '').trim() : '';
}

// Feed URL'sinden kullanıcıya gösterilecek kaynak adını türetir.
export function feedSourceFromUrl(feedUrl: string): string {
  const u = String(feedUrl || '').toLowerCase();
  if (u.includes('bleepingcomputer.com')) {
    return 'BleepingComputer';
  }
  if (u.includes('cyberscoop.com')) {
    return 'CyberScoop';
  }
  if (u.includes('krebsonsecurity.com')) {
    return 'Krebs on Security';
  }
  if (u.includes('thehackernews.com') || u.includes('thehackersnews')) {
    return 'The Hacker News';
  }
  if (u.includes('securityweek.com') || u.includes('feedburner.com/securityweek')) {
    return 'SecurityWeek';
  }
  return 'News';
}

// Atom entry bloğundan alternate link href değerini çıkarır.
function extractAtomLink(block: string): string {
  const s = String(block || '');
  const relFirst =
    /<link[^>]*\brel=["']alternate["'][^>]*\bhref=["']([^"']+)["'][^>]*\/?>/i;
  const mRel = s.match(relFirst);
  if (mRel?.[1]) {
    return decodeXmlEntities(mRel[1]).trim();
  }
  const hrefFirst =
    /<link[^>]*\bhref=["']([^"']+)["'][^>]*\brel=["']alternate["'][^>]*\/?>/i;
  const mHrefRel = s.match(hrefFirst);
  if (mHrefRel?.[1]) {
    return decodeXmlEntities(mHrefRel[1]).trim();
  }
  const hrefRe = /<link[^>]*\bhref=["']([^"']+)["'][^>]*\/?>/i;
  const hrefMatch = s.match(hrefRe);
  return hrefMatch?.[1] ? decodeXmlEntities(hrefMatch[1]).trim() : '';
}

// RSS item'dan kalıcı makale bağlantısını (link veya guid) çözümler.
function rssItemPermalink(block: string): string {
  const link = extractRssTag(block, 'link');
  if (link) {
    return normalizeFeedLink(link);
  }
  const guid = extractRssTag(block, 'guid');
  if (guid && /^https?:\/\//i.test(guid)) {
    return normalizeFeedLink(guid);
  }
  return '';
}

// Feed bağlantısını yalnızca http/https şemalarına izin vererek normalize eder.
export function normalizeFeedLink(rawLink: string): string {
  const href = String(rawLink || '').trim();
  if (!href) {
    return '';
  }
  try {
    const parsed = new URL(href);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href.slice(0, 1000);
    }
  } catch {
    // ignore invalid URLs
  }
  return '';
}

// RSS veya Atom XML'ini FeedItem listesine dönüştürür.
export function parseFeedItems(xmlText: string, feedUrl: string): FeedItem[] {
  const xml = String(xmlText || '');
  const source = feedSourceFromUrl(feedUrl);
  const items: FeedItem[] = [];
  const itemBlocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  if (itemBlocks.length > 0) {
    for (let i = 0; i < itemBlocks.length && items.length < NEWS_MAX_ITEMS; i++) {
      const block = itemBlocks[i]!;
      const title = extractRssTag(block, 'title');
      const link = rssItemPermalink(block);
      const pubDate = extractRssTag(block, 'pubDate');
      if (!title || !link) {
        continue;
      }
      items.push({
        title: title.slice(0, 300),
        link,
        pubDate: pubDate.slice(0, 120),
        source,
      });
    }
    return items;
  }
  const entryBlocks = xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
  for (let i = 0; i < entryBlocks.length && items.length < NEWS_MAX_ITEMS; i++) {
    const block = entryBlocks[i]!;
    const title = extractRssTag(block, 'title');
    const link = normalizeFeedLink(extractAtomLink(block));
    const pubDate = extractRssTag(block, 'published') || extractRssTag(block, 'updated');
    if (!title || !link) {
      continue;
    }
    items.push({
      title: title.slice(0, 300),
      link,
      pubDate: pubDate.slice(0, 120),
      source,
    });
  }
  return items;
}

// Tüm haber feed'lerini paralel (sınırlı eşzamanlılıkla) çekip birleştirir ve önbelleğe yazar.
export async function fetchNewsFeedNow(): Promise<FeedPayload> {
  const urls = NEWS_FEED_URLS;
  const settled: PromiseSettledResult<FeedItem[]>[] = [];
  for (let offset = 0; offset < urls.length; offset += NEWS_FEED_FETCH_CONCURRENCY) {
    const chunk = urls.slice(offset, offset + NEWS_FEED_FETCH_CONCURRENCY);
    const part = await Promise.allSettled(
      chunk.map(async (url) => {
        const text = await fetchTextWithTimeout(url, NEWS_FETCH_TIMEOUT_MS);
        return parseFeedItems(text, url);
      }),
    );
    settled.push(...part);
  }
  const merged: FeedItem[] = [];
  const errors: string[] = [];
  for (let i = 0; i < settled.length; i++) {
    const row = settled[i]!;
    if (row.status === 'fulfilled') {
      merged.push(...(row.value || []));
    } else {
      errors.push(
        row.reason && row.reason.message
          ? String(row.reason.message)
          : 'feed failed',
      );
    }
  }
  const seen: Record<string, boolean> = {};
  const items = merged
    .filter((it) => {
      const key = String(`${it.link || ''}|${it.title || ''}`).trim();
      if (!key || seen[key]) {
        return false;
      }
      seen[key] = true;
      return true;
    })
    .sort((a, b) => {
      const ta = Date.parse(a.pubDate || '') || 0;
      const tb = Date.parse(b.pubDate || '') || 0;
      return tb - ta;
    })
    .slice(0, NEWS_MAX_ITEMS);
  if (!items.length && errors.length) {
    throw new Error(errors[0] || 'No news items parsed from feeds');
  }
  const fetchedAt = Date.now();
  if (items.length > 0) {
    await localStorage.setItem(NEWS_CACHE_KEY, items);
    await localStorage.setItem(NEWS_CACHE_AT_KEY, fetchedAt);
  }
  return {
    ok: true,
    items,
    fetchedAt,
    cached: false,
    warning: '',
  };
}

// Önbellekten haber listesini döndürür; TTL dolmuşsa veya forceRefresh ise yeniden çeker.
export async function getNewsPayload(forceRefresh = false): Promise<FeedPayload> {
  const cache = (await localStorage.getItem(NEWS_CACHE_KEY)) ?? [];
  const fetchedAt = Number(await localStorage.getItem(NEWS_CACHE_AT_KEY)) || 0;
  const isFresh =
    cache.length > 0 && fetchedAt > 0 && Date.now() - fetchedAt < NEWS_CACHE_TTL_MS;
  if (!forceRefresh && isFresh) {
    return { ok: true, items: cache, fetchedAt, cached: true };
  }
  try {
    const fresh = await fetchNewsFeedNow();
    if (fresh.items && fresh.items.length > 0) {
      return fresh;
    }
    if (cache.length > 0) {
      return {
        ok: true,
        items: cache,
        fetchedAt,
        cached: true,
        stale: true,
        warning: fresh.warning || 'Feed refresh returned no items',
      };
    }
    return {
      ok: true,
      items: [],
      fetchedAt: Date.now(),
      cached: false,
      warning: fresh.warning || 'Feed refresh returned no items',
    };
  } catch (err) {
    if (cache.length > 0) {
      return {
        ok: true,
        items: cache,
        fetchedAt,
        cached: true,
        stale: true,
        warning: err instanceof Error ? err.message : 'Feed refresh failed',
      };
    }
    throw err;
  }
}

// Haber öğesi için benzersiz karşılaştırma anahtarı üretir (link veya başlık).
export function uniqueNewsKey(item: FeedItem | null | undefined): string {
  const link = item?.link ? String(item.link).trim() : '';
  const title = item?.title ? String(item.title).trim() : '';
  return (link || title).slice(0, 1200);
}

// Önceki haber listesine göre yeni gelen öğe sayısını hesaplar.
export function countNewNewsItems(prevItems: FeedItem[], nextItems: FeedItem[]): number {
  const seen = buildSeenKeyMap(prevItems, uniqueNewsKey);
  const next = Array.isArray(nextItems) ? nextItems : [];
  let count = 0;
  for (let i = 0; i < next.length; i++) {
    const key = uniqueNewsKey(next[i]);
    if (key && !seen[key]) {
      count++;
    }
  }
  return count;
}

// Yeni haber öğelerinin kaynak sitelerini benzersiz olarak toplar.
export function collectNewNewsSources(prevItems: FeedItem[], nextItems: FeedItem[]): string[] {
  const seen = buildSeenKeyMap(prevItems, uniqueNewsKey);
  const next = Array.isArray(nextItems) ? nextItems : [];
  const sources: Record<string, boolean> = {};
  for (let i = 0; i < next.length; i++) {
    const item = next[i]!;
    const key = uniqueNewsKey(item);
    if (!key || seen[key]) {
      continue;
    }
    const source = String(item.source || '').trim();
    if (!source) {
      continue;
    }
    sources[source] = true;
  }
  return Object.keys(sources).sort();
}

// Yeni haber sayısı ve kaynakları hakkında kullanıcıya chrome bildirimi gösterir.
export function notifyNewNewsItems(count: number, sourceNames: string[]): void {
  if (!count || count < 1 || !isNotifyNewsEnabled()) {
    return;
  }
  let msg =
    count === 1
      ? '1 new news item is available.'
      : `${String(count)} new news items are available.`;
  const list = Array.isArray(sourceNames) ? sourceNames : [];
  if (list.length > 0) {
    const shown = list.slice(0, 3).join(', ');
    const more = list.length > 3 ? ` +${String(list.length - 3)}` : '';
    msg += ` Sources: ${shown}${more}.`;
  }
  showNotification('news', `${APP_NAME} — News`, msg);
}
