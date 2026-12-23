// Captures raw UI screenshots from the real extension build into store-assets/raw/.
//
// Every shot comes from .output/chrome-mv3 running in Chrome with deterministic mock APIs, at
// deviceScaleFactor 2 so compose.mjs can scale the UI up inside the store canvases without
// softening text.
//
//   node store-assets/capture.mjs

import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { DEMO_IOCS } from './fixtures/mock-responses.mjs';
import { closedUi } from '../scripts/lib/closed-ui.mjs';
import { launchDemoSession, STORE_ASSETS_DIR } from './lib/session.mjs';

const RAW_DIR = join(STORE_ASSETS_DIR, 'raw');
const DEMO_PAGE_URL = 'https://ir.example.com/queue/network/SOC-4821';

const POPUP_SIZE = { width: 432, height: 560 };
// A full-height panel capture would have to be scaled down so far in the store canvas that its
// text stops being legible, so it is taken at a shorter window height.
const SIDEPANEL_SIZE = { width: 412, height: 560 };
// Landscape surfaces are captured at roughly the aspect ratio of the media box in
// templates/screenshot.html, so compose.mjs can place them near 1:1 instead of shrinking them.
const OPTIONS_SIZE = { width: 1440, height: 660 };
const PAGE_SIZE = { width: 1280, height: 590 };

/** Catalog defaults (src/shared/integrations/catalog.ts) — what a real install shows. */
const REALISTIC_RATE_LIMITS = {
  vt: { enabled: true, intervalMs: 16_000, intervalCap: 1 },
  abuse: { enabled: false, intervalMs: 5_000, intervalCap: 1 },
  usom: { enabled: true, intervalMs: 3_000, intervalCap: 1 },
};

const verbose = !process.argv.includes('--quiet');
/** `--only=page-ioc,popup-result` re-captures a subset without redoing the whole run. */
const only = new Set(
  (process.argv.find((arg) => arg.startsWith('--only='))?.slice('--only='.length) ?? '')
    .split(',')
    .filter(Boolean),
);
const captured = [];

function wanted(name) {
  return only.size === 0 || only.has(name);
}

function log(message) {
  if (verbose) console.log(message);
}

async function shot(page, name) {
  const path = join(RAW_DIR, `${name}.png`);
  await page.screenshot({ path });
  captured.push(name);
  log(`  captured ${name}.png`);
}

/** Fonts, chart animations and CSS transitions need a beat before a frame is stable. */
async function settle(page, ms = 700) {
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(ms);
}

async function openPopupSurface(session, path, size) {
  const page = await session.context.newPage();
  await page.setViewportSize(size);
  await page.goto(session.url(path), { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#ioc-input', { state: 'attached' });
  await settle(page, 400);
  return page;
}

/**
 * The popup restores its last tab from vtPopupActiveTab and collapses the lookup form after a
 * result, so the scan surface has to be reopened explicitly before typing.
 */
async function ensureScanReady(page) {
  await page.click('#tab-scan');
  if (!(await page.isVisible('#ioc-input'))) {
    await page.click('#btn-scan-input-expand');
  }
  await page.waitForSelector('#ioc-input', { state: 'visible' });
}

async function runSingleScan(page, ioc) {
  await page.fill('#ioc-input', ioc);
  await page.click('#btn-scan');
  await page.waitForFunction(
    () => {
      const card = document.getElementById('result-card');
      return card && !card.hidden && card.getAttribute('data-level') !== 'neutral';
    },
    undefined,
    { timeout: 60_000 },
  );
  // Peer cards stream in after the primary verdict.
  await page.waitForFunction(
    () => document.querySelectorAll('#result-peer-slots [data-peer-id]').length >= 3,
    undefined,
    { timeout: 30_000 },
  );
}

/* ------------------------------------------------------------------ 1. Popup result */

async function capturePopupResult(session) {
  const page = await openPopupSurface(session, 'popup.html', POPUP_SIZE);
  await ensureScanReady(page);
  await runSingleScan(page, DEMO_IOCS.ipMalicious);

  // Engine results tell a first-time visitor more than the last source that answered.
  await page.click('.result-peer-cell--vt');
  // The card body scrolls independently of the hero; keep it at the top.
  await page.evaluate(() => document.getElementById('result-card-body')?.scrollTo(0, 0));
  await settle(page);
  await shot(page, 'popup-result');
  return page;
}

/* ------------------------------------------------------------------- 2. Popup batch */

async function capturePopupBatch(session) {
  const page = await openPopupSurface(session, 'popup.html', POPUP_SIZE);
  await ensureScanReady(page);
  const list = [
    DEMO_IOCS.ipMalicious,
    DEMO_IOCS.domainMalicious,
    DEMO_IOCS.hashMalicious,
    DEMO_IOCS.urlSuspicious,
    DEMO_IOCS.ipSuspicious,
    'update-delivery.example.com',
    DEMO_IOCS.ipClean,
    DEMO_IOCS.domainClean,
  ].join('\n');

  await page.fill('#ioc-input', list);
  await page.click('#btn-scan');

  await page.waitForSelector('#batch-wrap:not([hidden])', { timeout: 30_000 });
  // Wait for the run to finish so the CSV export affordance is visible.
  await page.waitForSelector('#btn-batch-download:not([hidden])', { timeout: 120_000 });
  // Show the list from its first line, without a hovered row.
  await page.mouse.move(0, 0);
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('*')) if (el.scrollTop) el.scrollTop = 0;
  });
  await settle(page);
  await shot(page, 'popup-batch');
  await page.close();
}

