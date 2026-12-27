/**
 * @vitest-environment happy-dom
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/storage-gateway', () => ({
  storageGet: vi.fn(async () => ({ vtScanPreset: 'quick' })),
  storageSet: vi.fn(async () => undefined),
}));

vi.mock('./vt-status-cache', async () => {
  const actual = await vi.importActual<typeof import('./vt-status-cache')>('./vt-status-cache');
  return {
    ...actual,
    refreshVtQuotaHint: vi.fn(async () => undefined),
  };
});

import { storageGet } from '@/shared/storage-gateway';
import { getDefaultScanPresetsMap } from '@/shared/presets';
import { dom, popupState } from '@/ui/popup/state';
import { setLang, t } from '@/i18n';
import { hideError, repaintScanMessages, setLoading, showError, showScannedIoc, updateScanLineCount, updateScanQuotaHint } from './scan-form';

describe('updateScanQuotaHint', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    popupState.scanPresets = getDefaultScanPresetsMap();
    popupState.vtKeyReady = true;
    dom.input = document.createElement('textarea');
    dom.scanQuotaHint = document.createElement('p');
    dom.scanLineCount = document.createElement('p');
    dom.scanQuotaHint.hidden = false;
    dom.scanQuotaHint.textContent = 'stale';
    vi.mocked(storageGet).mockResolvedValue({ vtScanPreset: 'quick' });
  });

  it('hides quota hint when input is empty', async () => {
    dom.input!.value = '  \n  ';
    await updateScanQuotaHint('quick');
    expect(dom.scanQuotaHint?.hidden).toBe(true);
    expect(dom.scanQuotaHint?.textContent).toBe('');
  });

  it('estimates from the first non-empty line for batch input', async () => {
    dom.input!.value = '1.2.3.4\n8.8.8.8';
    await updateScanQuotaHint('quick');
    expect(dom.scanQuotaHint?.hidden).toBe(false);
    expect(dom.scanQuotaHint?.textContent).toMatch(/2/);
    expect(dom.scanQuotaHint?.textContent).toMatch(/VirusTotal|VT|Abuse/i);
  });
});

describe('updateScanLineCount', () => {
  beforeEach(() => {
    dom.input = document.createElement('textarea');
    dom.scanLineCount = document.createElement('p');
  });

  it('hides when empty and shows N/max when filled', () => {
    dom.input!.value = '';
    updateScanLineCount();
    expect(dom.scanLineCount?.hidden).toBe(true);

    dom.input!.value = 'a\nb\nc';
    updateScanLineCount();
    expect(dom.scanLineCount?.hidden).toBe(false);
    expect(dom.scanLineCount?.textContent).toMatch(/3/);
    expect(dom.scanLineCount?.textContent).toMatch(/250/);
    expect(dom.scanLineCount?.classList.contains('is-over')).toBe(false);
  });
});

describe('setLoading', () => {
  beforeEach(() => {
    popupState.vtKeyReady = true;
    dom.btnScan = document.createElement('button');
    dom.btnScan.textContent = 'Scan';
    dom.input = document.createElement('textarea');
    dom.presetQuick = document.createElement('button');
    dom.presetDetailed = document.createElement('button');
    dom.presetAnalyst = document.createElement('button');
    dom.btnFileAction = document.createElement('button');
  });

  it('disables input, presets and file action while scanning', () => {
    setLoading(true);
    expect(dom.btnScan?.disabled).toBe(true);
    expect(dom.btnScan?.getAttribute('aria-busy')).toBe('true');
    expect(dom.input?.readOnly).toBe(true);
    expect(dom.presetQuick?.disabled).toBe(true);
    expect(dom.btnFileAction?.disabled).toBe(true);

    setLoading(false);
    expect(dom.btnScan?.disabled).toBe(false);
    expect(dom.input?.readOnly).toBe(false);
    expect(dom.presetQuick?.disabled).toBe(false);
  });

  it('allows independent providers when the VT key is not ready', () => {
    popupState.vtKeyReady = false;
    setLoading(true);
    setLoading(false);
    expect(dom.btnScan?.disabled).toBe(false);
    expect(dom.btnScan?.getAttribute('aria-busy')).toBe('false');
  });
});

describe('error text and language', () => {
  it('says the visible error again in the new language, and nothing once it is gone', () => {
    dom.errorMsg = document.createElement('p');
    showError(() => t('errorEmptyIoc'));
    const english = dom.errorMsg.textContent;
    setLang('tr');
    repaintScanMessages();
    expect(dom.errorMsg.textContent).not.toBe(english);
    hideError();
    repaintScanMessages();
    expect(dom.errorMsg.hidden).toBe(true);
    setLang('en');
  });
});

it('selects a scanned indicator that arrives while the field has the focus', () => {
  const input = document.createElement('textarea');
  document.body.append(input);
  dom.input = input;
  input.focus();
  showScannedIoc('45.10.1.3');
  expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(['45.10.1.3', 0, 9]);
});
