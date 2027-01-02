/** @vitest-environment happy-dom */
// Heimdal sekmesi: açılış, gelen kutusu, arama, detay ve ayarlar.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { VulnDetail, VulnInboxEntry, VulnState } from '@/shared/vulns';

const send = vi.hoisted(() => vi.fn());
const copy = vi.hoisted(() => vi.fn(async (_text: string) => undefined));
vi.mock('@/ui/popup/helpers', async (original) => ({
  ...(await original<typeof import('@/ui/popup/helpers')>()), sendToBackground: send, copyToClipboard: copy, showCopyToast: vi.fn(),
}));

import { closeVulnView, mountVulns, openVuln, openVulnTab, repaintVulns } from './index';

const CVE = 'CVE-2026-1111';
const VULN: VulnDetail = {
  cve: CVE, level: 3, title: 'Overflow <b>x</b>', vendor: 'Acme', product: 'Box', cvss: 9.8, epss: 0.94, kev: '2026-12-01', kevDue: '2026-12-22',
  ransomware: true, trending: false, description: 'D', exposure: 'open', exposureReason: '', conflict: false, published: '2026-11-01', firstActive: '',
  reason: 'KEV\'e eklendi', reasonSource: 'cisa_kev', otherSources: 3,
  fixed: [{ product: 'Box', versions: ['7.4.9'] }], affected: [{ product: 'Box', versions: ['7.4 < 7.4.9'] }], moreAffected: 0,
  evidence: [{ source: 'cisa_kev', kind: 'active', detail: 'KEV\'e eklendi', url: 'https://cisa.gov/kev', date: '2026-12-01', count: 1 }], lowEvidence: 2,
  pocs: [{ url: 'https://github.com/a/b', source: 'github', verdict: 'suspicious', stars: 1 }], morePocs: 4, events: [],
};
const entry = (cve: string, extra: Partial<VulnInboxEntry> = {}): VulnInboxEntry => ({
  id: cve, cve, kind: 'level', level: 3, from: 1, title: 'T', product: 'Acme Box', reason: '', at: Date.now() - 60_000, read: false, ...extra,
});
let state: VulnState;
let answers: Record<string, (data: never) => unknown>;

const root = () => document.getElementById('panel-vulns')!;
const text = () => root().textContent ?? '';
const button = (label: string) => [...root().querySelectorAll('button')].find((el) => (el.textContent || el.getAttribute('aria-label') || '').includes(label))!;
const box = (label: string) => [...root().querySelectorAll('label')].find((el) => el.textContent!.includes(label))!.querySelector('input')!;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const sent = (type: string) => send.mock.calls.filter(([name]) => name === type).map(([, data]) => data as unknown);

beforeEach(async () => {
  document.body.innerHTML = '<span id="tab-vulns-count"></span><section id="panel-vulns"></section>';
  state = { prefs: { enabled: true, minLevel: 2, trending: true }, push: 'on', inbox: [], watch: [] };
  answers = {
    GET_VULN_STATE: () => ({ ok: true, state }),
    SET_VULN_PREFS: (prefs: VulnState['prefs']) => { state = { ...state, prefs }; return { ok: true, state }; },
    GET_VULN: () => ({ ok: true, vuln: VULN }),
    SEARCH_VULNS: () => ({ ok: true, total: 45, items: [VULN] }),
    MARK_VULNS_READ: () => { state = { ...state, inbox: state.inbox.map((e) => ({ ...e, read: true })) }; return { ok: true }; },
    SET_VULN_WATCHED: () => ({ ok: true }), TEST_VULN_PUSH: () => ({ ok: true }),
  };
  send.mockReset().mockImplementation(async (type: string, data: never) => answers[type]!(data));
  copy.mockClear();
  mountVulns();
});

describe('before the user starts Heimdal', () => {
  beforeEach(async () => { state.prefs.enabled = false; await openVulnTab(); });

  it('asks which notifications to send, with E3, E2 and trending chosen', async () => {
    expect([box('E3'), box('E2'), box('E1'), box('Trending')].map((el) => el.checked)).toEqual([true, true, false, true]);
    button('Start').click();
    await flush();
    expect(sent('SET_VULN_PREFS')).toEqual([{ enabled: true, minLevel: 2, trending: true }]);
    expect(root().querySelector('input[type="search"]')).not.toBeNull();
  });

  it('keeps the boxes consistent with one threshold', () => {
    box('E1').click();
    expect([box('E3'), box('E2'), box('E1')].map((el) => el.checked)).toEqual([true, true, true]);
    box('E3').click();
    expect([box('E3'), box('E2'), box('E1'), box('Trending')].map((el) => el.checked)).toEqual([false, false, false, false]);
    expect(box('Trending').disabled).toBe(true);
  });

  it('looks a CVE up only after Start', async () => {
    await openVuln(CVE);
    expect(text()).toContain(CVE);
    expect(sent('GET_VULN')).toEqual([]);
    button('Start').click();
    await flush();
    await flush();
    expect(sent('GET_VULN')).toEqual([{ cve: CVE }]);
    expect(text()).toContain('Actively exploited');
  });
});

