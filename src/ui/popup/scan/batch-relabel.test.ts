/** @vitest-environment happy-dom */
// Toplu tarama satırları dil değişince yeniden yazılır.
import { expect, it } from 'vitest';

import { setLang, t } from '@/i18n';
import { dom, type BatchLineEl } from '@/ui/popup/state';
import { setBatchLineStatus } from './batch-csv';
import { repaintBatchLines } from './scan-ui-binder';

it('keeps each line state and changes only its words', () => {
  setLang('en');
  dom.batchLinesEl = document.createElement('ul');
  const li = document.createElement('li') as BatchLineEl;
  li._statusEl = document.createElement('span');
  li.append(li._statusEl);
  dom.batchLinesEl.append(li);
  setBatchLineStatus(li, () => t('batchCancelled'), 'is-cancelled');
  const english = li._statusEl.textContent;
  setLang('tr');
  repaintBatchLines();
  expect(li._statusEl.textContent).toBe(t('batchCancelled'));
  expect(li._statusEl.textContent).not.toBe(english);
  expect(li._statusEl.className).toBe('batch-line-status is-cancelled');
  setLang('en');
});
