/** @vitest-environment happy-dom */
import { expect, it } from 'vitest';

import { NEWS_SOURCE_CATALOG } from '@/shared/news-sources';
import { hydrateNewsSourcePrefs } from './news-sources';
import { dom } from './state';

it('keeps the focus on the switch that was used', () => {
  const list = document.createElement('ul');
  const count = document.createElement('p');
  document.body.append(list, count);
  dom.newsSourcesList = list as never;
  dom.newsSourcesActiveCount = count;
  hydrateNewsSourcePrefs(undefined);
  const before = count.textContent;
  const toggle = list.querySelectorAll('input')[1]!;
  toggle.focus();
  toggle.checked = !toggle.checked;
  toggle.dispatchEvent(new Event('change'));
  expect(document.activeElement).toBe(toggle);
  expect(count.textContent).not.toBe(before);
  expect(list.children).toHaveLength(NEWS_SOURCE_CATALOG.length);
});
