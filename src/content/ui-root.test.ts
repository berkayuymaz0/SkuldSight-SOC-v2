/**
 * @vitest-environment happy-dom
 */
// Sayfa script'i chip ve paneli okuyamamalı / değiştirememeli (kapalı shadow root).

import { afterEach, describe, expect, it } from 'vitest';

import { disposeHoverChip, ensureHoverChip } from '@/content/highlight/hover-chip';
import { isInsideOwnVtDecoration } from '@/content/own-ui';
import { ensureDomainPanel } from '@/content/panel/mount';
import { renderPanelResult } from '@/content/panel/render';
import { cs, type ContentScanResult } from '@/content/state';
import { buildShadowCss, isolatedRootForTests, UI_HOST_ATTR } from '@/content/ui-root';
import { readFileSync } from 'node:fs';

const maliciousResult = {
  ok: true, ioc: 'evil.example', iocKind: 'domain', threatLevel: 'malicious',
  stats: { malicious: 12, suspicious: 2, undetected: 60 },
  permalink: 'https://www.virustotal.com/gui/domain/evil.example',
} as ContentScanResult;

afterEach(() => {
  disposeHoverChip();
  document.querySelectorAll(`[${UI_HOST_ATTR}]`).forEach((host) => host.remove());
  cs.domainPanel = null;
});

describe('isolated content UI', () => {
  it('keeps the verdict out of reach of page script', async () => {
    const pageSaw: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const r of records) pageSaw.push(r.target.textContent ?? '');
    });
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });

    const panel = ensureDomainPanel();
    panel.hidden = false;
    renderPanelResult(panel, 'evil.example', maliciousResult, 'domain');
    await new Promise((r) => setTimeout(r, 0));
    observer.disconnect();

    const host = document.querySelector('[data-vt-domain-panel]')!;
    expect(host.getAttribute(UI_HOST_ATTR)).toBe('1');
    expect(host.shadowRoot).toBeNull(); // closed
    expect(document.querySelector('.vt-domain-panel')).toBeNull();
    expect(document.documentElement.textContent).not.toContain('Malicious');
    expect(pageSaw.join(' ')).not.toContain('Malicious');
    // The extension still renders it.
    expect(isolatedRootForTests(panel)?.textContent).toContain('Malicious');
  });

  it('does not let page CSS reach the panel', () => {
    const style = document.createElement('style');
    style.textContent = '.vt-domain-panel { display: none !important; }';
    document.head.appendChild(style);
    const panel = ensureDomainPanel();
    panel.hidden = false;
    expect(getComputedStyle(panel).display).not.toBe('none');
    style.remove();
  });

  it('builds shadow CSS from the injected files with tokens re-scoped to the inner layer', () => {
    // Vitest does not process `?inline` CSS imports, so test the transform on the real files.
    const css = buildShadowCss(
      readFileSync('public/styles/tokens.css', 'utf8'),
      readFileSync('public/styles/content.css', 'utf8'),
    );
    expect(css).toContain('.vt-domain-panel');
    expect(css).toContain('button.vt-ioc-chip');
    expect(css).toMatch(/\.vt-ui-layer \{\s*--vt-accent/);
    expect(css).not.toMatch(/:root\b/);
    expect(css.trimEnd().endsWith('.vt-ui-layer { all: initial; }')).toBe(true);
  });

  it('attaches a stylesheet to every isolated root', () => {
    const panel = ensureDomainPanel();
    const root = isolatedRootForTests(panel)!;
    const sheets = (root.adoptedStyleSheets?.length ?? 0) + root.querySelectorAll('style').length;
    expect(sheets).toBe(1);
  });

  it('keeps ownership checks working for events retargeted to the host', () => {
    const panel = ensureDomainPanel();
    const chip = ensureHoverChip();
    const panelHost = document.querySelector('[data-vt-domain-panel]')!;
    const chipHost = document.querySelector('[data-vt-ioc-chip]')!;
    expect(isInsideOwnVtDecoration(panelHost)).toBe(true);
    expect(isInsideOwnVtDecoration(chipHost)).toBe(true);
    expect(chip.isConnected && panel.isConnected).toBe(true);
    expect(document.querySelector('button.vt-ioc-chip')).toBeNull();
  });

  it('removes the chip host on dispose and recreates it if the page removes it', () => {
    const chip = ensureHoverChip();
    document.querySelector('[data-vt-ioc-chip]')!.remove(); // hostile page deletes it
    expect(chip.isConnected).toBe(false);
    const again = ensureHoverChip();
    expect(again).not.toBe(chip);
    expect(again.isConnected).toBe(true);
    disposeHoverChip();
    expect(document.querySelector('[data-vt-ioc-chip]')).toBeNull();
  });
});