describe('inbox', () => {
  it('separates unread from read and counts unread on the tab', async () => {
    state.inbox = [entry(CVE), entry('CVE-2026-2222', { read: true }), entry('CVE-2026-3333', { kind: 'trend', level: null })];
    await openVulnTab();
    expect(text()).toContain('New (2)');
    expect(document.getElementById('tab-vulns-count')!.textContent).toBe('2');
    expect(text().indexOf('CVE-2026-3333')).toBeLessThan(text().indexOf('CVE-2026-2222'));
    expect(text()).not.toMatch(/null|undefined/);
    button('Mark all read').click();
    await flush();
    await flush();
    expect(document.getElementById('tab-vulns-count')!.hidden).toBe(true);
  });

  it('explains a failed subscription and tries again with the same choice', async () => {
    state.push = 'failed';
    await openVulnTab();
    expect(root().querySelector('[role="alert"]')!.textContent).toContain('push service');
    button('Try again').click();
    await flush();
    expect(sent('SET_VULN_PREFS')).toEqual([state.prefs]);
  });

  it('opens a followed CVE', async () => {
    state.watch = [{ cve: CVE, level: 2, title: '', product: 'Acme Box', kev: '', kevDue: '', remindedDue: '', addedAt: 1 }];
    await openVulnTab();
    expect(text()).toContain('Following (1)');
    button(CVE).click();
    await flush();
    expect(sent('GET_VULN')).toEqual([{ cve: CVE }]);
  });
});

describe('search', () => {
  const search = async (query: string) => {
    const input = root().querySelector<HTMLInputElement>('input[type="search"]')!;
    input.value = query;
    input.form!.dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
  };
  beforeEach(() => openVulnTab());

  it('lists results and links to the full list on the site', async () => {
    await search('acme');
    expect(sent('SEARCH_VULNS')).toEqual([{ query: 'acme' }]);
    expect(text()).toContain('First 1 of 45 results');
    expect(root().querySelector('a[href^="https://heimdal-eye.site/?q=acme"]')).not.toBeNull();
  });

  it('opens an exact CVE directly', async () => {
    await search(' cve-2026-1111 ');
    expect(sent('SEARCH_VULNS')).toEqual([]);
    expect(sent('GET_VULN')).toEqual([{ cve: CVE }]);
  });

  it('drops the answer to an older search', async () => {
    let first!: (value: unknown) => void;
    answers.SEARCH_VULNS = ({ query }: { query: string }) => (query === 'old'
      ? new Promise((resolve) => { first = resolve; }) : { ok: true, total: 0, items: [] });
    await search('old');
    await search('new');
    first({ ok: true, total: 1, items: [VULN] });
    await flush();
    expect(text()).toContain('“new”');
    expect(text()).not.toContain(CVE);
  });

  it.each([['rateLimited', 'Too many requests'], ['network', 'could not be reached']])('explains %s', async (code, message) => {
    answers.SEARCH_VULNS = () => ({ ok: false, code });
    await search('acme');
    expect(text()).toContain(message);
  });
});

