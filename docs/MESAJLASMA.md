# Mesajlaşma Protokolü

Background service worker ile UI yüzeyleri arasındaki iletişim iki kanaldan yapılır:

1. **`sendMessage` / `onMessage`** — Typed background mesajları (`@webext-core/messaging` + Zod)
2. **Long-lived port** — Tekil ve batch tarama (`vt-single`, `vt-batch`; isimler VT-legacy, akış çoklu peer generic — [ADR-017](./adr/017-vt-port-names.md))

Kaynak dosyalar:

- [`src/messaging/protocol.ts`](../src/messaging/protocol.ts) — `ProtocolMap`, şemalar
- [`src/messaging/sender-guards.ts`](../src/messaging/sender-guards.ts) — Trust matrisi, limitler
- [`src/background/handlers/messages.ts`](../src/background/handlers/messages.ts) — `onMessage` handler kaydı
- [`src/background/handlers/ports.ts`](../src/background/handlers/ports.ts) — Port dinleyicisi (`vt-single`, `vt-batch`)
- [`src/content/send-to-background.ts`](../src/content/send-to-background.ts) — Content script için hafif BG proxy (aşağıda)

## Content script proxy (`sendToBackground`)

Content script, `@/messaging/*` barrel'ını import etmez — Zod şemaları ve protocol tipi content bundle'ına çekilmesin diye hafif bir proxy kullanılır. ESLint bu kuralı zorlar (`content/` → `@/messaging/*` yasak).

[`src/content/send-to-background.ts`](../src/content/send-to-background.ts) doğrudan `chrome.runtime.sendMessage` çağırır; `@webext-core/messaging` ile uyumlu mesaj gövdesi (`id`, `type`, `data`, `timestamp`) üretir. Background tarafındaki handler'lar aynı protokolü işler.

```typescript
import { sendToBackground } from '@/content/send-to-background';

const settings = await sendToBackground<{ ok: boolean; settings: ContentSettings }>(
  'GET_CONTENT_SETTINGS',
);
```

Port tabanlı tarama (`vt-single`) content script'te doğrudan `chrome.runtime.connect` ile açılır; bu akış proxy dışında kalır ([Port tabanlı tarama](#port-tabanlı-tarama)).

## Sender context

Her mesaj göndereni bir **context** ile sınıflandırılır:

| Context | Tanım |
|---------|-------|
| `popup` | `popup.html` veya `sidepanel.html` URL'si |
| `options` | `options.html` URL'si |
| `content` | HTTPS tab'ından gelen content script |
| `extension` | Tab'sız extension sayfası |
| `unknown` | Tanınmayan veya güvenilmeyen kaynak |

Gönderen doğrulama: `isTrustedRuntimeSender()` — `sender.id` extension ID ile eşleşmeli.

## ProtocolMap — background mesajları

Tüm mesaj tipleri `ProtocolMap` interface'inde tanımlıdır. Handler'lar `background/handlers/messages.ts` içinde `registerMessageHandlers()` ile kaydedilir.

