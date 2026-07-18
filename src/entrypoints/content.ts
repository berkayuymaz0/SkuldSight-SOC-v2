// Ziyaret edilen HTTPS sayfalarına enjekte edilen içerik scriptinin WXT giriş noktası.
// Sayfa üzerinde IoC taraması, highlight chip ve panel davranışını bootstrap üzerinden başlatır.

export default defineContentScript({
  matches: ['https://*/*'],
  runAt: 'document_idle',
  allFrames: true,
  // Sayfa yüklendikten sonra içerik scripti kurulumunu dinamik olarak başlatır.
  async main() {
    const { initContent } = await import('@/content/bootstrap');
    await initContent();
  },
});
