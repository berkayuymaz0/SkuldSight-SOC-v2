/** @vitest-environment happy-dom */
import { beforeEach, expect, it, vi } from 'vitest';

const sendMessage = vi.hoisted(() => vi.fn());
vi.mock('@/messaging/protocol', () => ({ sendMessage }));
vi.mock('./settings/shared', async () => {
  const { t } = await import('@/i18n');
  return { t, showToast: vi.fn() };
});

import { bindConnectionCheck, connectionHosts } from './connection-check';

const el = (id: string) => document.getElementById(id)!;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const writeText = vi.fn(async (_text: string) => {});

beforeEach(() => {
  vi.stubGlobal('chrome', { runtime: { getManifest: () => ({ version: '2.5.0' }) } });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  document.body.innerHTML = `<button id="btn-connection-run"></button><button id="btn-connection-report" hidden></button>
    <button id="btn-connection-hosts" hidden></button><p id="connection-status" hidden></p><ul id="connection-list" hidden></ul>`;
  writeText.mockClear();
  bindConnectionCheck();
});

it('shows and copies the outcome of every source', async () => {
  sendMessage.mockResolvedValue({
    ok: true,
    probes: [
      { id: 'vt', outcomes: ['ok', 'dropped', 'ok'], medianMs: 420 },
      { id: 'otx', outcomes: ['page', 'page', 'page'], medianMs: null },
    ],
    stats: { vt: { ok: 12, retried: 3 } },
  });
  el('btn-connection-run').click();
  await flush();
  const rows = [...document.querySelectorAll('.connection-row')].map((row) => row.textContent);
  expect(rows[0]).toContain('2/3');
  expect(rows[0]).toContain('420 ms');
  expect(rows[0]).toContain('12 ');
  expect(rows[1]).toContain('0/3');
  el('btn-connection-report').click();
  await flush();
  const report = writeText.mock.calls[0]![0];
  expect(report).toContain('2.5.0');
  expect(report).toContain('VirusTotal: 2/3');
});

it('says so when the test cannot run', async () => {
  sendMessage.mockRejectedValue(new Error('gone'));
  el('btn-connection-run').click();
  await flush();
  expect(el('connection-status').hidden).toBe(false);
  expect(el('btn-connection-report').hidden).toBe(true);
  expect((el('btn-connection-run') as HTMLButtonElement).disabled).toBe(false);
});

it('lists each domain once, including a source\'s second one', () => {
  expect(connectionHosts(['vt', 'internetdb', 'vt']).split('\n'))
    .toEqual(['www.virustotal.com', 'internetdb.shodan.io', 'www.cisa.gov']);
});
