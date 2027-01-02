// Sayfa metni extract kenar durumları — modül analizinde (2026-12-20) probe ile bulunan hatalar.

import { describe, expect, it } from 'vitest';

import { refangTextWithMap } from '@/core/ioc/normalize';
import { collectIocRanges } from './collect-ranges';
import { textMayContainIoc } from './registry';

function extract(text: string): string[] {
  return collectIocRanges(text).map((r) => `${r.kind}:${r.value}`);
}

describe('IPv6 in page text', () => {
  it('keeps compressed addresses whole instead of cutting at "::"', () => {
    expect(extract('dns 2001:4860:4860::8888 and 2a00:1450:4001:82a::200e.')).toEqual([
      'ip:2001:4860:4860::8888',
      'ip:2a00:1450:4001:82a::200e',
    ]);
  });

  it('still finds the full uncompressed form', () => {
    expect(extract('addr 2a00:1450:4001:0082:0000:0000:0000:200e ok')).toEqual([
      'ip:2a00:1450:4001:0082:0000:0000:0000:200e',
    ]);
  });

  it('ignores code tokens, MAC addresses and clock times', () => {
    expect(extract('call abc::def and dead::beef, mac 00:1A:2B:3C:4D:5E at 12:30:45')).toEqual([]);
  });

  it('extracts the IPv4 part of a mapped address', () => {
    expect(extract('x ::ffff:8.8.8.8 y')).toEqual(['ip:8.8.8.8']);
  });
});

describe('IPv4 in page text', () => {
  it('skips 4-part slices of longer dotted numbers (OIDs) but keeps standalone quads', () => {
    expect(extract('OID 1.3.6.1.4.1.311 and 1.2.3.4.5 vs 2.1.0.12 and 8.8.8.8.')).toEqual([
      'ip:2.1.0.12',
      'ip:8.8.8.8',
    ]);
  });
});

describe('URLs in page text', () => {
  it('keeps balanced parentheses and trims an unbalanced closing one', () => {
    expect(
      extract('https://en.wikipedia.org/wiki/Foo_(bar) (see https://evil.com/x) [md](https://evil.com/y).'),
    ).toEqual([
      'url:https://en.wikipedia.org/wiki/Foo_(bar)',
      'url:https://evil.com/x',
      'url:https://evil.com/y',
    ]);
  });
});

describe('defanged domains', () => {
  it.each(['evil[dot]com', 'evil(dot)com', 'evil{.}com', 'evil[.]com'])(
    '%s passes the prefilter and is extracted',
    (text) => {
      expect(textMayContainIoc(text)).toBe(true);
      expect(extract(text)).toEqual(['domain:evil.com']);
    },
  );
});

describe('file names vs domains', () => {
  it('drops single-label names on code-extension TLDs with a file-name signal', () => {
    expect(extract('README.md src/main.rs build.sh setup.py notes.pl')).toEqual([]);
  });

  it('keeps real domains on the same TLDs and phishing-prone .zip/.mov', () => {
    expect(extract('onet.pl allegro.pl b92.rs evil.co.md x.evil.sh setup.zip clip.mov')).toEqual([
      'domain:onet.pl',
      'domain:allegro.pl',
      'domain:b92.rs',
      'domain:evil.co.md',
      'domain:x.evil.sh',
      'domain:setup.zip',
      'domain:clip.mov',
    ]);
  });
});

describe('hashes', () => {
  it('ignores 0x-prefixed hex literals but keeps bare hex digests', () => {
    expect(extract(`tx 0x${'a'.repeat(64)} sha1 3f786850e387550fdab836ed7e6dc881de23001b`)).toEqual([
      'file:3f786850e387550fdab836ed7e6dc881de23001b',
    ]);
  });
});

describe('internationalized domains', () => {
  it('extracts Unicode and punycode domains as punycode values', () => {
    const ranges = collectIocRanges('visit пример.рф, örnek.com.tr and xn--e1afmkfd.xn--p1ai');
    expect(ranges.map((r) => r.value)).toEqual([
      'xn--e1afmkfd.xn--p1ai',
      'xn--rnek-4qa.com.tr',
      'xn--e1afmkfd.xn--p1ai',
    ]);
    // Highlight spans the original Unicode text.
    expect(ranges[1]!.display).toBe('örnek.com.tr');
  });

  it('still finds an ASCII domain glued into CJK text', () => {
    expect(extract('请访问example.com网站')).toEqual(['domain:example.com']);
  });
});

describe('performance', () => {
  it('refangs and extracts large text nodes in linear time', () => {
    // Was ~9 s for 200k chars (non-sticky regex scan per position).
    const text = 'lorem ipsum dolor sit amet evil.com 8.8.8.8 '.repeat(5_000);
    const started = performance.now();
    refangTextWithMap(text);
    collectIocRanges(text);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
