// Places the raw captures onto branded Chrome Web Store canvases and writes the final assets,
// plus the plain images used by the README (docs/images/).
//
// Geometry is computed here rather than left to CSS so every canvas lands on the exact pixel
// dimensions the store validates. Raw shots are 2x, so they are always downsampled into place.
//
//   node store-assets/compose.mjs

import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PNG } from 'pngjs';
import { chromium } from 'playwright-core';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, '..');
const RAW_DIR = join(HERE, 'raw');
const OUT_DIR = join(HERE, 'out');
const README_DIR = join(REPO_ROOT, 'docs', 'images');
const TEMPLATE_DIR = join(HERE, 'templates');
const RENDER_DIR = join(HERE, '.cache', 'render');

/** Captures are taken at deviceScaleFactor 2. */
const CAPTURE_SCALE = 2;

const SCREENSHOT = { width: 1280, height: 800 };
const TILE_SMALL = { width: 440, height: 280 };
const TILE_MARQUEE = { width: 1400, height: 560 };

const PAD_X = 56;
const PAD_TOP = 52;
const PAD_BOTTOM = 44;

/** Fixed vertical rhythm for the stacked layout, mirroring canvas.css margins. */
const STACK_COPY_BLOCK = 126; // 20 margin + 46 headline + 12 gap + 24 bullets + 24 margin
const BRAND_HEIGHT = 44;
const SPLIT_GAP_TOP = 24;
const SIDE_MEDIA_WIDTH = 500;

const DEMO_PAGE_URL = 'https://ir.example.net/queue/network/SOC-4821';

const SCREENSHOTS = [
  {
    file: 'screenshot-1-result-card.png',
    raw: 'popup-result',
    layout: 'side',
    title: 'Verdicts for any indicator, in one click',
    bullets: [
      'IPs, domains, URLs and file hashes',
      'VirusTotal, AbuseIPDB and USOM in one card',
      'Copy a ready-made summary for your ticket',
    ],
  },
  {
    file: 'screenshot-2-on-page-iocs.png',
    raw: 'page-ioc',
    layout: 'stack',
    framed: true,
    title: 'Spot bad indicators before you click them',
    bullets: ['Highlighted on any page', 'Hover for a chip, click for the verdict', 'Verdicts cached per tab'],
  },
  {
    file: 'screenshot-3-dashboard.png',
    raw: 'options-analytics',
    layout: 'stack',
    title: 'See what you scanned, and what it found',
    bullets: ['Threat trend and indicator mix', '60-day activity heatmap', 'Provider health and quota'],
  },
  {
    file: 'screenshot-4-batch-scan.png',
    raw: 'popup-batch',
    layout: 'side',
    title: 'Triage a whole list without leaving the tab',
    bullets: [
      'Paste a list or drop a file of indicators',
      'Live progress with a verdict per line',
      'Export the finished run as CSV',
    ],
  },
  {
    file: 'screenshot-5-side-panel.png',
    raw: 'sidepanel-news',
    layout: 'side',
    title: 'Threat news, docked beside your work',
    bullets: [
      'Curated security feeds, refreshed in the background',
      'Filter by source and category',
      'Same scan tools in the side panel',
    ],
  },
];

/** README images: the bare surface with rounded, transparent corners; `width` is in image pixels. */
const README_IMAGES = [
  { raw: 'popup-result', file: 'result-card.png', width: 864 },
  { raw: 'popup-page', file: 'page-tab.png', width: 864 },
  { raw: 'popup-batch', file: 'bulk-scan.png', width: 864 },
  { raw: 'options-analytics', file: 'dashboard.png', width: 1600 },
];

const TILE_TAGLINE = 'Indicator triage inside your browser';
const MARQUEE_HEADLINE = 'Indicator triage without leaving the tab';
const MARQUEE_SUBLINE =
  'Scan IPs, domains, URLs and file hashes, highlight indicators on any page, and keep every API key on your own machine.';

/* ------------------------------------------------------------------------ helpers */

function dataUri(absolutePath) {
  return `data:image/png;base64,${readFileSync(absolutePath).toString('base64')}`;
}

