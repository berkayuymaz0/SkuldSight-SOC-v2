// Popup veya panel HTML'indeki data-i18n özniteliklerini seçilen dile çevirir.

import type { ApplyI18nOptions, TranslateFn } from './fields';

export function applyI18n(
  root: ParentNode | Document | null | undefined,
  translate: TranslateFn | undefined,
  opts?: ApplyI18nOptions,
): void {
  const doc = root ?? (typeof document !== 'undefined' ? document : null);
  const options = opts ?? {};
  if (!doc || typeof translate !== 'function') {
    return;
  }
  doc.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key) {
      el.textContent = translate(key);
    }
  });
  doc.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (
      key &&
      (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)
    ) {
      el.placeholder = translate(key);
    }
  });
  doc.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const key = el.getAttribute('data-i18n-title');
    if (key && 'title' in el) {
      (el as HTMLElement).title = translate(key);
    }
  });
  doc.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
    const key = el.getAttribute('data-i18n-aria-label');
    if (key) {
      el.setAttribute('aria-label', translate(key));
    }
  });
  if (options.titleKey && doc instanceof Document && doc.title !== undefined) {
    const parts = [translate(options.titleKey)];
    if (options.titleSuffixKey) {
      parts.push(translate(options.titleSuffixKey));
    }
    doc.title = parts.filter(Boolean).join(options.titleJoiner ?? ' — ');
  }
}
