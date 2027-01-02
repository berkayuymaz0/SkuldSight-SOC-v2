/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it } from 'vitest';
import { setLang } from '@/i18n';
import { keylessSourceUrl } from '@/shared/integrations/keyless';
import { trimPayloadForHistory } from '@/shared/scan';
import { keylessSummaryContributors } from '@/shared/summary/contributors/keyless';
import { t } from '@/i18n';
import type { ScanResultPayload } from '@/ui/popup/state';
import { keylessCardRenderers, renderKeylessBlock } from './render-keyless';

type Slot = NonNullable<ScanResultPayload['peerSlots']>[string];
const payload = (id: string, slot: Slot, iocKind = 'ip'): ScanResultPayload => ({ ok: true, iocKind, peerSlots: { [id]: slot } });
const card = (id: string) => keylessCardRenderers.find((c) => c.id === id)!;
const host = () => document.createElement('div');
const internetdb = { ok: true, found: true, indicator: '185.220.101.4', ports: [80, 443], tags: ['<img src=x onerror=alert(1)>'],
  hostnames: [], cves: ['CVE-2019-0001', 'CVE-2024-1000'], cveCount: 15, kev: ['CVE-2019-0001'], kevCount: 1, kevState: 'fresh', kevDate: '2026-12-26' };
const listed = { ok: true, found: true, listed: true, indicator: '1.10.16.5', cidr: '1.10.16.0/20', sbl: 'SBL256894', listDate: '2026-12-20', stale: true };