/** Reads the intrinsic size of a capture and converts it back to CSS pixels. */
function logicalSize(name) {
  const png = PNG.sync.read(readFileSync(join(RAW_DIR, `${name}.png`)));
  return { width: png.width / CAPTURE_SCALE, height: png.height / CAPTURE_SCALE };
}

function fit(source, boxWidth, boxHeight) {
  const scale = Math.min(boxWidth / source.width, boxHeight / source.height);
  return {
    width: Math.round(source.width * scale),
    height: Math.round(source.height * scale),
  };
}

function escapeHtml(value) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function fill(template, tokens) {
  return Object.entries(tokens).reduce(
    (html, [token, value]) => html.replaceAll(`{{${token}}}`, String(value)),
    template,
  );
}

function bulletList(bullets) {
  return `<ul class="bullets">${bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`;
}

function mediaHtml(spec, size, uri) {
  if (!spec.framed) {
    return `<img class="shot" style="width:${size.width}px;height:${size.height}px" src="${uri}" alt="" />`;
  }
  return [
    `<div class="frame" style="width:${size.width + 2}px">`,
    '<div class="frame-bar">',
    '<span class="dot"></span><span class="dot"></span><span class="dot"></span>',
    `<div class="frame-url">${escapeHtml(DEMO_PAGE_URL)}</div>`,
    '</div>',
    `<img style="width:${size.width}px;height:${size.height}px" src="${uri}" alt="" />`,
    '</div>',
  ].join('');
}

/* --------------------------------------------------------------------- rendering */

/** Chrome screenshots carry an alpha channel; the store wants 24-bit PNG without one. */
function writeOpaquePng(buffer, outPath, expected) {
  const source = PNG.sync.read(buffer);
  if (source.width !== expected.width || source.height !== expected.height) {
    throw new Error(
      `${outPath}: rendered ${source.width}x${source.height}, expected ${expected.width}x${expected.height}`,
    );
  }
  const opaque = new PNG({
    width: source.width,
    height: source.height,
    colorType: 2,
    inputHasAlpha: true,
    bitDepth: 8,
  });
  source.data.copy(opaque.data);
  writeFileSync(outPath, PNG.sync.write(opaque, { colorType: 2, inputHasAlpha: true }));
  return source;
}

async function render(page, html, name, size) {
  const htmlPath = join(RENDER_DIR, `${name}.html`);
  writeFileSync(htmlPath, html);
  await page.setViewportSize(size);
  await page.goto(`file://${htmlPath}`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(220);

  const buffer = await page.screenshot({ type: 'png' });
  const outPath = join(OUT_DIR, name);
  writeOpaquePng(buffer, outPath, size);
  console.log(`  ${name}  ${size.width}x${size.height}`);
}

/* ---------------------------------------------------------------------- pipeline */

// Checked first: a failed capture must not cost the finished images.
const missing = [...SCREENSHOTS, ...README_IMAGES].filter(({ raw }) => !existsSync(join(RAW_DIR, `${raw}.png`)));
if (missing.length) {
  console.error(`Missing captures: ${missing.map(({ raw }) => raw).join(', ')}. Run npm run store:capture first.`);
  process.exit(1);
}

rmSync(OUT_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR, { recursive: true });
mkdirSync(RENDER_DIR, { recursive: true });

const css = readFileSync(join(TEMPLATE_DIR, 'canvas.css'), 'utf8');
const screenshotTemplate = readFileSync(join(TEMPLATE_DIR, 'screenshot.html'), 'utf8');
const smallTemplate = readFileSync(join(TEMPLATE_DIR, 'tile-small.html'), 'utf8');
const marqueeTemplate = readFileSync(join(TEMPLATE_DIR, 'tile-marquee.html'), 'utf8');
const icon = dataUri(join(REPO_ROOT, 'public', 'icons', 'icon128.png'));

const contentWidth = SCREENSHOT.width - PAD_X * 2;
const contentHeight = SCREENSHOT.height - PAD_TOP - PAD_BOTTOM;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ deviceScaleFactor: 1 });

console.log(`Composing into ${OUT_DIR}`);