describe('detail', () => {
  it('shows the verdict, reason and fixed versions before the folded sections', async () => {
    await openVuln(CVE);
    const [verdict, reason, fixed, sections] = ['Actively exploited', '(+3 more sources)', '7.4.9', 'Affected versions'].map((part) => text().indexOf(part));
    expect(verdict).toBeGreaterThan(-1);
    expect(reason).toBeGreaterThan(verdict!);
    expect(fixed).toBeGreaterThan(reason!);
    expect(sections).toBeGreaterThan(fixed!);
    expect([...root().querySelectorAll('details')].every((el) => !el.open)).toBe(true);
    expect(root().querySelector('b')).toBeNull();
    expect(text()).toContain('Suspicious');
    expect(text()).toContain('Exploits and PoCs (5)');
  });

  it('opens outside links safely', async () => {
    await openVuln(CVE);
    const links = [...root().querySelectorAll('a')];
    expect(links.length).toBeGreaterThan(2);
    expect(links.every((a) => a.target === '_blank' && a.rel.includes('noreferrer'))).toBe(true);
  });

  it('follows with what the background needs, and back returns to the inbox', async () => {
    await openVuln(CVE);
    button('Follow').click();
    await flush();
    expect(sent('SET_VULN_WATCHED')).toEqual([{ cve: CVE, on: true, level: 3, title: VULN.title, product: 'Acme Box', kev: '2026-12-01', kevDue: '2026-12-22' }]);
    expect(closeVulnView()).toBe(true);
    expect(root().querySelector('input[type="search"]')).not.toBeNull();
    expect(closeVulnView()).toBe(false);
  });

  it('copies the short message, or the ticket text from the menu', async () => {
    await openVuln(CVE);
    button('Copy summary').click();
    await flush();
    expect(copy.mock.calls[0]![0]).toContain('https://heimdal-eye.site/?cve=CVE-2026-1111');
    button('Choose the summary format').click();
    button('Ticket text').click();
    await flush();
    expect(copy.mock.calls[1]![0]).toContain('Level: E3');
  });

  it('starts at the top, wherever the list was scrolled to', async () => {
    const scrollTo = vi.spyOn(root(), 'scrollTo');
    await openVuln(CVE);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
  });

  it('says when Heimdal does not know the CVE and can retry other failures', async () => {
    answers.GET_VULN = () => ({ ok: false, code: 'notFound' });
    await openVuln(CVE);
    expect(text()).toContain(`no record of ${CVE}`);
    answers.GET_VULN = () => ({ ok: false, code: 'network' });
    await openVuln(CVE);
    answers.GET_VULN = () => ({ ok: true, vuln: VULN });
    button('Try again').click();
    await flush();
    expect(text()).toContain('Actively exploited');
  });

  it('survives a dead background', async () => {
    send.mockRejectedValue(new Error('gone'));
    await openVuln(CVE);
    expect(text()).toContain('Try again');
  });

  it('is repainted in the new language without asking again', async () => {
    const { setLang } = await import('@/i18n');
    await openVuln(CVE);
    setLang('tr');
    repaintVulns();
    expect(text()).toContain('Aktif sömürü');
    expect(sent('GET_VULN')).toHaveLength(1);
    setLang('en');
  });
});

it('settings change the choice at once, send a test and turn Heimdal off', async () => {
  await openVulnTab();
  button('Heimdal settings').click();
  box('E2').click();
  await flush();
  expect(sent('SET_VULN_PREFS').at(-1)).toEqual({ enabled: true, minLevel: 3, trending: true });
  button('Send a test').click();
  await flush();
  expect(sent('TEST_VULN_PUSH')).toHaveLength(1);
  button('Turn Heimdal off').click();
  await flush();
  expect(sent('SET_VULN_PREFS').at(-1)).toMatchObject({ enabled: false });
  expect(text()).toContain('Start');
});

describe('links sent by Heimdal', () => {
  const show = async (extra: object) => {
    answers.GET_VULN = () => ({ ok: true, vuln: { ...VULN, ...extra } });
    await openVuln(CVE);
  };
  const evidence = (source: string, url: string) => ({ source, kind: 'active', detail: '', url, date: '', count: 1 });
  const linkTo = (label: string) => [...root().querySelectorAll('.vuln-facts a')].find((a) => a.textContent === label)?.getAttribute('href');

  it('an official name never leads to another site', async () => {
    await show({ evidence: [evidence('cisa_kev', 'https://evil.example/kev'), evidence('euvd', 'https://euvd.enisa.europa.eu/vulnerability/1')] });
    expect(text()).toContain('CISA KEV');
    expect(root().innerHTML).not.toContain('evil.example');
    expect(linkTo('ENISA EUVD')).toBe('https://euvd.enisa.europa.eu/vulnerability/1');
  });

  it('other sources name the site they lead to', async () => {
    await show({ evidence: [evidence('circl', 'https://t.me/channel/1')] });
    expect(linkTo('t.me')).toBe('https://t.me/channel/1');
    expect(linkTo('CIRCL')).toBeUndefined();
  });

  it('a PoC that is not on https is text only', async () => {
    await show({ pocs: [{ url: 'http://evil.example/x', source: 'github', verdict: 'none', stars: 0 }], morePocs: 0 });
    expect(text()).toContain('evil.example/x');
    expect(root().querySelector('.vuln-poc-link[href]')).toBeNull();
  });
});
