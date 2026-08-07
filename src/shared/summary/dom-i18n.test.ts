/**
 * @vitest-environment happy-dom
 */

import { describe, expect, it } from 'vitest';

import { applyI18n } from './dom-i18n';

describe('applyI18n', () => {
  it('applies data-i18n-placeholder to textarea and input', () => {
    const root = document.createElement('div');
    root.innerHTML = `
      <input data-i18n-placeholder="phInput" placeholder="old-input" />
      <textarea data-i18n-placeholder="phTextarea" placeholder="old-textarea"></textarea>
    `;
    const translate = (key: string) =>
      key === 'phInput' ? 'input-ph' : key === 'phTextarea' ? 'textarea-ph' : key;

    applyI18n(root, translate);

    expect(root.querySelector('input')?.placeholder).toBe('input-ph');
    expect(root.querySelector('textarea')?.placeholder).toBe('textarea-ph');
  });
});
