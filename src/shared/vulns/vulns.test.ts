// CVE bulma, adres üretme ve özet metinleri.

import { afterEach, describe, expect, it } from 'vitest';

import type { VulnDetail } from '@/core/schemas/vulns';
import { setLang, t } from '@/i18n';

import { exactCve, findCveRanges, findCves, heimdalUrlFor, vulnProduct } from './index';
import { buildVulnMessage, buildVulnTicket } from './summary';

afterEach(() => setLang('en'));

it.each([
  ['CVE-2024-3400', 'CVE-2024-3400'],
  [' cve-2024-3400 ', 'CVE-2024-3400'],
  ['CVE‑2024‑3400', 'CVE-2024-3400'],
  ['CVE-2024-3400.', 'CVE-2024-3400'],
  ['PAN-OS CVE-2024-3400', ''],
  ['CVE-2024-12', ''],
  ['', ''],
])('exactCve(%s) is %s', (text, cve) => {
  expect(exactCve(text)).toBe(cve);
});

it('finds each CVE in a text once, in order', () => {
  expect(findCves('cve-2024-3400, CVE-2021-44228 and CVE-2024-3400; xCVE-2020-1111 CVE-2020-11112222333'))
    .toEqual(['CVE-2024-3400', 'CVE-2021-44228']);
});

it('builds site addresses on the Heimdal origin only', () => {
  expect(heimdalUrlFor('CVE-2024-3400')).toBe('https://heimdal-eye.site/?cve=CVE-2024-3400');
  expect(heimdalUrlFor()).toBe('https://heimdal-eye.site/');
});

it.each([
  ['Fortinet', 'FortiOS', 'Fortinet FortiOS'],
  ['PostgreSQL', 'PostgreSQL', 'PostgreSQL'],
  ['n/a', 'upx', 'upx'],
  ['', '', ''],
])('product of %s / %s is %s', (vendor, product, text) => {
  expect(vulnProduct({ vendor, product })).toBe(text);
});

const DETAIL: VulnDetail = {
  cve: 'CVE-2024-3400', level: 3, title: 'PAN-OS command injection', vendor: 'Palo Alto Networks', product: 'PAN-OS',
  cvss: 10, epss: 0.999, kev: '2024-04-12', kevDue: '2024-04-19', ransomware: true, trending: false,
  description: 'Long text', exposure: 'open', exposureReason: '', conflict: false, published: '2024-04-12', firstActive: '',
  reason: 'KEV\'e eklendi 2024-04-12', reasonSource: 'cisa_kev', otherSources: 2,
  fixed: [{ product: 'PAN-OS', versions: ['10.2.9-h1', '11.0.4-h1'] }],
  affected: [{ product: 'PAN-OS', versions: ['10.2.0 < 10.2.9-h1'] }], moreAffected: 0,
  evidence: [], lowEvidence: 0, pocs: [], morePocs: 0, events: [],
};

it('writes a chat message of a few lines with the link last', () => {
  const lines = buildVulnMessage(DETAIL, t).split('\n');
  expect(lines[0]).toBe('CVE-2024-3400 — E3 Actively exploited');
  expect(lines).toContain('Fixed in: PAN-OS 10.2.9-h1, 11.0.4-h1');
  expect(lines.at(-1)).toBe('https://heimdal-eye.site/?cve=CVE-2024-3400');
  expect(lines.length).toBeLessThanOrEqual(6);
});

it('writes a ticket with severity, versions and dates, in the chosen language', () => {
  setLang('tr');
  const text = buildVulnTicket(DETAIL, t);
  expect(text).toContain('Seviye: E3 Aktif sömürü');
  expect(text).toContain('CVSS: 10.0');
  expect(text).toContain('EPSS: %99,9');
  expect(text).toContain('2024-04-19');
  expect(text).toContain('PAN-OS: 10.2.0 < 10.2.9-h1');
});

it('leaves out lines without data', () => {
  const text = buildVulnTicket({ ...DETAIL, cvss: null, epss: null, kev: '', kevDue: '', fixed: [], affected: [], reason: '' }, t);
  expect(text).not.toMatch(/CVSS|EPSS|KEV|Fixed|Affected|undefined|null/);
});

describe('findCveRanges', () => {
  it('says where each CVE stands, whatever hyphen the page uses', () => {
    const text = 'See cve-2024-3400, CVE\u20112021\u201144228 and CVE-2024-3400.';
    const ranges = findCveRanges(text);
    expect(ranges.map(({ value }) => value)).toEqual(['CVE-2024-3400', 'CVE-2021-44228', 'CVE-2024-3400']);
    expect(text.slice(ranges[1]!.start, ranges[1]!.end)).toBe('CVE\u20112021\u201144228');
  });
});
