import { expect, it } from 'vitest';

import { normalizePopupActiveTab } from './tabs';

it.each([
  ['scan', 'scan'],
  ['page', 'page'],
  ['news', 'news'],
  ['usom', 'news'],
  ['vulns', 'vulns'],
  [undefined, 'scan'],
  ['other', 'scan'],
])('saved tab %s opens %s', (saved, tab) => {
  expect(normalizePopupActiveTab(saved)).toBe(tab);
});
