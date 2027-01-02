import { chromium } from 'playwright-core';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { closedUi } from './lib/closed-ui.mjs';

// Production bundle, disposable profile, synthetic provider data, no real keys or API calls.
const extensionDir = fileURLToPath(new URL('../.output/chrome-mv3', import.meta.url));
const profile = await mkdtemp(join(tmpdir(), 'skuldsight-ui-profile-'));
const screenshots = join(tmpdir(), 'skuldsight-ui-checks');
await mkdir(screenshots, { recursive: true });
const context = await chromium.launchPersistentContext(profile, {
  channel: 'chrome', headless: true, ignoreDefaultArgs: ['--disable-extensions'],
  args: ['--enable-unsafe-extension-debugging', '--no-first-run', '--no-default-browser-check'],
});
const errors = [];
context.setDefaultTimeout(10_000);
context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
const peer = (id, level, detail, status = 'ok') => ({ id, status, signals: { threatLevel: level }, detail });
const vt = level => peer('vt', level, { stats: { malicious: level === 'malicious' ? 4 : 0,
  suspicious: level === 'suspicious' ? 2 : 0, undetected: 60 }, threatLevelVt: level });
const result = (level, cards) => ({ ok: true, ioc: '8.8.8.8', iocKind: 'ip', presentation: {
  ioc: '8.8.8.8', iocKind: 'ip', ok: true, aggregateThreat: level, cards,
} });
try {
  const browser = context.browser();
  const cdp = await browser.newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: extensionDir });
  let worker = context.serviceWorkers().find(w => w.url().startsWith(`chrome-extension://${id}/`));
  if (!worker) worker = await context.waitForEvent('serviceworker', { predicate: w => w.url().startsWith(`chrome-extension://${id}/`) });
  await worker.evaluate(async () => {
    globalThis.fetch = async input => {
      const url = typeof input === 'string' ? input : input.url || String(input);
      if (url.startsWith('https://heimdal-eye.site/')) {
        globalThis.heimdalCalls = (globalThis.heimdalCalls ?? 0) + 1;
        const asked = /CVE-\d+-\d+/.exec(url)?.[0] ?? 'CVE-2026-1111';
        const row = { cve_id: asked, e_level: 3, title: 'Heap overflow in the SSL VPN component lets an attacker run code',
          vendor: 'Fortinet', product: 'FortiOS', cvss: 9.8, epss: 0.941, kev_date: '2026-12-22', kev_due: '2027-01-12', ransomware: 1 };
        const body = new URL(url).pathname.startsWith('/api/vulns/') ? { ...row, description: 'Long description. '.repeat(30), exposure: 'open',
          published: '2026-12-10', fixed_versions: { items: [{ product: 'FortiOS', versions: [{ fixed: '7.4.9' }, { fixed: '7.6.4' }] }] },
          affected: [{ product: 'FortiOS', versions: JSON.stringify([{ version: '7.4.0', lessThan: '7.4.9', status: 'affected' }]) }],
          evidence: [['cisa_kev', 'active'], ['vulncheck_kev', 'active'], ['metasploit', 'weaponized'], ['poc_github', 'poc']].map(([source, kind]) => ({
            source, kind, confidence: 'high', url: `https://github.com/example/${source}-with-a-rather-long-name`, detail: `${source} kaydı`, source_date: '2026-12-22' })),
          poc_repos: [{ url: 'https://github.com/example/poc', verdict: 'supheli', stars: 3 }],
          events: [{ kind: 'level', old_level: 1, new_level: 3, at: '2026-12-22T10:00:00Z', source: 'cisa_kev' }],
        } : { total: 45, items: [row, { ...row, cve_id: 'CVE-2026-161355', e_level: 1, product: 'FortiProxy' }] };
        return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      const stats = { malicious: url.includes('malicious.example.com') ? 4 : 0,
        suspicious: url.includes('suspicious.example.com') ? 2 : 0, undetected: 60, harmless: 0 };
      return new Response(JSON.stringify({ data: { id: 'fixture', type: 'domain', attributes: {
        first_name: 'UI Fixture', last_analysis_stats: stats, last_analysis_date: Math.floor(Date.now() / 1000),
      } } }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    await chrome.storage.local.set({
      vtUiLang: 'en', vtPopupTheme: 'dark', vtPopupActiveTab: 'scan', vtScanPreset: 'quick',
      vtApiKey: 'ui-fixture-key-not-a-real-secret', vtApiKeySavedAt: Date.now(),
      integrationEnabled: { vt: true, abuse: false, usom: false, urlscan: false, threatfox: false, urlhaus: false, malwarebazaar: false, spamhaus: false },
      integrationRateLimits: { vt: { enabled: false, intervalMs: 1000, intervalCap: 100 } },
      vtContentIocBadges: true, vtContentIocChip: 'hover', vtContentIocKinds: { domain: true },
    });
  });
  for (const [surface, width, height] of [['popup', 432, 560], ['sidepanel', 340, 850]]) {
    const page = await context.newPage();
    await page.setViewportSize({ width, height });
    await page.goto(`chrome-extension://${id}/${surface}.html`);
    await page.locator('#ioc-input').waitFor({ state: 'attached' });
    for (const theme of ['dark', 'light']) {
      await page.evaluate(async theme => { await chrome.storage.local.set({ vtPopupTheme: theme }); }, theme);
      for (const level of ['malicious', 'suspicious', 'clean', 'unknown']) {
        const score = level === 'malicious' ? 90 : level === 'suspicious' ? 60 : 10;
        const cards = level === 'unknown'
          ? [peer('vt', 'unknown', { vtNotFound: true }), peer('urlscan', 'unknown', { urlscan: { ok: true, found: false } })]
          : [vt(level), peer('abuse', level, { abuseipdb: { ok: true, score } }),
            peer('urlscan', 'unknown', { urlscan: { ok: true, found: false } })];
        await page.evaluate(async payload => { await chrome.storage.local.set({ vtContextScanResult: { ts: Date.now(), payload } }); }, result(level, cards));
        const tone = level === 'unknown' ? 'neutral' : level;
        await page.waitForFunction(tone => document.getElementById('result-card')?.dataset.level === tone, tone);
        const checks = await page.evaluate(() => {
          const cell = document.getElementById('result-peer-cell-vt');
          const dotColor = getComputedStyle(cell.querySelector('.result-peer-cell-dot')).backgroundColor;
          const heroColor = getComputedStyle(document.getElementById('result-ioc'), '::before').backgroundColor;
          const panel = document.getElementById('panel-scan');
          const meter = document.querySelector('.abuse-score-fill');
          const alertCounts = Array.from(document.querySelectorAll('.result-chart-stat.is-mal, .result-chart-stat.is-susp'));
          return { dotColor, heroColor, tone: cell.dataset.sev, meterColor: meter && getComputedStyle(meter).backgroundColor,
            zeroAlerts: alertCounts.some(el => el.querySelector('.result-chart-stat-val')?.textContent === '0'),
            overflow: panel.scrollWidth > panel.clientWidth + 1 };
        });
        assert.equal(checks.tone, tone);
        assert.equal(checks.dotColor, checks.heroColor, `${surface}/${theme}/${level} hero vs provider`);
        if (level !== 'unknown') assert.equal(checks.meterColor, checks.heroColor);
        assert.equal(checks.zeroAlerts, false);
        assert.equal(checks.overflow, false, `${surface}/${theme} horizontal overflow`);
        await page.screenshot({ path: join(screenshots, `${surface}-${theme}-${level}.png`) });
      }
    }
    const close = page.locator('.result-peer-detail-close');
    await close.focus();
    await close.press('Escape');
    assert.equal(await page.locator('#result-peer-detail').isVisible(), false);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'result-peer-cell-vt');
    assert.equal(await page.locator('#result-card').isVisible(), true);
    await page.close();
  }
  // Heimdal tab: silent until it is started, then inbox, detail and settings on both surfaces.
  for (const [surface, width, height] of [['popup', 432, 560], ['sidepanel', 340, 850]]) {
    const page = await context.newPage();
    await page.setViewportSize({ width, height });
    await page.goto(`chrome-extension://${id}/${surface}.html`);
    await worker.evaluate(async () => {
      await chrome.storage.local.set({ vtUiLang: 'tr' });
      await chrome.storage.local.remove(['vtVulnPrefs', 'vtVulnInbox', 'vtVulnWatch', 'vtVulnPush']);
      globalThis.heimdalCalls = 0;
    });
    const shot = async name => {
      const fits = await page.evaluate(() => {
        const panel = document.getElementById('panel-vulns');
        const tabs = document.querySelector('.tab-nav');
        return { panel: panel.scrollWidth <= panel.clientWidth + 1, tabs: tabs.scrollWidth <= tabs.clientWidth + 1 };
      });
      assert.deepEqual(fits, { panel: true, tabs: true }, `${surface} ${name} horizontal overflow`);
      for (const theme of ['light', 'dark']) {
        await page.evaluate(theme => chrome.storage.local.set({ vtPopupTheme: theme }), theme);
        await page.locator(`html[data-theme="${theme}"]`).waitFor({ state: 'attached' });
        await page.screenshot({ path: join(screenshots, `heimdal-${surface}-${theme}-${name}.png`) });
      }
    };
    await page.locator('#tab-vulns').click();
    const start = page.getByRole('button', { name: 'Başla' });
    await start.waitFor();
    await shot('setup');
    assert.equal(await worker.evaluate(() => globalThis.heimdalCalls), 0, 'no request before Heimdal is started');
    // No level: this profile must not subscribe to real pushes.
    await page.getByLabel(/^E3/).uncheck();
    await start.click();
    await page.getByRole('searchbox').waitFor();
    await worker.evaluate(async () => {
      const at = Date.now();
      const entry = (n, extra) => ({ id: String(n), cve: `CVE-2026-${1110 + n}`, kind: 'level', level: 3, from: 1, title: 'Heap overflow in the SSL VPN component',
        product: 'Fortinet FortiOS', reason: 'CISA KEV\'e eklendi', at: at - n * 720_000, read: false, ...extra });
      await chrome.storage.local.set({
        vtVulnInbox: [entry(1), entry(2, { kind: 'trend', level: 2, from: null }), entry(3, { level: 2 }), entry(4, { kind: 'kevDue', due: '2027-01-12', read: true })],
        vtVulnWatch: [{ cve: 'CVE-2026-4444', level: 2, title: '', product: 'Cisco IOS XE', kev: '', kevDue: '', remindedDue: '', addedAt: at }],
      });
    });
    await page.getByText('Yeni (3)').waitFor();
    assert.equal(await page.locator('#tab-vulns-count').textContent(), '3');
    await shot('inbox');
    await page.getByRole('searchbox').fill('forti');
    await page.getByRole('searchbox').press('Enter');
    await page.getByText('45 sonuçtan ilk 2').waitFor();
    await shot('results');
    await page.locator('.vuln-row').first().click();
    await page.locator('.vuln-verdict[data-level="3"]').waitFor();
    await shot('detail');
    await page.getByRole('button', { name: 'Özet biçimini seç' }).click();
    for (const summary of await page.locator('.vuln-fold summary').all()) await summary.click();
    await shot('detail-open');
    // The fake server points "CISA KEV" at GitHub: the name must not carry that link.
    assert.equal(await page.locator('.vuln-facts a', { hasText: 'CISA KEV' }).count(), 0, 'official name with a foreign link');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Heimdal ayarları' }).click();
    await shot('settings');
    await page.locator('#tab-scan').click();
    await page.evaluate(() => { document.getElementById('ioc-input').value = 'cve-2026-1111'; });
    await page.evaluate(() => document.getElementById('btn-scan').click());
    await page.locator('.vuln-verdict').waitFor();
    await page.close();
  }
  await worker.evaluate(() => chrome.storage.local.set({ vtUiLang: 'en', vtPopupTheme: 'dark', vtPopupActiveTab: 'scan' }));
  const page = await context.newPage();
  await page.setViewportSize({ width: 1000, height: 800 });
  await context.route('https://ui-fixture.test/**', route => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:80px;font:24px sans-serif"><p><span id="malicious">malicious.example.com</span></p><p><span id="suspicious">suspicious.example.com</span></p><p><span id="clean">clean.example.com</span></p></body></html>',
  }));
  await page.goto('https://ui-fixture.test/');
  const ui = await closedUi(page);
  for (const level of ['malicious', 'suspicious', 'clean']) {
    await page.locator(`#${level}`).hover();
    await ui.click('button.vt-ioc-chip');
    await ui.waitFor(`.vt-panel-verdict.is-${level}:not(.is-partial)`);
    await page.screenshot({ path: join(screenshots, `content-panel-${level}.png`) });
    await ui.click('[data-vt-close="1"]');
    await page.mouse.move(5, 5);
    await page.locator(`#${level}`).hover();
    await ui.waitFor('button.vt-ioc-chip', chip => chip.state === level);
  }
  await page.screenshot({ path: join(screenshots, 'content-verdicts.png') });

  // CVEs around Heimdal: marked on a page only while it is on, asked about only when pressed.
  const calls = () => worker.evaluate(() => globalThis.heimdalCalls);
  await context.route('https://cve-fixture.test/**', route => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:80px;font:20px sans-serif"><p>Attackers use <span id="cve">CVE-2026-<b>2222</b></span> and CVE-2026-161355.</p><p>Server: evil.example.com</p></body></html>',
  }));
  const advisory = await context.newPage();
  await advisory.setViewportSize({ width: 800, height: 600 });
  await worker.evaluate(() => chrome.storage.local.set({ vtUiLang: 'tr', vtVulnPrefs: { enabled: false, minLevel: 0, trending: false } }));
  await advisory.goto('https://cve-fixture.test/');
  const card = await closedUi(advisory);
  await advisory.locator('#cve').hover();
  await advisory.waitForTimeout(500);
  assert.equal(await card.find('button.vt-ioc-chip'), null, 'no CVE mark while Heimdal is off');
  await worker.evaluate(() => { globalThis.heimdalCalls = 0; return chrome.storage.local.set({ vtVulnPrefs: { enabled: true, minLevel: 0, trending: false } }); });
  await advisory.waitForTimeout(800);
  await advisory.mouse.move(5, 5);
  await advisory.locator('#cve').hover();
  await card.waitFor('button.vt-ioc-chip');
  assert.equal(await calls(), 0, 'marking a CVE sends nothing');
  await card.click('button.vt-ioc-chip');
  await card.waitFor('.vt-cve-reason');
  assert.equal(await calls(), 1, 'one press, one request');
  await advisory.screenshot({ path: join(screenshots, 'heimdal-card-dark.png') });
  await worker.evaluate(() => chrome.storage.local.set({ vtPopupTheme: 'light' }));
  await advisory.waitForTimeout(400);
  await advisory.screenshot({ path: join(screenshots, 'heimdal-card-light.png') });

  await advisory.bringToFront();
  const advisoryId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id ?? null);
  assert.ok(advisoryId, 'fixture tab');
  await worker.evaluate(() => chrome.storage.local.set({
    vtNewsFetchedAt: Date.now(),
    vtNewsCache: [
      { title: 'Attackers exploit CVE-2026-2222 in FortiOS', link: 'https://news.test/1', source: 'BleepingComputer', summary: 'Also mentions CVE-2026-161355.', category: 'general', pubDate: new Date().toISOString() },
      { title: 'A story without a number', link: 'https://news.test/2', source: 'BleepingComputer', category: 'general', pubDate: new Date().toISOString() },
    ],
  }));
  for (const [surface, width, height] of [['popup', 432, 560], ['sidepanel', 340, 850]]) {
    const view = await context.newPage();
    await view.setViewportSize({ width, height });
    await view.addInitScript(tabId => {
      if (globalThis.chrome?.tabs) chrome.tabs.query = async () => [{ id: tabId, windowId: 1 }];
    }, advisoryId);
    await view.goto(`chrome-extension://${id}/${surface}.html`);
    await worker.evaluate(() => { globalThis.heimdalCalls = 0; });
    await view.locator('#tab-page').click();
    await view.locator('.page-collect-row.is-cve').first().waitFor();
    assert.deepEqual(await view.locator('.page-collect-value').allTextContents(), ['CVE-2026-2222', 'CVE-2026-161355', 'evil.example.com']);
    assert.equal(await calls(), 0, 'listing a CVE sends nothing');
    await view.screenshot({ path: join(screenshots, `heimdal-${surface}-page.png`) });
    await view.locator('#tab-news').click();
    await view.locator('.news-item-cve').nth(1).waitFor();
    assert.equal(await view.locator('.news-item-cve').count(), 2);
    assert.equal(await view.evaluate(() => { const p = document.getElementById('panel-news'); return p.scrollWidth <= p.clientWidth + 1; }), true);
    await view.screenshot({ path: join(screenshots, `heimdal-${surface}-news.png`) });
    await view.locator('.news-item-cve').first().click();
    await view.locator('.vuln-verdict').waitFor();
    await view.locator('#tab-page').click();
    await view.locator('.page-collect-row.is-cve .page-collect-open').first().click();
    await view.locator('.vuln-verdict').waitFor();
    await view.close();
  }
  const options = await context.newPage();
  await options.setViewportSize({ width: 1200, height: 900 });
  await options.goto(`chrome-extension://${id}/options.html#data`);
  await options.locator('#btn-clear-history').click();
  const dialog = options.locator('#options-confirm-dialog');
  await dialog.waitFor({ state: 'visible' });
  const rect = await dialog.boundingBox();
  await options.mouse.click(rect.x + 3, rect.y + 3);
  assert.equal(await dialog.isVisible(), true, 'dialog padding must not cancel');
  await options.mouse.click(1, 1);
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await options.evaluate(() => document.activeElement?.id), 'btn-clear-history');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ chrome: browser.version(), surfaces: ['popup', 'sidepanel', 'content', 'options'], themes: ['dark', 'light'], verdicts: ['clean', 'suspicious', 'malicious', 'unknown'], keyboardFocus: 'passed', confirmationDialog: 'passed', screenshots, pageErrors: errors.length }));
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
