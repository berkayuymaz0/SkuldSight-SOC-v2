/** @vitest-environment happy-dom */
// Toplu tarama: durdurma, kopma, kota, süzgeç ve kayıtlı listeyi açma.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const background = vi.hoisted(() => vi.fn(async () => ({ entries: [] })));
vi.mock('@/ui/popup/helpers/messaging', async (original) => ({
  ...(await original<object>()),
  sendToBackground: background,
  wakeServiceWorkerThen: vi.fn(async () => null),
}));

import { setLang } from '@/i18n';
import { batchExportRowFromMessage, buildBatchCsv, parseBatchCsv } from '@/shared/scan/batch-export';
import { SCAN_INPUT_DRAFT_KEY } from '@/shared/scan/input-draft';
import { BATCH_SILENCE_TIMEOUT_MS } from '@/shared/scan/timeouts';
import { dom, popupState, type ScanResultPayload } from '@/ui/popup/state';
import { stopBatchScan } from './batch-port-controller';
import { openBatchHistory, openRecentEntry } from './batch-history';
import './index'; // connects saved rows to the scan
import { retryFailedBatchLines, runScan } from './single-scan';

const ids: Record<string, string> = {
  input: 'textarea', resultWrap: 'section', batchWrap: 'section', batchLinesEl: 'ul', batchBarFill: 'div',
  batchProgressLabel: 'span', resultCard: 'article', btnBatchDownload: 'button', btnBatchStop: 'button',
  btnScan: 'button', btnSingleStop: 'button', errorMsg: 'p',
};
let emit: (msg: unknown) => void;
let drop: () => void;
let posted: Array<{ lines?: string[] }>;
let session: Record<string, unknown>;
const el = (id: string) => document.getElementById(id)!;
const line = (index: number, result: object) => emit({ type: 'BATCH_LINE', index, line: LIST[index], result });
const verdict = (ioc: string, threatLevel: string) => ({ ok: true, ioc, iocKind: 'ip', threatLevel });
const LIST = ['1.1.1.1', '8.8.8.8', '9.9.9.9'];
const statuses = () => [...dom.batchLinesEl!.children].map((li) => li.querySelector('.batch-line-status')!.textContent);