| Mesaj tipi | İzinli gönderenler | Payload | Response | Açıklama |
|------------|-------------------|---------|----------|----------|
| `GET_CONTENT_SETTINGS` | content, popup, options | — | `{ ok, settings }` | Content script ayarları (API key yok) |
| `GET_QUEUE` | content, popup, options | — | `{ pending }` | Henüz başlamamış taramalar (content + ui + batch şeritleri; çalışanlar ve sağlayıcı HTTP istekleri sayılmaz) |
| `GET_VULN_STATE` | popup | — | `{ ok, state }` | Heimdal ayarı, push durumu, gelen kutusu, takip |
| `SET_VULN_PREFS` | popup | `{ enabled, minLevel, trending }` | `{ ok, state }` | Aç, kapat, bildirim seçimi |
| `SEARCH_VULNS` | popup | `{ query }` | `{ ok, total, items }` | CVE veya ürün arama |
| `GET_VULN` | popup | `{ cve }` | `{ ok, vuln }` | CVE detayı; gelen kutusunda okundu sayar |
| `GET_VULN_LEVELS` | popup | `{ cves }` (en çok 30) | `{ ok, vulns }` | Haberlerdeki CVE'lerin seviyesi; Heimdal'ın bilmedikleri dönmez |
| `GET_VULN_CARD` | **content** | `{ cve }` | `{ ok, card }` | Sayfada basılan tek CVE'nin kısa kartı; sekme başına sınır sayfa taramalarıyla ortaktır |
| `OPEN_VULN` | **content** | `{ cve }` | `{ ok }` | Popup/side panel'i CVE detayıyla açar |
| `MARK_VULNS_READ` | popup | — | `{ ok }` | Tümünü okundu say |
| `SET_VULN_WATCHED` | popup | `{ cve, on, … }` | `{ ok }` | Takibe al / bırak |
| `TEST_VULN_PUSH` | popup | — | `{ ok }` | Test bildirimi |
| `GET_NEWS` | popup, options | — | `{ ok, items, ... }` | Haber cache (RSS + USOM) |
| `REFRESH_NEWS` | popup, options | `{ autoRefresh? }` | NewsFeedResponse | Haberleri yenile |
| `GET_RECENT_HISTORY` | popup, options | — | `{ entries }` | Son taramalar |
| `GET_BATCH_HISTORY` | popup, options | — | `{ entries }` | Batch özet geçmişi |
| `SAVE_BATCH_HISTORY` | popup, options | `{ summary }` | `{ ok }` | Batch özeti kaydet |
| `CLEAR_HISTORY_SECTION` | popup, options | `{ section? }` | `{ ok }` | Geçmiş temizle (`batch` / `general`); `general` panonun toplam sayaçlarını da siler |
| `VT_REANALYZE` | popup, options | `{ iocKind, ioc, vtObjectId?, waitForCompletion? }` | VtReanalyzeResponse | VT yeniden analiz (yalnız VT sorgulanır; geçmiş satırı güncellenir) |
| `GET_VT_QUOTAS` | popup, options | `{ apiKey? }` | Quota bilgisi | VT API kota sorgusu |
| `TEST_INTEGRATION_CONNECTION` | popup, options | `{ integrationId, apiKey? }` | `{ ok, error?, errorKey? }` | Peer bağlantı testi; arayüz `errorKey` gösterir, `detail` ham metindir |
| `GET_URLSCAN_SCREENSHOT` | popup | `{ uuid }` | `{ ok, dataUrl, mimeType }` / `{ ok:false, errorKey }` | URLScan result screenshot (boyut/mime guard) |
| `SUBMIT_URLSCAN_SCAN` | popup | `{ ioc, iocKind: domain\|url }` | `{ ok, uuid, resultUrl, visibility, reused }` / hata | Kullanıcı onaylı `unlisted` URLScan taraması |
| `GET_URLSCAN_SCAN_RESULT` | popup | `{ uuid }` | `pending` / `complete + result` / hata | Gönderilen taramayı UUID ile poll eder |
| `SAVE_API_KEY` | **options only** | `{ integrationId, apiKey }` | `{ ok }` | SW vault'a API key yaz (ADR-012) |
| `CLEAR_API_KEY` | **options only** | `{ integrationId }` | `{ ok }` | SW vault'tan API key sil |
| `HAS_API_KEY` | popup, options | `{ integrationId }` | `{ ok, hasKey, expired?, expiresAt? }` | Presence-only (raw key yok); `expired` = TTL wipe sonrası UI uyarısı, `expiresAt` = kayıtlı anahtarın silineceği an (ms) |
| `RUN_INTEGRATION_LOOKUP` | popup, options | `{ integrationId, ioc, iocKind }` | `{ ok, integrationId, status, data? }` | Tek peer lookup (`PeerLookupData` envelope); başarılıysa geçmiş satırı güncellenir |
| `APPLY_UI_MODE` | popup, options | `{ mode }` | `{ ok, mode }` | Popup ↔ side panel modu |
| `RUN_CONNECTION_CHECK` | **options only** | — | `{ ok, probes, stats }` | Açık kaynaklara anahtarsız, IOC'siz 3'er istek; oturum sayaçlarını da döner |
| `CLEAR_SCAN_CACHE` | **options only** | — | `{ ok }` | In-memory scan cache temizle; content'e `SCAN_CACHE_CLEARED` yayınlar |
| `OPEN_UI` | **content**, options | `{ iocKind, ioc, rescan? }` (isteğe bağlı) | `{ ok, mode?, error? }` | Popup/side panel'i verilen göstergenin sonucuyla açar. `rescan` yalnızca options'tan gelirse geçerlidir: pencere açıldıysa yeniden tarar |
| `EXCLUDE_THIS_SITE` | **content** | — | `{ ok }` | Sayfanın sitesini işaretleme dışına alır; adres mesajdan değil gönderenden okunur |
| `GET_NOTE_MARKS` | popup | `{ targets }` (en çok 2.000) | `{ ok, marks }` | Sırayla her hedefin ilk etiketi; not yoksa `null`, etiketsizse `''` |
| `GET_NOTE_TAGS` | popup | — | `{ ok, tags }` | Kullanılmış etiketler (öneri için) |
| `SET_CONTENT_PANEL_SCALE` | **content** | `{ scale: 0.75–2 }` | `{ ok }` | Sayfa içi skor kartı ölçeğini kalıcı yaz (`vtContentPanelScale`) |
| `SET_INTEGRATION_SETTINGS` | **options only** | Aşağıda | `{ ok }` | SW-serialized RMW: peer enable + rate limit (+ isteğe bağlı `extras`) |
| `GET_ANNOTATION` | **content**, popup | `{ iocKind, ioc }` | `{ ok, annotation }` | Yalnızca açık IOC'nin notu; content listeyi alamaz |
| `SAVE_ANNOTATION` | popup, options | `{ iocKind, ioc, note, tags, base? }` | `{ ok, annotation? }` / hata | Not ve etiket yazar; sınır doluysa eski kayıt silinmez, `errorNotesFull` döner. `base` = düzenlemeye başlanan notun `updatedAt` değeri; kayıtlı not daha yeniyse yazılmaz, `errorNoteChanged` ve güncel not döner |
| `DELETE_ANNOTATION` | popup, options | `{ iocKind, ioc }` | `{ ok }` | Tek notu siler |
| `LIST_ANNOTATIONS` | **options only** | — | `{ ok, annotations }` | Tüm notlar (Notlar sekmesi ve dışa aktarma) |
| `CLEAR_ANNOTATIONS` | **options only** | — | `{ ok }` | Tüm notları siler |
| `IMPORT_ANNOTATIONS` | **options only** | doğrulanmış kayıtlar | `{ ok, … }` | Çakışmada `updatedAt` yeni olan kalır |

