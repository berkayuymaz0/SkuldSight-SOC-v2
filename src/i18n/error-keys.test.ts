// errorKey coverage — producers ↔ i18n en/tr ↔ ERROR_MESSAGE_KEYS.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { ERROR_MESSAGE_KEYS, messages, t, setLang, resolveErrorMessage } from '@/i18n';

function walkTsFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === '.output') {
      continue;
    }
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) {
      walkTsFiles(p, out);
      continue;
    }
    if (/\.(ts|tsx)$/.test(name) && !name.endsWith('.test.ts') && !name.endsWith('.test.tsx')) {
      out.push(p);
    }
  }
  return out;
}

function extractErrorKeys(source: string): string[] {
  const keys = new Set<string>();
  // Property / option fields: errorKey: 'errorFoo' | errorKey = "errorFoo"
  const reProp = /errorKey\s*[:=]\s*['"]([a-zA-Z][a-zA-Z0-9]+)['"]/g;
  // Producer helpers / returns / ternary: makeProviderError(..., 'errorFoo'), actionError('errorFoo'), … || 'errorFoo'
  // Skip field-name false positives (`errorKey`, `errorVars`).
  const reLit = /['"](error(?!Key\b|Vars\b)[A-Z][a-zA-Z0-9]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = reProp.exec(source))) {
    keys.add(m[1]!);
  }
  while ((m = reLit.exec(source))) {
    keys.add(m[1]!);
  }
  return [...keys];
}

describe('error message keys', () => {
  it('en and tr message tables have identical key sets', () => {
    const enKeys = Object.keys(messages.en).sort();
    const trKeys = Object.keys(messages.tr).sort();
    expect(trKeys).toEqual(enKeys);
  });

  it('TR undetected shorts are not "temiz"/Tem', () => {
    expect(messages.tr.domainBadgeUndShort).toBe('Ted');
    expect(messages.tr.statUndShort).toBe('Tespitsiz');
    expect(messages.tr.domainBadgeUndShort.toLowerCase()).not.toMatch(/^tem/);
    expect(messages.tr.statUndShort.toLowerCase()).not.toMatch(/temiz/);
  });

  it('ERROR_MESSAGE_KEYS exist in both en and tr tables', () => {
    for (const key of ERROR_MESSAGE_KEYS) {
      expect(messages.en[key], `missing en:${key}`).toBeTypeOf('string');
      expect(messages.tr[key], `missing tr:${key}`).toBeTypeOf('string');
      expect(messages.en[key].length).toBeGreaterThan(0);
      expect(messages.tr[key].length).toBeGreaterThan(0);
    }
  });

  it('every production errorKey literal is a known MessageKey', () => {
    const root = join(process.cwd(), 'src');
    const files = walkTsFiles(root);
    const used = new Set<string>();
    for (const file of files) {
      // Catalog file lists keys; skip self-referential string table.
      if (file.endsWith(`${join('i18n', 'error-keys.ts')}`)) {
        continue;
      }
      for (const key of extractErrorKeys(readFileSync(file, 'utf8'))) {
        used.add(key);
      }
    }
    const known = new Set<string>(ERROR_MESSAGE_KEYS);
    const unknown = [...used].filter((k) => !known.has(k)).sort();
    expect(unknown, `Unknown errorKeys: ${unknown.join(', ')}`).toEqual([]);
  });

  it('resolveErrorMessage prefers i18n over raw English error strings', () => {
    setLang('tr');
    expect(
      resolveErrorMessage({
        errorKey: 'errorPeerTimeout',
        error: 'Peer lookup timed out',
      }),
    ).toBe(t('errorPeerTimeout'));
    expect(
      resolveErrorMessage({
        errorKey: 'errorVtNotFound',
        errorVars: { kind: 'file' },
      }),
    ).toBe(t('errorVtNotFound', { kind: 'file' }));
    setLang('en');
  });

  it('resolveErrorMessage does not leak {status}/{detail} placeholders', () => {
    setLang('en');
    expect(
      resolveErrorMessage({
        errorKey: 'errorVtGeneric',
        error: 'NotFoundError',
      }),
    ).toBe('NotFoundError');
    expect(
      resolveErrorMessage({
        errorKey: 'errorVtGeneric',
        errorVars: { status: '400', detail: 'Bad Request' },
      }),
    ).toBe('VirusTotal error (HTTP 400): Bad Request');
    setLang('en');
  });

  it('resolveErrorMessage scrubs leftover junk after missing errorVars', () => {
    setLang('en');
    expect(resolveErrorMessage({ errorKey: 'errorUrlscanKeyExpired' })).toBe(
      'URLScan.io API key expired. Set a new key in options.',
    );
    expect(resolveErrorMessage({ errorKey: 'errorAbuseKeyExpired' })).toBe(
      'AbuseIPDB API key expired. Set a new key in options.',
    );
    expect(resolveErrorMessage({ errorKey: 'errorVtKeyExpired' })).toBe(
      'VirusTotal API key expired. Set a new key in options.',
    );
    expect(resolveErrorMessage({ errorKey: 'errorUrlscanRequestRejected' })).toBe(
      'URLScan.io rejected the request (HTTP 400). Service explanation. Check the target address and your URLScan account settings. If it persists, include this explanation when requesting support.',
    );
    expect(resolveErrorMessage({ errorKey: 'errorUrlscanKeyExpired' })).not.toMatch(
      /\(\s*days\s*\)/i,
    );
    setLang('tr');
    expect(resolveErrorMessage({ errorKey: 'errorUrlscanKeyExpired' })).toBe(
      'URLScan.io API anahtarının süresi doldu. Ayarlardan yeni anahtar girin.',
    );
    expect(resolveErrorMessage({ errorKey: 'errorUrlscanKeyExpired' })).not.toMatch(
      /\(\s*gün\s*\)/i,
    );
    setLang('en');
  });

  it('resolveErrorMessage falls back when scrubbed template stays broken', () => {
    setLang('en');
    expect(
      resolveErrorMessage({
        errorKey: 'errorVtGeneric',
      }),
    ).toBe(t('errorScanFailed'));
    expect(
      resolveErrorMessage({
        errorKey: 'errorVtGeneric',
        error: 'upstream boom',
      }),
    ).toBe('upstream boom');
    setLang('en');
  });
});
