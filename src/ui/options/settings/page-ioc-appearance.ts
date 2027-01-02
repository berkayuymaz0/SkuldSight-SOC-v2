// Options — on-page IoC kinds / density / chip preferences.

import {
  DEFAULT_CONTENT_IOC_KINDS,
  normalizeContentIocChipMode,
  normalizeContentIocDensity,
  normalizeContentIocKinds,
  type ContentIocChipMode,
  type ContentIocDensity,
  type ContentIocKinds,
} from '@/shared/page-ioc/prefs';

function kindEl(id: string): HTMLInputElement | null {
  return document.getElementById(id) as HTMLInputElement | null;
}

function densityEl(): HTMLSelectElement | null {
  return document.getElementById('page-ioc-density') as HTMLSelectElement | null;
}

function chipEl(): HTMLSelectElement | null {
  return document.getElementById('page-ioc-chip') as HTMLSelectElement | null;
}

/** Hydrate detection & appearance controls from storage. */
export function setPageIocAppearanceFromStorage(opts: {
  kinds?: unknown;
  density?: unknown;
  chip?: unknown;
}): void {
  const kinds = normalizeContentIocKinds(opts.kinds);
  const ip = kindEl('page-ioc-kind-ip');
  const domain = kindEl('page-ioc-kind-domain');
  const url = kindEl('page-ioc-kind-url');
  const file = kindEl('page-ioc-kind-file');
  const cve = kindEl('page-ioc-kind-cve');
  if (ip) {
    ip.checked = kinds.ip;
  }
  if (domain) {
    domain.checked = kinds.domain;
  }
  if (url) {
    url.checked = kinds.url;
  }
  if (file) {
    file.checked = kinds.file;
  }
  if (cve) {
    cve.checked = kinds.cve;
  }
  const density = densityEl();
  if (density) {
    density.value = normalizeContentIocDensity(opts.density);
  }
  const chip = chipEl();
  if (chip) {
    chip.value = normalizeContentIocChipMode(opts.chip);
  }
}

/** Read detection & appearance payload for storageSet. */
export function getPageIocAppearancePayload(): {
  vtContentIocKinds: ContentIocKinds;
  vtContentIocDensity: ContentIocDensity;
  vtContentIocChip: ContentIocChipMode;
} {
  const kinds: ContentIocKinds = { ...DEFAULT_CONTENT_IOC_KINDS };
  const ip = kindEl('page-ioc-kind-ip');
  const domain = kindEl('page-ioc-kind-domain');
  const url = kindEl('page-ioc-kind-url');
  const file = kindEl('page-ioc-kind-file');
  const cve = kindEl('page-ioc-kind-cve');
  if (ip) {
    kinds.ip = ip.checked;
  }
  if (domain) {
    kinds.domain = domain.checked;
  }
  if (url) {
    kinds.url = url.checked;
  }
  if (file) {
    kinds.file = file.checked;
  }
  if (cve) {
    kinds.cve = cve.checked;
  }
  return {
    vtContentIocKinds: kinds,
    vtContentIocDensity: normalizeContentIocDensity(densityEl()?.value),
    vtContentIocChip: normalizeContentIocChipMode(chipEl()?.value),
  };
}

/** True when at least one indicator kind is enabled. */
export function hasAnyPageIocKindEnabled(): boolean {
  const kinds = getPageIocAppearancePayload().vtContentIocKinds;
  return Object.values(kinds).some(Boolean);
}

/** Disable appearance + lists controls when the master toggle is off. */
export function syncPageIocControlsEnabled(masterEnabled: boolean): void {
  const appearance = document.querySelector('.card-page-ioc-appearance');
  const lists = document.querySelector('.card-page-ioc-lists');
  for (const card of [appearance, lists]) {
    if (!(card instanceof HTMLElement)) {
      continue;
    }
    card.toggleAttribute('data-disabled', !masterEnabled);
    const controls = card.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>(
      'input, select, button',
    );
    for (const el of controls) {
      el.disabled = !masterEnabled;
    }
  }
}

/** Show/hide Highlight API + HTTPS requirement callout. */
export function syncPageIocRequirementCallout(): void {
  const el = document.getElementById('page-ioc-requirement-callout');
  if (!el) {
    return;
  }
  const supports =
    typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined';
  el.hidden = supports;
}

