// Content script'in lazy giriş noktası; ana tarama ve observer döngüsünü başlatır.

/** Skip empty / about: / tiny ad frames to limit all_frames cost. */
function shouldRunInThisFrame(): boolean {
  try {
    const href = String(location.href || '');
    if (!href || href === 'about:blank' || href.startsWith('about:')) {
      return false;
    }
    if (window.innerWidth > 0 && window.innerHeight > 0) {
      if (window.innerWidth < 8 && window.innerHeight < 8) {
        return false;
      }
    }
  } catch {
    return false;
  }
  return true;
}

/** Uzantı content script'i yüklendiğinde IoC highlight ve panel akışını devreye alır. */
export async function initContent(): Promise<void> {
  if (!shouldRunInThisFrame()) {
    return;
  }
  const { startContentScripts } = await import('@/content/index');
  await startContentScripts();
}
