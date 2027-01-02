/** @vitest-environment happy-dom */
// Sayfadan toplu toplama: gezinme, tekilleştirme, sınırlar.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_COLLECT_IOCS_PER_FRAME, MAX_COLLECT_TEXT_CHARS } from '@/shared/scan/page-collect';
import { textMayContainIoc } from '@/shared/page-ioc';
import { collectPageIocs, textChunks } from './collect-page';

beforeEach(() => {
  document.body.replaceChildren();
  // happy-dom has no default stylesheet: answer like a browser for the tags used here.
  vi.stubGlobal('getComputedStyle', ({ localName, style }: HTMLElement) => ({
    display: style.display || (['p', 'div', 'body'].includes(localName) ? 'block' : 'inline'),
    marginLeft: style.marginLeft, marginRight: style.marginRight,
    paddingLeft: style.paddingLeft, paddingRight: style.paddingRight,
  }));
});

function add(text: string, tag = 'p'): HTMLElement {
  const el = document.createElement(tag);
  el.textContent = text;
  document.body.appendChild(el);
  return el;
}

describe('collectPageIocs', () => {
  it('collects every kind once, counts repeats and refangs', async () => {
    add('C2: 185.220.101.4 and evil[.]com');
    add('again 185.220.101.4, hash 44d88612fea8a8f36de82e1278abb02f');
    add('hxxps://bad.example.org/a?x=1');
    const { iocs, truncated } = await collectPageIocs();
    expect(truncated).toBe(false);
    expect(iocs).toEqual([
      { kind: 'ip', value: '185.220.101.4', count: 2 },
      { kind: 'domain', value: 'evil.com', count: 1 },
      { kind: 'file', value: '44d88612fea8a8f36de82e1278abb02f', count: 1 },
      { kind: 'url', value: 'https://bad.example.org/a?x=1', count: 1 },
    ]);
  });

  it('reads open shadow roots and skips scripts, inputs and private addresses', async () => {
    const host = add('', 'div');
    host.attachShadow({ mode: 'open' }).innerHTML = '<span>shadow.evil.com</span>';
    add('hidden.evil.com', 'script');
    add('typed.evil.com', 'textarea');
    add('10.0.0.5 and 192.168.1.1');
    const { iocs } = await collectPageIocs();
    expect(iocs.map((ioc) => ioc.value)).toEqual(['shadow.evil.com']);
  });

  it('joins an indicator that markup splits', async () => {
    document.body.innerHTML =
      '<p><span>evil-a</span><b>[.]</b><span>example.org</span></p><p>45.10.<wbr>1.1</p><p>http://bad<em>one</em>.example.net/x</p>';
    const { iocs } = await collectPageIocs();
    expect(iocs.map((ioc) => ioc.value)).toEqual(['evil-a.example.org', '45.10.1.1', 'http://badone.example.net/x']);
  });

  it('keeps neighbours apart that the reader sees apart', async () => {
    document.body.innerHTML =
      '<p>8.8.8.8<sup>1</sup></p><p>1.1.1.1<br>9.9.9.9</p><div>45.10.1.1</div><div>45.10.1.2</div>' +
      '<p><span style="display:block">45.10.1.3</span><span style="display:block">45.10.1.4</span></p>' +
      '<p><span style="padding-right:4px">45.10.1.5</span><span>45.10.1.6</span></p>' +
      '<p>45.10.1.7<button>9</button>8</p>';
    const { iocs } = await collectPageIocs();
    expect(iocs.map((ioc) => ioc.value)).toEqual([
      '8.8.8.8', '1.1.1.1', '9.9.9.9', '45.10.1.1', '45.10.1.2', '45.10.1.3', '45.10.1.4',
      '45.10.1.5', '45.10.1.6', '45.10.1.7',
    ]);
  });

  it('leaves out a value too long to scan, and only that one', async () => {
    add(`https://evil.com/?d=${'x'.repeat(5_000)}`);
    add('185.220.101.4');
    const { iocs, truncated } = await collectPageIocs();
    expect(iocs.map((ioc) => ioc.value)).toEqual(['185.220.101.4']);
    expect(truncated).toBe(true);
  });

  it('reads again when the page replaces the part being read', async () => {
    const log = add('', 'div');
    log.innerHTML = Array.from({ length: 40 }, (_, i) => `<p>line ${i} of evil${i}.com</p>`).join('');
    add('last.evil.com');
    // Every clock reading is a new slice, so the reader pauses after each paragraph.
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 13));
    const reading = collectPageIocs();
    setTimeout(() => { log.innerHTML = '<p>new.evil.com</p>'; }, 0);
    const { iocs, truncated } = await reading;
    clock.mockRestore();
    expect(iocs.map((ioc) => ioc.value)).toEqual(['new.evil.com', 'last.evil.com']);
    expect(truncated).toBe(false);
  });

  it('splits addresses joined by a comma', async () => {
    add('https://a.evil.com/x,https://b.evil.com/y,z');
    const { iocs } = await collectPageIocs();
    expect(iocs.map((ioc) => ioc.value)).toEqual(['https://a.evil.com/x', 'https://b.evil.com/y,z']);
  });

  it('adds where links lead when the text does not show it', async () => {
    document.body.innerHTML = `<p>https://shown.example.org/a and bare.example.net</p>
      <a href="https://shown.example.org/a">x</a><a href="https://bare.example.net/">x</a>
      <a href="https://hidden.example.org/login?id=1#top">Your bank</a><a href="https://hidden.example.org/login?id=1">again</a>
      <a href="mailto:a@evil.com">x</a><a href="javascript:void 0">x</a>`;
    const { iocs, truncated } = await collectPageIocs();
    expect(truncated).toBe(false);
    expect(iocs.filter((ioc) => ioc.link)).toEqual([
      { kind: 'url', value: 'https://hidden.example.org/login?id=1', count: 1, link: true },
    ]);
  });

  it('stops at the indicator limit and says so', async () => {
    add(Array.from({ length: MAX_COLLECT_IOCS_PER_FRAME + 5 }, (_, i) => `host${i}.evil.com`).join(' '));
    const { iocs, truncated } = await collectPageIocs();
    expect(iocs).toHaveLength(MAX_COLLECT_IOCS_PER_FRAME);
    expect(truncated).toBe(true);
  });

  it('stops at the text limit and says so', async () => {
    add('185.220.101.4');
    add('x'.repeat(MAX_COLLECT_TEXT_CHARS));
    add('late.evil.com');
    const { iocs, truncated } = await collectPageIocs();
    expect(iocs.map((ioc) => ioc.value)).toEqual(['185.220.101.4']);
    expect(truncated).toBe(true);
  });
});

