import { afterEach, expect, it } from 'vitest';
import { popupState } from '@/ui/popup/state';
import { isNewContextResult } from './copy-summary-ui';

const result = (ioc: string) => ({ ok: true, ioc, iocKind: 'ip' }) as never;

afterEach(() => {
  popupState.singleScanPort = null;
  popupState.lastResultPayload = null;
});

it('treats a result from elsewhere as new', () => {
  expect(isNewContextResult(result('8.8.8.8'))).toBe(true);
  popupState.lastResultPayload = result('1.1.1.1');
  expect(isNewContextResult(result('8.8.8.8'))).toBe(true);
});

it('does not treat updates of the scan running or shown here as new', () => {
  popupState.singleScanPort = {} as chrome.runtime.Port;
  expect(isNewContextResult(result('8.8.8.8'))).toBe(false);
  popupState.singleScanPort = null;
  popupState.lastResultPayload = result('8.8.8.8');
  expect(isNewContextResult(result('8.8.8.8'))).toBe(false);
});
