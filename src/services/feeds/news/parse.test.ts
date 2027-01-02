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

  describe('round-9 regressions', () => {
    const U = 'https://www.bleepingcomputer.com/feed/';
    const rss = (inner: string) => `<?xml version="1.0"?><rss><channel><item>${inner}</item></channel></rss>`;
    const one = (inner: string) => parseFeedItems(rss(inner), U)[0];
    const L = '<link>https://example.com/1</link>';

    it('treats entity-escaped description HTML as markup', () => {
      expect(one(`<title>T</title>${L}<description>&lt;p&gt;Hello &lt;b&gt;world&lt;/b&gt;&lt;/p&gt;</description>`)?.summary).toBe('Hello world');
    });

    it('keeps escaped markup inside CDATA as text', () => {
      expect(one(`<title>T</title>${L}<description><![CDATA[<p>Use &lt;script&gt; carefully</p>]]></description>`)?.summary)
        .toBe('Use <script> carefully');
    });

    it('decodes named, hex and semicolon-less numeric entities in summaries (SANS ISC style)', () => {
      expect(one(`<title>T</title>${L}<description><![CDATA[&#x5b;Guest&#x5d;&#xd; I&#x27m &rsquo;ok&rsquo; &mdash; done&hellip;]]></description>`)?.summary)
        .toBe('[Guest] I\'m ’ok’ — done…');
    });

    it('does not leak a tag cut at the raw-length boundary into the summary', () => {
      const attr = 'x'.repeat(9000);
      const summary = one(`<title>T</title>${L}<description><![CDATA[<p>Intro</p><img src="https://cdn/${attr}"><p>Body</p>]]></description>`)?.summary;
      expect(summary).toBe('Intro');
    });

    it('keeps escaped angle brackets in titles as text', () => {
      expect(one(`<title>XSS via &lt;script&gt; tag in Foo &amp; Bar</title>${L}`)?.title).toBe('XSS via <script> tag in Foo & Bar');
    });

    it('decodes astral code points and drops NUL/control characters', () => {
      expect(one(`<title>Hi &#128512; &#x1F600; A&#0;B&#x7;C</title>${L}`)?.title).toBe('Hi \u{1F600} \u{1F600} ABC');
    });

    it('resolves relative item links against the feed URL', () => {
      expect(one('<title>T</title><link>/2024/post</link>')?.link).toBe('https://www.bleepingcomputer.com/2024/post');
      expect(one('<title>T</title><link>javascript:alert(1)</link>')).toBeUndefined();
    });

    it('picks the Atom alternate link, never rel=self', () => {
      const atom = '<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>T</title>'
        + '<link rel="self" href="https://a.com/feed/1"/><link rel="replies" href="https://a.com/c"/>'
        + '<link href="https://a.com/post"/></entry></feed>';
      expect(parseFeedItems(atom, U)[0]?.link).toBe('https://a.com/post');
    });

    it('skips prefix tags like <items> when scanning blocks', () => {
      const xml = '<rss><channel><items>x</items><item><title>A</title><link>https://a.com/a</link></item></channel></rss>';
      expect(parseFeedItems(xml, U).map(i => i.title)).toEqual(['A']);
    });

    it('stays linear on unclosed items and long whitespace tails', () => {
      const unclosed = `<rss>${'<item><title>x</title>'.repeat(100_000)}</rss>`;
      const ws = `<rss><channel></channel></rss>${' '.repeat(500_000)}x`;
      const commentTail = `<rss></rss>${'<!-- c -->\n'.repeat(50_000)}`;
      const t0 = performance.now();
      expect(parseFeedItems(unclosed, U)).toEqual([]);
      expect(isCatalogFeedDocument(ws)).toBe(false);
      expect(isCatalogFeedDocument(commentTail)).toBe(true);
      expect(performance.now() - t0).toBeLessThan(1000);
    });

    it('still accepts prolog, comments and doctype before the root', () => {
      expect(isCatalogFeedDocument('﻿<?xml version="1.0"?>\n<!-- gen -->\n<!DOCTYPE rss>\n<rss version="2.0"><channel/></rss >')).toBe(true);
      expect(isCatalogFeedDocument('<?xml version="1.0"?><html><body>challenge</body></html>')).toBe(false);
      expect(isCatalogFeedDocument('<rss><channel>')).toBe(false);
    });
  });
});