`SET_INTEGRATION_SETTINGS` payload (`setIntegrationSettingsPayloadSchema`):

```typescript
{
  integrationId: IntegrationId,  // INTEGRATION_IDS enum
  rateLimit?: { enabled: boolean; intervalMs: number; intervalCap: number },
  enabled?: boolean,
  extras?: Record<string, unknown>,  // aynı transaction'da ek local anahtarlar
}
```

Handler: `setIntegrationSettings()` (`src/services/settings/integration-settings.ts` → `enqueueLocalDataWrite`). Çoklu Options sekmesi kayıp güncellemesini önler; legacy `vtIntegrationEnabled` yazımda silinir. UI: `src/ui/options/integrations/save-integration-settings.ts`.

Matris kaynağı: `MESSAGE_CONTEXT_MATRIX` in `sender-guards.ts`.

## Zod payload doğrulama

Her mesaj tipi için Zod şeması `payloadSchemas` map'inde tanımlıdır:

```typescript
parseMessagePayload(type, data)  // ZodError fırlatır
```

Handler içinde tip güvenliği:

```typescript
onMessage('GET_VT_QUOTAS', async (message) => {
  const data = parseMessagePayload('GET_VT_QUOTAS', message.data);
  // ...
});
```

Response şemaları da `protocol.ts` içinde tanımlıdır (`hasApiKeyResponseSchema`, `historyResponseSchema`, `feedItemSchema`, vb.). `VT_REANALYZE.scan` = wire `ScanRunResult` (`toWireScanPayload` — `scanResult`/byIntegration yok).

## Port tabanlı tarama

### İzin verilen port adları

Port adları tarihsel VT adlandırmasıdır; sözleşme tüm enabled peer'lar için generic streaming taramadır ([ADR-017](./adr/017-vt-port-names.md)).

| Port | İzinli gönderen | Mesaj tipleri |
|------|-----------------|---------------|
| `vt-single` | popup, options, **content** | `SCAN_SINGLE` |
| `vt-batch` | popup, options | `SCAN_BATCH` |

Port bağlantısı: `canConnectPort(portName, sender)` — `ALLOWED_PORTS` allowlist.

### Sayfa toplama portu