async function start(lines = LIST): Promise<void> {
  dom.input!.value = lines.join('\n');
  runScan();
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  setLang('en');
  posted = [];
  session = {};
  document.body.innerHTML = '<p id="batch-note"></p><div id="batch-filters"></div><button id="btn-batch-retry"></button>';
  for (const [ref, tag] of Object.entries(ids)) {
    const node = document.createElement(tag);
    if (ref === 'batchLinesEl') node.id = 'batch-lines';
    (dom as unknown as Record<string, HTMLElement>)[ref] = node;
    document.body.append(node);
  }
  dom.btnBatchStop!.hidden = true;
  popupState.inputHasDraft = false;
  vi.stubGlobal('chrome', {
    runtime: {
      connect: () => ({
        postMessage: (msg: { lines?: string[] }) => posted.push(msg),
        disconnect: vi.fn(),
        onMessage: { addListener: (fn: typeof emit) => { emit = fn; } },
        onDisconnect: { addListener: (fn: typeof drop) => { drop = fn; } },
      }),
    },
    storage: {
      local: { get: vi.fn(async () => ({})), set: vi.fn(async () => {}), remove: vi.fn(async () => {}) },
      session: {
        get: async () => session,
        set: async (v: object) => { Object.assign(session, v); },
        remove: async (k: string) => { delete session[k]; },
      },
    },
  });
});
afterEach(() => {
  popupState.scanSessionId += 1;
  popupState.batchPort = null;
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('keeps finished rows on Stop and returns the rest to the input', async () => {
  await start();
  line(0, verdict('1.1.1.1', 'malicious'));
  expect(session[SCAN_INPUT_DRAFT_KEY]).toBe('8.8.8.8\n9.9.9.9');
  stopBatchScan();
  expect(statuses()).toEqual(['malicious', 'not scanned', 'not scanned'].map((s) => expect.stringMatching(new RegExp(s, 'i'))));
  expect(dom.batchWrap!.hidden).toBe(false);
  expect(dom.btnBatchDownload!.hidden).toBe(false);
  expect(dom.input!.value).toBe('8.8.8.8\n9.9.9.9');
  expect(el('batch-note').textContent).toContain('2 lines');
});

it('gives the whole list back when nothing was scanned yet', async () => {
  await start();
  stopBatchScan();
  expect(dom.batchWrap!.hidden).toBe(true);
  expect(dom.input!.value).toBe(LIST.join('\n'));
});

it('has no limit on the whole run, only on silence', async () => {
  await start();
  for (let i = 0; i < 60; i++) {
    await vi.advanceTimersByTimeAsync(20_000);
    emit({ type: 'BATCH_WAIT' });
  }
  expect(dom.btnBatchStop!.hidden).toBe(false);
  await vi.advanceTimersByTimeAsync(BATCH_SILENCE_TIMEOUT_MS + 1);
  expect(dom.btnBatchStop!.hidden).toBe(true);
  expect(dom.errorMsg!.hidden).toBe(false);
  expect(dom.input!.value).toBe(LIST.join('\n'));
});

it('returns the rest when the connection drops or the quota ends', async () => {
  await start();
  line(0, verdict('1.1.1.1', 'clean'));
  drop();
  expect(dom.input!.value).toBe('8.8.8.8\n9.9.9.9');
  popupState.inputHasDraft = false;
  await start();
  line(0, verdict('1.1.1.1', 'clean'));
  emit({ type: 'BATCH_DONE', stopped: 'vtQuota' });
  expect(dom.errorMsg!.textContent).toContain('quota');
  expect(dom.input!.value).toBe('8.8.8.8\n9.9.9.9');
});

it('does not let a history row throw away a running list', async () => {
  await start();
  openRecentEntry({ ioc: '5.5.5.5', kind: 'ip', threatLevel: 'clean' });
  expect(dom.btnBatchStop!.hidden).toBe(false);
  expect(dom.batchWrap!.hidden).toBe(false);
});

it('shows why a line failed, filters by verdict and scans only what failed again', async () => {
  await start();
  line(0, verdict('1.1.1.1', 'malicious'));
  line(1, { ok: false, errorKey: 'errorVtRateLimit' });
  line(2, { ...verdict('9.9.9.9', 'unknown'), presentation: { cards: [{ id: 'vt', status: 'error' }] } });
  emit({ type: 'BATCH_DONE' });
  await vi.advanceTimersByTimeAsync(0);
  expect(session[SCAN_INPUT_DRAFT_KEY]).toBeUndefined();
  expect(dom.batchLinesEl!.querySelector('.batch-line-reason')!.textContent).toContain('VirusTotal');
  expect(statuses()[1]).not.toContain('VirusTotal');
  expect(statuses()[2]).toMatch(/incomplete/i);
  const chips = () => [...el('batch-filters').querySelectorAll('button')];
  chips().find((chip) => chip.textContent!.includes('malicious'))!.click();
  expect([...dom.batchLinesEl!.children].map((li) => (li as HTMLElement).hidden)).toEqual([false, true, true]);
  expect(chips().filter((chip) => chip.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
  retryFailedBatchLines();
  await vi.advanceTimersByTimeAsync(0);
  expect(posted.at(-1)!.lines).toEqual(['8.8.8.8', '9.9.9.9']);
});

it('reads its own CSV back, whatever the language and the text in it', () => {
  const ctx = { fileName: 'a,"b".txt', useAbuse: true };
  const rows = [
    batchExportRowFromMessage(verdict('1.1.1.1', 'malicious') as ScanResultPayload, '1.1.1.1', 0, ctx),
    batchExportRowFromMessage({ ok: false, error: 'bad,\n"x"', line: '=1+1' } as unknown as ScanResultPayload, '=1+1', 1, ctx),
  ];
  setLang('tr');
  const back = parseBatchCsv(buildBatchCsv(rows))!;
  expect(back.map((row) => [row.source_file, row.ioc, row.threat, row.error])).toEqual(
    rows.map((row) => [row.source_file, row.ioc, row.threat, row.error]),
  );
  expect(parseBatchCsv('a,b\r\n1,2')).toBeNull();
});

it('opens a saved run as a list and scans a row again when it is opened', async () => {
  const csv = buildBatchCsv([
    batchExportRowFromMessage(verdict('1.1.1.1', 'malicious') as ScanResultPayload, '1.1.1.1', 0, { fileName: '', useAbuse: true }),
  ]);
  await openBatchHistory({ csv, ts: Date.UTC(2026, 0, 5) });
  expect(statuses()).toEqual([expect.stringMatching(/malicious/i)]);
  expect(el('batch-note').textContent).toContain('2026');
  dom.batchLinesEl!.querySelector('button')!.click();
  expect(dom.input!.value).toBe('1.1.1.1');
});
