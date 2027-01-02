/** @vitest-environment happy-dom */
// Sayfa içi gözlem hattı: düğüm limiti sonrası devam, attribute ile açılan içerik,
// SPA gezinmesinde liste kapısı, sürekli mutasyonda maxWait.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeHighlight extends Set<Range> {}

/** Elements whose text counts as "on screen"; null = everything visible. */
let visibleRoots: Set<Element> | null = null;

vi.mock('@/content/badge-visibility', () => ({
  textNodePlacement: (t: Text) =>
    !visibleRoots || [...visibleRoots].some(el => el.contains(t)) ? 'visible' : null,
  estimateVisibleCharWindow: () => null,
  isDomRangeInViewport: () => true,
  isRectInViewport: () => true,
  isPointInViewport: () => true,
  isRectVisibleInClipAncestors: () => true,
}));

async function load() {
  const { cs } = await import('@/content/state');
  const observe = await import('@/content/observe');
  const scan = await import('@/content/observe-scan');
  const marks = await import('@/content/highlight/marks');
  cs.contentIocBadgesEnabled = true;
  return { cs, observe, scan, marks };
}

function addRows(parent: Element, n: number, text: (i: number) => string): void {
  for (let i = 0; i < n; i++) {
    const d = document.createElement('div');
    d.textContent = text(i);
    parent.appendChild(d);
  }
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal('Highlight', FakeHighlight);
  vi.stubGlobal('CSS', { highlights: new Map() });
  visibleRoots = null;
  document.body.replaceChildren();
});

