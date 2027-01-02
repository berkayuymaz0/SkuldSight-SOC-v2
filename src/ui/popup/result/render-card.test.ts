/** @vitest-environment happy-dom */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang, t } from '@/i18n';
import { bindDomRefs, dom, popupState, type ScanResultPayload } from '@/ui/popup/state';
import type { ScanPresentationCardView } from '@/shared/scan/presentation';
import { clearMountedPeers } from './threat/peer-shell';
import { resetUrlscanSubmissionUiForTests } from './threat/render-urlscan';
import { renderResult, handleVtReanalyzeClick } from './render-card';

const send = vi.hoisted(() => vi.fn());
vi.mock('@/ui/popup/helpers', async importOriginal => ({
  ...await importOriginal<typeof import('@/ui/popup/helpers')>(), sendToBackground: send,
}));
// Has its own test, and would take the answers queued for the URLScan requests.
vi.mock('./note-block', () => ({ syncNoteBlock: vi.fn() }));
const html = readFileSync('src/entrypoints/popup/index.html', 'utf8')
  .match(/<body[^>]*>([\s\S]*?)<\/body>/)![1]!
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');

function vt(level = 'clean', detail: Record<string, unknown> = {}): ScanPresentationCardView {
  return { id: 'vt', status: 'ok', signals: { threatLevel: level }, detail: {
    stats: { malicious: level === 'malicious' ? 5 : 0, suspicious: level === 'suspicious' ? 2 : 0, undetected: 60 },
    ...detail,
  } };
}
function payload(cards: ScanPresentationCardView[], aggregateThreat = 'clean'): ScanResultPayload {
  return { ok: true, ioc: 'example.com', iocKind: 'domain', presentation: {
    ioc: 'example.com', iocKind: 'domain', ok: true, aggregateThreat, cards,
  } };
}
function render(p: ScanResultPayload): void { renderResult(p, { preserveScroll: true }); }
function cell(id: string): HTMLElement { return document.getElementById(`result-peer-cell-${id}`)!; }

beforeEach(() => {
  vi.useFakeTimers();
  setLang('en');
  clearMountedPeers();
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  document.body.replaceChildren(...Array.from(parsed.body.childNodes));
  bindDomRefs();
  popupState.lastResultPayload = null;
  popupState.scanSessionId++;
  popupState.vtReanalyzeStatusIocKey = '';
  send.mockReset();
});
afterEach(() => {
  resetUrlscanSubmissionUiForTests();
  clearMountedPeers();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setLang('en');
});

