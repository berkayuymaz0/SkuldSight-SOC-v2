#!/usr/bin/env node
/**
 * popup/index.html → sidepanel.html senkronu (MIMARI paylaşımlı UI).
 * Yalnızca data-surface ve script src farklıdır.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const popupHtml = path.join(root, 'src/entrypoints/popup/index.html');
const sidepanelHtml = path.join(root, 'src/entrypoints/sidepanel.html');

const popup = fs.readFileSync(popupHtml, 'utf8');
const sidepanel = popup
  .replace(
    '<html lang="en" data-theme="dark">',
    '<html lang="en" data-theme="dark" data-surface="sidepanel">',
  )
  .replace('src="./main.ts"', 'src="./popup/main.ts"');

const banner = '<!-- AUTO-GENERATED from src/entrypoints/popup/index.html — npm run sync:html -->\n';
fs.writeFileSync(sidepanelHtml, banner + sidepanel);

console.log('Synced sidepanel.html from popup/index.html');