`skuldsight-collect` ters yöndedir: popup veya yan panel `chrome.tabs.connect(tabId)` ile açar, her çerçevedeki content script yanıtlar (`started`, sonra `done`). Service worker araya girmez. Popup yanıtları Zod şemasıyla okur (`shared/scan/page-collect.ts`): çerçeve başına 500, toplam 1.000 IOC ve 2 MB metin sınırı vardır. CVE'ler ayrı `cves` alanındadır (çerçeve başına 200).

### Port mesaj formatları

**SCAN_SINGLE**

```typescript
{
  type: 'SCAN_SINGLE',
  payload: string,       // max 4096 karakter
  stripNoise?: boolean,
  forceRefresh?: boolean,
  source?: 'popup' | 'content'  // attribution ipucu; rate-limit gönderen bağlamından türetilir
}
```

**SCAN_BATCH**

```typescript
{
  type: 'SCAN_BATCH',
  lines: string[],       // max 250 satır, satır başına max 4096 karakter
  stripNoise?: boolean,
  batchUseAbuse?: boolean,           // tercih — BG abuse skip listesini üretir
  batchId?: string,                  // tarama yarıda kesilirse BG bu id ile geçmişe kaydeder
  fileName?: string,                 // kaydın dosya adı
  skipIntegrationIds?: string[]      // legacy compat; INTEGRATION_IDS ile doğrulanır
}
```

Background: `batchUseAbuse === false` → `skipIntegrationIds: ['abuse']`. Preference yoksa legacy `skipIntegrationIds` kullanılır.

**SCAN_RESULT** (background → client, `vt-single`)

`vt-single` **per-peer streaming** kullanır (Phase A/B sync değil). Her peer tamamlanınca partial, hepsi bitince final:

```typescript
{
  type: 'SCAN_RESULT',
  result: WireScanRunResult,   // presentation + meta; SW-internal scanResult stripped
  phase: 'partial' | 'final',  // legacy `sync` → `partial` (Zod alias)
  pendingPeers?: string[]      // henüz bitmemiş peer id'leri; final'da []
}
```

- `phase: 'partial'` — en az bir peer bitti; UI kartı güncellenir, history yazılmaz
- `phase: 'final'` — tüm peer'lar bitti (veya cache hit / sıfır peer); history + analytics
- `pendingPeers` — streaming progress; boş dizi = final adayı

**Wire (ADR-010):** Default wire = presentation view (`cards`/`status`) + meta (`ioc`, `ok`, `pendingPeers`, `asyncPeersPending`, isteğe `asyncPeersFailed` / `persistError`). `scanResult` (byIntegration) SW-internal'dır; postMessage öncesi `toWireScanPayload` ile strip edilir. Flat peer alanları (`abuseipdb`/`usom`/`stats`) history/CSV içindir; runtime wire'a yalnız `LEGACY_FLAT_BRIDGE=1` ile yayılır.

Akış hata sonucuyla biterse son mesajın kartları gösterilir (`finalizeWithTerminalResult`); her kaynak kendi hatasını taşır.

