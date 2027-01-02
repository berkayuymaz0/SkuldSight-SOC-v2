// Ziyaret edilen HTTPS sayfalarına enjekte edilen içerik scriptinin WXT giriş noktası.
// Sayfa üzerinde IoC taraması, highlight chip ve panel davranışını bootstrap üzerinden başlatır.

export default defineContentScript({
  matches: ['https://*/*'],
  runAt: 'document_idle',
  allFrames: true,
  // Sayfa yüklendikten sonra içerik scripti kurulumunu dinamik olarak başlatır.
  async main() {
    try {
      const { initContent } = await import('@/content/bootstrap');
      await initContent();
    } catch (err) {
      console.error('[SkuldSight:content:boot]', err);
    }
  },
});
