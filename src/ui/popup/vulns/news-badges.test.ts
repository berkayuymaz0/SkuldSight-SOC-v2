/** @vitest-environment happy-dom */
// Haberlerdeki CVE'lerin seviye rozetleri.

import { beforeEach, expect, it, vi } from 'vitest';

const send = vi.hoisted(() => vi.fn());
const showVulnTab = vi.hoisted(() => vi.fn());
vi.mock('@/ui/popup/helpers', () => ({ sendToBackground: send }));
vi.mock('./show', () => ({ showVulnTab }));

import { setLang } from '@/i18n';
import { popupState } from '@/ui/popup/state';
import { paintNewsBadges, refreshNewsBadges, resetNewsBadgesForTests } from './news-badges';

const cve = (n: number) => `CVE-2026-${String(1000 + n)}`;
const news = (...texts: string[]) => texts.map((text) => ({ row: document.createElement('li'), text }));
const brief = (id: string, level: number) => ({ cve: id, level, title: '', vendor: '', product: '' });

beforeEach(() => {
  setLang('en');
  resetNewsBadgesForTests();
  popupState.activeTab = 'news';
  send.mockReset();
  showVulnTab.mockReset();
});

it('puts the level next to the news item and opens the CVE', async () => {
  send.mockResolvedValue({ ok: true, vulns: [brief(cve(1), 3)] });
  const rows = news(`Attackers use ${cve(1)}`, `Nothing known about ${cve(2)}`, 'No number');
  await paintNewsBadges(rows, rows.map(({ text }) => text));
  expect(send).toHaveBeenCalledWith('GET_VULN_LEVELS', { cves: [cve(1), cve(2)] });
  const badge = rows[0]!.row.querySelector('button')!;
  expect(badge.textContent).toContain('E3');
  expect(badge.textContent).toContain(cve(1));
  expect(rows[1]!.row.querySelector('button')).toBeNull();
  badge.click();
  expect(showVulnTab).toHaveBeenCalledWith(cve(1));
});

it('asks for the first 30 of the whole feed, whatever the filter shows', async () => {
  send.mockResolvedValue({ ok: true, vulns: [] });
  const all = Array.from({ length: 40 }, (_, i) => cve(i));
  await paintNewsBadges(news(all[39]!), all);
  expect(send.mock.calls[0]![1].cves).toEqual(all.slice(0, 30));
});

it('does not ask again while the list is only filtered', async () => {
  send.mockResolvedValue({ ok: true, vulns: [brief(cve(1), 2)] });
  await paintNewsBadges(news(cve(1), 'x'), [cve(1), 'x']);
  const filtered = news(cve(1));
  await paintNewsBadges(filtered, [cve(1), 'x']);
  expect(send).toHaveBeenCalledTimes(1);
  expect(filtered[0]!.row.querySelector('button')).not.toBeNull();
});

it('shows nothing while Heimdal is off, and tries again next time', async () => {
  send.mockResolvedValue({ ok: false, code: 'disabled' });
  const rows = news(cve(1));
  await paintNewsBadges(rows, [cve(1)]);
  expect(rows[0]!.row.childElementCount).toBe(0);
  await paintNewsBadges(rows, [cve(1)]);
  expect(send).toHaveBeenCalledTimes(2);
});

it('disappear at once when Heimdal is turned off', async () => {
  send.mockResolvedValueOnce({ ok: true, vulns: [brief(cve(1), 3)] }).mockResolvedValue({ ok: false, code: 'disabled' });
  const rows = news(cve(1));
  await paintNewsBadges(rows, [cve(1)]);
  await refreshNewsBadges();
  expect(rows[0]!.row.childElementCount).toBe(0);
});

it('asks only while the News tab is open', async () => {
  popupState.activeTab = 'vulns';
  await paintNewsBadges(news(cve(1)), [cve(1)]);
  await refreshNewsBadges();
  expect(send).not.toHaveBeenCalled();
});

it('sends no message for news without a CVE', async () => {
  await paintNewsBadges(news('plain'), ['plain']);
  expect(send).not.toHaveBeenCalled();
});
