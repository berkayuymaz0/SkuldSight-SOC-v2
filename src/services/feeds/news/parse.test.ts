import { describe, expect, it } from 'vitest';

import { normalizeFeedLink, parseFeedItems } from '@/services/feeds/news/parse';

const SAMPLE_RSS = `<?xml version="1.0"?>
<rss version="2.0">
  <channel>
    <item>
      <title>Test Alert</title>
      <link>https://example.com/post/1</link>
      <pubDate>Mon, 01 Jan 2024 12:00:00 GMT</pubDate>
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
  });

  it('rejects non-http links', () => {
    expect(normalizeFeedLink('javascript:alert(1)')).toBe('');
    expect(normalizeFeedLink('ftp://example.com/x')).toBe('');
  });

  it('accepts https links', () => {
    expect(normalizeFeedLink('https://example.com/a')).toBe('https://example.com/a');
  });

  it('parses atom entries', () => {
    const atom = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <title>Atom Alert</title>
    <link rel="alternate" href="https://example.com/atom/1"/>
    <published>2026-06-18T12:00:00Z</published>
  </entry>
</feed>`;
    const items = parseFeedItems(atom, 'https://www.bleepingcomputer.com/feed/');
    expect(items).toHaveLength(1);
    expect(items[0]?.link).toBe('https://example.com/atom/1');
  });
});
