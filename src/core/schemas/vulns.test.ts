// Heimdal yanıtlarının küçük ve güvenli iç biçime çevrilmesi.

import { expect, it } from 'vitest';

import { parseVulnDetail, parseVulnEvents, parseVulnList } from './vulns';

const ROW = {
  cve_id: 'CVE-2026-6460', title: 'Type confusion', vendor: 'n/a', product: 'PostgreSQL', cvss: 8.8, epss: 0.42,
  e_level: 3, kev_date: null, kev_due: null, ransomware: 0, trending: true, old_level: 1, new_level: 3,
};

it('reads a list and drops only the broken rows', () => {
  const list = parseVulnList({ total: 7, items: [ROW, { cve_id: 'nope', e_level: 3 }, null, { ...ROW, cve_id: 'CVE-2026-1111', e_level: 9 }] });
  expect(list?.total).toBe(7);
  expect(list?.items.map((item) => item.cve)).toEqual(['CVE-2026-6460']);
  expect(list?.items[0]).toMatchObject({ level: 3, vendor: '', product: 'PostgreSQL', epss: 0.42, trending: true, kev: '', ransomware: false });
});

it.each([null, 'x', {}, { items: 'x' }])('rejects a list that is not one: %j', (raw) => {
  expect(parseVulnList(raw)).toBeNull();
});

const evidence = (source: string, kind: string, extra: object = {}) =>
  ({ source, kind, url: `https://e.test/${source}`, detail: `${source} detail`, confidence: 'high', first_seen: '2026-12-01T00:00:00Z', source_date: '2026-11-30', ...extra });

const RAW = {
  ...ROW, description: 'D', exposure: 'open', exposure_reason: 'ağ üzerinden', conflict: false, published: '2026-08-01T10:00:00Z',
  first_active_at: '0001-01-01',
  evidence: [
    evidence('circl', 'active', { confidence: 'low', low_reason: 'topluluk bildirimi' }),
    evidence('vulncheck_kev', 'active'), evidence('cisa_kev', 'active'), evidence('cisa_kev', 'active'),
    evidence('metasploit', 'weaponized', { url: 'javascript:alert(1)' }),
    evidence('exploitdb', 'poc'), evidence('poc_github', 'poc', { url: 'https://github.com/A/B' }),
  ],
  affected: [
    { vendor: 'n/a', product: 'PostgreSQL', versions: JSON.stringify([
      { version: '18', lessThan: '18.7', status: 'affected' }, { version: '0', lessThanOrEqual: '9.1', status: 'affected' },
      { version: '19', status: 'unaffected' }, { version: 'n/a', status: 'affected' }, { version: '< 26.1', status: 'affected' }]) },
    { vendor: '', product: 'Broken', versions: '{not json' },
  ],
  fixed_versions: { items: [{ vendor: 'x', product: 'PostgreSQL', versions: [{ branch: '18', fixed: '18.7' }, { branch: '17', fixed: '17.12' }] }] },
  poc_repos: [
    { url: 'https://github.com/a/b', stars: 2, verdict: 'supheli' }, { url: 'https://github.com/c/d', stars: 9, verdict: 'guvenilir' },
    { url: 'ftp://x', stars: 1, verdict: 'guvenilir' },
  ],
  events: [{ old_level: 1, new_level: 3, at: '2026-12-29T07:55:08Z', kind: 'level', source: 'vulncheck_kev' }, { kind: 'level' }],
};

it('puts the strongest official evidence first as the reason', () => {
  const detail = parseVulnDetail(RAW)!;
  expect(detail).toMatchObject({ reason: 'cisa_kev detail', reasonSource: 'cisa_kev', otherSources: 1, firstActive: '' });
});

it('groups evidence per source and keeps low confidence apart', () => {
  const detail = parseVulnDetail(RAW)!;
  expect(detail.evidence.map((e) => [e.source, e.kind, e.count])).toEqual([
    ['cisa_kev', 'active', 2], ['vulncheck_kev', 'active', 1], ['metasploit', 'weaponized', 1], ['exploitdb', 'poc', 1], ['poc_github', 'poc', 1],
  ]);
  expect(detail.lowEvidence).toBe(1);
  expect(detail.evidence.find((e) => e.source === 'metasploit')?.url).toBe('');
});

it('shows affected ranges and fixed versions as short text', () => {
  const detail = parseVulnDetail(RAW)!;
  expect(detail.affected).toEqual([
    { product: 'PostgreSQL', versions: ['18 < 18.7', '≤ 9.1', '< 26.1'] }, { product: 'Broken', versions: [] },
  ]);
  expect(detail.fixed).toEqual([{ product: 'PostgreSQL', versions: ['18.7', '17.12'] }]);
});

it('lists exploits by trust and does not repeat an analysed repository', () => {
  const detail = parseVulnDetail(RAW)!;
  expect(detail.pocs.map((p) => [p.url, p.verdict])).toEqual([
    ['https://github.com/c/d', 'trusted'], ['https://e.test/exploitdb', 'none'], ['https://github.com/a/b', 'suspicious'],
  ]);
});

it('stays small for a CVE with hundreds of records', () => {
  const many = Array.from({ length: 700 }, (_, i) => evidence('poc_github', 'poc', { url: `https://github.com/x/${String(i)}`, detail: 'x'.repeat(900) }));
  const detail = parseVulnDetail({ ...RAW, evidence: many, description: 'y'.repeat(50_000) })!;
  expect(JSON.stringify(detail).length).toBeLessThan(12_000);
  expect(detail.morePocs).toBeGreaterThan(600);
});

it('accepts a detail with nothing but the CVE and its level', () => {
  expect(parseVulnDetail({ cve_id: 'CVE-2026-1111', e_level: 0 })).toMatchObject({ level: 0, cvss: null, reason: '', affected: [], pocs: [] });
});

it('rejects a detail without a valid CVE', () => {
  expect(parseVulnDetail({ detail: 'CVE bulunamadı' })).toBeNull();
});

it('reads events and skips the unusable ones', () => {
  const at = '2026-12-29T07:55:08Z';
  expect(parseVulnEvents([
    { id: 5, cve_id: 'CVE-2026-6460', kind: 'level', source: 'x', old_level: 1, new_level: 3, at, title: 'T', vendor: null, product: 'P' }, { id: 'x' },
  ])).toEqual([{ id: 5, cve: 'CVE-2026-6460', kind: 'level', source: 'x', from: 1, level: 3, at: Date.parse(at), title: 'T', vendor: '', product: 'P' }]);
  expect(parseVulnEvents({})).toBeNull();
});
