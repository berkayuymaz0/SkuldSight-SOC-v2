// Options — on-page IoC blacklist/whitelist tag editor.

import {
  isUsablePageRule,
  normalizeContentIocListMode,
  parsePageListRules,
  serializePageListRules,
  splitPageRules,
  type ContentIocListMode,
} from '@/shared/page-ioc/gate';
import { showToast, t } from './shared';

const blacklistRules: string[] = [];
const whitelistRules: string[] = [];
let listMode: ContentIocListMode = 'blacklist';
let bound = false;

function activeRules(): string[] {
  return listMode === 'whitelist' ? whitelistRules : blacklistRules;
}

function els() {
  return {
    modeBlacklist: document.getElementById('page-ioc-mode-blacklist') as HTMLInputElement | null,
    modeWhitelist: document.getElementById('page-ioc-mode-whitelist') as HTMLInputElement | null,
    title: document.getElementById('title-page-ioc-lists'),
    sub: document.getElementById('page-ioc-lists-sub'),
    hint: document.getElementById('page-ioc-lists-hint'),
    empty: document.getElementById('page-ioc-lists-empty'),
    input: document.getElementById('page-ioc-rule-input') as HTMLInputElement | null,
    addBtn: document.getElementById('page-ioc-rule-add') as HTMLButtonElement | null,
    tags: document.getElementById('page-ioc-tags'),
    hiddenBlacklist: document.getElementById('page-ioc-blacklist-value') as HTMLInputElement | null,
    hiddenWhitelist: document.getElementById('page-ioc-whitelist-value') as HTMLInputElement | null,
    hiddenMode: document.getElementById('page-ioc-list-mode-value') as HTMLInputElement | null,
    form: document.getElementById('page-badges-form') as HTMLFormElement | null,
  };
}

function syncHiddenFields(): void {
  const e = els();
  if (e.hiddenBlacklist) {
    e.hiddenBlacklist.value = serializePageListRules(blacklistRules);
  }
  if (e.hiddenWhitelist) {
    e.hiddenWhitelist.value = serializePageListRules(whitelistRules);
  }
  if (e.hiddenMode) {
    e.hiddenMode.value = listMode;
  }
}

function markFormDirty(): void {
  syncHiddenFields();
  const form = els().form;
  if (!form) {
    return;
  }
  form.dispatchEvent(new Event('input', { bubbles: true }));
}

function updateCopy(): void {
  const e = els();
  if (listMode === 'whitelist') {
    if (e.title) {
      e.title.textContent = t('optWhitelistTitle');
    }
    if (e.sub) {
      e.sub.textContent = t('optWhitelistSub');
    }
    if (e.hint) {
      e.hint.textContent = t('optWhitelistHint');
    }
    if (e.input) {
      e.input.placeholder = t('optPageIocRulePlaceholder');
    }
    if (e.empty) {
      e.empty.textContent = t('optWhitelistEmpty');
      e.empty.hidden = whitelistRules.length > 0;
    }
  } else {
    if (e.title) {
      e.title.textContent = t('optBlacklistTitle');
    }
    if (e.sub) {
      e.sub.textContent = t('optBlacklistSub');
    }
    if (e.hint) {
      e.hint.textContent = t('optBlacklistHint');
    }
    if (e.input) {
      e.input.placeholder = t('optPageIocRulePlaceholder');
    }
    if (e.empty) {
      e.empty.textContent = t('optBlacklistEmpty');
      e.empty.hidden = blacklistRules.length > 0;
    }
  }
  if (e.modeBlacklist) {
    e.modeBlacklist.checked = listMode === 'blacklist';
  }
  if (e.modeWhitelist) {
    e.modeWhitelist.checked = listMode === 'whitelist';
  }
}

function renderTags(): void {
  const e = els();
  const host = e.tags;
  if (!host) {
    return;
  }
  host.replaceChildren();
  const rules = activeRules();
  const master = document.getElementById('content-ioc-badges') as HTMLInputElement | null;
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i]!;
    const tag = document.createElement('span');
    tag.className = 'page-ioc-tag';
    tag.setAttribute('data-rule', rule);

    const label = document.createElement('span');
    label.className = 'page-ioc-tag-label';
    label.textContent = rule;
    if (!isUsablePageRule(rule)) {
      tag.classList.add('is-invalid');
      label.title = t('pageIocRuleNeverMatches');
    }

    const remove = document.createElement('button');
    remove.type = 'button';
    // Rows drawn while highlighting is off stay as locked as the rest of the card.
    remove.disabled = master?.checked === false;
    remove.className = 'page-ioc-tag-remove';
    remove.setAttribute('aria-label', t('optPageIocRuleRemove'));
    remove.textContent = '×';
    remove.addEventListener('click', () => {
      removeRule(rule);
    });

    tag.appendChild(label);
    tag.appendChild(remove);
    host.appendChild(tag);
  }
  updateCopy();
  syncHiddenFields();
}

