// RSS/Atom XML parse ve bağlantı normalizasyonu.

import { NEWS_SUMMARY_MAX_CHARS, type FeedItem } from '@/core/schemas/feeds';

import { feedSourceNameFromUrl } from '@/shared/news-sources';

import { stripHtmlToPlainText, truncatePlainSummary } from './html-text';

export { NEWS_SUMMARY_MAX_CHARS };

export const NEWS_MAX_ITEMS_PER_FEED = 8;
/** Strip öncesi ham etiket içeriği üst sınırı (content:encoded vb.). */
export const NEWS_SUMMARY_RAW_MAX_CHARS = 2000;

const NAMED_XML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '\u2019',
  lsquo: '\u2018',
  rdquo: '\u201D',
  ldquo: '\u201C',
  mdash: '\u2014',
  ndash: '\u2013',
  hellip: '\u2026',
  reg: '\u00AE',
  copy: '\u00A9',
  trade: '\u2122',
};

// RSS/Atom XML metnindeki entity ve CDATA bölümlerini düz metne çevirir.
// Double-encoded titles (e.g. CrowdStrike `&amp;rsquo;`) need a second pass.
function decodeXmlEntities(text: unknown): string {
  if (text == null) {
    return '';
  }
  let value = String(text).replace(/<!\[CDATA\[(.*?)\]\]>/gs, '$1');
  for (let pass = 0; pass < 3; pass++) {
    const next = value
      .replace(/&([a-z]+);/gi, (match, name: string) => NAMED_XML_ENTITIES[name.toLowerCase()] ?? match)
      .replace(/&#(\d+);/g, (_, n: string) => {
        const num = Number(n);
        return Number.isFinite(num) ? String.fromCharCode(num) : '';
      })
      .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
        const num = Number.parseInt(hex, 16);
        return Number.isFinite(num) ? String.fromCharCode(num) : '';
      });
    if (next === value) {
      break;
    }
    value = next;
  }
  return value;
}

/**
 * True when the body is an RSS/Atom/RDF document (not an HTML challenge page).
 * Trailing HTML comments are allowed (W3 Total Cache footers, etc.).
 */
export function isCatalogFeedDocument(text: string): boolean {
  const document = String(text || '')
    .trim()
    .replace(/^(?:<\?[\s\S]*?\?>\s*|<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)+/i, '');
  const root = document.match(/^<(rss|feed|rdf:RDF)\b[^>]*>/i);
  if (!root) {
    return false;
  }
  if (root[0].endsWith('/>')) {
    return true;
  }
  const tag = root[1]!;
  const withoutTrailingComments = document.replace(/(?:\s*<!--[\s\S]*?-->)+\s*$/i, '').trimEnd();
  return new RegExp(`</${tag}>\\s*$`, 'i').test(withoutTrailingComments);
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