Streaming final öncesi history persist fail → `persistError: true` (UI toast; tarama `ok` kalır). (Non-streaming Phase B ve `asyncPeersFailed` üreten yolu 2026-12-20'de kaldırıldı; ADR-011.)

**Caller notu:** `finalizePendingScanPayload` yalnız pending peer/card slot’larını terminal `error` yapar; `asyncPeersFailed` bayrağını **yazmaz**. Popup/content soft-timeout / disconnect yolları `finalizePendingScanPayload` (veya user cancel için `finalizePendingOnUserCancel`) çağırır — bu UI çağrıları `asyncPeersFailed` üretmez.

### Timeout matrisi (`src/shared/scan/timeouts.ts`)

| Sabit | ms | Kullanım |
|-------|-----|----------|
| `PEER_LOOKUP_TIMEOUT_MS` | 45_000 | Peer hang bulkhead (`fan-out` `composePeerSignal` + `Promise.race`) |
| `VT_PEER_LOOKUP_TIMEOUT_MS` | 180_000 | VT URL poll hang budget (`skipPolling` değilken; `BatchFast` / reanalyze `skipPolling: true` → PEER budget) |
| `PHASE_B_TIMEOUT_MS` | 180_000 | Popup/content Phase B watchdog — `max(PEER, VT)` hiyerarşisi |
| `INLINE_SCAN_TIMEOUT_MS` | 180_000 | Content overall soft timeout — `= PHASE_B_TIMEOUT_MS` (max(PEER, VT), aligned with longest peer hang) |
| `SINGLE_SCAN_TIMEOUT_MS` | 180_000 | Popup overall soft timeout |
| `INTEGRATION_LOOKUP_TIMEOUT_MS` | 45_000 | `RUN_INTEGRATION_LOOKUP` message path |
| `BATCH_HEARTBEAT_MS` | 20_000 | Süren toplu taramanın `BATCH_WAIT` gönderme aralığı |
| `BATCH_SILENCE_TIMEOUT_MS` | 90_000 | Popup: bu sürede ne satır ne `BATCH_WAIT` gelirse tarama kopmuş sayılır. Toplam süre sınırı yoktur |

Reanalyze canlı yolu: Phase A sync-only (`scanIoc` + `skipAsyncPeers`) — non-streaming Phase B kaldırıldı (ADR-011). **batch** ve **context-menu** streaming core kullanır (batch progress no-op / final only).

**BATCH_LINE / BATCH_WAIT / BATCH_DONE / BATCH_ERROR** (background → client, `vt-batch`)

Satır sonucu, bekleme, tamamlanma veya toplu hata. `BATCH_WAIT.resumeAt`, VirusTotal hız sınırı için verilen aranın biteceği andır; `BATCH_DONE.stopped: 'vtQuota'`, kota bittiği için kalan satırların taranmadığını bildirir. `BATCH_LINE` envelope `SCAN_RESULT` ile hizalı — scan payload `result` altında nested:

```typescript
{
  type: 'BATCH_LINE',
  index: number,
  total?: number,
  status?: 'empty',   // boş satır
  raw?: string,       // empty satırın orijinal metni
  line?: string,      // normalize edilmiş IoC
  result?: WireScanRunResult  // satır tarama sonucu (empty'de yok)
}
```

Doğrulama: Zod SoT `src/core/schemas/scan-port-wire.ts` → messaging re-export (`src/messaging/port-protocol.ts`) + outbound encode (`src/messaging/port-encode.ts` `encodeScanResult` / `encodeBatchLine`) + `isValidSingleScanMessage()` / `isValidBatchScanMessage()`. Batch client: `src/shared/scan/batch-port-session.ts`; single: `src/shared/scan/port-session.ts`.

### İptal / abort sözleşmesi

**Ownership:** client bumps generation (`scanSessionId` / `inlineScanGeneration`) **then** disconnects the port (`bumpSessionAndDisconnect` in `src/shared/scan/port-session-cancel.ts`); BG owns `AbortController.abort()` on `onDisconnect`. Soft finalize of pending peers is UI-only. Invariant: bump session ⇒ disconnect — never leave SW work alive after a bump.

**BG terminal ownership:** Background is the sole owner of terminal wire emission for abort / hang-timeout / Phase-B fail paths (`finalizeContextOnAbort`, orchestrator `finalizePendingScanPayload` + `asyncPeersFailed`, streaming final). UI only renders what arrives and soft-finalizes when there is no live port / stale context row — it must not invent a second terminal ledger.

**Deferred — durable scan-run ledger:** A full `chrome.storage.session` reclaim ledger (`{scanId, startedAt, source, pendingPeers}` → `running|aborted|final|orphaned` + onStartup reclaim) is **not** shipped in this Balanced slice. Existing `skuldsightScanIntent` (`src/shared/scan/session-intent.ts`) remains the cancel/overlap signal only. Reclaim-on-SW-wake stays a follow-up.

Port `disconnect` olduğunda background `AbortController.abort()` çağırır ve `signal` tarama kuyruğu / VT / Abuse HTTP'ye iletilir:

- Aborted tekil tarama `SCAN_RESULT` göndermez; recent history / analytics / scan events (`vtScanEvents`) yazılmaz
- Aborted batch erken çıkar; tamamlanan satırların event/analytics flush'ı yapılır, `BATCH_DONE` gönderilmez
- Popup UI `scanSessionId` + [`scan-lifecycle.ts`](../src/ui/popup/scan/scan-lifecycle.ts) `cancelInFlightScans()` / `stopSingleScan()` / `stopBatchScan()` ile stale sonuçları yok sayar; tekil Stop `#btn-single-stop` port disconnect ile iptal eder
- **User cancel** (`stopSingleScan` / `cancelInFlightScans`): `finalizePendingOnUserCancel` → pending peer'ler `skipped` (error değil)
- Soft-timeout / unexpected disconnect: shared policy `src/shared/scan/port-terminal.ts` → `finalizePendingScanPayload` + `errorPeerTimeout` / `errorPortDisconnected` / `errorNoResponse`
- SW streaming abort (`signal`): `finalizeContextOnAbort` → pending → skipped + `persistContextScanResult` (sticky terminalize)
- `!ok` final (popup/content): context sticky'ye de yazılır (pending temizliği; history değil)
- `safePortPost` fail: `disconnected` + `AbortController.abort()` — DONE/RESULT yok; in-flight HTTP kesilir
- **Encode-null path** (`postEncodedOrAbort`): outbound Zod encode `null` dönerse → `ports:encodeFail` log → minimal `errorNoResponse` terminal post (`encodeScanResult` / `encodeBatchError`) → başarılıysa da `disconnect`; fallback encode/post da başarısızsa yalnız `disconnect`
- Popup `vt-single` / `vt-batch` taramaları `bypassCache: true` ile in-memory scan cache'i atlar; content inline cache ayrıdır
- Pending semantiği: terminal `peerSlots`/`cards` status global `asyncPeersPending` / `pendingPeers` flag'ini ezer (`hasAnyPendingPeer` → `isPeerPending`)

### Content scan rate limit

Content script kaynaklı tek tarama, tab başına sınırlandırılır (`isTrustedContentSender` ile):

| Sabit | Değer |
|-------|-------|
| `CONTENT_SCAN_RATE_LIMIT` | 10 tarama |
| `CONTENT_SCAN_WINDOW_MS` | 60 saniye |

Aşımda `errorContentScanRateLimit` döner.

## Content settings broadcast

`CONTENT_SETTINGS_KEYS` değiştiğinde content script'lere broadcast yapılır:

- `vtUiLang`
- `vtDomainBadgeBlacklist`
- `vtDomainBadgeWhitelist`
- `vtContentIocListMode`
- `vtContentIocKinds`
- `vtVulnPrefs` (content script yalnızca `enabled` alanını okur)
- `vtContentIocDensity`
- `vtContentIocChip`
- `vtContentPanelScale`
- `vtPopupTheme`
- `vtContentIocBadges`
- `vtCopySummaryConfig`
- `vtCopySummaryFields` (legacy dual-read)

Kayıt: `registerContentSettingsBroadcast()` in `messaging/broadcast.ts`. Sekmeler `url` süzgeci olmadan
sorgulanır: `tabs` izni olmadığından süzgeç yalnız API alan adlarını döndürür ve sıradan sayfalar değişikliği duymaz.

Kartın sağ-alt tutamacı bırakıldığında content script `SET_CONTENT_PANEL_SCALE` mesajını gönderir.
Mesaj yalnız güvenilir content sender için açıktır; Zod ile `0.75`–`2` aralığında doğrulanır ve
background tarafından `chrome.storage.local` içine yazılır.

## Yeni mesaj tipi ekleme checklist

1. **`protocol.ts`**
   - Payload ve response Zod şemalarını tanımla
   - `ProtocolMap` interface'ine ekle
   - `payloadSchemas` map'ine ekle

2. **`sender-guards.ts`**
   - `MESSAGE_CONTEXT_MATRIX`'e izinli context'leri ekle

3. **`background/handlers/messages.ts`**
   - `registerMessageHandlers()` içinde yeni tipi kaydet
   - Gerekirse storage veya service modülünü çağır

4. **UI katmanı**
   - `sendMessage('YENI_TIP', data)` ile tüket

5. **Güvenlik**
   - API key gerektiren işlemler **options/popup only** olmalı; content script erişimi verilmemeli
   - Yeni HTTP endpoint → CSP + host_permissions ([GUVENLIK.md](./GUVENLIK.md))

6. **Test**
   - Handler mantığı unit test edilebilirse service katmanına ayır
   - `npm run typecheck` ile `ProtocolMap` tutarlılığını doğrula

## Diğer limitler

| Sabit | Değer | Açıklama |
|-------|-------|----------|
| `MAX_SCAN_PAYLOAD_LEN` | 4096 | Tekil scan payload |
| `MAX_BATCH_LINES` | 250 | Batch satır sayısı (min 1) |
| `MAX_BATCH_LINE_LEN` | 4096 | Batch satır uzunluğu |

## İlgili dokümanlar

- Depolama anahtarları: [DEPOLAMA.md](./DEPOLAMA.md)
- Güvenlik invariant'ları: [GUVENLIK.md](./GUVENLIK.md)
- Mimari akış: [MIMARI.md](./MIMARI.md)
