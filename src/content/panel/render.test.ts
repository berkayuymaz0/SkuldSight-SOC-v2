/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { setLang } from '@/i18n';

import {
  panelResultSignature,
  renderPanelError,
  renderPanelLoading,
  renderPanelResult,
} from '@/content/panel/render';
import type { ContentScanResult } from '@/content/state';

function baseResult(overrides: Partial<ContentScanResult> = {}): ContentScanResult {
  return {
    ok: true,
    ioc: 'evil.example',
    iocKind: 'domain',
    threatLevel: 'malicious',
    stats: { malicious: 12, suspicious: 2, undetected: 60 },
    permalink: 'https://www.virustotal.com/gui/domain/evil.example',
    ...overrides,
  } as ContentScanResult;
}

describe('content panel render', () => {
  let panel: HTMLDivElement;

  beforeEach(() => {
    panel = document.createElement('div');
    document.body.replaceChildren(panel);
  });

  it.each([[38, 'is-clean'], [94, 'is-mal']] as const)('colors the Layer3 score %i independently of Open risk', (proxyScore, tone) => {
    renderPanelResult(panel, '46.106.175.221', baseResult({ iocKind: 'ip', peerSlots: {
      layer3intel: { status: 'ok', signals: { threatLevel: 'unknown' },
        detail: { ok: true, found: true, proxyScore, score: 10, level: 'low' } },
    } }), 'ip');
    const row = Array.from(panel.querySelectorAll('.vt-panel-peer'))
      .find(item => item.querySelector('.vt-panel-peer-tag')?.textContent === 'Layer3 Intel');
    expect(row?.classList.contains(tone)).toBe(true);
    expect(row?.querySelector('.vt-panel-peer-sum')?.textContent).toContain(`${proxyScore}/100`);
  });

  it.each([2, 8, null])('shows listed USOM criticality %s without a green peer row', criticality => {
    renderPanelResult(panel, 'example.com', baseResult({ peerSlots: {
      usom: { status: 'ok', signals: { listed: true, threatLevel: 'clean' },
        detail: { usom: { ok: true, listed: true, criticality } } },
    } }), 'domain');
    expect(panel.querySelector('.vt-panel-peer.is-mal')).toBeTruthy();
    expect(panel.querySelector('.vt-panel-peer.is-clean')).toBeNull();
  });

  it('shows OTX context in an informational row and unlisted USOM neutrally', () => {
    renderPanelResult(panel, 'example.com', baseResult({ peerSlots: {
      usom: { status: 'ok', detail: { usom: { ok: true, listed: false } } },
      otx: { status: 'ok', signals: { threatLevel: 'unknown' }, detail: { ok: true, found: true, pulseCount: 2 } },
    } }), 'domain');
    expect(panel.querySelector('.vt-panel-peer.is-context')?.textContent).toContain('OTX');
    expect(panel.querySelector('.vt-panel-peer.is-clean')).toBeNull();
    // The VirusTotal row is the only red one.
    expect(Array.from(panel.querySelectorAll('.vt-panel-peer.is-mal .vt-panel-peer-tag'), (n) => n.textContent)).toEqual(['VirusTotal']);
  });

  it('renderPanelLoading shows progress and skeleton placeholders', () => {
    renderPanelLoading(panel, 'evil.example');
    expect(panel.querySelector('.vt-domain-panel-domain')?.textContent).toBe('evil.example');
    expect(panel.querySelector('.vt-panel-progress')).toBeTruthy();
    expect(panel.querySelectorAll('.vt-panel-skeleton-line')).toHaveLength(3);
  });

  it('keeps the resize handle mounted while scan content rerenders', () => {
    const handle = document.createElement('button');
    handle.setAttribute('data-vt-panel-resize', '1');
    panel.appendChild(handle);

    renderPanelLoading(panel, 'evil.example');

    expect(panel.querySelector('[data-vt-panel-resize="1"]')).toBe(handle);
    expect(handle.isConnected).toBe(true);
  });

  it('renderPanelResult shows a unified hero with malicious verdict', () => {
    renderPanelResult(panel, 'evil.example', baseResult(), 'domain');
    const hero = panel.querySelector('.vt-panel-hero.vt-panel-verdict');
    expect(hero?.className).toContain('is-malicious');
    expect(hero?.className).not.toContain('is-partial');
    expect(panel.querySelector('.vt-panel-ioc-row .vt-domain-panel-domain')?.textContent).toBe(
      'evil.example',
    );
    expect(panel.querySelector('.vt-panel-verdict-label')?.textContent).toBeTruthy();
    expect(panel.querySelector('[data-vt-open-ui="1"]')).toBeTruthy();
  });

  it('renderPanelResult maps clean / suspicious / unknown verdict tones', () => {
    renderPanelResult(
      panel,
      'ok.example',
      baseResult({ threatLevel: 'clean', stats: { malicious: 0, suspicious: 0, undetected: 70 } }),
      'domain',
    );
    expect(panel.querySelector('.vt-panel-verdict')?.className).toContain('is-clean');

    renderPanelResult(
      panel,
      'sus.example',
      baseResult({ threatLevel: 'suspicious', stats: { malicious: 0, suspicious: 4, undetected: 60 } }),
      'domain',
    );
    expect(panel.querySelector('.vt-panel-verdict')?.className).toContain('is-suspicious');

    renderPanelResult(
      panel,
      'unk.example',
      baseResult({ threatLevel: 'unknown' }),
      'domain',
    );
    expect(panel.querySelector('.vt-panel-verdict')?.className).toContain('is-unknown');
  });

  it('marks the verdict band as partial while peers are pending', () => {
    renderPanelResult(
      panel,
      'evil.example',
      baseResult({
        pendingPeers: ['abuse'],
        peerSlots: { abuse: { status: 'pending' } },
      }),
      'domain',
    );
    const band = panel.querySelector('.vt-panel-verdict');
    expect(band?.className).toContain('is-partial');
    expect(panel.querySelector('.vt-panel-verdict-updating')?.textContent).toBeTruthy();
  });

  it('puts meaningful severity on the verdict band instead of facts', () => {
    renderPanelResult(
      panel,
      'evil.example',
      baseResult({
        threatSeverity: { level: 'SEVERITY_HIGH' },
        threatContext: { suggestedLabel: 'malware' },
      }),
      'domain',
    );
    expect(panel.querySelector('.vt-panel-verdict-tag')?.textContent).toBe('malware');
    expect(panel.querySelector('.vt-panel-verdict-sev')?.textContent).toBe('High');
    const factKeys = Array.from(panel.querySelectorAll('.vt-panel-fact-k')).map(
      (n) => n.textContent,
    );
    expect(factKeys.every((k) => Boolean(k && k.trim()))).toBe(true);
    expect(factKeys.some((k) => k && /threat|tehdit|severity|şiddet/i.test(k))).toBe(false);
  });

  it('hides NONE severity so it does not contradict the verdict', () => {
    renderPanelResult(
      panel,
      'evil.example',
      baseResult({ threatSeverity: { level: 'SEVERITY_NONE' } }),
      'domain',
    );
    expect(panel.querySelector('.vt-panel-verdict-sev')).toBeNull();
  });

  it('keeps fact rows labeled and short-dated', () => {
    renderPanelResult(
      panel,
      'evil.example',
      baseResult({
        analysisFreshness: { days: 0 },
        details: [
          { id: 'detailCreationDate', value: '2026-07-23 18:12:35 UTC' },
          { id: 'detailLastAnalysis', value: '2026-07-24 01:00:00 UTC' },
        ],
      } as Partial<ContentScanResult>),
      'domain',
    );
    const keys = Array.from(panel.querySelectorAll('.vt-panel-fact-k')).map((n) => n.textContent);
    expect(keys.every((k) => Boolean(k && k.trim()))).toBe(true);
    const values = Array.from(panel.querySelectorAll('.vt-panel-fact-v')).map((n) => n.textContent);
    expect(values.some((v) => v === '2026-07-23')).toBe(true);
    // The analysis age is already in words; its date is in the tooltip.
    expect(values).not.toContain('2026-07-24');
    expect(panel.querySelector('.vt-panel-fact[title="2026-07-24"]')).toBeTruthy();
  });

  it('renders zero detections without red or yellow chips', () => {
    renderPanelResult(panel, 'example.com', baseResult({ threatLevel: 'clean',
      stats: { malicious: 0, suspicious: 0, undetected: 60 } }), 'domain');
    const row = panel.querySelector('.vt-panel-peer');
    expect(row?.className).toBe('vt-panel-peer');
    expect(row?.querySelector('.vt-panel-peer-sum')?.textContent).toBe('0 / 60');
  });

  it('does not invent VT counters when VT is pending and another provider matched', () => {
    renderPanelResult(panel, 'example.com', baseResult({
      peerSlots: {
        vt: { status: 'pending' },
        urlscan: { status: 'ok', signals: { threatLevel: 'malicious' },
          detail: { urlscan: { ok: true, found: true, classification: 'malicious' } } },
        threatfox: { status: 'ok', signals: { threatLevel: 'malicious' },
          detail: { threatfox: { ok: true, found: true } } },
      },
    }), 'domain');
    expect(panel.querySelector('.vt-panel-verdict-ratio')).toBeNull();
    expect(panel.querySelector('.vt-panel-peer.is-pending')?.textContent).toContain('VirusTotal');
    expect(panel.textContent).toContain('URLScan');
    expect(panel.textContent).toContain('ThreatFox');
    expect(panel.querySelectorAll('.vt-panel-peer.is-mal')).toHaveLength(2);
  });

  it('uses the same full VT denominator as popup', () => {
    renderPanelResult(panel, 'example.com', baseResult({
      stats: { malicious: 1, suspicious: 0, undetected: 50, confirmedTimeout: 2, typeUnsupported: 3 },
    }), 'domain');
    expect(panel.querySelector('.vt-panel-verdict-ratio')?.textContent).toBe('1 / 56');
  });

  it('skips identical mid-stream payload rebuilds via signature', () => {
    const res = baseResult({
      peerSlots: {
        vt: { status: 'ok', signals: { threatLevel: 'malicious' } },
        urlscan: { status: 'pending' },
      },
    });
    renderPanelResult(panel, 'example.com', res, 'domain');
    const firstHero = panel.querySelector('.vt-panel-hero');
    expect(firstHero).toBeTruthy();
    renderPanelResult(panel, 'example.com', res, 'domain');
    expect(panel.querySelector('.vt-panel-hero')).toBe(firstHero);

    renderPanelResult(
      panel,
      'example.com',
      {
        ...res,
        peerSlots: {
          vt: { status: 'ok', signals: { threatLevel: 'malicious' } },
          urlscan: {
            status: 'ok',
            signals: { threatLevel: 'malicious' },
            detail: { urlscan: { ok: true, found: true, classification: 'malicious' } },
          },
        },
      },
      'domain',
    );
    expect(panel.querySelector('.vt-panel-hero')).not.toBe(firstHero);
    expect(panel.textContent).toContain('URLScan');
  });

  it('rebuilds when peer detail fields change without status change', () => {
    const base = baseResult({
      peerSlots: {
        otx: {
          status: 'ok',
          signals: { threatLevel: 'unknown' },
          detail: { ok: true, found: true, pulseCount: 1 },
        },
      },
    });
    renderPanelResult(panel, 'example.com', base, 'domain');
    const first = panel.querySelector('.vt-panel-hero');
    renderPanelResult(
      panel,
      'example.com',
      {
        ...base,
        peerSlots: {
          otx: {
            status: 'ok',
            signals: { threatLevel: 'unknown' },
            detail: { ok: true, found: true, pulseCount: 9 },
          },
        },
      },
      'domain',
    );
    expect(panel.querySelector('.vt-panel-hero')).not.toBe(first);
  });

  it('panelResultSignature tracks suggestedLabel, freshness, and presentation cards', () => {
    const base = baseResult({
      threatContext: { suggestedLabel: 'malware' },
      threatSeverity: { level: 'SEVERITY_HIGH' },
      reputation: 12,
      analysisFreshness: { days: 3, stale: true },
      presentation: {
        ioc: 'evil.example',
        iocKind: 'domain',
        ok: true,
        cards: [{ id: 'urlscan', status: 'pending', detail: {} }],
      },
    } as Partial<ContentScanResult>);
    const a = panelResultSignature('evil.example', base, 'domain');
    const b = panelResultSignature(
      'evil.example',
      {
        ...base,
        threatContext: { suggestedLabel: 'phishing' },
      } as ContentScanResult,
      'domain',
    );
    const c = panelResultSignature(
      'evil.example',
      {
        ...base,
        presentation: {
          ioc: 'evil.example',
          iocKind: 'domain',
          ok: true,
          cards: [{ id: 'urlscan', status: 'ok', detail: { found: true } }],
        },
      } as ContentScanResult,
      'domain',
    );
    expect(a).not.toBe(b);
    expect(a).not.toBe(c);
    expect(a).toContain('malware');
    expect(b).toContain('phishing');
  });
});

