import { createServer } from 'wxt';
import { chromium } from 'playwright-core';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

// Exercise WXT's development registration, not just the production manifest.
const server = await createServer({
  outDir: '.output/content-dev-smoke',
  wxtDir: '.wxt/content-dev-smoke',
  webExt: { disabled: true },
});
const profile = await mkdtemp(join(tmpdir(), 'skuldsight-content-dev-'));
let context;
try {
  await server.start();
  context = await chromium.launchPersistentContext(profile, {
    channel: 'chrome', headless: true, ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging', '--no-first-run', '--no-default-browser-check'],
  });
  const cdp = await context.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: resolve('.output/content-dev-smoke/chrome-mv3-dev') });
  let worker = context.serviceWorkers().find(w => w.url().startsWith(`chrome-extension://${id}/`));
  if (!worker) worker = await context.waitForEvent('serviceworker');
  await worker.evaluate(async () => {
    await chrome.storage.local.set({ vtContentIocBadges: true, vtContentIocChip: 'hover',
      vtContentIocKinds: { domain: true, ip: true, url: true, file: true },
      integrationEnabled: { vt: false, abuse: false, usom: false, urlscan: false, threatfox: false, urlhaus: false, malwarebazaar: false },
    });
  });
  let registered = [];
  for (let i = 0; i < 50; i++) {
    registered = await worker.evaluate(() => chrome.scripting.getRegisteredContentScripts());
    if (registered.length) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  console.log('Registered scripts:', JSON.stringify(registered));
  assert.ok(registered.some(s => s.css?.includes('styles/content.css')), 'Dev content CSS must be registered');
  await context.route('https://content-fixture.test/**', route => route.fulfill({ contentType: 'text/html',
    body: '<!doctype html><html><body style="margin:80px;font:24px sans-serif"><p><span id="ioc">example.com</span></p></body></html>',
  }));
  const page = await context.newPage();
  page.on('pageerror', error => console.log('Page error:', error.message));
  page.on('console', msg => { if (msg.type() === 'error') console.log('Console error:', msg.text()); });
  console.log('Opening fixture');
  await page.goto('https://content-fixture.test/', { waitUntil: 'domcontentloaded', timeout: 15000 });
  console.log('Fixture opened');
  await page.waitForFunction(() => (CSS.highlights?.get('vt-ioc-pending')?.size ?? 0) > 0, undefined, { timeout: 10000 });
  console.log('IOC marked');
  const rect = await page.locator('#ioc').boundingBox();
  console.log('Moving to IOC', rect);
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  console.log('Pointer moved');
  const chip = page.locator('button.vt-ioc-chip');
  await chip.waitFor({ state: 'visible', timeout: 10000 });
  const styles = await chip.evaluate(el => ({ position: getComputedStyle(el).position, rect: el.getBoundingClientRect().toJSON() }));
  assert.equal(styles.position, 'fixed');
  assert.ok(styles.rect.width > 10 && styles.rect.width < 40);
  await chip.click();
  console.log('Chip clicked');
  await page.locator('.vt-domain-panel').waitFor({ state: 'visible', timeout: 10000 });
  console.log(JSON.stringify({ devOrigin: server.origin, icon: 'visible on hover', panel: 'opened', css: 'loaded' }));
} catch (error) {
  console.error(error);
  throw error;
} finally {
  await context?.close();
  await server.stop();
  await rm(profile, { recursive: true, force: true });
}
