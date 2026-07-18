// RSS/Atom XML parse ve bağlantı normalizasyonu.

import type { FeedItem } from '@/services/storage';

import { feedSourceNameFromUrl } from '@/shared/news-sources';

import { stripHtmlToPlainText, truncatePlainSummary } from './html-text';

export const NEWS_MAX_ITEMS_PER_FEED = 8;
/** Kart özeti için düz metin üst sınırı. */
export const NEWS_SUMMARY_MAX_CHARS = 280;
/** Strip öncesi ham etiket içeriği üst sınırı (content:encoded vb.). */
export const NEWS_SUMMARY_RAW_MAX_CHARS = 2000;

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

/** Ham etiket içeriğini strip öncesi kısaltır (büyük content:encoded için). */
function extractRssTagRaw(block: string, tagName: string): string {
  const re = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)</${tagName}>`, 'i');
  const m = String(block || '').match(re);
  if (!m?.[1]) {
    return '';
  }
  return String(m[1]).slice(0, NEWS_SUMMARY_RAW_MAX_CHARS);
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

/** RSS/Atom blokundan özet metnini ayıklar, HTML'i temizler ve kısaltır. */
function extractItemSummary(block: string, isAtom: boolean): string {
  const rawInner = isAtom
    ? extractRssTagRaw(block, 'summary') || extractRssTagRaw(block, 'content')
    : extractRssTagRaw(block, 'description') || extractRssTagRaw(block, 'content:encoded');
  const text = stripHtmlToPlainText(rawInner);
  return truncatePlainSummary(text, NEWS_SUMMARY_MAX_CHARS);
}

// RSS item'dan kalıcı makale bağlantısını (link veya guid) çözümler.
function rssItemPermalink(block: string): string {
  const link = extractRssTag(block, 'link');
  if (link) {
    return normalizeFeedLink(link);
  }
  const linkHref = block.match(/<link[^>]*\bhref=["']([^"']+)["'][^>]*\/?>/i);
  if (linkHref?.[1]) {
    return normalizeFeedLink(decodeXmlEntities(linkHref[1]));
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

function pushParsedItem(
  items: FeedItem[],
  source: string,
  title: string,
  link: string,
  pubDate: string,
  summary: string,
  maxItems: number,
): boolean {
  if (!title || !link || items.length >= maxItems) {
    return items.length >= maxItems;
  }
  items.push({
    title: title.slice(0, 300),
    link,
    pubDate: pubDate.slice(0, 120),
    source,
    ...(summary ? { summary } : {}),
  });
  return items.length >= maxItems;
}

// RSS veya Atom XML'ini FeedItem listesine dönüştürür (erken çıkışlı incremental scan).
export function parseFeedItems(
  xmlText: string,
  feedUrl: string,
  maxItems = NEWS_MAX_ITEMS_PER_FEED,
): FeedItem[] {
  const xml = String(xmlText || '');
  const source = feedSourceNameFromUrl(feedUrl);
  const items: FeedItem[] = [];

  const itemRe = /<item\b[\s\S]*?<\/item>/gi;
  let itemMatch: RegExpExecArray | null;
  let sawItem = false;
  while ((itemMatch = itemRe.exec(xml)) !== null) {
    sawItem = true;
    const block = itemMatch[0]!;
    const title = extractRssTag(block, 'title');
    const link = rssItemPermalink(block);
    const pubDate = extractRssTag(block, 'pubDate');
    const summary = extractItemSummary(block, false);
    if (pushParsedItem(items, source, title, link, pubDate, summary, maxItems)) {
      return items;
    }
  }
  if (sawItem) {
    return items;
  }

  const entryRe = /<entry\b[\s\S]*?<\/entry>/gi;
  let entryMatch: RegExpExecArray | null;
  while ((entryMatch = entryRe.exec(xml)) !== null) {
    const block = entryMatch[0]!;
    const title = extractRssTag(block, 'title');
    const link = normalizeFeedLink(extractAtomLink(block));
    const pubDate = extractRssTag(block, 'published') || extractRssTag(block, 'updated');
    const summary = extractItemSummary(block, true);
    if (pushParsedItem(items, source, title, link, pubDate, summary, maxItems)) {
      return items;
    }
  }
  return items;
}
