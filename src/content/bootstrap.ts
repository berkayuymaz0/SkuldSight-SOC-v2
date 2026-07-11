// Content script'in lazy giriş noktası; ana tarama ve observer döngüsünü başlatır.

/** Uzantı content script'i yüklendiğinde IoC highlight ve panel akışını devreye alır. */
export async function initContent(): Promise<void> {
  const { startContentScripts } = await import('@/content/index');
  await startContentScripts();
}
