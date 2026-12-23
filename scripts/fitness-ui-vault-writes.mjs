#!/usr/bin/env node
/**
 * Fail if UI storageSet patches include vault API key material (ADR-012).
 */

import { spawnSync } from 'node:child_process';

const VAULT_KEYS =
  'vtApiKey|abuseipdbApiKey|urlscanApiKey|otxApiKey|abusechApiKey|threatfoxApiKey|urlhausApiKey|malwarebazaarApiKey|VT_API_KEY|ABUSE_API_KEY|URLSCAN_API_KEY|OTX_API_KEY|ABUSECH_API_KEY';

function runRg(args) {
  const result = spawnSync('rg', args, { encoding: 'utf8' });
  if (result.error) {
    console.error(result.error);
    process.exit(1);
  }
  if (result.status !== 0 && result.status !== 1) {
    console.error(result.stderr || `rg exited ${result.status}`);
    process.exit(1);
  }
  return (result.stdout || '')
    .trim()
    .split('\n')
    .filter((line) => line.length > 0);
}

const hits = runRg([
  // -U: the object is usually written over several lines.
  '-nU',
  String.raw`storageSet\([^)]*(${VAULT_KEYS})`,
  'src/ui',
]);

if (hits.length > 0) {
  console.error('fitness:ui-vault-writes FAILED — UI must not storageSet vault keys:\n');
  console.error(hits.join('\n'));
  process.exit(1);
}
console.log('fitness:ui-vault-writes OK');
