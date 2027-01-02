import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

import { readScanDraft, saveScanDraft, SCAN_INPUT_DRAFT_KEY } from './input-draft';

describe('scan input draft', () => {
  beforeEach(() => fakeBrowser.reset());

  it('lives in session storage only and is removed when emptied', async () => {
    await saveScanDraft('evil.com\n8.8.8.8');
    expect(await readScanDraft()).toBe('evil.com\n8.8.8.8');
    expect(await chrome.storage.local.get(SCAN_INPUT_DRAFT_KEY)).toEqual({});
    await saveScanDraft('  ');
    expect(await readScanDraft()).toBe('');
  });
});
