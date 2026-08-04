// Shared Chrome session used by probe.mjs and capture.mjs.
//
// Launches the real production build (.output/chrome-mv3) in a persistent context with the
// integration origins redirected to the local mock API, then seeds chrome.storage.local with
// deterministic demo state.

import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';

import { hostResolverRules, MOCK_PORT, startMockApi } from '../mock-api.mjs';
import {
  DEMO_ANALYTICS,
  DEMO_BATCH_HISTORY,
  DEMO_NEWS_CACHE,
  DEMO_NEWS_FETCHED_AT,
  DEMO_RECENT_HISTORY,
  DEMO_SCAN_EVENTS,
} from '../fixtures/demo-data.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const STORE_ASSETS_DIR = resolve(HERE, '..');
export const REPO_ROOT = resolve(STORE_ASSETS_DIR, '..');
export const EXTENSION_DIR = join(REPO_ROOT, '.output', 'chrome-mv3');

const PROFILE_DIR = join(STORE_ASSETS_DIR, '.cache', 'chrome-profile');

const DEMO_VT_KEY = 'demo0000vt0000000000000000000000000000000000000000000000000000key';
const DEMO_ABUSE_KEY = 'demo0000abuse00000000000000000000000000000000000000000000000000000000000000000key';

/** Rate limits are disabled so a capture run is not paced by VT's 16s/request default. */
const UNTHROTTLED_RATE_LIMITS = {
  vt: { enabled: false, intervalMs: 1_000, intervalCap: 4 },
  abuse: { enabled: false, intervalMs: 1_000, intervalCap: 4 },
  usom: { enabled: false, intervalMs: 1_000, intervalCap: 4 },
};

export async function launchDemoSession({ verbose = false, freshProfile = true } = {}) {
  const mock = await startMockApi({ verbose });

  if (freshProfile) rmSync(PROFILE_DIR, { recursive: true, force: true });
  mkdirSync(PROFILE_DIR, { recursive: true });

  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: 'chrome',
    headless: false,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    // Playwright's defaults include --disable-extensions, which leaves the browser unable to
    // host any extension at all.
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      // Chrome 137+ ignores --load-extension; unpacked loading now goes through CDP, which
      // this switch unlocks. Passing --load-extension/--disable-extensions-except alongside
      // actively breaks the CDP path, so they are deliberately absent.
      '--enable-unsafe-extension-debugging',
      `--host-resolver-rules=${hostResolverRules(MOCK_PORT)}`,
      '--ignore-certificate-errors',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-features=Translate,MediaRouter',
      '--hide-crash-restore-bubble',
    ],
  });

  const extensionId = await loadUnpackedExtension(context);
  if (verbose) console.log(`  extension id: ${extensionId}`);

  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`, { waitUntil: 'domcontentloaded' });
  await options.waitForSelector('#tab-integrations', { state: 'attached' });

  await seedStorage(options);
  await saveApiKeys(options, { verbose });

  return {
    context,
    extensionId,
    optionsPage: options,
    mock,
    url: (path) => `chrome-extension://${extensionId}/${path}`,
    close: async () => {
      await context.close();
      await mock.close();
    },
  };
}

/**
 * Installs the build through the browser-level CDP Extensions domain and waits for its MV3
 * service worker. Chrome's component extensions register workers too, so the wait matches the
 * built manifest's background script name.
 */
async function loadUnpackedExtension(context, timeoutMs = 20_000) {
  const browser = context.browser();
  if (!browser) throw new Error('Persistent context has no browser handle for CDP');

  const cdp = await browser.newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: EXTENSION_DIR });

  const manifest = JSON.parse(readFileSync(join(EXTENSION_DIR, 'manifest.json'), 'utf8'));
  const workerUrl = `chrome-extension://${id}/${manifest.background?.service_worker ?? 'background.js'}`;

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (context.serviceWorkers().some((worker) => worker.url() === workerUrl)) return id;
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error(`Extension ${id} loaded but its service worker never started`);
}

/**
 * Writes demo state directly. Runs inside an extension page so chrome.storage is available.
 * Reads the event log back afterwards because normalizeScanEvents silently drops invalid rows.
 */
async function seedStorage(page) {
  const payload = {
    vtUiLang: 'en',
    vtPopupTheme: 'dark',
    vtApiKeyTtlDays: 30,
    vtScanPreset: 'analyst',
    vtPopupActiveTab: 'scan',
    vtOptionsActiveTab: 'analytics',
    vtOptionsIntegrationTab: 'vt',
    vtOptionsSetupDismissed: true,
    vtContentIocBadges: true,
    vtContentIocChip: 'hover',
    vtContentIocDensity: 'default',
    integrationRateLimits: UNTHROTTLED_RATE_LIMITS,
    integrationEnabled: { vt: true, abuse: true, usom: true },
    vtScanEvents: DEMO_SCAN_EVENTS,
    vtAnalytics: DEMO_ANALYTICS,
    vtRecentHistory: DEMO_RECENT_HISTORY,
    vtBatchHistory: DEMO_BATCH_HISTORY,
    vtNewsCache: DEMO_NEWS_CACHE,
    vtNewsFetchedAt: DEMO_NEWS_FETCHED_AT,
  };

  const stored = await page.evaluate(async (data) => {
    await chrome.storage.local.set(data);
    const read = await chrome.storage.local.get([
      'vtScanEvents',
      'vtRecentHistory',
      'vtBatchHistory',
      'vtNewsCache',
    ]);
    return {
      events: read.vtScanEvents?.length ?? 0,
      recent: read.vtRecentHistory?.length ?? 0,
      batches: read.vtBatchHistory?.length ?? 0,
      news: read.vtNewsCache?.length ?? 0,
    };
  }, payload);

  if (stored.events !== DEMO_SCAN_EVENTS.length) {
    throw new Error(`Seeded ${DEMO_SCAN_EVENTS.length} scan events but read back ${stored.events}`);
  }
  if (stored.recent !== DEMO_RECENT_HISTORY.length || stored.batches !== DEMO_BATCH_HISTORY.length) {
    throw new Error('Seeded history did not round-trip through chrome.storage.local');
  }
  return stored;
}

/**
 * Keys go through the real Options forms: SAVE_API_KEY is guarded to the options sender
 * (src/messaging/sender-guards.ts), so the raw key must be submitted from this page.
 */
async function saveApiKeys(page, { verbose = false } = {}) {
  await page.click('#tab-integrations');
  await page.waitForSelector('#api-key', { state: 'visible' });

  await page.fill('#api-key', DEMO_VT_KEY);
  await page.click('#key-form button[type="submit"]');

  await page.click('#tab-integration-abuse');
  await page.waitForSelector('#abuse-api-key', { state: 'visible' });
  await page.fill('#abuse-api-key', DEMO_ABUSE_KEY);
  await page.click('#abuse-key-form button[type="submit"]');

  await page.waitForFunction(
    async () => {
      const data = await chrome.storage.local.get(['vtApiKey', 'abuseipdbApiKey']);
      return Boolean(data.vtApiKey) && Boolean(data.abuseipdbApiKey);
    },
    undefined,
    { timeout: 15_000 },
  );
  if (verbose) console.log('  api keys stored via Options forms');

  await page.click('#tab-integration-vt');
}

export { DEMO_ABUSE_KEY, DEMO_VT_KEY };
