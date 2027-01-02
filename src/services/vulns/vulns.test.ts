// Heimdal servisleri: istemci, gelen kutusu, bildirim ve takip. Ağ sahte fetch ile, depolama fakeBrowser ile.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

import { STORAGE_KEYS } from '@/shared/storage-keys';
import type { VulnInboxEntry, VulnWatch } from '@/shared/vulns';

import { getVulnDetail, getVulnLevels, resetVulnClientForTests, searchVulns } from './client';
import { handleVulnPush } from './deliver';
import { addInboxEntries, markInboxRead, readInbox } from './inbox';
import { movePushSubscription, repairVulnPush, sendTestPush } from './push';
import { getVulnState, setVulnPrefs } from './settings';
import { checkWatchlist, setWatched, VULN_WATCH_ALARM } from './watch';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const CVE = 'CVE-2026-1111';
const row = (cve: string, level: number, extra: object = {}) => ({
  cve_id: cve, e_level: level, title: `${cve} title`, vendor: 'Acme', product: 'Box', cvss: 9.8, epss: 0.5, ...extra,
});
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

type Route = (url: URL, body: Record<string, unknown> | null) => Response | Promise<Response>;
let routes: Record<string, Route>;
let calls: { path: string; url: string; init: { credentials?: string; redirect?: string }; body: Record<string, unknown> | null }[];
let subscription: { endpoint: string; toJSON: () => object; unsubscribe: () => Promise<boolean> } | null;
let subscribe: ReturnType<typeof vi.fn>;
let notes: { id: string; title: string; message: string; requireInteraction?: boolean }[];
let badge: string;
let endpoints = 0;

const enable = (minLevel: 0 | 1 | 2 | 3 = 2, trending = true) => setVulnPrefs({ enabled: true, minLevel, trending });
const called = (path: string) => calls.filter((call) => call.path === path);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  fakeBrowser.reset();
  resetVulnClientForTests();
  notes = [];
  calls = [];
  badge = '';
  subscription = null;
  subscribe = vi.fn(async () => {
    endpoints += 1;
    const endpoint = `https://push.test/${String(endpoints)}`;
    subscription = { endpoint, toJSON: () => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: async () => { subscription = null; return true; } };
    return subscription;
  });
  routes = {
    '/api/push/key': () => json({ publicKey: 'BAAA' }),
    '/api/push/subscribe': () => json({ ok: true }),
    '/api/push/unsubscribe': () => json({ ok: true }),
    '/api/push/test': () => json({ ok: true }),
    '/api/push/status': () => json({ known: true, min_level: 2, notify_trending: true }),
  };
  vi.stubGlobal('fetch', async (input: Request) => {
    const url = new URL(input.url);
    const body = input.method === 'POST' ? (await input.clone().json()) as Record<string, unknown> : null;
    calls.push({ path: url.pathname, url: input.url, init: { credentials: input.credentials, redirect: input.redirect }, body });
    return routes[url.pathname]?.(url, body) ?? json({ detail: 'yok' }, 404);
  });
  Object.assign(chrome, {
    notifications: { create: async (id: string, o: { title: string; message: string }) => { notes.push({ id, ...o }); return id; }, clear: async () => true },
    action: { setBadgeText: async ({ text }: { text: string }) => { badge = text; }, setBadgeBackgroundColor: async () => undefined },
    windows: { getLastFocused: async () => ({ id: 7 }) },
  });
  vi.stubGlobal('registration', { pushManager: { getSubscription: async () => subscription, subscribe } });
});

