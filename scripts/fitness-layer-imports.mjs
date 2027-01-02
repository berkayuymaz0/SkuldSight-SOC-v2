#!/usr/bin/env node
/**
 * Fail on forbidden cross-layer imports (docs/MODUL_SINIRLARI.md).
 * Temporary allowlist: scripts/fitness-layer-imports.allowlist (exact "file:line:..." prefixes optional;
 * lines matching allowlisted path substrings are ignored).
 *
 * Portable: uses `rg` via spawnSync (no shell). CI must have ripgrep installed.
 */

import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ALLOWLIST_PATH = join(__dirname, 'fitness-layer-imports.allowlist');

/** `from '…'`, `import '…'` and `import('…')`, also when the path is on the next line. */
const IMPORT = String.raw`(from|import)\s*\(?\s*['"]`;

/** @type {{ name: string; args: string[] }[]} */
const CHECKS = [
  {
    name: 'ui|content ↛ services|background',
    args: ['-nU', IMPORT + String.raw`@/(services|background)`, 'src/ui', 'src/content'],
  },
  {
    name: 'core ↛ ui|services|background',
    args: ['-nU', IMPORT + String.raw`@/(ui|services|background)`, 'src/core'],
  },
  {
    name: 'shared ↛ messaging|services|ui',
    args: ['-nU', IMPORT + String.raw`@/(messaging|services|ui)`, 'src/shared'],
  },
  {
    name: 'messaging ↛ services|ui',
    args: ['-nU', IMPORT + String.raw`@/(services|ui)`, 'src/messaging'],
  },
  {
    name: 'services ↛ ui|content',
    args: ['-nU', IMPORT + String.raw`@/(ui|content)`, 'src/services'],
  },
  {
    name: 'content ↛ messaging',
    args: ['-nU', IMPORT + String.raw`@/messaging`, 'src/content'],
  },
  {
    name: 'ui ↛ direct history storageSet',
    args: [
      '-nU',
      String.raw`storageSet\([^)]*(vtRecentHistory|vtBatchHistory|vtScanEvents|RECENT_HISTORY_KEY|BATCH_HISTORY_KEY|SCAN_EVENTS_KEY)`,
      'src/ui',
    ],
  },
  {
    name: 'relative cross-layer (ui|content ↛ services|background)',
    args: [
      '-nU',
      IMPORT + String.raw`(\./)?\.\./(\.\./)*(services|background)/`,
      'src/ui',
      'src/content',
    ],
  },
];

/** Tip-only fences: value imports of core/schemas (ui) or core/schemas|ioc (content). */
const TIP_ONLY_CHECKS = [
  {
    name: 'ui ↛ value-import core/schemas (tip-only)',
    args: ['-nU', IMPORT + String.raw`@/core/schemas`, 'src/ui'],
  },
  {
    name: 'content ↛ value-import core/schemas|ioc (tip-only)',
    args: ['-nU', IMPORT + String.raw`@/core/(schemas|ioc)`, 'src/content'],
  },
];

function isTypeOnlyImportLine(line) {
  // rg line format: path:lineno:content
  const content = line.replace(/^[^:]+:\d+:/, '');
  return /^\s*import\s+type\b/.test(content) || /^\s*export\s+type\b/.test(content);
}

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

function runRg(args) {
  const result = spawnSync('rg', args, { encoding: 'utf8' });
  if (result.error) {
    console.error(result.error);
    process.exit(1);
  }
  // rg exits 1 when there are no matches — OK for fitness (zero hits = pass).
  if (result.status !== 0 && result.status !== 1) {
    console.error(result.stderr || `rg exited ${result.status}`);
    process.exit(1);
  }
  return (result.stdout || '')
    .trim()
    .split('\n')
    .filter((line) => line.length > 0);
}

let failed = false;
const allowlist = loadAllowlist();

for (const check of CHECKS) {
  const hits = runRg(check.args).filter((line) => !isAllowlisted(line, allowlist));
  if (hits.length > 0) {
    failed = true;
    console.error(`fitness:layer-imports FAILED — ${check.name}:\n`);
    console.error(hits.join('\n'));
    console.error('');
  }
}

for (const check of TIP_ONLY_CHECKS) {
  const hits = runRg(check.args).filter(
    (line) => !isAllowlisted(line, allowlist) && !isTypeOnlyImportLine(line),
  );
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
