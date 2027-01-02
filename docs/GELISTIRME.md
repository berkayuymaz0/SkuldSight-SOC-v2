# Geliştirme Rehberi

## Gereksinimler

| Araç | Minimum sürüm |
|------|---------------|
| Node.js | 18+ |
| npm | 9+ |
| Google Chrome | 102+ (MV3 side panel desteği) |

## İlk kurulum

```bash
npm ci
```

`postinstall` hook'u `wxt prepare` çalıştırır ve `.wxt/` altında tip tanımlarını üretir.

## npm script'leri

| Komut | Açıklama |
|-------|----------|
| `npm run dev` | WXT dev server + HMR → `.output/chrome-mv3-dev/` |
| `npm run build` | Production build → `.output/chrome-mv3/` |
| `npm run zip` | Chrome Web Store için `.zip` paketi |
| `npm test` | Vitest unit testleri (`src/**/*.test.ts(x)`) |
| `npm run test:coverage` | Coverage raporu (`core/` + seçili `services/` modülleri) |
| `npm run test:watch` | Vitest watch modu |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint (`src/`) |
| `npm run lint:css` | Stylelint (`public/styles/`) |
| `npm run sync:html` | `popup/index.html` → `sidepanel.html` senkronu |
| `npm run fitness` | Mimari fence’ler (`chrome-core`, `layer-imports`, `ui-flat-peers`, `catalog-drift`) |

