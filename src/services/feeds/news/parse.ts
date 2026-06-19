// RSS/Atom XML parse ve bağlantı normalizasyonu.

import type { FeedItem } from '@/services/storage';

import { feedSourceNameFromUrl } from '@/shared/news-sources';

export const NEWS_MAX_ITEMS_PER_FEED = 8;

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

// RSS veya Atom XML'ini FeedItem listesine dönüştürür.
export function parseFeedItems(
  xmlText: string,
  feedUrl: string,
  maxItems = NEWS_MAX_ITEMS_PER_FEED,
): FeedItem[] {
  const xml = String(xmlText || '');
  const source = feedSourceNameFromUrl(feedUrl);
  const items: FeedItem[] = [];
  const itemBlocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  if (itemBlocks.length > 0) {
    for (let i = 0; i < itemBlocks.length && items.length < maxItems; i++) {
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
  for (let i = 0; i < entryBlocks.length && items.length < maxItems; i++) {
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
