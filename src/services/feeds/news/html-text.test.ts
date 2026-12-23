import { describe, expect, it } from 'vitest';

import { decodeEntities, stripHtmlToPlainText, truncatePlainSummary, xmlContentToHtml } from './html-text';

describe('html-text', () => {
  it('drops script/style bodies and comments from summaries', () => {
    expect(stripHtmlToPlainText('<style>.a{}</style><p>Hi</p><script>x()</script><!-- c -->there')).toBe('Hi there');
  });

  it('leaves unknown named entities untouched and decodes double encoding', () => {
    expect(decodeEntities('&foo; &amp;rsquo;')).toBe('&foo; ’');
  });

  it('decodes XML entities outside CDATA only', () => {
    expect(xmlContentToHtml('&lt;b&gt;x&lt;/b&gt;<![CDATA[ &lt;y&gt; ]]>')).toBe('<b>x</b> &lt;y&gt; ');
  });

  it('does not split a surrogate pair when truncating', () => {
    const out = truncatePlainSummary(`${'a'.repeat(8)}\u{1F600}tail`, 10);
    expect(out).toBe(`${'a'.repeat(8)}…`);
  });
});
