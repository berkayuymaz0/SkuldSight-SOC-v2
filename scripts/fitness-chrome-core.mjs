#!/usr/bin/env node
// Fail if chrome./browser. APIs appear under src/core (Chrome-free fitness).

import { execSync } from 'node:child_process';

try {
  const out = execSync(
    `rg -n "chrome\\.|browser\\.|from ['\\"]chrome" src/core || true`,
    { encoding: 'utf8', shell: '/bin/zsh' },
  );
  const hits = out
    .trim()
    .split('\n')
    .filter((line) => line.length > 0);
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
