// Heimdal arka plan bağlantıları: olay kayıtları ve mesaj yanıtları.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

const services = vi.hoisted(() => {
  class VulnError extends Error {
    constructor(readonly code: string) { super(code); }
  }
  return {
    VulnError, VULN_WATCH_ALARM: 'vtVulnWatch',
    handleVulnPush: vi.fn(async () => undefined), movePushSubscription: vi.fn(async () => undefined), repairVulnPush: vi.fn(async () => undefined),
    checkWatchlist: vi.fn(async () => undefined), refreshVulnBadge: vi.fn(async () => undefined), ensureVulnWatchAlarm: vi.fn(async () => undefined),
    getVulnDetail: vi.fn(), getVulnLevels: vi.fn(), searchVulns: vi.fn(), markInboxRead: vi.fn(async () => undefined), noteWatched: vi.fn(async () => undefined),
    getVulnState: vi.fn(async () => ({ state: true })), setVulnPrefs: vi.fn(), setWatched: vi.fn(async () => undefined), sendTestPush: vi.fn(),
  };
});
vi.mock('@/services/vulns', () => services);
const openVuln = vi.hoisted(() => vi.fn());
vi.mock('./context-menu', () => ({ openVuln }));

import { MESSAGE_CONTEXT_MATRIX } from '@/messaging/sender-guards';
import { parseMessagePayload } from '@/messaging/protocol';

import { registerVulnEvents, registerVulnMessageHandlers } from './vulns';

let workerListeners: Record<string, (event: object) => void>;
type Handler = (data: unknown, sender?: unknown) => Promise<unknown>;
const handlers: Record<string, Handler> = {};

beforeEach(() => {
  fakeBrowser.reset();
  vi.clearAllMocks();
  workerListeners = {};
  vi.stubGlobal('addEventListener', (type: string, listener: (event: object) => void) => { workerListeners[type] = listener; });
  registerVulnEvents();
  registerVulnMessageHandlers(((type: string, handler: Handler) => { handlers[type] = handler; }) as never);
});

it('listens for pushes at once and keeps the worker alive while handling one', async () => {
  const waited: Promise<unknown>[] = [];
  workerListeners.push!({ data: { json: () => ({ title: 'x' }) }, waitUntil: (work: Promise<unknown>) => waited.push(work) });
  await Promise.all(waited);
  expect(services.handleVulnPush).toHaveBeenCalledWith({ title: 'x' });
  workerListeners.push!({ data: { json: () => { throw new SyntaxError('bad'); } }, waitUntil: (work: Promise<unknown>) => waited.push(work) });
  await Promise.all(waited);
  workerListeners.pushsubscriptionchange!({ waitUntil: (work: Promise<unknown>) => waited.push(work) });
  await Promise.all(waited);
  expect(services.movePushSubscription).toHaveBeenCalledOnce();
});

it('checks followed CVEs on its own alarm only', async () => {
  await fakeBrowser.alarms.onAlarm.trigger({ name: 'other', scheduledTime: 0 } as never);
  expect(services.checkWatchlist).not.toHaveBeenCalled();
  await fakeBrowser.alarms.onAlarm.trigger({ name: 'vtVulnWatch', scheduledTime: 0 } as never);
  expect(services.checkWatchlist).toHaveBeenCalledOnce();
});

it('opening a CVE marks it read and takes its level over for following', async () => {
  const vuln = { cve: 'CVE-2026-1111', level: 3, kev: '2026-12-01', kevDue: '' };
  services.getVulnDetail.mockResolvedValue(vuln);
  expect(await handlers.GET_VULN!({ cve: vuln.cve })).toEqual({ ok: true, vuln });
  expect(services.markInboxRead).toHaveBeenCalledWith(vuln.cve);
  expect(services.noteWatched).toHaveBeenCalledWith(vuln.cve, { level: 3, kev: '2026-12-01', kevDue: '' });
});

it('answers a known failure with its code', async () => {
  services.searchVulns.mockRejectedValue(new services.VulnError('rateLimited'));
  expect(await handlers.SEARCH_VULNS!({ query: 'x' })).toEqual({ ok: false, code: 'rateLimited' });
});

it('accepts these messages from the popup and side panel only, apart from the two for web pages', () => {
  const types = Object.keys(MESSAGE_CONTEXT_MATRIX).filter((type) => type.includes('VULN'));
  expect(types.sort()).toEqual(Object.keys(handlers).sort());
  for (const type of types.filter((name) => !['GET_VULN_CARD', 'OPEN_VULN'].includes(name))) expect(MESSAGE_CONTEXT_MATRIX[type]).toEqual(['popup']);
});

it('checks the payloads', () => {
  expect(parseMessagePayload('GET_VULN', { cve: 'CVE-2026-1111' })).toEqual({ cve: 'CVE-2026-1111' });
  expect(() => parseMessagePayload('GET_VULN', { cve: '../stats' })).toThrow();
  expect(() => parseMessagePayload('SEARCH_VULNS', { query: 'x'.repeat(101) })).toThrow();
  expect(() => parseMessagePayload('SET_VULN_PREFS', { enabled: true, minLevel: 4, trending: true })).toThrow();
});

describe('a web page asks about a CVE', () => {
  const sender = (id: number) => ({ id: fakeBrowser.runtime.id, url: 'https://blog.example/', tab: { id, windowId: 4 } });
  const detail = {
    cve: 'CVE-2026-1111', level: 3, title: 'Overflow', vendor: 'Acme', product: 'Box', reason: 'CISA KEV', otherSources: 2,
    pocs: [{ url: 'https://github.com/x/y' }], description: 'long',
  };

  it('gets the short card only, and nothing is marked read', async () => {
    services.getVulnDetail.mockResolvedValue(detail);
    expect(await handlers.GET_VULN_CARD!({ cve: detail.cve }, sender(1))).toEqual({
      ok: true, card: { cve: detail.cve, level: 3, title: 'Overflow', product: 'Acme Box', reason: 'CISA KEV', otherSources: 2 },
    });
    expect(services.markInboxRead).not.toHaveBeenCalled();
  });

  it('is limited per tab', async () => {
    services.getVulnDetail.mockResolvedValue(detail);
    for (let i = 0; i < 10; i++) await handlers.GET_VULN_CARD!({ cve: detail.cve }, sender(2));
    expect(await handlers.GET_VULN_CARD!({ cve: detail.cve }, sender(2))).toEqual({ ok: false, code: 'rateLimited' });
    expect(await handlers.GET_VULN_CARD!({ cve: detail.cve }, sender(3))).toMatchObject({ ok: true });
  });

  it('opens the extension in the window of the page', async () => {
    expect(await handlers.OPEN_VULN!({ cve: detail.cve }, sender(1))).toEqual({ ok: true });
    expect(openVuln).toHaveBeenCalledWith(detail.cve, 4);
  });

  it('may use these two messages and no other Heimdal message', () => {
    const open = Object.entries(MESSAGE_CONTEXT_MATRIX).filter(([type, from]) => type.includes('VULN') && from.includes('content'));
    expect(open).toEqual([['GET_VULN_CARD', ['content']], ['OPEN_VULN', ['content']]]);
  });

  it('cannot send anything but a CVE, nor a long list', () => {
    expect(() => parseMessagePayload('GET_VULN_CARD', { cve: 'evil.example' })).toThrow();
    expect(() => parseMessagePayload('GET_VULN_LEVELS', { cves: Array.from({ length: 31 }, () => detail.cve) })).toThrow();
  });
});