afterEach(async () => {
  const { stopDomainObserver } = await import('@/content/observe');
  stopDomainObserver();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('content observe pipeline', () => {
  it('resumes the initial viewport pass after the 400 text-node limit', async () => {
    addRows(document.body, 500, i => `host evil-${i}.com seen`);
    const { cs, observe } = await load();
    observe.startDomainObserver();
    expect(cs.iocMarks).toHaveLength(400);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(cs.iocMarks).toHaveLength(500);
  });

  it('finishes a large inserted subtree instead of rescanning the first 400 nodes forever', async () => {
    const { cs, observe, scan } = await load();
    observe.startDomainObserver();
    const spy = vi.spyOn(scan, 'processVisibleTextIocs');
    const box = document.createElement('section');
    addRows(box, 450, i => `ip 8.8.${Math.floor(i / 250)}.${i % 250} seen`);
    document.body.appendChild(box);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(cs.iocMarks).toHaveLength(450);
    // Old behaviour: ~83 passes per 10 s, forever.
    expect(spy.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('rescans a scanned node that is removed and re-inserted', async () => {
    addRows(document.body, 1, () => 'see evil-moved.com here');
    const { cs, observe } = await load();
    observe.startDomainObserver();
    expect(cs.iocMarks).toHaveLength(1);
    const row = document.body.firstElementChild!;
    row.remove();
    await vi.advanceTimersByTimeAsync(500);
    expect(cs.iocMarks).toHaveLength(0);
    document.body.appendChild(row);
    await vi.advanceTimersByTimeAsync(500);
    expect(cs.iocMarks).toHaveLength(1);
  });

  it('follows an edited text node', async () => {
    addRows(document.body, 1, () => 'see evil-old.com here');
    const { cs, observe } = await load();
    observe.startDomainObserver();
    (document.body.firstElementChild!.firstChild as Text).data = 'now evil-new.com';
    await vi.advanceTimersByTimeAsync(500);
    expect(cs.iocMarks.map(m => m.value)).toEqual(['evil-new.com']);
  });

  it('marks a text again that changed away and back', async () => {
    addRows(document.body, 1, () => 'host 8.8.8.8');
    const { cs, observe } = await load();
    observe.startDomainObserver();
    const text = document.body.firstElementChild!.firstChild as Text;
    for (const [data, marks] of [['Loading', 0], ['host 8.8.8.8', 1], ['host 8.8.8.8', 1]] as const) {
      text.data = data;
      await vi.advanceTimersByTimeAsync(500);
      expect(cs.iocMarks).toHaveLength(marks);
    }
  });

  it('follows shadow roots after marking was turned off and on', async () => {
    const root = document.body.appendChild(document.createElement('div')).attachShadow({ mode: 'open' });
    root.innerHTML = '<p>see 8.8.8.8</p>';
    const { cs, observe } = await load();
    observe.startDomainObserver();
    observe.stopDomainObserver();
    observe.startDomainObserver();
    root.innerHTML = '<p>see 9.9.9.9</p>';
    await vi.advanceTimersByTimeAsync(500);
    expect(cs.iocMarks.map(m => m.value)).toContain('9.9.9.9');
  });

  it('scans text revealed by a class toggle (no node insertion)', async () => {
    const shown = document.createElement('main');
    const panel = document.createElement('div');
    panel.className = 'collapsed';
    addRows(panel, 1, () => 'hidden evil-revealed.com');
    document.body.append(shown, panel);
    visibleRoots = new Set([shown]);
    const { cs, observe } = await load();
    observe.startDomainObserver();
    expect(cs.iocMarks).toHaveLength(0);
    visibleRoots.add(panel);
    panel.className = 'expanded';
    await vi.advanceTimersByTimeAsync(1_000);
    expect(cs.iocMarks.map(m => m.value)).toEqual(['evil-revealed.com']);
  });

  it('does not let continuous attribute churn postpone the scan forever', async () => {
    const { cs, observe } = await load();
    observe.startDomainObserver();
    const ticker = document.createElement('div');
    document.body.appendChild(ticker);
    addRows(document.body, 1, () => 'late evil-late.com');
    let frame = 0;
    const churn = setInterval(() => {
      ticker.style.transform = `translateX(${++frame}px)`;
    }, 16);
    await vi.advanceTimersByTimeAsync(2_000);
    clearInterval(churn);
    expect(cs.iocMarks.map(m => m.value)).toContain('evil-late.com');
  });
});

describe('IoCs split by markup', () => {
  beforeEach(() => {
    // happy-dom has no default stylesheet: answer like a browser for the tags used here.
    vi.stubGlobal('getComputedStyle', ({ localName }: HTMLElement) => ({
      display: ['p', 'div', 'body'].includes(localName) ? 'block' : 'inline',
      marginLeft: '', marginRight: '', paddingLeft: '', paddingRight: '',
    }));
  });

  async function start(html: string) {
    document.body.innerHTML = html;
    const loaded = await load();
    loaded.observe.startDomainObserver();
    const values = () => loaded.cs.iocMarks.map(m => m.value);
    return { ...loaded, values };
  }

  it.each([
    ['evil<b>[.]</b>example.org', 'evil.example.org'],
    ['login.evil<em>site.com</em>', 'login.evilsite.com'],
    ['https://evil-site.com/lo<wbr>gin/x.php?id=1', 'https://evil-site.com/login/x.php?id=1'],
    ['185.220.<wbr>101.4', '185.220.101.4'],
  ])('marks the whole of %s once', async (html, value) => {
    const { cs, values } = await start(`<p>${html}</p>`);
    expect(values()).toEqual([value]);
    expect(cs.iocMarks[0]!.range.toString().replace('[.]', '.')).toBe(value);
  });

  it('keeps apart what the reader sees apart', async () => {
    const { values } = await start('<p>evil-a.com</p><p>evil-b.com</p><p>45.10.1.1 <b>45.10.1.2</b></p>');
    expect(values()).toEqual(['evil-a.com', 'evil-b.com', '45.10.1.1', '45.10.1.2']);
  });

  it('replaces the mark when text is inserted before, edited in or removed from the IoC', async () => {
    const { values } = await start('<p><b>example.org</b></p>');
    expect(values()).toEqual(['example.org']);
    const prefix = document.createElement('i');
    prefix.textContent = 'evil[.]';
    document.querySelector('p')!.prepend(prefix);
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual(['evil.example.org']);
    (prefix.firstChild as Text).data = 'worse[.]';
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual(['worse.example.org']);
    prefix.remove();
    await vi.advanceTimersByTimeAsync(500);
    expect(values()).toEqual(['example.org']);
  });

  it('does not mark a piece of an IoC that runs past the join limit', async () => {
    const { values } = await start(`<p>https://evil.com/${Array.from({ length: 40 }, () => '<i>abc</i>').join('')}</p>`);
    expect(values()).toEqual([]);
  });

  it('finds any part under the pointer', async () => {
    const { marks } = await start('<p>evil<b>[.]</b>example.org</p>');
    const last = document.querySelector('p')!.lastChild as Text;
    expect(marks.findIndexedMarkAtOffset(last, 3)?.value).toBe('evil.example.org');
  });
});

describe('common services', () => {
  it('are painted quietly until scanned, and again after the cache is cleared', async () => {
    addRows(document.body, 2, i => ['see microsoft.com', 'see evil-x.com'][i]!);
    const { cs, observe, marks } = await load();
    observe.startDomainObserver();
    const states = () => cs.iocMarks.map(m => m.state);
    expect(states()).toEqual(['common', 'pending']);
    marks.moveMarksForValue('domain', 'microsoft.com', 'malicious');
    expect(states()).toEqual(['malicious', 'pending']);
    marks.resetAllMarkStatesToPending();
    expect(states()).toEqual(['common', 'pending']);
  });
});

describe('SPA navigation gate', () => {
  it('starts marking when an in-page navigation enters a whitelisted path', async () => {
    const nav = new EventTarget();
    vi.stubGlobal('navigation', nav);
    history.replaceState(null, '', '/home');
    addRows(document.body, 1, () => 'see evil-spa.com');
    const { cs, observe } = await load();
    cs.contentIocListMode = 'whitelist';
    cs.whitelistRules.splice(0, cs.whitelistRules.length, '/allowed');
    observe.registerContentUiListeners();
    observe.applyContentIocSettings();
    expect(cs.observer).toBeNull();
    // Page-world pushState: our isolated-world wrapper would never see it.
    history.pushState(null, '', '/allowed/page');
    nav.dispatchEvent(new Event('currententrychange'));
    expect(cs.observer).not.toBeNull();
    expect(cs.iocMarks.map(m => m.value)).toEqual(['evil-spa.com']);
    history.pushState(null, '', '/elsewhere');
    nav.dispatchEvent(new Event('currententrychange'));
    expect(cs.observer).toBeNull();
    expect(cs.iocMarks).toHaveLength(0);
  });
});

describe('CVE marks', () => {
  it('appear only while the CVE kind is on, and never inside another indicator', async () => {
    addRows(document.body, 1, () => 'CVE-2024-3400 is used by 185.220.101.4, see https://nvd.nist.gov/vuln/detail/CVE-2024-3400');
    addRows(document.body, 1, () => 'Only cve-2021-44228 here');
    const { cs, scan } = await load();
    scan.processVisibleTextIocs(document.body);
    expect(cs.iocMarks.map(({ kind }) => kind)).toEqual(['ip', 'url']);
    cs.contentIocKinds.cve = true;
    scan.resetScannedTextNodes();
    scan.processVisibleTextIocs(document.body);
    expect(cs.iocMarks.filter(({ kind }) => kind === 'cve').map(({ value }) => value)).toEqual(['CVE-2024-3400', 'CVE-2021-44228']);
  });

  it('need Heimdal to be started', async () => {
    const { cs } = await load();
    const { applyContentSettings } = await import('@/content/page-ioc');
    applyContentSettings({ vtContentIocBadges: true });
    expect(cs.contentIocKinds.cve).toBe(false);
    applyContentSettings({ vtContentIocBadges: true, vtVulnPrefs: { enabled: true } });
    expect(cs.contentIocKinds.cve).toBe(true);
    applyContentSettings({ vtContentIocBadges: true, vtVulnPrefs: { enabled: true }, vtContentIocKinds: { cve: false } });
    expect(cs.contentIocKinds.cve).toBe(false);
  });
});
