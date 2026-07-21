#!/usr/bin/env node
// Strangler fitness: list UI usage of legacy flat peer fields (abuseipdb|usom|stats).
// Exit 0 always; prints count for trend tracking (ban-list tighten later).

import { execSync } from 'node:child_process';

const ROOT = 'src/ui';
const PATTERN = '\\b(abuseipdb|\\.usom\\b|payload\\.stats|e\\.stats)\\b';

try {
  const out = execSync(`rg -n "${PATTERN}" ${ROOT} || true`, {
    encoding: 'utf8',
    shell: '/bin/zsh',
  });
  const hits = out
    .trim()
    .split('\n')
    .filter((line) => line.length > 0);
  const count = hits.length;
  console.log(`fitness:ui-flat-peers count=${count}`);
  if (count > 0) {
    console.log(hits.join('\n'));
  }
  process.exit(0);
} catch (err) {
  console.error(err);
  process.exit(1);
}