describe('panel in words', () => {
  let panel: HTMLDivElement;
  beforeEach(() => {
    panel = document.createElement('div');
  });
  afterEach(() => setLang('en'));

  it('draws the same result again after a language change', () => {
    renderPanelResult(panel, 'evil.example', baseResult(), 'domain');
    setLang('tr');
    renderPanelResult(panel, 'evil.example', baseResult(), 'domain');
    expect(panel.querySelector('.vt-panel-verdict-label')?.textContent).toBe('Zararlı');
    expect(panel.querySelector('.vt-panel-facts')?.textContent).toContain('Alan adı');
  });

  it('is a named dialog and announces the verdict in one lasting status line', () => {
    renderPanelLoading(panel, 'evil.example');
    const live = panel.querySelector('[role="status"]');
    renderPanelResult(panel, 'evil.example', baseResult(), 'domain');
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(panel.getAttribute('aria-label')).toContain('evil.example');
    expect(panel.querySelector('[role="status"]')).toBe(live);
    expect(live?.textContent).toBe('evil.example: Malicious, 14 / 74');
  });

  it('marks cut text and keeps the whole of it in the tooltip', () => {
    const long = 'trojan.'.repeat(12);
    renderPanelResult(panel, 'evil.example', baseResult({ threatContext: { suggestedLabel: long } }), 'domain');
    const tag = panel.querySelector<HTMLElement>('.vt-panel-verdict-tag');
    expect(tag?.textContent?.endsWith('…')).toBe(true);
    expect(tag?.title).toBe(long);
    renderPanelError(panel, 'evil.example', { error: 'x'.repeat(300) });
    expect(panel.querySelector('.is-error')?.textContent?.endsWith('…')).toBe(true);
  });

  it('keeps the "not saved" note above the actions through a redraw', () => {
    renderPanelResult(panel, 'evil.example', baseResult(), 'domain');
    renderPanelResult(panel, 'evil.example', baseResult({ persistError: true }), 'domain');
    expect(panel.querySelectorAll('.vt-domain-panel-status.is-note')).toHaveLength(1);
    expect(panel.lastElementChild?.className).toBe('vt-domain-panel-actions');
  });
});