describe('keyless source cards', () => {
  beforeEach(() => setLang('en'));

  it.each(['ok', 'pending', 'error', 'disabled', 'skipped'] as const)('%s visibility', (status) => {
    const shown = card('internetdb').applies(payload('internetdb', { status, detail: internetdb }));
    expect(shown).toBe(status !== 'disabled' && status !== 'skipped');
  });

  it('marks exploited CVEs, counts the rest and warns about inference', () => {
    const el = host();
    renderKeylessBlock(payload('internetdb', { status: 'ok', detail: internetdb, signals: { threatLevel: 'unknown' } }), 'internetdb', el);
    expect(el.textContent).toContain('CVE-2019-0001 (exploited, CISA KEV), CVE-2024-1000, 13 more');
    expect(el.textContent).toContain('not verified vulnerabilities');
    expect(el.querySelector('img')).toBeNull();
    expect(el.querySelector('a')!.href).toBe('https://www.shodan.io/host/185.220.101.4');
  });

  it('says so when CVEs could not be checked against KEV', () => {
    const el = host();
    renderKeylessBlock(payload('internetdb', { status: 'ok', detail: { ...internetdb, kev: [], kevState: 'unavailable' } }), 'internetdb', el);
    expect(el.textContent).toContain('exploited CVEs are not marked');
  });

  it('is hostile only on a Spamhaus match or a hashlookup flag', () => {
    const spamhaus = payload('spamhaus', { status: 'ok', detail: listed, signals: { threatLevel: 'suspicious' } });
    expect(card('spamhaus').isHostile!(spamhaus)).toBe(true);
    expect(card('spamhaus').chipLevel!(spamhaus)).toBe('suspicious');
    const info = payload('internetdb', { status: 'ok', detail: internetdb, signals: { threatLevel: 'unknown' } });
    expect(card('internetdb').isHostile!(info)).toBe(false);
    expect(card('internetdb').chipLevel!(info)).toBe('neutral');
    expect(card('internetdb').chipSummary!(info)).toBe('KEV: 1');
  });

  it('shows the age of an old list and that "not listed" is not "clean"', () => {
    const el = host();
    renderKeylessBlock(payload('spamhaus', { status: 'ok', detail: { ...listed, found: false, listed: false } }), 'spamhaus', el);
    expect(el.textContent).toContain('2026-12-20');
    expect(el.textContent).toContain('does not mean clean');
  });

  it('hides old details while pending or failed', () => {
    for (const status of ['pending', 'error'] as const) {
      const el = host();
      renderKeylessBlock(payload('spamhaus', { status, detail: listed, errorKey: 'errorReferenceListUnavailable' }), 'spamhaus', el);
      expect(el.textContent).not.toContain('SBL256894');
      if (status === 'error') expect(el.textContent).toContain('was not checked');
    }
  });

  it('keeps the details in stored scans', () => {
    const stored = trimPayloadForHistory({ ok: true, ioc: '1.10.16.5', iocKind: 'ip', presentation: {
      ok: true, ioc: '1.10.16.5', iocKind: 'ip',
      cards: [{ id: 'spamhaus', status: 'ok', signals: { threatLevel: 'suspicious' }, detail: listed }] } });
    expect(JSON.stringify(stored)).toContain('SBL256894');
  });

  it('distinguishes nearby residential proxy exits from the queried IP', () => {
    const el = host();
    const detail = { ok: true, found: true, addressType: 'residential', exits24: 9, alwaysOn24: 0, score: 0 };
    renderKeylessBlock(payload('layer3intel', { status: 'ok', detail }), 'layer3intel', el);
    expect(el.textContent).toContain('Residential proxy (this IP): Unknown with Open API');
    expect(el.textContent).toContain('Residential proxy exits in the same /24: 9');
    expect(el.textContent).toContain('Of those, seen nearly every day: 0');
    for (const active of [true, false]) {
      renderKeylessBlock(payload('layer3intel', { status: 'ok', detail: { ...detail, residentialProxy: active } }), 'layer3intel', el);
      expect(el.textContent).toContain(active ? 'Residential proxy (this IP): Detected' : 'Residential proxy (this IP): Not detected');
    }
  });

  it('labels the Open score even with nearby exits and never infers zero for missing scores', () => {
    const detail = { ok: true, found: true, indicator: '92.148.224.97', addressType: 'residential',
      exits24: 3, alwaysOn24: 1, score: 0, level: 'low' };
    const make = (score: unknown) => payload('layer3intel', { status: 'ok', detail: { ...detail, score } });
    const el = host();
    renderKeylessBlock(make(0), 'layer3intel', el);
    expect(card('layer3intel').chipSummary!(make(0))).toBe('Open 0/100');
    expect(el.textContent).toContain('The public report could not be verified');
    expect(el.textContent).toContain('Residential proxy exits in the same /24: 3');
    expect(el.textContent).toContain('Of those, seen nearly every day: 1');
    expect(el.textContent).not.toContain('Not detected');
    for (const invalid of [null, undefined, -1, 101, '0']) {
      expect(card('layer3intel').chipSummary!(make(invalid))).not.toContain('0/100');
    }
  });

  it.each([
    [{ proxyScore: 38, level: 'low' }, 'low'],
    [{ proxyScore: 49, level: 'critical' }, 'low'],
    [{ proxyScore: 50, level: 'low' }, 'high'],
    [{ proxyScore: 94, level: 'low' }, 'high'],
    [{ reportScore: 50, reportLabel: 'Medium', level: 'low' }, 'medium'],
    [{ level: 'critical' }, 'high'],
    [{ level: 'low', score: 0 }, 'low'],
    [{ level: 'low', score: null }, ''],
  ] as const)('matches the displayed Layer3 score tone for %o', (fields, expected) => {
    const chip = document.createElement('button');
    chip.id = 'result-peer-cell-layer3intel';
    document.body.appendChild(chip);
    try {
      const detail = { ok: true, found: true, score: 10, ...fields };
      const result = payload('layer3intel', { status: 'ok', detail });
      const el = host();
      renderKeylessBlock(result, 'layer3intel', el);
      const renderer = card('layer3intel');
      renderer.syncVisibility!(result);
      expect(chip.dataset.scoreTone).toBe(expected);
      expect(el.firstElementChild?.getAttribute('data-score-tone')).toBe(expected);
      expect(renderer.isHostile!(result)).toBe(false);
      expect(renderer.chipLevel!(result)).toBe('neutral');
      for (const status of ['pending', 'error'] as const) {
        renderer.syncVisibility!(payload('layer3intel', { status, detail }));
        expect(chip.dataset.scoreTone).toBe('');
      }
    } finally {
      chip.remove();
    }
  });

  it('shows the recorded exit score separately from general risk and preserves history', () => {
    const detail = { ok: true, found: true, indicator: '46.106.175.221', residentialProxy: false,
      score: 10, level: 'low', reportScore: 38, reportLabel: 'Former residential proxy exit', proxyScore: 38, daysSeen30: 2, observations: 64, providers: 'Example', sharing: 'mobile',
      city: 'Şişli', region: 'Istanbul', country: 'TR', prefix: '46.106.172.0/22', rpki: 'valid' };
    const el = host();
    renderKeylessBlock(payload('layer3intel', { status: 'ok', detail }), 'layer3intel', el);
    expect(el.textContent).toContain('Residential proxy score 38/100');
    expect(el.textContent).toContain('Former residential proxy exit');
    expect(el.textContent).toContain('Open API risk: 10/100');
    expect(el.textContent).toContain('Şişli, Istanbul, TR');
    expect(el.textContent).toContain('46.106.172.0/22');
    expect(el.textContent).toContain('Observations: 64');
  });

  it('shows Layer3 risk as context and includes it in the report', () => {
    const p = payload('layer3intel', { status: 'ok', signals: { threatLevel: 'unknown' },
      detail: { ok: true, found: true, indicator: '8.8.8.8', score: 0, level: 'low', flags: ['hosting'], network: '<img src=x>' } });
    const el = host();
    renderKeylessBlock(p, 'layer3intel', el);
    expect(el.textContent).toContain('Open API risk 0/100');
    expect(el.textContent).toContain('hosting');
    expect(el.querySelector('img')).toBeNull();
    expect(card('layer3intel').isHostile!(p)).toBe(false);
    const contributor = keylessSummaryContributors.find((c) => c.id === 'layer3intel')!;
    const lines = contributor.renderSection('layer3intel.status', contributor.contribute(p, { kind: 'ip' }), t, p, { profile: 'report' });
    expect(lines.join(' ')).toContain('Layer3 Intel: Open API risk 0/100');
    expect(lines.join(' ')).toContain('https://layer3intel.com/context/8.8.8.8');
  });

  it('builds links only from checked values', () => {
    expect(keylessSourceUrl('spamhaus', { sbl: 'SBL1/../../evil' })).toBe('https://www.spamhaus.org/blocklists/do-not-route-or-peer/');
    expect(keylessSourceUrl('dshield', { indicator: 'x/../evil' })).toBe('https://isc.sans.edu/');
  });

  it('copies one line without data and stays silent when off', () => {
    const contributor = keylessSummaryContributors.find((c) => c.id === 'spamhaus')!;
    const lines = (slot: Slot, profile: 'triage' | 'report' = 'triage') => {
      const p = payload('spamhaus', slot);
      return contributor.renderSection('spamhaus.status', contributor.contribute(p, { kind: 'ip' }), t, p, { profile });
    };
    expect(lines({ status: 'ok', detail: { ok: true, found: false, listed: false } })).toEqual(['Spamhaus DROP: Not listed']);
    expect(lines({ status: 'ok', detail: listed })).toHaveLength(1);
    expect(lines({ status: 'ok', detail: listed }, 'report').join('\n')).toContain('1.10.16.0/20');
    expect(lines({ status: 'disabled' })).toEqual([]);
  });
});
