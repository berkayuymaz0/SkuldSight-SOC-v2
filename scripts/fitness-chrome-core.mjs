#!/usr/bin/env node
// Fail if chrome./browser. APIs appear under src/core (Chrome-free fitness).

import { spawnSync } from 'node:child_process';

function runRg(args) {
  const result = spawnSync('rg', args, { encoding: 'utf8' });
  if (result.error) {
    console.error(result.error);
    process.exit(1);
  }
  // rg exits 1 when there are no matches — that is success for this check.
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
  const hits = runRg([
    '-n',
    String.raw`chrome\.|browser\.|chrome\[|browser\[|globalThis\.chrome|globalThis\.browser|typeof\s+chrome|typeof\s+browser|from ['"]chrome`,
    'src/core',
  ]);
  if (hits.length > 0) {
    console.error('fitness:chrome-core FAILED — chrome/browser usage in src/core:\n');
    console.error(hits.join('\n'));
    process.exit(1);
  }
  console.log('fitness:chrome-core OK');
} catch (err) {
  console.error(err);
  process.exit(1);
}
