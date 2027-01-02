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

  it('shows Layer3 risk as context and includes it in the report', () => {
    const p = payload('layer3intel', { status: 'ok', signals: { threatLevel: 'unknown' },
      detail: { ok: true, found: true, indicator: '8.8.8.8', score: 0, level: 'low', flags: ['hosting'], network: '<img src=x>' } });
    const el = host();
    renderKeylessBlock(p, 'layer3intel', el);
    expect(el.textContent).toContain('Risk 0/100');
    expect(el.textContent).toContain('Network flags: Hosting server');
    expect(el.querySelector('img')).toBeNull();
    expect(card('layer3intel').isHostile!(p)).toBe(false);
    const contributor = keylessSummaryContributors.find((c) => c.id === 'layer3intel')!;
    const lines = contributor.renderSection('layer3intel.status', contributor.contribute(p, { kind: 'ip' }), t, p, { profile: 'report' });
    expect(lines.join(' ')).toContain('Layer3 Intel: Risk 0/100');
    expect(lines.join(' ')).toContain('https://layer3intel.com/context/8.8.8.8');
  });

  it('names Layer3 values in the UI language and leaves unknown ones as sent', () => {
    const p = payload('layer3intel', { status: 'ok', signals: { threatLevel: 'unknown' }, detail: {
      ok: true, found: true, indicator: '8.8.8.8', score: 95, level: 'critical', addressType: 'datacenter_proxy',
      reasons: ['drop_listed', 'brand_new_reason', 'constructor'], flags: ['proxy', 'tor'] } });
    const text = () => {
      const el = host();
      renderKeylessBlock(p, 'layer3intel', el);
      return el.textContent;
    };
    expect(text()).toContain('Risk level: Critical');
    expect(text()).toContain('Address type: Datacenter proxy');
    expect(text()).toContain('Network on the Spamhaus ASN-DROP list, brand_new_reason, constructor');
    setLang('tr');
    expect(text()).toContain('Risk seviyesi: Kritik');
    expect(text()).toContain('Adres türü: Veri merkezi proxy');
    expect(text()).toContain('Proxy, Tor çıkışı');
    expect(card('layer3intel').chipLevel!(p)).toBe('neutral');
  });

  it('builds links only from checked values', () => {
    expect(keylessSourceUrl('spamhaus', { sbl: 'SBL1/../../evil' })).toBe('https://www.spamhaus.org/blocklists/do-not-route-or-peer/');
    expect(keylessSourceUrl('dshield', { indicator: 'x/../evil' })).toBe('https://isc.sans.edu/');
    expect(keylessSourceUrl('layer3intel', { indicator: 'x/../evil' })).toBe('https://layer3intel.com/context');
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
