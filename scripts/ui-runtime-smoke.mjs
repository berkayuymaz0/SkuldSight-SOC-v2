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