try {
  for (const spec of SCREENSHOTS) {
    const box =
      spec.layout === 'stack'
        ? { width: contentWidth, height: contentHeight - BRAND_HEIGHT - STACK_COPY_BLOCK }
        : { width: SIDE_MEDIA_WIDTH, height: contentHeight - BRAND_HEIGHT - SPLIT_GAP_TOP };

    // A framed shot has to give up room to the browser chrome drawn around it.
    const inner = spec.framed ? { width: box.width - 2, height: box.height - 36 } : box;
    const size = fit(logicalSize(spec.raw), inner.width, inner.height);
    const media = mediaHtml(spec, size, dataUri(join(RAW_DIR, `${spec.raw}.png`)));

    const copy = `<div class="copy"><h1>${escapeHtml(spec.title)}</h1>${bulletList(spec.bullets)}</div>`;
    const body =
      spec.layout === 'stack'
        ? `${copy}<div class="media">${media}</div>`
        : `<div class="split">${copy}<div class="media">${media}</div></div>`;

    const html = fill(screenshotTemplate, {
      CSS: `${css}\n.layout-side .split { height: ${box.height}px; }`,
      WIDTH: SCREENSHOT.width,
      HEIGHT: SCREENSHOT.height,
      PAD_TOP,
      PAD_X,
      PAD_BOTTOM,
      MEDIA_W: box.width,
      MEDIA_H: box.height,
      LAYOUT: spec.layout,
      ICON: icon,
      BODY: body,
    });
    await render(page, html, spec.file, SCREENSHOT);
  }

  await render(
    page,
    fill(smallTemplate, {
      CSS: css,
      WIDTH: TILE_SMALL.width,
      HEIGHT: TILE_SMALL.height,
      ICON: icon,
      TAGLINE: escapeHtml(TILE_TAGLINE),
    }),
    'tile-small-440x280.png',
    TILE_SMALL,
  );

  // Dashboard sits behind, popup overlaps in front and slightly lower for depth.
  const dash = fit(logicalSize('options-analytics'), 820, 420);
  const popup = fit(logicalSize('popup-result'), 300, 430);
  await render(
    page,
    fill(marqueeTemplate, {
      CSS: css,
      WIDTH: TILE_MARQUEE.width,
      HEIGHT: TILE_MARQUEE.height,
      ICON: icon,
      HEADLINE: escapeHtml(MARQUEE_HEADLINE),
      SUBLINE: escapeHtml(MARQUEE_SUBLINE),
      DASHBOARD: dataUri(join(RAW_DIR, 'options-analytics.png')),
      POPUP: dataUri(join(RAW_DIR, 'popup-result.png')),
      DASH_W: dash.width,
      DASH_H: dash.height,
      DASH_X: 40,
      DASH_Y: Math.round((TILE_MARQUEE.height - dash.height) / 2) - 24,
      POPUP_W: popup.width,
      POPUP_H: popup.height,
      POPUP_X: 8,
      POPUP_Y: TILE_MARQUEE.height - popup.height - 34,
    }),
    'tile-marquee-1400x560.png',
    TILE_MARQUEE,
  );

  mkdirSync(README_DIR, { recursive: true });
  copyFileSync(join(OUT_DIR, 'tile-marquee-1400x560.png'), join(README_DIR, 'hero.png'));
  for (const { raw, file, width } of README_IMAGES) {
    const source = logicalSize(raw);
    const size = { width, height: Math.round((source.height * width) / source.width) };
    const radius = Math.round((14 * width) / source.width);
    // A page of its own: a shot taken right after a resize can repeat part of the old frame.
    const single = await browser.newPage({ viewport: size, deviceScaleFactor: 1 });
    await single.setContent(
      `<body style="margin:0;background:transparent"><img style="display:block;width:${size.width}px;height:${size.height}px;border-radius:${radius}px" src="${dataUri(join(RAW_DIR, `${raw}.png`))}"></body>`,
      { waitUntil: 'load' },
    );
    await single.waitForTimeout(220);
    await single.screenshot({ path: join(README_DIR, file), omitBackground: true });
    await single.close();
    console.log(`  docs/images/${file}  ${size.width}x${size.height}`);
  }
} finally {
  await browser.close();
}

console.log('\nDone. Verify with: sips -g pixelWidth -g pixelHeight -g hasAlpha store-assets/out/*.png');
