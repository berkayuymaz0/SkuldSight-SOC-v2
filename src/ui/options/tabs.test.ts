// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { confirmDiscard } = vi.hoisted(() => ({ confirmDiscard: vi.fn() }));

vi.mock('./form-dirty', () => ({ confirmDiscardUnsavedChanges: confirmDiscard }));
vi.mock('./integration-status', () => ({ updateIntegrationTabBadge: vi.fn() }));
vi.mock('./integrations/enabled', () => ({ optionsIntegrationTabIds: () => ['vt', 'abuse'] }));
vi.mock('@/shared/storage-gateway', () => ({
  storageGet: vi.fn(async () => ({})),
  storageSet: vi.fn(async () => undefined),
}));

import { bindOptionsTabs, getActiveOptionsTab, setActiveOptionsTab } from './tabs';

const TABS = ['analytics', 'integrations', 'general', 'copy-summary', 'siem', 'page-badges', 'news-sources', 'notes', 'data'];

function tab(id: string): HTMLButtonElement {
  return document.querySelector<HTMLButtonElement>(`[data-tab="${id}"]`)!;
}

async function press(from: string, key: string): Promise<void> {
  tab(from).focus();
  tab(from).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  await vi.waitFor(() => expect(confirmDiscard).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('options tab keyboard', () => {
  beforeEach(() => {
    document.body.innerHTML = `<nav class="options-tab-nav" role="tablist">${TABS.map(
      (id) => `<button type="button" class="options-tab" role="tab" data-tab="${id}"></button>`,
    ).join('')}</nav>${TABS.map((id) => `<div id="panel-${id}"></div>`).join('')}`;
    confirmDiscard.mockReset().mockResolvedValue(true);
    bindOptionsTabs();
    setActiveOptionsTab('general', false);
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('keeps only the selected tab in the tab order', () => {
    expect(TABS.filter((id) => tab(id).tabIndex === 0)).toEqual(['general']);
  });

  it.each([
    ['ArrowDown', 'copy-summary'],
    ['ArrowRight', 'copy-summary'],
    ['ArrowUp', 'integrations'],
    ['ArrowLeft', 'integrations'],
    ['Home', 'analytics'],
    ['End', 'data'],
  ])('%s moves selection and focus to %s', async (key, expected) => {
    await press('general', key);
    expect(getActiveOptionsTab()).toBe(expected);
    expect(document.activeElement).toBe(tab(expected));
    expect(document.getElementById(`panel-${expected}`)!.hidden).toBe(false);
  });

  it('leaves focus on the selected tab when leaving unsaved changes is cancelled', async () => {
    confirmDiscard.mockResolvedValue(false);
    await press('general', 'ArrowDown');
    expect(getActiveOptionsTab()).toBe('general');
    expect(document.activeElement).toBe(tab('general'));
  });
});
