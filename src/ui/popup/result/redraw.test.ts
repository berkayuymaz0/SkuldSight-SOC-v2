/** @vitest-environment happy-dom */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { setLang, t } from '@/i18n';
import { bindDomRefs, dom, popupState, type ScanResultPayload } from '@/ui/popup/state';
import { closeResult, showPendingContextScan } from './copy-summary-ui';
import { renderResult } from './render-card';

const html = readFileSync('src/entrypoints/popup/index.html', 'utf8')
  .replace(/[\s\S]*<body[^>]*>/, '')
  .replace(/<script[\s\S]*?<\/script>/g, '');

const ipResult = (abuse: object): ScanResultPayload => {
  const abuseipdb = { ok: true, score: 0, totalReports: 0, ...abuse };
  return {
    ok: true, ioc: '9.9.9.9', iocKind: 'ip', threatLevel: 'clean', stats: { undetected: 60 },
    abuseipdb, peerSlots: { abuse: { status: 'ok', detail: { abuseipdb } } },
  } as unknown as ScanResultPayload;
};
const block = (id: string) => document.getElementById(id)?.textContent ?? '';

beforeEach(() => {
  setLang('tr');
  document.body.innerHTML = html;
  bindDomRefs();
  closeResult();
});
afterEach(() => {
  // Otherwise the delayed scroll can fire after the test page is gone and fail the run.
  if (popupState.scrollResultDelayTimer !== null) window.clearTimeout(popupState.scrollResultDelayTimer);
  popupState.scrollResultDelayTimer = null;
  setLang('en');
  popupState.inputHasDraft = false;
});

it('redraws the source bodies in the new language', () => {
  const payload = ipResult({});
  renderResult(payload);
  const [abuse, chart] = [block('result-abuse-block'), block('result-chart-ratio')];
  setLang('en');
  renderResult(payload, { preserveScroll: true });
  expect(block('result-abuse-block')).not.toBe(abuse);
  expect(block('result-chart-ratio')).not.toBe(chart);
});

it('redraws AbuseIPDB when only the report details changed', () => {
  renderResult(ipResult({ includeReports: false }));
  const before = block('result-abuse-block');
  renderResult(ipResult({ includeReports: true, windowReportTotal: 7, windowDays: 90 }));
  expect(block('result-abuse-block')).not.toBe(before);
});

it('keeps text being typed when a result arrives from the page', () => {
  dom.input!.value = 'half-typed.exam';
  popupState.inputHasDraft = true;
  showPendingContextScan({ ioc: '9.9.9.9', payload: ipResult({}) });
  expect(dom.resultWrap!.hidden).toBe(false);
  expect(dom.input!.value).toBe('half-typed.exam');
});

it('says when a reopened result was saved', () => {
  const savedAt = Date.UTC(2026, 11, 3, 9, 30);
  renderResult({ ...ipResult({}), savedAt });
  expect(block('result-freshness-l0')).toBe(t('resultSavedAt', { when: new Date(savedAt).toLocaleString('tr') }));
  renderResult(ipResult({}));
  expect(dom.resultFreshnessL0!.hidden).toBe(true);
});
