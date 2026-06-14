// Ziyaret edilen HTTPS sayfalarına enjekte edilen içerik scriptinin WXT giriş noktası.
// Sayfa üzerinde IoC taraması, badge ve panel davranışını bootstrap modülü üzerinden başlatır.

export default defineContentScript({
  matches: ['https://*/*'],
  runAt: 'document_idle',
  // Sayfa yüklendikten sonra içerik scripti kurulumunu dinamik olarak başlatır.
  async main() {
    const { initContent } = await import('@/content/bootstrap');
    await initContent();
  },
});
