import { describe, expect, it } from 'vitest';

import { isCatalogFeedDocument, normalizeFeedLink, parseFeedItems } from '@/services/feeds/news/parse';

const SAMPLE_RSS = `<?xml version="1.0"?>
<rss version="2.0">
  <channel>
    <item>
      <title>Test Alert</title>
      <link>https://example.com/post/1</link>
      <pubDate>Mon, 01 Jan 2024 12:00:00 GMT</pubDate>
      <description><![CDATA[<p>First paragraph of the story.</p>]]></description>
    </item>
  </channel>
</rss>`;

describe('news parse', () => {
  it('parses rss items with source name from catalog url', () => {
    const items = parseFeedItems(
      SAMPLE_RSS,
      'https://www.bleepingcomputer.com/feed/',
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe('Test Alert');
    expect(items[0]?.source).toBe('BleepingComputer');
    expect(items[0]?.link).toBe('https://example.com/post/1');
    expect(items[0]?.summary).toBe('First paragraph of the story.');
  });

  it('rejects non-http links', () => {
    expect(normalizeFeedLink('javascript:alert(1)')).toBe('');
    expect(normalizeFeedLink('ftp://example.com/x')).toBe('');
  });

  it('accepts https links', () => {
    expect(normalizeFeedLink('https://example.com/a')).toBe('https://example.com/a');
  });

  it('parses atom entries with summary', () => {
    const atom = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <title>Atom Alert</title>
    <link rel="alternate" href="https://example.com/atom/1"/>
    <published>2026-06-18T12:00:00Z</published>
    <summary>Short atom blurb about the alert.</summary>
  </entry>
</feed>`;
    const items = parseFeedItems(atom, 'https://www.bleepingcomputer.com/feed/');
    expect(items).toHaveLength(1);
    expect(items[0]?.link).toBe('https://example.com/atom/1');
    expect(items[0]?.summary).toBe('Short atom blurb about the alert.');
  });

  it('falls back to content:encoded when description is missing', () => {
    const rss = `<?xml version="1.0"?>
<rss version="2.0">
  <channel>
    <item>
      <title>Encoded</title>
      <link>https://example.com/post/2</link>
      <pubDate>Mon, 01 Jan 2024 12:00:00 GMT</pubDate>
      <content:encoded><![CDATA[<p>From content encoded.</p>]]></content:encoded>
    </item>
  </channel>
</rss>`;
    const items = parseFeedItems(rss, 'https://www.bleepingcomputer.com/feed/');
    expect(items[0]?.summary).toBe('From content encoded.');
  });

  it('stops after maxItems without materializing the whole feed', () => {
    const many = Array.from({ length: 40 }, (_, i) => {
      return `<item><title>T${i}</title><link>https://example.com/${i}</link><pubDate>Mon, 01 Jan 2024 12:00:00 GMT</pubDate><description>d</description></item>`;
    }).join('');
    const xml = `<?xml version="1.0"?><rss><channel>${many}</channel></rss>`;
    const items = parseFeedItems(xml, 'https://www.bleepingcomputer.com/feed/', 8);
    expect(items).toHaveLength(8);
    expect(items[0]?.title).toBe('T0');
    expect(items[7]?.title).toBe('T7');
  });

  it('truncates huge content:encoded before building the summary', () => {
    const huge = `<p>${'word '.repeat(800)}</p>`;
    const rss = `<?xml version="1.0"?>
<rss version="2.0">
  <channel>
    <item>
      <title>Huge</title>
      <link>https://example.com/huge</link>
      <pubDate>Mon, 01 Jan 2024 12:00:00 GMT</pubDate>
      <content:encoded><![CDATA[${huge}]]></content:encoded>
    </item>
  </channel>
</rss>`;
    const items = parseFeedItems(rss, 'https://www.bleepingcomputer.com/feed/');
    expect(items[0]?.summary?.length).toBeLessThanOrEqual(280);
    expect(items[0]?.summary?.endsWith('…')).toBe(true);
  });

  it('decodes common and double-encoded HTML entities in titles', () => {
    const rss = `<?xml version="1.0"?>
<rss version="2.0">
  <channel>
    <item>
      <title>CrowdStrike&amp;rsquo;s Report &amp; the Gartner&amp;reg; List</title>
      <link>https://example.com/entity</link>
    </item>
  </channel>
</rss>`;
    const items = parseFeedItems(rss, 'https://www.crowdstrike.com/en-us/blog/feed');
    expect(items[0]?.title).toBe('CrowdStrike\u2019s Report & the Gartner\u00AE List');
  });

  it('accepts feed documents with trailing HTML comments after the root close', () => {
    const body =
      '<?xml version="1.0"?><rss><channel><item><title>A</title><link>https://example.com/a</link></item></channel></rss>\n<!-- Served by W3 Total Cache -->';
    expect(isCatalogFeedDocument(body)).toBe(true);
    expect(isCatalogFeedDocument('<html><body>login</body></html>')).toBe(false);
  });
});
