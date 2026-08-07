/**
 * @vitest-environment happy-dom
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/storage-gateway', () => ({
  storageGet: vi.fn(async () => ({ vtScanPreset: 'quick' })),
  storageSet: vi.fn(async () => undefined),
}));

vi.mock('./vt-status-cache', () => ({
  refreshVtQuotaHint: vi.fn(async () => undefined),
}));

import { storageGet } from '@/shared/storage-gateway';
import { getDefaultScanPresetsMap } from '@/shared/presets';
import { dom, popupState } from '@/ui/popup/state';
import { setLoading, updateScanQuotaHint } from './scan-form';

describe('updateScanQuotaHint', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    popupState.scanPresets = getDefaultScanPresetsMap();
    dom.input = document.createElement('textarea');
    dom.scanQuotaHint = document.createElement('p');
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

describe('setLoading', () => {
  beforeEach(() => {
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
});