describe('client', () => {
  it('sends nothing while Heimdal is off', async () => {
    await expect(searchVulns('fortinet')).rejects.toMatchObject({ code: 'disabled' });
    await expect(getVulnDetail(CVE)).rejects.toMatchObject({ code: 'disabled' });
    await handleVulnPush({ title: 'x', tag: CVE });
    await checkWatchlist();
    await repairVulnPush();
    expect(calls).toEqual([]);
    expect(notes).toEqual([]);
  });

  it('asks only the Heimdal origin, without cookies or redirects', async () => {
    await enable(0);
    routes['/api/vulns'] = () => json({ total: 1, items: [row(CVE, 3)] });
    expect(await searchVulns('forti & os')).toMatchObject({ total: 1, items: [{ cve: CVE, level: 3 }] });
    const [call] = called('/api/vulns');
    expect(new URL(call!.url).origin).toBe('https://heimdal-eye.site');
    expect(new URL(call!.url).searchParams.get('q')).toBe('forti & os');
    expect(call!.init).toEqual({ credentials: 'omit', redirect: 'error' });
  });

  it('searches every level, so an unexploited CVE is found too', async () => {
    await enable(0);
    routes['/api/vulns'] = () => json({ total: 0, items: [] });
    await searchVulns('acme');
    expect(new URL(called('/api/vulns')[0]!.url).searchParams.get('levels')).toBe('3,2,1,0');
  });

  it('puts the exploited CVEs first', async () => {
    await enable(0);
    routes['/api/vulns'] = () => json({ total: 0, items: [] });
    await searchVulns('acme');
    expect(new URL(called('/api/vulns')[0]!.url).searchParams.get('sort')).toBe('level');
  });

  it('keeps a detail for ten minutes', async () => {
    await enable(0);
    routes[`/api/vulns/${CVE}`] = () => json(row(CVE, 2));
    await getVulnDetail(CVE);
    await getVulnDetail(CVE);
    expect(called(`/api/vulns/${CVE}`)).toHaveLength(1);
    vi.setSystemTime(NOW + 10 * 60_000);
    await getVulnDetail(CVE);
    expect(called(`/api/vulns/${CVE}`)).toHaveLength(2);
  });

  it.each([
    ['notFound', () => json({ detail: 'yok' }, 404)],
    ['rateLimited', () => json({}, 429, { 'Retry-After': '60' })],
    ['server', () => json({ detail: 'x' }, 400)],
    ['server', () => new Response('<html>login</html>', { status: 200 })],
    ['network', () => Promise.reject(new TypeError('Failed to fetch'))],
  ] as const)('reports %s', async (code, route) => {
    await enable(0);
    routes[`/api/vulns/${CVE}`] = route as Route;
    await expect(getVulnDetail(CVE)).rejects.toMatchObject({ code });
  });
});

