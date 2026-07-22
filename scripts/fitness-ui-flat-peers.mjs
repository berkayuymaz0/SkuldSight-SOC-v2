#!/usr/bin/env node
// Strangler fitness: UI usage of legacy flat peer fields (abuseipdb|usom|stats).
// Fails if count exceeds scripts/fitness-ui-flat-peers-baseline.json maxCount (ratchet).

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const baseline = JSON.parse(
  readFileSync(join(__dirname, 'fitness-ui-flat-peers-baseline.json'), 'utf8'),
);
const ROOT = baseline.root || 'src/ui';
const PATTERN = baseline.pattern || String.raw`\b(abuseipdb|\.usom\b|payload\.stats|e\.stats)\b`;
const maxCount = Number(baseline.maxCount);

function runRg(args) {
  const result = spawnSync('rg', args, { encoding: 'utf8' });
  if (result.error) {
    console.error(result.error);
    process.exit(1);
  }
  // rg exits 1 when there are no matches.
  if (result.status !== 0 && result.status !== 1) {
    console.error(result.stderr || `rg exited ${result.status}`);
    process.exit(1);
  }
  return (result.stdout || '')
    .trim()
    .split('\n')
    .filter((line) => line.length > 0);
}

try {
  // Production UI debt only — test fixtures may still use flat bags intentionally.
  const hits = runRg(['-n', '--glob', '!**/*.test.ts', PATTERN, ROOT]);
  const count = hits.length;
  console.log(`fitness:ui-flat-peers count=${count} max=${maxCount}`);
  if (count > 0) {
    console.log(hits.join('\n'));
  }
  if (count > maxCount) {
    console.error(
      `fitness:ui-flat-peers FAILED — count ${count} exceeds baseline max ${maxCount}. Lower debt or raise max only with review.`,
    );
    process.exit(1);
  }
  process.exit(0);
} catch (err) {
  console.error(err);
  process.exit(1);
}