describe('result UI consistency', () => {
  it('keeps submission errors visible instead of dismissing the URLScan panel', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true));
    send.mockResolvedValueOnce({ ok: false, errorKey: 'errorUrlscanUnauthorized' });
    render(payload([{ id: 'urlscan', status: 'ok', detail: { urlscan: { ok: true, found: false } } }], 'unknown'));
    (dom.resultUrlscanBlock?.querySelector('.result-urlscan-submit-button') as HTMLButtonElement).click();
    await Promise.resolve();
    render(payload([vt(), { id: 'urlscan', status: 'ok', detail: { urlscan: { ok: true, found: false } } }]));
    expect(document.getElementById('result-urlscan-card')?.hidden).toBe(false);
    expect(dom.resultUrlscanBlock?.querySelector('[role="status"]')?.textContent).toContain(t('errorUrlscanUnauthorized'));
    expect(dom.resultUrlscanBlock?.querySelector('.result-urlscan-submit-button')).not.toBeNull();
  });
  it('keeps submitted scan visible and polling when search finds a still-unclassified record', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true));
    const uuid = '0196d976-07f6-7aae-8a57-aa019145f31c';
    send.mockResolvedValueOnce({ ok: true, uuid, resultUrl: `https://urlscan.io/result/${uuid}/`, visibility: 'unlisted' })
      .mockResolvedValueOnce({ ok: true, status: 'pending' })
      .mockResolvedValueOnce({ ok: true, status: 'complete', result: {
        ok: true, found: true, classification: 'malicious', total: 1, latest: { uuid, score: 95 },
      } });
    const initial = payload([{ id: 'urlscan', status: 'ok', detail: { urlscan: { ok: true, found: false } } }], 'unknown');
    render(initial);
    (dom.resultUrlscanBlock?.querySelector('.result-urlscan-submit-button') as HTMLButtonElement).click();
    await Promise.resolve();
    render(payload([vt(), { id: 'urlscan', status: 'ok', signals: { threatLevel: 'unknown' }, detail: {
      urlscan: { ok: true, found: true, classification: 'unknown', latest: { uuid } },
    } }]));
    expect(document.getElementById('result-urlscan-card')?.hidden).toBe(false);
    expect(dom.resultUrlscanBlock?.querySelector('.is-progress')).not.toBeNull();
    await vi.advanceTimersByTimeAsync(30_001);
    expect(dom.resultUrlscanBlock?.querySelector('.is-progress')).not.toBeNull();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(dom.resultCard?.dataset.level).toBe('malicious');
    expect(dom.resultUrlscanBlock?.textContent).toContain('95');
  });
  it.each(['click', 'Escape'])('returns focus to the provider when closing detail with %s', action => {
    render(payload([vt()]));
    const close = document.querySelector<HTMLButtonElement>('.result-peer-detail-close')!;
    close.focus();
    if (action === 'click') close.click();
    else close.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(document.getElementById('result-peer-detail')?.hidden).toBe(true);
    expect(document.activeElement).toBe(cell('vt'));
    expect(dom.resultWrap?.hidden).toBe(false);
  });
  it('says why there is no verdict instead of "neutral" (scanning / VT failed)', () => {
    const scanning = payload([vt()], 'unknown');
    scanning.pendingPeers = ['abuse'];
    render(scanning);
    expect(dom.resultVerdict?.textContent).toBe(t('threatScanning'));

    render(payload([{ id: 'vt', status: 'error', error: '429', detail: null },
      { id: 'usom', status: 'ok', signals: { threatLevel: 'unknown', listed: false }, detail: null }], 'unknown'));
    expect(dom.resultVerdict?.textContent).toBe(t('threatIncomplete'));

    render(payload([vt('unknown')], 'unknown'));
    expect(dom.resultVerdict?.textContent).toBe(t('threatNeutral'));
  });

  it('clears hostile tones when a subsequent result is clean, including zero-count badges', () => {
    render(payload([vt('malicious')], 'malicious'));
    expect(cell('vt').classList.contains('is-sev-malicious')).toBe(true);
    render(payload([vt()]));
    expect(dom.resultVerdict?.textContent).toBe(t('threatClean'));
    expect(dom.resultCard?.dataset.level).toBe('clean');
    expect(cell('vt').classList.contains('is-sev-clean')).toBe(true);
    expect(cell('vt').classList.contains('is-sev-malicious')).toBe(false);
    expect(dom.resultChartRatio?.querySelector('.is-mal, .is-susp')).toBeNull();
  });

  it.each([24, 25, 49, 50, 74, 75, 100])('uses the same Abuse verdict and meter tone for score %i', score => {
    const level = score >= 75 ? 'malicious' : score >= 25 ? 'suspicious' : 'clean';
    const p = payload([vt(), { id: 'abuse', status: 'ok', signals: { score, threatLevel: level },
      detail: { abuseipdb: { ok: true, score } } }], level);
    p.iocKind = p.presentation!.iocKind = 'ip';
    p.threatLevelAbuse = 'malicious'; // obsolete flat history must not override current signals
    render(p);
    expect(cell('abuse').dataset.sev).toBe(level);
    expect(dom.resultAbuseBlock?.querySelector(`.abuse-score-meter.is-sev-${level}`)).not.toBeNull();
  });

  it.each(['pending', 'error', 'disabled'])('does not expose old VT stats during %s', status => {
    const p = payload([{ id: 'vt', status, detail: null }], 'unknown');
    p.stats = { malicious: 20, undetected: 10 };
    render(p);
    expect(dom.resultCard?.dataset.level).toBe('neutral');
    expect(dom.resultChart?.hidden ?? true).toBe(true);
    expect(dom.btnVtReanalyze?.hidden ?? true).toBe(true);
    if (status !== 'disabled') expect(cell('vt').dataset.sev).toBe('neutral');
  });

  it('shows each provider individually and keeps no-data sources neutral', () => {
    render(payload([vt(), ...['urlscan', 'usom', 'threatfox', 'urlhaus'].map(id => ({
      id, status: 'ok', signals: { threatLevel: id === 'usom' ? 'clean' : 'unknown' },
      detail: { [id]: { ok: true, found: false, listed: false } },
    }))]));
    expect(document.querySelectorAll('.result-peer-cell')).toHaveLength(5);
    expect(document.getElementById('result-peer-clean-group')?.hidden).toBe(true);
    for (const id of ['urlscan', 'threatfox', 'urlhaus']) expect(cell(id).dataset.sev).toBe('neutral');
  });

  it('clears relationship errors when the next IOC has only a successful secondary preview', () => {
    render(payload([vt('clean', { relationshipPreview: { relationship: 'resolutions', error: 'previous failure' } })]));
    expect(dom.resultRelError?.hidden).toBe(false);
    render(payload([vt('clean', { relationshipPreviewSecondary: { relationship: 'communicating_files', items: [{ label: 'abc' }] } })]));
    expect(dom.resultRelError?.hidden).toBe(true);
    expect(dom.resultRelError?.textContent).toBe('');
    expect(dom.resultRelList?.textContent).toContain('abc');
  });

  it.each([
    ['SEVERITY_NONE', 0], ['NONE', 0], ['SEVERITY_UNKNOWN', 0], ['SEVERITY_LOW', 1], ['SEVERITY_HIGH', 1],
  ])('shows the severity chip only when it adds information: %s', (level, count) => {
    render(payload([vt('clean', { hero: { chips: [{ type: 'severity', level, value: level }] } })]));
    expect(document.querySelectorAll('.result-hero-chip.is-severity')).toHaveLength(count);
  });

  it('preserves the threat family when the hero omits label chips', () => {
    render(payload([vt('malicious', {
      hero: { chips: [{ type: 'label', value: 'trojan.example' }] },
      threatContext: { suggestedLabel: 'trojan.example' },
    })], 'malicious'));
    expect(dom.resultEngineSummary?.textContent).toContain('trojan.example');
    expect(dom.resultEngineBlock?.hidden).toBe(false);
  });

  it('updates incremental shell and agreement text after a language switch', () => {
    const p = payload([vt('malicious')], 'malicious');
    render(p);
    setLang('tr');
    render(p);
    expect(dom.resultProvenanceRail?.textContent).toBe(t('resultAgreementMalicious', { n: 1 }));
    expect(document.querySelector('.result-peer-detail-close')?.textContent).toBe(t('resultPeerDetailClose'));
    expect(document.querySelector('.result-chart-caption')?.textContent).toBe(t('resultVtEnginesCaption'));
  });

  it('keeps reanalysis busy across streaming rerenders and ignores duplicate clicks', async () => {
    const p = payload([vt()]);
    render(p);
    let finish!: (response: unknown) => void;
    send.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const work = handleVtReanalyzeClick();
    render(p);
    expect(dom.btnVtReanalyze?.disabled).toBe(true);
    await handleVtReanalyzeClick();
    expect(send).toHaveBeenCalledTimes(1);
    finish({ ok: true });
    await work;
    expect(dom.btnVtReanalyze?.disabled).toBe(false);
  });

  it('updates aggregate, provider chip, copied payload and report link after submitted URLScan completes', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true));
    const uuid = '0196d976-07f6-7aae-8a57-aa019145f31c';
    const resultUrl = `https://urlscan.io/result/${uuid}/`;
    send.mockResolvedValueOnce({ ok: true, uuid, resultUrl, visibility: 'unlisted' })
      .mockResolvedValueOnce({ ok: true, status: 'complete', result: {
        ok: true, found: true, classification: 'malicious', total: 1, latest: { uuid, resultUrl, score: 95 },
      } });
    render(payload([vt(), { id: 'urlscan', status: 'ok', signals: { threatLevel: 'unknown' },
      detail: { urlscan: { ok: true, found: false } } }]));
    (dom.resultUrlscanBlock?.querySelector('.result-urlscan-submit-button') as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(30_001);
    expect(dom.resultCard?.dataset.level).toBe('malicious');
    expect(cell('urlscan').dataset.sev).toBe('malicious');
    expect(cell('urlscan').textContent).toContain('95');
    expect(popupState.lastResultPayload?.threatLevel).toBe('malicious');
    expect(cell('vt').dataset.sev).toBe('clean');
    expect(dom.resultFootLinks?.querySelector(`a[href="${resultUrl}"]`)).not.toBeNull();
  });

  it('leaves the in-progress URLScan card when a submitted scan completes as unknown', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true));
    const uuid = '0196d976-07f6-7aae-8a57-aa019145f31d';
    send
      .mockResolvedValueOnce({
        ok: true,
        uuid,
        resultUrl: `https://urlscan.io/result/${uuid}/`,
        visibility: 'unlisted',
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 'complete',
        result: {
          ok: true,
          found: true,
          classification: 'unknown',
          total: 1,
          latest: { uuid, score: 12, domain: 'example.com' },
        },
      });
    render(
      payload([
        vt(),
        {
          id: 'urlscan',
          status: 'ok',
          signals: { threatLevel: 'unknown' },
          detail: { urlscan: { ok: true, found: false } },
        },
      ]),
    );
    (dom.resultUrlscanBlock?.querySelector('.result-urlscan-submit-button') as HTMLButtonElement).click();
    await Promise.resolve();
    expect(dom.resultUrlscanBlock?.querySelector('.is-progress')).not.toBeNull();
    // Same threatLevel + nested-only field changes used to skip the body paint.
    render(
      payload([
        vt(),
        {
          id: 'urlscan',
          status: 'ok',
          signals: { threatLevel: 'unknown' },
          detail: { urlscan: { ok: true, found: false } },
        },
      ]),
    );
    await vi.advanceTimersByTimeAsync(30_001);
    expect(dom.resultUrlscanBlock?.querySelector('.is-progress')).toBeNull();
    expect(dom.resultUrlscanBlock?.textContent).toContain('12');
    expect(cell('urlscan').textContent).toMatch(/12/);
  });

  it('finishes a submitted URLScan after another indicator was scanned in between', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true));
    const uuid = '0196d976-07f6-7aae-8a57-aa019145f31e';
    send.mockResolvedValueOnce({ ok: true, uuid, resultUrl: `https://urlscan.io/result/${uuid}/`, visibility: 'unlisted' })
      .mockResolvedValueOnce({ ok: true, status: 'complete', result: {
        ok: true, found: true, classification: 'malicious', total: 1, latest: { uuid, score: 95 },
      } });
    const first = () => payload([vt(), { id: 'urlscan', status: 'ok', signals: { threatLevel: 'unknown' },
      detail: { urlscan: { ok: true, found: false } } }]);
    render(first());
    (dom.resultUrlscanBlock?.querySelector('.result-urlscan-submit-button') as HTMLButtonElement).click();
    await Promise.resolve();
    popupState.scanSessionId++;
    render({ ...payload([vt()]), ioc: 'other.example' });
    popupState.scanSessionId++;
    render(first());
    await vi.advanceTimersByTimeAsync(30_001);
    expect(dom.resultUrlscanBlock?.querySelector('.is-progress')).toBeNull();
    expect(dom.resultCard?.dataset.level).toBe('malicious');
  });

  it('offers a new scan for a saved or incomplete result only', () => {
    render(payload([vt()]));
    expect(dom.btnRescan?.hidden).toBe(true);
    render({ ...payload([vt()]), savedAt: Date.now() - 60_000 });
    expect(dom.btnRescan?.hidden).toBe(false);
    render(payload([vt(), { id: 'urlscan', status: 'error', errorKey: 'errorUrlscanUnavailable', detail: {} }]));
    expect(dom.btnRescan?.hidden).toBe(false);
  });
});