describe('notifications', () => {
  it('subscribes with the chosen threshold', async () => {
    expect(await enable(2, false)).toMatchObject({ push: 'on' });
    expect(called('/api/push/subscribe')[0]!.body).toMatchObject({ min_level: 2, notify_trending: false, subscription: { endpoint: subscription!.endpoint } });
  });

  it('without any level there is no subscription, and lookups still work', async () => {
    expect(await enable(0)).toMatchObject({ push: 'off', prefs: { enabled: true } });
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('a blocked push service leaves Heimdal on and says so', async () => {
    subscribe.mockRejectedValue(Object.assign(new Error('push service error'), { name: 'AbortError' }));
    expect(await enable()).toMatchObject({ push: 'failed', prefs: { enabled: true } });
  });

  it('turning off deletes the subscription here and on the server, and keeps the followed CVEs', async () => {
    await enable();
    const { endpoint } = subscription!;
    await setWatched({ cve: CVE, level: 1, title: '', product: '', kev: '', kevDue: '' }, true);
    const state = await setVulnPrefs({ enabled: false, minLevel: 2, trending: true });
    expect(state).toMatchObject({ push: 'off', watch: [{ cve: CVE }] });
    expect(called('/api/push/unsubscribe')[0]!.body).toEqual({ endpoint });
    expect(subscription).toBeNull();
    expect(badge).toBe('');
    expect(await chrome.alarms.get(VULN_WATCH_ALARM)).toBeFalsy();
  });

  it('never returns the secret address of the subscription', async () => {
    await enable();
    expect(JSON.stringify(await getVulnState())).not.toContain('push.test');
  });

  it('registers again when the server forgot the browser', async () => {
    await enable();
    calls = [];
    await repairVulnPush();
    expect(called('/api/push/subscribe')).toHaveLength(0);
    routes['/api/push/status'] = () => json({ known: false });
    await repairVulnPush();
    expect(called('/api/push/subscribe')).toHaveLength(1);
  });

  it('moves the registration when the browser changes the address', async () => {
    await enable();
    const old = subscription!.endpoint;
    subscription = null;
    routes['/api/push/renew'] = () => json({ ok: true });
    await movePushSubscription();
    expect(called('/api/push/renew')[0]!.body).toMatchObject({ old_endpoint: old, subscription: { endpoint: subscription!.endpoint } });
    routes['/api/push/renew'] = () => json({}, 404);
    calls = [];
    await movePushSubscription();
    expect(called('/api/push/subscribe')).toHaveLength(1);
  });

  it('asks the server for a test notification', async () => {
    await enable();
    await sendTestPush();
    expect(called('/api/push/test')[0]!.body).toEqual({ endpoint: subscription!.endpoint });
  });
});

const push = (cve: string, level: number, extra: object = {}) => ({
  title: `🌐 E${String(level)} Aktif sömürü: ${cve}`, body: 'Acme · Box\nNeden: CISA KEV\nBox title', tag: cve, url: `/?cve=${cve}`,
  timestamp: NOW - 1000, urgent: level === 3, ...extra,
});

describe('inbox', () => {
  it('stores a push, counts it on the icon and keeps only E3 on screen', async () => {
    await enable();
    await handleVulnPush(push(CVE, 3));
    await handleVulnPush(push('CVE-2026-2222', 2));
    expect(await readInbox()).toMatchObject([
      { cve: 'CVE-2026-2222', level: 2, read: false },
      { cve: CVE, kind: 'level', level: 3, product: 'Acme · Box', reason: 'CISA KEV', title: 'Box title', at: NOW - 1000 },
    ]);
    expect(notes.map((note) => note.requireInteraction)).toEqual([true, false]);
    expect(notes[0]!.id).toContain(CVE);
    expect(badge).toBe('2');
    await markInboxRead(CVE);
    expect(badge).toBe('1');
    await markInboxRead();
    expect(badge).toBe('');
  });

  it('reads a trending push as such', async () => {
    await enable();
    await handleVulnPush({ title: `🔥 Gündemde: ${CVE} (24 saatte 12 kişi bahsetti)`, body: 'E1 Public PoC · Acme · Box\nBox title', tag: `trend-${CVE}` });
    expect(await readInbox()).toMatchObject([{ cve: CVE, kind: 'trend', level: 1, product: 'Acme · Box' }]);
  });

  const event = (id: number, cve: string, level: number, extra: object = {}) => ({
    id, cve_id: cve, kind: 'level', source: 'cisa_kev', old_level: 0, new_level: level, at: '2026-12-29T11:59:00Z', title: 'T', vendor: 'Acme', product: 'Box', ...extra,
  });
  const summary = { title: '5 zafiyetin seviyesi yükseldi (en yüksek E3)', body: 'CVE-2026-0001, CVE-2026-0002 …', tag: 'heimdal-summary-e3', timestamp: Date.parse('2026-12-29T11:59:00Z'), urgent: true };

  it('fills a summary push from the event list, within the chosen levels and that round', async () => {
    await enable(2);
    routes['/api/events'] = () => json([
      event(9, 'CVE-2026-0009', 3, { at: '2026-12-29T11:59:50Z' }), event(1, 'CVE-2026-0001', 3), event(2, 'CVE-2026-0002', 2), event(3, 'CVE-2026-0003', 1),
      event(4, 'CVE-2026-0004', 2, { old_level: 3, kind: 'drop' }), event(5, 'CVE-2026-0005', 3, { kind: 'trend' }), event(6, 'CVE-2026-0006', 3, { at: '2026-12-29T01:00:00Z' }),
    ]);
    await handleVulnPush(summary);
    expect((await readInbox()).map((entry) => entry.cve).sort()).toEqual(['CVE-2026-0001', 'CVE-2026-0002']);
    expect(notes).toHaveLength(1);
    expect(badge).toBe('2');
  });

  it('falls back to the CVEs named in the summary', async () => {
    await enable();
    routes['/api/events'] = () => json({}, 500);
    await handleVulnPush(summary);
    expect((await readInbox()).map((entry) => [entry.cve, entry.level])).toEqual([['CVE-2026-0001', null], ['CVE-2026-0002', null]]);
  });

  it('shows a test push without listing it', async () => {
    await enable();
    await handleVulnPush({ title: 'Heimdal test bildirimi', body: 'ok', tag: 'heimdal-test', url: '/' });
    expect(notes).toHaveLength(1);
    expect(await readInbox()).toEqual([]);
  });

  it.each([null, 'x', {}, { title: 5 }])('ignores a push without a usable title: %j', async (payload) => {
    await enable();
    await handleVulnPush(payload);
    expect(notes).toEqual([]);
  });

  const entry = (n: number, at: number): Omit<VulnInboxEntry, 'id' | 'read'> => ({
    cve: `CVE-2026-${String(10_000 + n)}`, kind: 'level', level: 2, from: 1, title: '', product: '', reason: '', at,
  });

  it('keeps 100 entries of the last 30 days', async () => {
    await addInboxEntries([entry(1, NOW - 31 * 86_400_000), ...Array.from({ length: 120 }, (_, i) => entry(i + 2, NOW - i))]);
    const inbox = await readInbox();
    expect(inbox).toHaveLength(100);
    expect(inbox.some(({ cve }) => cve === 'CVE-2026-10001')).toBe(false);
  });

  it('loses nothing when two pushes arrive together', async () => {
    await Promise.all([addInboxEntries([entry(1, NOW)]), addInboxEntries([entry(2, NOW)])]);
    expect(await readInbox()).toHaveLength(2);
  });
});

describe('followed CVEs', () => {
  const brief = { cve: CVE, level: 1 as const, title: 'T', product: 'Acme Box', kev: '', kevDue: '' };
  const watch = async () => ((await fakeBrowser.storage.local.get(STORAGE_KEYS.vulnWatch))[STORAGE_KEYS.vulnWatch] ?? []) as VulnWatch[];
  const answer = (level: number, extra: object = {}) => { routes['/api/vulns'] = () => json({ total: 1, items: [row(CVE, level, extra)] }); };

  beforeEach(async () => {
    await enable();
    await setWatched(brief, true);
  });

  it('checks hourly only while something is followed', async () => {
    expect(await chrome.alarms.get(VULN_WATCH_ALARM)).toMatchObject({ periodInMinutes: 60 });
    await setWatched(brief, false);
    expect(await chrome.alarms.get(VULN_WATCH_ALARM)).toBeFalsy();
  });

  it('reports a rise once', async () => {
    answer(3);
    await checkWatchlist();
    await checkWatchlist();
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ requireInteraction: true });
    expect(await readInbox()).toMatchObject([{ cve: CVE, kind: 'level', from: 1, level: 3 }]);
  });

  it('does not repeat what a push already reported, in either order', async () => {
    await handleVulnPush(push(CVE, 3));
    answer(3);
    await checkWatchlist();
    expect(notes).toHaveLength(1);
    await handleVulnPush(push(CVE, 3));
    expect(notes).toHaveLength(1);
  });

  it('takes a drop over silently', async () => {
    answer(0);
    await checkWatchlist();
    expect(notes).toEqual([]);
    expect((await watch())[0]!.level).toBe(0);
  });

  it('reports the entry into KEV, and the deadline once from seven days before', async () => {
    answer(1, { kev_date: '2026-12-29', kev_due: '2027-01-19' });
    await checkWatchlist();
    expect((await readInbox()).map((e) => e.kind)).toEqual(['kev']);
    vi.setSystemTime(Date.parse('2027-01-11T12:00:00Z'));
    await checkWatchlist();
    expect(notes).toHaveLength(1);
    vi.setSystemTime(Date.parse('2027-01-12T12:00:00Z'));
    await checkWatchlist();
    await checkWatchlist();
    expect(notes).toHaveLength(2);
    expect((await readInbox())[0]).toMatchObject({ kind: 'kevDue', due: '2027-01-19' });
  });

  it('keeps the last known level when Heimdal does not answer', async () => {
    routes['/api/vulns'] = () => json({}, 400);
    await checkWatchlist();
    expect((await watch())[0]!.level).toBe(1);
    expect(notes).toEqual([]);
  });

  it('keeps a CVE that was unfollowed during the check unfollowed', async () => {
    routes['/api/vulns'] = async () => { await setWatched(brief, false); return json({ total: 1, items: [row(CVE, 3)] }); };
    await checkWatchlist();
    expect(await watch()).toEqual([]);
    expect(notes).toEqual([]);
  });

  it('follows at most 50', async () => {
    for (let i = 0; i < 49; i++) await setWatched({ ...brief, cve: `CVE-2026-${String(20_000 + i)}` }, true);
    await expect(setWatched({ ...brief, cve: 'CVE-2026-29999' }, true)).rejects.toMatchObject({ code: 'watchFull' });
    expect(await watch()).toHaveLength(50);
  });
});