`npm run fitness` alt script’leri **ripgrep** (`rg`) kullanır — macOS: `brew install ripgrep`; CI: `apt` ile kurulur. Kaynak: [`package.json`](../package.json) · kurallar: [MODUL_SINIRLARI.md](./MODUL_SINIRLARI.md#fitness-ci).

## Chrome'a yükleme

### Development

```bash
npm run dev
```

`npm run dev` şunları yapar:

1. Vite dev server'ı başlatır (varsayılan: `http://localhost:3000`)
2. Eklentiyi `.output/chrome-mv3-dev/` altına derler
3. [`web-ext.config.ts`](../web-ext.config.ts) ile **ayrı bir Chrome penceresi** açar ve eklentiyi yükler

Popup/options JS HMR için `localhost:3000` üzerinden gelir — terminal açık kalmalı.

HMR aktifken kaynak değişiklikleri otomatik yenilenir; bazı MV3 değişikliklerinde extension'ı yeniden yüklemeniz gerekebilir (`chrome://extensions` → Reload veya `Alt+R`).

**Kendi Chrome profilinizde manuel yükleme** (web-ext kullanmak istemiyorsanız): [`web-ext.config.ts`](../web-ext.config.ts) içinde `disabled: true` ayarlayın, sonra `chrome://extensions` → Load unpacked → `.output/chrome-mv3-dev/`.

### Production

```bash
npm run build
```

Load unpacked hedefi: `.output/chrome-mv3/`

## Dev yapılandırması

Repoda dev deneyimini tutarlı tutan iki config dosyası vardır. `npm ci` sonrası `npm run dev` ile otomatik devreye girer; ekstra kurulum gerekmez.

### Dosya özeti

| Dosya | Amaç |
|-------|------|
| [`web-ext.config.ts`](../web-ext.config.ts) | Dev Chrome penceresi ve kalıcı profil |
| [`wxt.config.ts`](../wxt.config.ts) | WXT manifest, CSP, dev content script CSS |

### `web-ext.config.ts` — kalıcı dev Chrome profili

Sayfa içi IOC işaretleri yalnızca HTTPS sayfalarda görünür. Ayarlar → On-page IOC
bölümünde ana anahtar açık, Hover scan chip seçimi `hover` olmalıdır. İkon IOC'nin
üzerine fareyle gelince gösterilir. Dev sunucusu yeniden başlatıldıktan sonra
açık HTTPS sekmelerini yenileyin.

`node scripts/content-dev-smoke.mjs` temiz profilde dev content script kaydını,
CSS'i, mavi işaretlemeyi, hover ikonunu ve panel açılmasını test eder. Çıktısı
`.output/content-dev-smoke/`, WXT ara dosyaları `.wxt/content-dev-smoke/` altındadır;
açık `npm run dev` oturumunun dosyalarının üzerine yazmaz. Aynı standart çıktı
diziniyle iki dev sunucusu çalıştırmayın: son derleme kapanmış sunucunun HMR
portuna bağlı kalabilir ve content script kaydı oluşmayabilir.

`node scripts/ui-runtime-smoke.mjs` derlenmiş eklentiyi gerçek Chrome'da dener (önce `npm run build`).
Sayfa içi düğme ve panel kapalı shadow root içindedir; sayfa seçicileri onları göremez, betikler
`scripts/lib/closed-ui.mjs` kullanmalıdır.

| Komut | Ne dener |
|-------|----------|
| `npm run smoke:ui` | Derlenmiş eklentinin arayüzü (popup, yan panel, sayfa, ayarlar) |
| `npm run smoke:security` | Betikle yapılan tıklama ve boyutlandırma engelleniyor mu, sayfa betiği depoyu okuyabiliyor mu |
| `npm run smoke:dev` | Dev content script kaydı ve CSS |

İlk ikisi CI'da derlemeden sonra çalışır; önce `npm run build` ister.

WXT 0.21 için otomatik tarayıcı açma `web-ext` geliştirme bağımlılığıyla sağlanır.
Terminal yalnızca `Load ... as an unpacked extension manually` yazıyorsa
`npm install` ile repodaki geliştirme bağımlılıklarını kurun. `minimatch` override'ı
yalnızca 10+ sürümlerine uygulanır; web-ext'in kullandığı 3.x API'si korunmalıdır.

`web-ext@10.8.0` zincirinde `addons-linter → deepmerge@4.3.1` nedeniyle npm audit
dört düşük seviye kayıt bildirir. Bunlar geliştirme araçlarıdır; extension runtime
paketine dahil edilmez. Güncel deepmerge sürümünde düzeltme bulunmadığından
önerilen eski web-ext/WXT sürümlerine force downgrade uygulanmadı.

WXT varsayılan olarak geçici bir Chrome profili açar; `npm run dev` her çalıştığında `chrome.storage.local` (API key, geçmiş, ayarlar) silinir.

Bu projede profil `.wxt/chrome-profile/` altında kalıcı tutulur:

```typescript
keepProfileChanges: true,
chromiumProfile: resolve('.wxt/chrome-profile'),
```

- Profil klasörü ilk çalıştırmada `mkdirSync` ile oluşturulur.
- `.wxt/` zaten `.gitignore` içinde — profil repoya gitmez.
- Dev Chrome, günlük kullandığınız Chrome profilinden **ayrı** bir penceredir.
- Profili sıfırlamak için `.wxt/chrome-profile/` klasörünü silin.

#### Dev CSP (HMR + Vite CSS)

`build:manifestGenerated` hook'u `command === 'serve'` iken:
- `connect-src`'a WXT HMR websocket/origin ekler
- `style-src`'a `'unsafe-inline'` ekler (Vite CSS injection; production CSP değişmez)

Production build'de content script CSS manifest `content_scripts` üzerinden yüklenir:

`styles/tokens.css`, `styles/content.css`

Dev modda WXT MV3, content script'i manifest'e yazmak yerine `chrome.scripting.registerContentScripts` ile kaydeder. `build:manifestGenerated` hook'undaki CSS ataması bu yüzden dev'de **otomatik uygulanmaz**.

Çözüm: `server:started` hook'u `reloadContentScript` çağrılarına aynı CSS dosyalarını ekler. `CONTENT_SCRIPT_CSS` sabiti production ve dev için tek kaynak olarak kullanılır.

Sayfa üzerinde IoC highlight'ları dev'de görünmüyorsa: `npm run dev` yeniden başlatın ve test HTTPS sekmesini yenileyin.

#### Extension sayfaları CSP (HMR)

`build:manifestGenerated` içinde `command === 'serve'` olduğunda `connect-src`'e dev sunucusunun `ws://` ve `http://` origin'leri eklenir. Production build CSP'si değişmez. Detay: [GUVENLIK.md](./GUVENLIK.md#dev-modu-npm-run-dev).

### Dev vs production farkları

| Konu | Dev (`npm run dev`) | Production (`npm run build`) |
|------|---------------------|------------------------------|
| Çıktı klasörü | `.output/chrome-mv3-dev/` | `.output/chrome-mv3/` |
| Content script kaydı | `scripting` API (HMR) | Manifest `content_scripts` |
| Popup/options JS | `localhost:3000` (HMR) | Bundle içinde |
| Depolama | Dev Chrome profili | Yüklendiği profile bağlı |
| Eklenti ID | Dev build ID | Production build ID |

Dev ve production eklentileri farklı ID'lere sahiptir; depolama paylaşılmaz.

## TypeScript ve alias

- `tsconfig.json` → `.wxt/tsconfig.json` genişletir
- Path alias: `@` → `src/` (ör. `@/services/scan`)
- Strict mod: `noUncheckedIndexedAccess` etkin

## Test altyapısı

Vitest yapılandırması: [`vitest.config.ts`](../vitest.config.ts)

Mevcut test dosyaları:

| Dosya | Kapsam |
|-------|--------|
| `src/core/ioc/detect.test.ts` | IoC tespiti, private IP guard |
| `src/core/scoring/engine.test.ts` | Heimdall scoring engine |
| `src/core/schemas/scan-result.test.ts` | Scan result Zod şeması |
| `src/messaging/sender-guards.test.ts` | Mesaj trust matrisi, port allowlist |
| `src/shared/presets.test.ts` | Scan preset normalizasyonu |
| `src/shared/summary/summary.test.ts` | Özet satırı üretimi |
| `src/services/rate-limiter/registry.test.ts` | Rate limiter registry |
| `src/services/scan/orchestrator.test.ts` | Scan orchestrator (mock VT/Abuse) |
| `src/services/integrations/vt/parse/stats.test.ts` | VT stats ayrıştırma |
| `src/services/integrations/vt/parse/relationships.test.ts` | VT relationship preview |
| `src/services/integrations/urlscan/*.test.ts` | URLScan lookup / parse / screenshot |
| `src/ui/popup/result/threat/render-urlscan.test.ts` | URLScan sonuç kartı görünürlük |

PR öncesi minimum doğrulama:

```bash
npm test && npm run typecheck && npm run build
```

İsteğe bağlı coverage kontrolü:

```bash
npm run test:coverage
```

## WXT entrypoint'leri

WXT, `src/entrypoints/` altındaki dosyaları otomatik manifest girdilerine dönüştürür:

| Entrypoint | Çıktı |
|------------|-------|
| `background.ts` | Service worker |
| `content.ts` | Content script (`https://*/*`) |
| `popup/index.html` | Toolbar popup |
| `sidepanel.html` | Side panel |
| `options/index.html` | Options sayfası (tab'da açılır) |

Manifest ve dev hook'ları [`wxt.config.ts`](../wxt.config.ts) ve [`web-ext.config.ts`](../web-ext.config.ts) içinde tanımlıdır. Özet: [GELISTIRME.md](./GELISTIRME.md#dev-yapılandırması).

## Statik asset'ler

`public/` dizini build çıktısına kopyalanır:

- `public/icons/` — Extension ikonları
- `public/styles/` — Popup, options, content CSS
- `public/pixel/`, `public/brand/` — Görsel asset'ler

Content script CSS:

- **Production:** manifest hook (`build:manifestGenerated`) → `styles/tokens.css`, `styles/content.css`
- **Dev:** aynı dosyalar `server:started` hook ile `scripting` API kaydına eklenir (bkz. [Dev yapılandırması](#dev-yapılandırması))

Tema attribute'u: `data-vt-theme` (extension sayfalarında `data-theme`).

## CSS katmanları

Stiller `public/styles/` altında katmanlıdır. Her extension sayfası CSS'i `<link rel="stylesheet" href="..." wxt-ignore />` ile yükler (`wxt-ignore`: WXT'in statik dosyaları bundle etmemesi için).

### Yükleme sırası

**Popup / side panel** (`src/entrypoints/popup/index.html` — side panel otomatik senkron):

1. `tokens.css` → `base.css`
2. `shared/` — `surface-tokens`, `soc-tokens`, `states`, `utilities`, `buttons`, `forms`, `segments`, `toast`, `theme-light`, `theme` (son: palet, düğme ve alanlar)
3. `popup/` — `base`, `shell`, `scan`, `feeds`, `result/card`, `result/threat`, `result/details`
4. Ayrı bir light tema dosyası yoktur; dosyalar yalnız `shared/theme.css` tokenlarını okur

**Options** (`src/entrypoints/options/index.html`):

1. `tokens.css` → `base.css`
2. Aynı `shared/` dosyaları (popup ile aynı sıra) + `shared/status-badges.css`
3. `options/` — `base`, `settings`, `tabs`, `modals`, `copy-summary`
4. Ayrı bir light tema dosyası yoktur; dosyalar yalnız `shared/theme.css` tokenlarını okur

Dashboard (React island) stilleri Vite ile bundle edilir: `src/ui/options/dashboard/dashboard.css` (Tailwind v4, `tw:` prefix, preflight kapalı). Dev CSP’ye `style-src 'unsafe-inline'` yalnızca `wxt serve` sırasında eklenir.

**Content script** (`tokens.css` + `content.css`; dev/prod yükleme yolu: [Dev yapılandırması](#dev-yapılandırması)). Tema attribute'u: `data-vt-theme` (extension sayfalarında `data-theme`).

### Token hiyerarşisi

| Katman | Dosya | Örnek değişkenler |
|--------|-------|-------------------|
| Marka primitifleri | `tokens.css` | `--vt-*`, `--type-label-size` (content script ile paylaşılan tipografi) |
| Semantik alias | `shared/surface-tokens.css` | `--bg`, `--text`, `--border`, `--radius-lg` |
| SOC yüzey paleti | `shared/soc-tokens.css` | `--soc-accent`, `--soc-edge`, `--soc-bg` (popup + options ortak) |
| Durum stilleri | `shared/states.css` | `.ui-error`, `.ui-hint`, `.ui-empty` (+ `.error`, `.recent-empty` alias'ları) |
| Yüzey primitifi | `shared/utilities.css` | `.ui-surface` / `.soc-surface`, `.ui-label`, `.glass` |
| Light tema | `shared/theme-light.css` | `html[data-theme="light"]` token + ortak bileşen override'ları (`.btn-primary`, toast) |
| Palet (popup, yan panel, options) | `shared/theme.css` | `--panel`, `--inset`, `--on-accent`, `--accent-soft` … (koyu + açık); renk yalnız durum taşır |

`popup/base.css` artık yalnızca popup'a özgü layout değişkenlerini tutar (`--pixel-size` vb.); `--soc-*` tokenları `soc-tokens.css`'e taşınmıştır.

### Paylaşılan UI yardımcıları (TypeScript)

| Modül | Rol |
|-------|-----|
| `src/shared/ui-icons.ts` | SVG ikon fabrikası; `data-ui-icon` yer tutucularını `hydrateUiIcons()` ile doldurur; content hover chip ikonları (`createContentBadgeIcon`) |
| `src/shared/ui-toast.ts` | Ortak `showUiToast()` — popup inline `.copy-toast` ve options köşe `.toast` |
| `src/shared/summary/dom-i18n.ts` | `applyI18n()` — `data-i18n`, `data-i18n-aria-label`, placeholder, title |

Popup mount (`ui/popup/mount.ts`) açılışta `hydrateUiIcons()` çağırır. Yeni ikon eklerken `ui-icons.ts` içindeki `ICON_PATHS` kaydını güncelleyin; HTML'de inline SVG yerine `data-ui-icon="…"` kullanın.

### Side panel senkronu

CSS linkleri yalnızca `popup/index.html` içinde tutulur. `npm run sync:html` (dev/build öncesi otomatik) popup HTML'ini `sidepanel.html`'e kopyalar; yalnızca `data-surface="sidepanel"` ve script yolu farklıdır.

### CSS lint

```bash
npm run lint:css
```

Stylelint yapılandırması: [`.stylelintrc.json`](../.stylelintrc.json)

## Yayın (release)

```bash
npm run build
npm run zip
```

Zip çıktısı WXT tarafından `.output/` altında üretilir. Release öncesi [GUVENLIK.md](./GUVENLIK.md) smoke test checklist'ini uygulayın.

## Sık karşılaşılan sorunlar

| Sorun | Çözüm |
|-------|-------|
| `@/` import hatası | `npm ci` ile `wxt prepare` çalıştığından emin olun |
| Service worker güncellenmiyor | Extension'ı `chrome://extensions`'dan Reload edin veya `Alt+R` |
| Dev'de ayarlar / geçmiş her seferinde sıfırlanıyor | [`web-ext.config.ts`](../web-ext.config.ts) mevcut mu; `.wxt/chrome-profile/` silinmemiş mi |
| Dev'de sayfa IoC highlight yok (build'de çalışıyor) | `npm run dev` yeniden başlatın; HTTPS sekmesini yenileyin; [Dev yapılandırması](#dev-yapılandırması) |
| Content highlight görünmüyor (genel) | Options'ta on-page IoC etkin mi (`vtContentIocBadges`); kinds/list gate; sayfa HTTPS mi; Chrome 105+ / `CSS.highlights` mi; iframe ise `all_frames` build yüklü mü |
| Whitelist boşken hiçbir sayfada highlight yok | Beklenen: whitelist + boş liste = hepsi bloklu; kural ekleyin veya blacklist'e geçin |
| `ENOENT: .wxt/chrome-profile/chrome-out.log` | `web-ext.config.ts` içinde profil klasörü oluşturuluyor; `npm run dev` tekrar deneyin |
| Ayarlar reload sonrası `ws://localhost:3000` CSP hatası | Dev modunda beklenen WXT HMR davranışı; `wxt.config.ts` hook'u dev-only `connect-src` ekler — `npm run dev` ile yeniden başlatın |
| Port 3000 kullanımda | Başka `npm run dev` sürecini kapatın veya WXT otomatik 3001+ seçer — CSP hook sunucu origin'ini build sırasında kullanır |

## İlgili dokümanlar

- Mimari: [MIMARI.md](./MIMARI.md)
- Katkı süreci: [KATKI.md](./KATKI.md)
- Güvenlik testleri: [GUVENLIK.md](./GUVENLIK.md)
