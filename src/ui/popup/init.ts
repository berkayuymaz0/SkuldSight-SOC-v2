// Popup giriş noktası — mount modülünü yükleyerek arayüz kurulumunu başlatır.

/** Popup DOM ref'leri, dinleyiciler ve ilk UI durumunu ayağa kaldırır. */
export async function initPopup(): Promise<void> {
  const { mountPopup } = await import('@/ui/popup/mount');
  await mountPopup();
}