describe('a push service that answers after the time limit', () => {
  let answer: () => Promise<void>;
  const startAndGiveUp = async (): Promise<void> => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const create = subscribe.getMockImplementation() as () => Promise<unknown>;
    let resolve: (value: unknown) => void = () => undefined;
    subscribe.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    answer = async () => {
      resolve(await create());
      await vi.advanceTimersByTimeAsync(100);
    };
    const started = enable();
    await vi.advanceTimersByTimeAsync(20_000);
    expect((await started).push).toBe('failed');
  };

  it('is registered when the answer comes', async () => {
    await startAndGiveUp();
    await answer();
    expect(called('/api/push/subscribe')).toHaveLength(1);
    expect((await getVulnState()).push).toBe('on');
  });

  it('leaves no subscription when Heimdal was turned off meanwhile', async () => {
    await startAndGiveUp();
    await setVulnPrefs({ enabled: false, minLevel: 2, trending: true });
    await answer();
    expect(subscription).toBeNull();
    expect(called('/api/push/subscribe')).toHaveLength(0);
    expect((await getVulnState()).push).toBe('off');
  });
});

describe('levels for a list of CVEs', () => {
  const brief = (url: URL) => {
    const cve = url.searchParams.get('q')!;
    return json({ total: 1, items: [row(cve, 3)] });
  };

  it('asks once per CVE and keeps the answer, also for an unknown one', async () => {
    await enable(0);
    routes['/api/vulns'] = (url) => url.searchParams.get('q') === CVE ? brief(url) : json({ total: 0, items: [] });
    expect((await getVulnLevels([CVE, 'CVE-2026-2222'])).map(({ cve, level }) => [cve, level])).toEqual([[CVE, 3]]);
    await getVulnLevels([CVE, 'CVE-2026-2222']);
    expect(called('/api/vulns')).toHaveLength(2);
    vi.setSystemTime(NOW + 10 * 60_000);
    await getVulnLevels([CVE]);
    expect(called('/api/vulns')).toHaveLength(3);
  });

  it('asks again after a push about the CVE', async () => {
    await enable(2);
    routes['/api/vulns'] = brief;
    routes['/api/events'] = () => json([]);
    await getVulnLevels([CVE]);
    const before = called('/api/vulns').length;
    await handleVulnPush({ title: 'x', body: '', tag: CVE, timestamp: NOW });
    await getVulnLevels([CVE]);
    expect(called('/api/vulns').length).toBeGreaterThan(before);
  });

  it('stops at the first refusal and gives what it has', async () => {
    await enable(0);
    let n = 0;
    routes['/api/vulns'] = (url) => { n += 1; return n === 1 ? brief(url) : json({}, 404); };
    const cves = Array.from({ length: 30 }, (_, i) => `CVE-2026-${String(3000 + i)}`);
    expect(await getVulnLevels(cves)).toHaveLength(1);
    expect(called('/api/vulns').length).toBeLessThan(10);
  });

  it('fails when nothing could be asked', async () => {
    await expect(getVulnLevels([CVE])).rejects.toMatchObject({ code: 'disabled' });
    expect(calls).toEqual([]);
  });
});
