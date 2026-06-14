// Options sayfası giriş noktası; mount modülünü lazy yükleyerek başlatır.

export { mountOptions } from './mount';

/** Ayarlar sayfasını açılışta mount eder. */
export async function initOptions(): Promise<void> {
  const { mountOptions } = await import('./mount');
  await mountOptions();
}
