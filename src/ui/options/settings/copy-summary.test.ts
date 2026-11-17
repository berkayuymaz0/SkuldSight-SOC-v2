/**
 * @vitest-environment happy-dom
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { setLang } from '@/i18n';

import {
  bindCopySummaryForm,
  copySummaryDirtyFingerprint,
  mountCopySummarySections,
  onCopySummaryPreviewKindChange,
  setCopySummaryConfigToForm,
  setEditingCopySummaryProfile,
} from './copy-summary';

function mountCopySummaryDom(): void {
  document.body.innerHTML = `
    <form id="copy-summary-form">
      <div id="copy-summary-sections"></div>
      <button type="button" id="btn-copy-profile-triage" aria-pressed="true"></button>
      <button type="button" id="btn-copy-profile-report" aria-pressed="false"></button>
      <select id="copy-summary-preview-kind"><option value="ip" selected>IP</option><option value="domain">Domain</option><option value="url">URL</option><option value="file">File</option></select>
      <pre id="copy-summary-preview"></pre>
    </form>
  `;
  mountCopySummarySections();
  bindCopySummaryForm();
  setCopySummaryConfigToForm({
    version: 2,
    activeProfile: 'triage',
    profiles: { triage: { identity: true }, report: { identity: true } },
  });
}

describe('copy-summary options', () => {
  beforeEach(() => {
    setLang('en');
    mountCopySummaryDom();
  });

  it('dirty fingerprint includes edits on inactive profile', () => {
    const baseline = copySummaryDirtyFingerprint();
    setEditingCopySummaryProfile('report');
    document.querySelector<HTMLButtonElement>('[data-section-id="vt.reputation"]')?.click();
    expect(copySummaryDirtyFingerprint()).not.toBe(baseline);
  });

  it('revert restores clean fingerprint after edit', () => {
    const baseline = copySummaryDirtyFingerprint();
    setEditingCopySummaryProfile('report');
    document.querySelector<HTMLButtonElement>('[data-section-id="vt.reputation"]')?.click();
    expect(copySummaryDirtyFingerprint()).not.toBe(baseline);
    document.getElementById('copy-summary-form')?.dispatchEvent(
      new Event('copy-summary-revert', { bubbles: true }),
    );
    expect(copySummaryDirtyFingerprint()).toBe(baseline);
  });

  it('inactive kind rows stay clickable without aria-disabled', () => {
    const sel = document.getElementById('copy-summary-preview-kind') as HTMLSelectElement;
    sel.value = 'domain';
    onCopySummaryPreviewKindChange();
    const abuseRow = document.querySelector<HTMLButtonElement>('[data-section-id="abuse.score"]');
    expect(abuseRow?.classList.contains('copy-section-row--inactive')).toBe(true);
    expect(abuseRow?.getAttribute('aria-disabled')).toBeNull();
    const before = abuseRow?.getAttribute('aria-pressed');
    abuseRow?.click();
    expect(abuseRow?.getAttribute('aria-pressed')).not.toBe(before);
  });

  it.each(['ip', 'domain', 'url', 'file'])('previews supported TI sources for %s in both profiles', kind => {
    const sel = document.getElementById('copy-summary-preview-kind') as HTMLSelectElement;
    sel.value = kind;
    for (const profile of ['triage', 'report'] as const) {
      setEditingCopySummaryProfile(profile);
      onCopySummaryPreviewKindChange();
      const text = document.getElementById('copy-summary-preview')?.textContent || '';
      expect(text).toContain('ThreatFox');
      expect(text).toContain('AlienVault OTX');
      expect(text.includes('URLhaus')).toBe(kind !== 'file');
      expect(text.includes('MalwareBazaar')).toBe(kind === 'file');
      expect(text.includes('URLScan.io')).toBe(kind !== 'file');
    }
  });

  it.each([
    ['threatfox.status', 'ThreatFox', 'domain'],
    ['urlhaus.status', 'URLhaus', 'domain'],
    ['malwarebazaar.status', 'MalwareBazaar', 'file'],
    ['otx.context', 'AlienVault OTX', 'domain'],
  ])('updates the preview when %s is toggled', (section, name, kind) => {
    const sel = document.getElementById('copy-summary-preview-kind') as HTMLSelectElement;
    sel.value = kind;
    onCopySummaryPreviewKindChange();
    const preview = document.getElementById('copy-summary-preview');
    expect(preview?.textContent).toContain(name);
    const toggle = document.querySelector<HTMLButtonElement>(`[data-section-id="${section}"]`);
    expect(toggle?.textContent).toContain(name);
    expect(toggle?.getAttribute('aria-pressed')).toBe('true');
    toggle?.click();
    expect(preview?.textContent).not.toContain(name);
    toggle?.click();
    expect(preview?.textContent).toContain(name);
  });
});
