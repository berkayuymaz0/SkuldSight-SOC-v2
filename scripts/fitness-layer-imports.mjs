#!/usr/bin/env node
/**
 * Fail on forbidden cross-layer imports (docs/MODUL_SINIRLARI.md).
 * Temporary allowlist: scripts/fitness-layer-imports.allowlist (exact "file:line:..." prefixes optional;
 * lines matching allowlisted path substrings are ignored).
 */

import { execSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ALLOWLIST_PATH = join(__dirname, 'fitness-layer-imports.allowlist');

/** @type {{ name: string; cmd: string }[]} */
const CHECKS = [
  {
    name: 'ui|content ↛ services|background',
    cmd: `rg -n "from ['\\"]@/(services|background)" src/ui src/content || true`,
  },
  {
    name: 'core ↛ ui|services|background',
    cmd: `rg -n "from ['\\"]@/(ui|services|background)" src/core || true`,
  },
  {
    name: 'shared ↛ messaging|services|ui',
    cmd: `rg -n "from ['\\"]@/(messaging|services|ui)" src/shared || true`,
  },
  {
    name: 'messaging ↛ services|ui',
    cmd: `rg -n "from ['\\"]@/(services|ui)" src/messaging || true`,
  },
  {
    name: 'services ↛ ui|content',
    cmd: `rg -n "from ['\\"]@/(ui|content)" src/services || true`,
  },
  {
    name: 'content ↛ messaging',
    cmd: `rg -n "from ['\\"]@/messaging" src/content || true`,
  },
  {
    name: 'ui ↛ direct history storageSet',
    cmd: `rg -n "storageSet\\([^)]*(vtRecentHistory|vtBatchHistory|RECENT_HISTORY_KEY|BATCH_HISTORY_KEY)" src/ui || true`,
  },
];

function loadAllowlist() {
  if (!existsSync(ALLOWLIST_PATH)) return [];
  return readFileSync(ALLOWLIST_PATH, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
}

function isAllowlisted(line, allowlist) {
  return allowlist.some((entry) => line.includes(entry));
}

function runRg(cmd) {
  const out = execSync(cmd, { encoding: 'utf8', shell: '/bin/zsh' });
  return out
    .trim()
    .split('\n')
    .filter((line) => line.length > 0);
}

let failed = false;
const allowlist = loadAllowlist();

for (const check of CHECKS) {
  const hits = runRg(check.cmd).filter((line) => !isAllowlisted(line, allowlist));
  if (hits.length > 0) {
    failed = true;
    console.error(`fitness:layer-imports FAILED — ${check.name}:\n`);
    console.error(hits.join('\n'));
    console.error('');
  }
}

if (failed) {
  process.exit(1);
}
console.log('fitness:layer-imports OK');
