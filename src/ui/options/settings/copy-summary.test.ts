/**
 * @vitest-environment happy-dom
 */

import { beforeEach, describe, expect, it } from 'vitest';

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
      <select id="copy-summary-preview-kind"><option value="ip" selected>IP</option><option value="domain">Domain</option></select>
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
});
