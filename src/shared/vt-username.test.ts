import { expect, it } from 'vitest';

import { isVtUsername } from './vt-username';

it('accepts user names and refuses keys, paths and "me"', () => {
  expect(['analyst42', 'ada.lovelace', 'a_b-c'].every(isVtUsername)).toBe(true);
  for (const bad of ['', 'me', 'a'.repeat(64), '..', 'a/b', 'a b', 'a?x=1', undefined]) {
    expect(isVtUsername(bad)).toBe(false);
  }
});