it('cuts long text only at whitespace', () => {
  const text = 'aaa evil.com bbb 8.8.8.8 ccc';
  const chunks = [...textChunks(text, 6)];
  expect(chunks.join('')).toBe(text);
  expect(chunks.some((chunk) => chunk.includes('evil.com'))).toBe(true);
  expect(chunks.some((chunk) => chunk.includes('8.8.8.8'))).toBe(true);
});

it('decides fast on long text without spaces', () => {
  const startedAt = performance.now();
  expect(textMayContainIoc('漢字，仮名。'.repeat(20_000))).toBe(false);
  expect(textMayContainIoc('-'.repeat(120_000))).toBe(false);
  expect(performance.now() - startedAt).toBeLessThan(1_500);
  expect(textMayContainIoc(`${'漢'.repeat(500)}例え.jp`)).toBe(true);
});

describe('CVE numbers on the page', () => {
  it('are listed apart from the indicators, with how often they appear', async () => {
    document.body.innerHTML = '<p>CVE-2024-<b>3400</b> and cve-2024-3400, also CVE-2021-44228 from 185.220.101.4</p>';
    const found = await collectPageIocs(document);
    expect(found.cves).toEqual([{ value: 'CVE-2024-3400', count: 2 }, { value: 'CVE-2021-44228', count: 1 }]);
    expect(found.iocs.map(({ value }) => value)).toEqual(['185.220.101.4']);
  });
});