/* -------------------------------------------------------- 3/4. News (popup + panel) */

async function captureNews(session, path, size, name) {
  const page = await openPopupSurface(session, path, size);
  await page.click('#tab-news');
  await page.waitForFunction(
    () => document.querySelectorAll('#news-list li').length > 0,
    undefined,
    { timeout: 30_000 },
  );
  await settle(page);
  await shot(page, name);
  await page.close();
}

/* ------------------------------------------------------------ 5/6. Options surfaces */

/** Runs before any live scan so the event table shows the seeded history, not instant mock hits. */
async function captureOptionsAnalytics(session) {
  const page = await session.context.newPage();
  await page.setViewportSize(OPTIONS_SIZE);
  await page.goto(session.url('options.html'), { waitUntil: 'domcontentloaded' });

  await page.click('#tab-analytics');
  // ECharts renders into canvases (trend and type mix); wait for both, then let animations finish.
  await page.waitForFunction(
    () => document.querySelectorAll('#dashboard-root canvas').length >= 2,
    undefined,
    { timeout: 40_000 },
  );
  await settle(page, 2_000);
  await shot(page, 'options-analytics');
  await page.close();
}

/**
 * Captured last, with the catalog rate limits restored: the capture run itself needs throttling
 * off, but a screenshot advertising "rate limiting: off, 1 second" would misrepresent the product.
 */
async function captureOptionsIntegrations(session) {
  const page = await session.context.newPage();
  await page.setViewportSize(OPTIONS_SIZE);
  await page.goto(session.url('options.html'), { waitUntil: 'domcontentloaded' });
  await page.evaluate(
    (limits) => chrome.storage.local.set({ integrationRateLimits: limits }),
    REALISTIC_RATE_LIMITS,
  );
  await page.reload({ waitUntil: 'domcontentloaded' });

  await page.click('#tab-integrations');
  await page.waitForSelector('#vt-integration-status', { state: 'visible' });
  await page.waitForFunction(
    () => {
      const el = document.getElementById('vt-integration-status');
      return el && /ok/i.test(el.className);
    },
    undefined,
    { timeout: 30_000 },
  );
  await settle(page);
  await shot(page, 'options-integrations');
  await page.close();
}

/* ------------------------------------------------------------------ 7. On-page IOCs */

async function captureOnPageIocs(session) {
  const page = await session.context.newPage();
  await page.setViewportSize(PAGE_SIZE);

  const html = readFileSync(join(STORE_ASSETS_DIR, 'demo-page.html'), 'utf8');
  // Fulfilling an https:// URL keeps the content script's https://*/* match satisfied without
  // touching the network or a certificate.
  await page.route('https://ir.example.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }),
  );

  await page.goto(DEMO_PAGE_URL, { waitUntil: 'load' });
  await settle(page, 1_500);

  // Resolve each indicator first so the highlight colours reflect real verdicts instead of
  // everything sitting in the pending state.
  const warmUp = ['domain-malicious', 'hash', 'url-suspicious', 'ip-suspicious', 'domain-clean'];
  for (const key of warmUp) {
    await resolveIndicator(page, key);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }

  // Leave the hero indicator's panel open for the screenshot. The panel prefers opening above
  // its mark, so demo-page.html keeps the summary high enough that it has to open downwards and
  // leave the page heading visible.
  await resolveIndicator(page, 'ip-malicious');
  await settle(page);
  await shot(page, 'page-ioc');
  await page.close();
}

/** Hovers an indicator to summon the chip, clicks it and waits for the panel to leave loading. */
async function resolveIndicator(page, key) {
  const target = page.locator(`[data-ioc="${key}"]`).first();
  await target.scrollIntoViewIfNeeded();
  await target.hover();
  const ui = await closedUi(page);
  await ui.click('.vt-ioc-chip');
  await ui.waitFor('.vt-panel-verdict:not(.is-partial)', () => true, 30_000);
  await page.waitForTimeout(400);
}

/* ------------------------------------------------------------------------ pipeline */

if (only.size === 0) rmSync(RAW_DIR, { recursive: true, force: true });
mkdirSync(RAW_DIR, { recursive: true });

const session = await launchDemoSession({ verbose });
log(`\nCapturing into ${RAW_DIR}`);

try {
  if (wanted('options-analytics')) await captureOptionsAnalytics(session);
  if (wanted('popup-news')) await captureNews(session, 'popup.html', POPUP_SIZE, 'popup-news');
  if (wanted('sidepanel-news')) {
    await captureNews(session, 'sidepanel.html', SIDEPANEL_SIZE, 'sidepanel-news');
  }
  if (wanted('popup-result')) {
    const resultPage = await capturePopupResult(session);
    await resultPage.close();
  }
  if (wanted('popup-batch')) await capturePopupBatch(session);
  if (wanted('page-ioc')) await captureOnPageIocs(session);
  if (wanted('options-integrations')) await captureOptionsIntegrations(session);
} finally {
  await session.close();
}

console.log(`\n${captured.length} raw surfaces captured: ${captured.join(', ')}`);