/** Adds every usable rule in the text; what cannot work stays in the box with the reason. */
function addRulesFromText(text: string): boolean {
  const { input } = els();
  const rules = activeRules();
  const invalid: string[] = [];
  let added = 0;
  const parts = splitPageRules(text);
  for (const part of parts) {
    const rule = part.toLowerCase();
    if (!isUsablePageRule(rule)) {
      invalid.push(part);
    } else if (!rules.includes(rule)) {
      rules.push(rule);
      added += 1;
    }
  }
  if (input) {
    input.value = invalid.join(', ');
    input.removeAttribute('aria-invalid');
    if (invalid.length) {
      input.setAttribute('aria-invalid', 'true');
    }
  }
  if (added) {
    renderTags();
  }
  if (added || invalid.length) {
    markFormDirty();
  }
  if (invalid.length) {
    showToast(t('toastPageIocRuleInvalid', { rule: invalid[0]!.slice(0, 60) }), 'warn');
  } else if (!parts.length) {
    showToast(t('toastPageIocRuleEmpty'), 'warn');
  } else if (!added) {
    showToast(t('toastPageIocRuleDuplicate'), 'warn');
  }
  return !invalid.length;
}

/** Before saving: a rule typed but not added counts too. False when it cannot be used. */
export function commitPendingPageRule(): boolean {
  const { input } = els();
  if (!input?.value.trim()) {
    return true;
  }
  const ok = addRulesFromText(input.value);
  if (!ok) {
    input.focus();
  }
  return ok;
}

function removeRule(rule: string): void {
  const rules = activeRules();
  const idx = rules.indexOf(rule);
  if (idx < 0) {
    return;
  }
  rules.splice(idx, 1);
  renderTags();
  markFormDirty();
}

function setMode(next: ContentIocListMode): void {
  if (listMode === next) {
    return;
  }
  listMode = next;
  renderTags();
  markFormDirty();
}

function tryAddFromInput(): void {
  const { input } = els();
  if (input) {
    addRulesFromText(input.value);
    input.focus();
  }
}

function revertListsFromHiddenFields(): void {
  const e = els();
  listMode = normalizeContentIocListMode(e.hiddenMode?.value);
  blacklistRules.length = 0;
  blacklistRules.push(...parsePageListRules(e.hiddenBlacklist?.value));
  whitelistRules.length = 0;
  whitelistRules.push(...parsePageListRules(e.hiddenWhitelist?.value));
  renderTags();
}

/** Bind mode toggle + tag editor once. */
export function initPageIocListsUi(): void {
  if (bound) {
    return;
  }
  bound = true;
  const e = els();
  e.modeBlacklist?.addEventListener('change', () => {
    if (e.modeBlacklist?.checked) {
      setMode('blacklist');
    }
  });
  e.modeWhitelist?.addEventListener('change', () => {
    if (e.modeWhitelist?.checked) {
      setMode('whitelist');
    }
  });
  e.addBtn?.addEventListener('click', () => {
    tryAddFromInput();
  });
  e.input?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      tryAddFromInput();
    }
  });
  e.input?.addEventListener('input', () => e.input?.removeAttribute('aria-invalid'));
  e.input?.addEventListener('paste', (ev) => {
    const text = ev.clipboardData?.getData('text') ?? '';
    // A one-line box would join the lines into a single broken rule.
    if (/[\r\n]/.test(text.trim())) {
      ev.preventDefault();
      addRulesFromText(text);
    }
  });
  e.form?.addEventListener('page-ioc-lists-revert', () => {
    revertListsFromHiddenFields();
  });
  renderTags();
}

/** Hydrate editor from storage values. */
export function setPageIocListsFromStorage(opts: {
  mode?: unknown;
  blacklist?: unknown;
  whitelist?: unknown;
}): void {
  listMode = normalizeContentIocListMode(opts.mode);
  blacklistRules.length = 0;
  blacklistRules.push(...parsePageListRules(opts.blacklist));
  whitelistRules.length = 0;
  whitelistRules.push(...parsePageListRules(opts.whitelist));
  renderTags();
}

/** Payload for storageSet on form save. */
export function getPageIocListPayload(): {
  vtContentIocListMode: ContentIocListMode;
  vtDomainBadgeBlacklist: string;
  vtDomainBadgeWhitelist: string;
} {
  syncHiddenFields();
  return {
    vtContentIocListMode: listMode,
    vtDomainBadgeBlacklist: serializePageListRules(blacklistRules),
    vtDomainBadgeWhitelist: serializePageListRules(whitelistRules),
  };
}

/** Refresh visible copy after language change. */
export function refreshPageIocListsI18n(): void {
  updateCopy();
  const e = els();
  if (e.addBtn) {
    e.addBtn.textContent = t('optPageIocRuleAdd');
  }
  const modeGroup = document.querySelector('.page-ioc-mode-toggle');
  if (modeGroup instanceof HTMLElement) {
    modeGroup.setAttribute('aria-label', t('optPageIocListModeAria'));
  }
  renderTags();
}
