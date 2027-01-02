#!/usr/bin/env node
/**
 * Ensure `@/shared/scan` public barrel exists with wire|session exports.
 * UI/content should prefer `@/shared/scan` over deep subpaths (docs/MODUL_SINIRLARI.md).
 * Deep imports still compile for compat; this fence guards the barrel SoT.
 */

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BARREL = join(__dirname, '..', 'src', 'shared', 'scan', 'index.ts');

const REQUIRED_EXPORT_SNIPPETS = [
  'shouldShowPeerCard',
  'applyPresentationToFlatPayload',
  'syncPresentationToRuntimePayload',
  'needsPresentationSync',
  'peerSlotStatus',
  'isPeerPending',
  'hasAnyPendingPeer',
  'peerHasRenderableData',
  'resolvePeerSummaryKindForPeer',
  'PEER_LOOKUP_TIMEOUT_MS',
  'createSingleScanPortSession',
  'createBatchScanPortSession',
  'bumpSessionAndDisconnect',
];

if (!existsSync(BARREL)) {
  console.error('fitness:shared-scan-barrel FAILED — missing src/shared/scan/index.ts');
  process.exit(1);
}

const src = readFileSync(BARREL, 'utf8');
const missing = REQUIRED_EXPORT_SNIPPETS.filter((name) => !src.includes(name));
if (missing.length > 0) {
  console.error(
    'fitness:shared-scan-barrel FAILED — barrel missing expected public exports:\n' +
      missing.map((m) => `  - ${m}`).join('\n'),
  );
  process.exit(1);
}

console.log('fitness:shared-scan-barrel OK');
