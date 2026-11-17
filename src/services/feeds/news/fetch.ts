// Katalog onaylı RSS feed çekimi — yalnızca tanımlı kaynak URL'leri.

import { fetchTextWithTimeout, NEWS_FETCH_TIMEOUT_MS } from '../cache';
import { getExtensionVersion } from '@/shared/extension-version';
import { getCatalogSourceByUrl, newsSourceKind } from '@/shared/news-sources';
import type { NewsSourceDefinition } from '@/shared/news-sources';

/** URL'nin katalogda tanımlı bir feed endpoint'i olduğunu doğrular. */
export function assertCatalogFeedUrl(url: string): NewsSourceDefinition {
  const source = getCatalogSourceByUrl(url);
  if (!source) {
    throw new Error(`Feed URL not in approved catalog: ${url}`);
  }
  return source;
}

/** Manifest sürümüyle hizalı RSS User-Agent. */
export function rssReaderUserAgent(): string {
  const version = getExtensionVersion() || '2.3.1';
  return `SkuldSight-SOC/${version} (RSS reader)`;
}

/** Onaylı katalog kaynağından RSS/Atom metnini çeker. */
export async function fetchCatalogFeedText(source: NewsSourceDefinition): Promise<string> {
  if (newsSourceKind(source) !== 'rss') {
    throw new Error(`Source ${source.id} is not an RSS feed`);
  }
  assertCatalogFeedUrl(source.url);
  return fetchTextWithTimeout(source.url, NEWS_FETCH_TIMEOUT_MS, {
    headers: {
      Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*',
      'User-Agent': rssReaderUserAgent(),
    },
  });
}
