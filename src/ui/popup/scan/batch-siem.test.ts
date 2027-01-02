/** @vitest-environment happy-dom */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ copy: vi.fn(async (_text: string) => {}), remember: vi.fn(), overrides: {} as object }));
vi.mock('@/ui/popup/helpers', () => ({ copyToClipboard: mocks.copy, showCopyToast: vi.fn() }));
vi.mock('@/ui/popup/result/siem-menu', () => ({
  lastSiemPlatform: () => 'spl', rememberSiemPlatform: mocks.remember,
  readSiemSettings: async () => ({ overrides: mocks.overrides, days: 30 }),
}));

import { setLang } from '@/i18n';
import { popupState, type BatchExportRow } from '@/ui/popup/state';
import { syncBatchSiem } from './batch-siem';

const byId = (id: string) => document.getElementById(id)!;
const row = (ioc: string, threat: string) => ({ ioc, threat, status: 'ok' }) as BatchExportRow;

beforeEach(() => {
  setLang('en');
  mocks.copy.mockClear();
  mocks.overrides = {};
  document.body.innerHTML = `<div id="batch-siem" hidden><select id="batch-siem-platform"></select>
    <div id="batch-siem-kinds"></div><p id="batch-siem-note" hidden></p></div>`;
  popupState.lastBatchExportRows = [
    row('45.10.1.1', 'malicious'), row('45.10.1.2', 'suspicious'), row('8.8.8.8', 'clean'), row('evil.com', 'malicious'),
  ];
});

it('copies one query per type for the malicious and suspicious rows', async () => {
  await syncBatchSiem(true);
  const buttons = [...byId('batch-siem-kinds').querySelectorAll('button')];
  expect(buttons.map((button) => button.textContent)).toEqual(['IP 2', 'Domain 1']);
  buttons[0]!.click();
  await vi.waitFor(() => expect(mocks.copy).toHaveBeenCalledOnce());
  const query = mocks.copy.mock.calls[0]![0];
  expect(query).toContain('src IN ("45.10.1.1", "45.10.1.2")');
  expect(query).toContain('earliest=-30d');
  expect(query).not.toContain('8.8.8.8');
  expect(mocks.remember).toHaveBeenCalledWith('spl');
});

it('hides without such rows, and tells owners of templates that the built-in query is used', async () => {
  mocks.overrides = { spl: { ip: 'x {{ioc}}' } };
  await syncBatchSiem(true);
  expect(byId('batch-siem-note').hidden).toBe(false);
  popupState.lastBatchExportRows = [row('8.8.8.8', 'clean')];
  await syncBatchSiem(true);
  expect(byId('batch-siem').hidden).toBe(true);
});
