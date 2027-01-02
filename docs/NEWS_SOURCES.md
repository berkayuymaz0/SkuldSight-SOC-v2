# News Sources Catalog

Onaylı RSS haber kaynakları `src/shared/news-sources.ts` içinde tanımlıdır. Kullanıcı Options → **News sources** sekmesinden yalnızca bu katalogdaki kaynakları etkinleştirip devre dışı bırakabilir; serbest URL girişi yoktur.

## Güvenlik modeli

- Feed çekimi yalnızca **background service worker** üzerinden yapılır.
- Fetch öncesi URL, katalog ile eşleştirilir (`assertCatalogFeedUrl`).
- `host_permissions` ve CSP `connect-src` yalnızca katalog host'larını içerir; wildcard eklenmez.
- RSS yanıt boyutu `NEWS_MAX_RESPONSE_BYTES` (2 MB, `cache.ts`) ile sınırlıdır.
- Fetch timeout: `NEWS_FETCH_TIMEOUT_MS` (12 s).
- Parse limit: `NEWS_MAX_ITEMS_PER_FEED` (8) → merge `NEWS_MAX_ITEMS_PER_SOURCE` (8), toplam `NEWS_MAX_ITEMS` (120).
- Chrome haber bildirimlerini tetikleyen auto-refresh alarmı saatte bir çalışır
  (`NEWS_AUTO_REFRESH_INTERVAL_MINUTES = 60`). Haber önbelleğinin 10 dakikalık TTL'i
  manuel yenileme ve popup yükleme davranışı için ayrı tutulur. Otomatik yolda tazelik
  ve bildirim eşiği `60 dk − NEWS_AUTO_REFRESH_SLACK_MS (5 dk)`'dir: fetchedAt alarm
  tikinden birkaç ms sonra yazıldığı için tam 60 dk eşiği her ikinci tiki atlatıyordu.
- Kaynaklar `NEWS_FEED_FETCH_CONCURRENCY` (3) genişliğinde bir havuzla çekilir; yavaş bir
  kaynak diğerlerini dalga sonuna kadar bekletmez.
- Parse regex'siz blok taraması ve doğrusal kök/yorum kontrolüyle yapılır (2 MB'lık bozuk
  yanıt SW'yi kilitlemez). Başlıklarda önce etiket sökülür sonra entity çözülür
  (`&lt;script&gt;` metin olarak kalır); açıklamalarda CDATA dışı XML katmanı önce çözülür
  (kaçışlı HTML işaretleme olarak temizlenir). Göreli bağlantılar feed URL'sine göre
  çözülür; yalnız http/https kabul edilir. UI tüm alanları `textContent` ile basar.

## Varsayılan etkin kaynaklar

| ID | Ad |
|----|-----|
| `bleepingcomputer` | BleepingComputer |
| `cyberscoop` | CyberScoop |
| `krebsonsecurity` | Krebs on Security |
| `securityweek` | SecurityWeek |
| `thehackernews` | The Hacker News |
| `usom` | USOM (government; JSON incident API, not RSS) |

## Opsiyonel katalog kaynakları (popüler vendor / araştırma)

| ID | Ad | Kategori |
|----|-----|----------|
| `talos` | Cisco Talos | Vendor |
| `sans-isc` | SANS ISC | Research |
| `malwarebytes` | Malwarebytes Labs | Vendor |
| `unit42` | Unit 42 | Vendor |
| `crowdstrike` | CrowdStrike | Vendor |
| `thedfirreport` | The DFIR Report | Research |
| `eset` | ESET WeLiveSecurity | Vendor |
| `rapid7` | Rapid7 | Vendor |
| `sentinel-labs` | SentinelLabs | Research |
| `proofpoint` | Proofpoint | Vendor |

## Non-RSS adapter

`kind: 'usom'` kaynakları RSS parse etmez; `siberguvenlik.gov.tr/api/incident/index` JSON indeksini News `FeedItem` satırlarına map eder (`src/services/feeds/news/usom-fetch.ts` + `usom-adapter.ts`). Kaynak başına üst sınır USOM için ~20 öğedir.
## Docx listesi — şu an eklenemeyen kaynaklar

RSS endpoint doğrulaması başarısız, HTML/403 döndü veya RSS olmayan kaynak:

| Kaynak adı | Neden eklenmedi |
|------------|-----------------|
| Huntress Blog | Chrome/extension UA → HTTP 403 (bot wall); UA override MV3’te yasaklı header |
| ReliaQuest Blog | RSS 404 |
| SonicWall News | Incapsula/WAF; HTML döndü |
| BlackBerry Blog | RSS yerine HTML sayfa |
| Bitdefender Blogs | RSS 404 |
| Cybereason Research | RSS 404 |
| Cyware | RSS 404 |
| Symantec Enterprise Blogs | RSS 404 |
| eSentire Blog | RSS 404 |
| Malpedia Library | RSS değil (kütüphane) |
| FortiGuard Labs | RSS 404 |
| Zscaler Blogs | RSS 404 |
| ThreatFabric Articles | RSS 404 |
| Security Joes Blog | 403 |
| CloudSEK Threat Intel | 403 |
| OSArmor Blog | RSS 404 |
| 금융보안원 (FSS) | RSS endpoint bulunamadı |
| Group-IB Blog | RSS 404 |
| vsociety | RSS doğrulanmadı |
| PoC in GitHub | RSS değil |
| Jamf Blog | RSS 404 |
| Google TAG | RSS 404 |
| AttackerKB Activity Feed | RSS doğrulanmadı |
| Inside Out Security | DNS/RSS yok |
| Logpoint Blog | RSS 404 |
| Trellix Research | Timeout / RSS yok |
| Orange Cyberdefense | 403 |
| Cobalt Strike Resources | RSS değil |
| Güvenli liste APT raporları | RSS değil (TR blog) |
| MALCAT Blog | RSS 404 |
| SpiderLabs Blog | RSS 404 |
| 知乎 / GitHub hacktricks | RSS değil; SOC feed dışı |

## Storage

| Anahtar | Açıklama |
|---------|----------|
| `vtNewsSourcePrefs` | `{ order: string[], disabled: string[] }` — kullanıcı tercihleri |
| `vtNewsCache` / `vtNewsFetchedAt` | Birleşik haber önbelleği |
| `vtNewsReadMap` | Popup okundu/yeni rozet durumu |

Tüm kaynaklar devre dışı bırakılırsa fetch yapılmaz; popup boş durum gösterir.

Yeni kaynak eklerken: RSS/Atom endpoint doğrula → `wxt.config.ts` host_permissions + CSP güncelle → kataloga ekle → birim test.

Önbellek birleştirme: her aktif kaynaktan en güncel 8 haber tutulur (toplam üst sınır 120). Böylece kaynak filtresi boş kalmaz.

## İlgili dosyalar

- Katalog: [`src/shared/news-sources.ts`](../src/shared/news-sources.ts)
- Fetch/parse: [`src/services/feeds/news/`](../src/services/feeds/news/)
- Options UI: [`src/ui/options/news-sources.ts`](../src/ui/options/news-sources.ts)
