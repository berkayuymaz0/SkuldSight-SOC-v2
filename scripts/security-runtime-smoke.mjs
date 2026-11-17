import { chromium } from 'playwright-core';
import { mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

// Run after npm run build; uses a fresh profile, mocked page and dummy key only.
const extensionDir = fileURLToPath(new URL('../.output/chrome-mv3', import.meta.url));
const profile = await mkdtemp(join(tmpdir(), 'skuldsight-security-'));
const context = await chromium.launchPersistentContext(profile, {
  channel: 'chrome', headless: true, ignoreDefaultArgs: ['--disable-extensions'],
  args: ['--enable-unsafe-extension-debugging', '--no-first-run', '--no-default-browser-check'],
});
try {
  const browser = context.browser();
  const browserCdp = await browser.newBrowserCDPSession();
  const { id } = await browserCdp.send('Extensions.loadUnpacked', { path: extensionDir });
  let worker = context.serviceWorkers().find(w => w.url().startsWith(`chrome-extension://${id}/`));
  if (!worker) worker = await context.waitForEvent('serviceworker', { predicate: w => w.url().startsWith(`chrome-extension://${id}/`), timeout: 15000 });
  await worker.evaluate(async () => {
    await chrome.storage.local.set({
      vtContentIocBadges: true, vtContentIocChip: 'hover', vtContentIocKinds: { domain: true },
      integrationEnabled: { vt: false, abuse: false, urlscan: false, usom: false, threatfox: false, urlhaus: false, malwarebazaar: false },
      vtApiKey: 'runtime-test-dummy-not-a-real-key', vtApiKeySavedAt: Date.now(),
      vtContentPanelScale: 1,
    });
    globalThis.securityScanConnections = 0;
    chrome.runtime.onConnect.addListener(port => { if (port.name === 'vt-single') globalThis.securityScanConnections++; });
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const worlds = [];
  cdp.on('Runtime.executionContextCreated', ({ context }) => worlds.push(context));
  await cdp.send('Runtime.enable');
  await context.route('https://security-fixture.test/**', route => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><html><body><p style="margin:80px;font-size:24px"><span id="ioc">example.com</span></p></body></html>',
  }));
  await page.goto('https://security-fixture.test/');
  await page.locator('#ioc').hover();
  await page.locator('button.vt-ioc-chip').waitFor({ state: 'visible', timeout: 10000 });
  await page.evaluate(() => {
    const chip = document.querySelector('button.vt-ioc-chip');
    chip.click(); chip.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  await page.waitForTimeout(150);
  assert.equal(await worker.evaluate(() => globalThis.securityScanConnections), 0);
  await page.locator('button.vt-ioc-chip').click();
  await page.waitForTimeout(500);
  assert.equal(await worker.evaluate(() => globalThis.securityScanConnections), 1);

  const resize = page.locator('[data-vt-panel-resize="1"]');
  await resize.waitFor({ state: 'visible' });
  await page.evaluate(() => {
    const handle = document.querySelector('[data-vt-panel-resize="1"]');
    handle.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
    handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 7, button: 0 }));
    handle.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 7 }));
  });
  assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get('vtContentPanelScale')).vtContentPanelScale), 1);
  await resize.focus();
  await resize.press('ArrowRight');
  await page.waitForFunction(() => document.querySelector('.vt-domain-panel')?.style.getPropertyValue('--vt-panel-scale') === '1.1');
  assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get('vtContentPanelScale')).vtContentPanelScale), 1.1);

  const isolated = worlds.find(w => w.name === `chrome-extension://${id}` || w.name === id || w.origin === `chrome-extension://${id}`);
  if (!isolated) throw new Error(`No extension execution world found: ${JSON.stringify(worlds.map(w => ({name:w.name,origin:w.origin,auxData:w.auxData})))}`);
  const access = await cdp.send('Runtime.evaluate', {
    contextId: isolated.id, awaitPromise: true, returnByValue: true,
    expression: `(async () => { if (!chrome?.storage?.local) return 'missing-api'; try { const value = await chrome.storage.local.get('vtApiKey'); return value.vtApiKey ? 'LEAK' : 'not-returned'; } catch { return 'blocked'; } })()`,
  });
  assert.equal(access.result.value, 'blocked');
  console.log(JSON.stringify({ chrome: browser.version(), syntheticScan: 'blocked', nativeClick: 'one scan', syntheticResize: 'blocked', nativeResize: 'persisted', contentStorageRead: 'blocked' }));
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
