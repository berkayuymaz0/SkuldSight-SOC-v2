// Pre-flight check for the capture pipeline.
//
// Verifies the one risky assumption: that Chrome's --host-resolver-rules + --ignore-certificate-errors
// combination lets the MV3 service worker reach the local mock instead of the real APIs, and that a
// live scan therefore renders a populated malicious result card.
//
//   node store-assets/probe.mjs

import { DEMO_IOCS } from './fixtures/mock-responses.mjs';
import { launchDemoSession } from './lib/session.mjs';

const session = await launchDemoSession({ verbose: true });
let failure = null;

try {
  const popup = await session.context.newPage();
  await popup.setViewportSize({ width: 432, height: 560 });
  await popup.goto(session.url('popup.html'), { waitUntil: 'domcontentloaded' });

  await popup.waitForSelector('#ioc-input', { state: 'visible' });
  await popup.fill('#ioc-input', DEMO_IOCS.ipMalicious);
  await popup.click('#btn-scan');

  await popup.waitForFunction(
    () => {
      const card = document.getElementById('result-card');
      return card && !card.hidden && card.getAttribute('data-level') !== 'neutral';
    },
    undefined,
    { timeout: 60_000 },
  );

  const report = await popup.evaluate(() => {
    const card = document.getElementById('result-card');
    const errorEl = document.getElementById('error-msg');
    const peers = [...document.querySelectorAll('#result-peer-slots [data-peer-id]')].map((el) => ({
      id: el.getAttribute('data-peer-id'),
      status: el.getAttribute('data-peer-status') ?? el.getAttribute('data-status'),
    }));
    return {
      level: card?.getAttribute('data-level'),
      ioc: document.getElementById('result-ioc')?.textContent?.trim(),
      connection: document.getElementById('conn-status')?.textContent?.trim(),
      noKeyHintVisible: !document.getElementById('no-key-hint')?.hidden,
      error: errorEl && !errorEl.hidden ? errorEl.textContent?.trim() : '',
      peerCount: peers.length,
      peers,
    };
  });

  console.log('\nProbe result');
  console.log(JSON.stringify(report, null, 2));
  console.log(`\nMock served ${session.mock.requests.length} requests:`);
  console.log([...new Set(session.mock.requests)].map((r) => `  ${r}`).join('\n'));

  if (report.level !== 'malicious') {
    failure = `Expected a malicious verdict, got data-level="${report.level}"`;
  } else if (report.error) {
    failure = `Result card rendered with an error banner: ${report.error}`;
  } else if (!session.mock.requests.some((r) => r.startsWith('www.virustotal.com'))) {
    failure = 'The service worker never reached the mock VirusTotal host';
  }
} catch (err) {
  failure = String(err);
} finally {
  await session.close();
}

if (failure) {
  console.error(`\nPROBE FAILED — ${failure}`);
  console.error('Fallback: seed vtContextScanResult instead of running a live scan (see README).');
  process.exit(1);
}
console.log('\nPROBE OK — live scans flow through the mock API.');
