/**
 * @vitest-environment happy-dom
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  applyExtensionVersionLabels,
  formatExtensionVersion,
  getExtensionVersion,
} from '@/shared/extension-version';

describe('extension version', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads chrome.runtime.getManifest().version', () => {
    vi.stubGlobal('chrome', {
      runtime: {
        getManifest: () => ({ version: '2.3.1' }),
      },
    });
    expect(getExtensionVersion()).toBe('2.3.1');
    expect(formatExtensionVersion()).toBe('v2.3.1');
  });

  it('returns empty when manifest is unavailable', () => {
    vi.stubGlobal('chrome', { runtime: {} });
    expect(getExtensionVersion()).toBe('');
    expect(formatExtensionVersion()).toBe('');
  });

  it('fills data-extension-version nodes', () => {
    vi.stubGlobal('chrome', {
      runtime: {
        getManifest: () => ({ version: '2.3.1' }),
      },
    });
    const root = document.createElement('div');
    root.innerHTML = '<span data-extension-version hidden></span>';
    applyExtensionVersionLabels(root, 'Version 2.3.1');
    const el = root.querySelector('[data-extension-version]') as HTMLElement;
    expect(el.hidden).toBe(false);
    expect(el.textContent).toBe('v2.3.1');
    expect(el.getAttribute('aria-label')).toBe('Version 2.3.1');
  });
});
