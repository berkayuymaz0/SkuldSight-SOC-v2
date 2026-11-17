// Yüklü eklenti sürümü — manifest ile aynı kaynak.

export function getExtensionVersion(): string {
  try {
    const version = chrome.runtime?.getManifest?.()?.version;
    return typeof version === 'string' ? version.trim() : '';
  } catch {
    return '';
  }
}

/** Kısa gösterim (`v2.3.1`). */
export function formatExtensionVersion(version = getExtensionVersion()): string {
  if (!version) {
    return '';
  }
  return version.startsWith('v') ? version : `v${version}`;
}

/**
 * `[data-extension-version]` düğümlerine kısa sürüm yazar.
 * `accessibleLabel` verilirse title/aria-label olarak uygulanır.
 */
export function applyExtensionVersionLabels(
  root: ParentNode = document,
  accessibleLabel?: string,
): void {
  const label = formatExtensionVersion();
  root.querySelectorAll<HTMLElement>('[data-extension-version]').forEach((el) => {
    if (!label) {
      el.hidden = true;
      el.textContent = '';
      el.removeAttribute('title');
      el.removeAttribute('aria-label');
      return;
    }
    el.hidden = false;
    el.textContent = label;
    if (accessibleLabel) {
      el.setAttribute('title', accessibleLabel);
      el.setAttribute('aria-label', accessibleLabel);
    }
  });
}
