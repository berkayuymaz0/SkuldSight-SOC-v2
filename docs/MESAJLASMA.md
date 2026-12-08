# Mesajlaşma Protokolü

Background service worker ile UI yüzeyleri arasındaki iletişim iki kanaldan yapılır:

1. **`sendMessage` / `onMessage`** — Typed background mesajları (`@webext-core/messaging` + Zod)
2. **Long-lived port** — Tekil ve batch tarama (`vt-single`, `vt-batch`)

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
| `GET_QUEUE` | content, popup, options | — | `{ pending }` | Scan kuyruk derinliği |
| `GET_NEWS` | popup, options | — | `{ ok, items, ... }` | Haber cache (RSS + USOM) |
| `REFRESH_NEWS` | popup, options | `{ autoRefresh? }` | NewsFeedResponse | Haberleri yenile |
| `GET_RECENT_HISTORY` | popup, options | — | `{ entries }` | Son taramalar |
| `GET_BATCH_HISTORY` | popup, options | — | `{ entries }` | Batch özet geçmişi |
| `SAVE_BATCH_HISTORY` | popup, options | `{ summary }` | `{ ok }` | Batch özeti kaydet |
| `CLEAR_HISTORY_SECTION` | popup, options | `{ section? }` | `{ ok }` | Geçmiş temizle (`batch` / `general`) |
| `VT_REANALYZE` | popup, options | `{ iocKind, ioc, vtObjectId?, waitForCompletion? }` | VtReanalyzeResponse | VT yeniden analiz |
| `GET_VT_QUOTAS` | popup, options | `{ apiKey? }` | Quota bilgisi | VT API kota sorgusu |
| `TEST_INTEGRATION_CONNECTION` | popup, options | `{ integrationId, apiKey? }` | `{ ok, error? }` | Peer bağlantı testi |
| `GET_URLSCAN_SCREENSHOT` | popup | `{ uuid }` | `{ ok, dataUrl, mimeType }` / `{ ok:false, errorKey }` | URLScan result screenshot (boyut/mime guard) |
| `SUBMIT_URLSCAN_SCAN` | popup | `{ ioc, iocKind: domain\|url }` | `{ ok, uuid, resultUrl, visibility, reused }` / hata | Kullanıcı onaylı `unlisted` URLScan taraması |
| `GET_URLSCAN_SCAN_RESULT` | popup | `{ uuid }` | `pending` / `complete + result` / hata | Gönderilen taramayı UUID ile poll eder |
| `SAVE_API_KEY` | **options only** | `{ integrationId, apiKey }` | `{ ok }` | SW vault'a API key yaz (ADR-012) |
| `CLEAR_API_KEY` | **options only** | `{ integrationId }` | `{ ok }` | SW vault'tan API key sil |
| `HAS_API_KEY` | popup, options | `{ integrationId }` | `{ ok, hasKey, expired? }` | Presence-only (raw key yok); `expired` = TTL wipe sonrası UI uyarısı |
| `RUN_INTEGRATION_LOOKUP` | popup, options | `{ integrationId, ioc, iocKind }` | `{ ok, integrationId, status, data? }` | Tek peer lookup (`PeerLookupData` envelope) |
| `APPLY_UI_MODE` | popup, options | `{ mode }` | `{ ok, mode }` | Popup ↔ side panel modu |
| `CLEAR_SCAN_CACHE` | **options only** | — | `{ ok }` | In-memory scan cache temizle; content'e `SCAN_CACHE_CLEARED` yayınlar |
| `OPEN_UI` | **content** | — | `{ ok, mode?, error? }` | Sayfa içi panelden popup/side panel aç |
| `SET_CONTENT_PANEL_SCALE` | **content** | `{ scale: 0.75–2 }` | `{ ok }` | Sayfa içi skor kartı ölçeğini kalıcı yaz (`vtContentPanelScale`) |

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

| Port | İzinli gönderen | Mesaj tipleri |
|------|-----------------|---------------|
| `vt-single` | popup, options, **content** | `SCAN_SINGLE` |
| `vt-batch` | popup, options | `SCAN_BATCH` |

Port bağlantısı: `canConnectPort(portName, sender)` — `ALLOWED_PORTS` allowlist.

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

**Non-streaming Phase B hata yolu:** `completeAsyncScanPeers` throw + non-abort → orchestrator pending'i `finalizePendingScanPayload` ile terminalize eder **ve ayrıca** `asyncPeersFailed: true` set eder (streaming path ayrı kalır; stuck spinner önlenir). Streaming final öncesi history persist fail → `persistError: true` (UI toast; tarama `ok` kalır).

**Caller notu:** `finalizePendingScanPayload` yalnız pending peer/card slot’larını terminal `error` yapar; `asyncPeersFailed` bayrağını **yazmaz**. Bayrak yalnızca sync Phase B caller’ında (`runScanPrepared` / orchestrator) set edilir. Popup/content soft-timeout / disconnect yolları `finalizePendingScanPayload` (veya user cancel için `finalizePendingOnUserCancel`) çağırır — bu UI çağrıları `asyncPeersFailed` üretmez.

### Timeout matrisi (`src/shared/scan/timeouts.ts`)

| Sabit | ms | Kullanım |
|-------|-----|----------|
| `PEER_LOOKUP_TIMEOUT_MS` | 45_000 | Peer hang bulkhead (`fan-out` `composePeerSignal` + `Promise.race`) |
| `VT_PEER_LOOKUP_TIMEOUT_MS` | 180_000 | VT URL poll hang budget (`skipPolling` değilken) |
| `PHASE_B_TIMEOUT_MS` | 180_000 | Popup/content Phase B watchdog — `max(PEER, VT)` hiyerarşisi |
| `INLINE_SCAN_TIMEOUT_MS` | 180_000 | Content overall soft timeout — `= PHASE_B_TIMEOUT_MS` (max(PEER, VT), aligned with longest peer hang) |
| `SINGLE_SCAN_TIMEOUT_MS` | 180_000 | Popup overall soft timeout |
| `INTEGRATION_LOOKUP_TIMEOUT_MS` | 45_000 | `RUN_INTEGRATION_LOOKUP` message path |
| Batch wall (popup) | `min(lines × PEER_LOOKUP_TIMEOUT_MS, PHASE_B_TIMEOUT_MS × 4)` | `batchWallTimeoutMs` / `port-client.runBatchScan` — soft disconnect + interrupted finalize |

Phase A (sync|either) + Phase B (`completeAsyncScanPeers`) yalnız **reanalyze** gibi sync-only ikincil yollarda kalır. **batch** ve **context-menu** streaming core kullanır (batch progress no-op / final only).
**BATCH_LINE / BATCH_DONE / BATCH_ERROR** (background → client, `vt-batch`)

Satır sonucu, tamamlanma veya toplu hata.

Doğrulama: Zod SoT `src/core/schemas/scan-port-wire.ts` → messaging re-export (`src/messaging/port-protocol.ts`) + `isValidSingleScanMessage()` / `isValidBatchScanMessage()`. Batch client: `src/shared/scan/batch-port-session.ts`; single: `src/shared/scan/port-session.ts`.

### İptal / abort sözleşmesi

Port `disconnect` olduğunda background `AbortController.abort()` çağırır ve `signal` tarama kuyruğu / VT / Abuse HTTP'ye iletilir:

- Aborted tekil tarama `SCAN_RESULT` göndermez; recent history / analytics / scan events (`vtScanEvents`) yazılmaz
- Aborted batch erken çıkar; tamamlanan satırların event/analytics flush'ı yapılır, `BATCH_DONE` gönderilmez
- Popup UI `scanSessionId` + [`scan-lifecycle.ts`](../src/ui/popup/scan/scan-lifecycle.ts) `cancelInFlightScans()` / `stopSingleScan()` / `stopBatchScan()` ile stale sonuçları yok sayar; tekil Stop `#btn-single-stop` port disconnect ile iptal eder
- **User cancel** (`stopSingleScan` / `cancelInFlightScans`): `finalizePendingOnUserCancel` → pending peer'ler `skipped` (error değil)
- Soft-timeout / unexpected disconnect: `finalizePendingScanPayload` → pending peer'ler `error` + `errorPeerTimeout` / `errorPortDisconnected`
- SW streaming abort (`signal`): `finalizeContextOnAbort` → pending → skipped + `persistContextScanResult` (sticky terminalize)
- `!ok` final (popup/content): context sticky'ye de yazılır (pending temizliği; history değil)
- `safePortPost` fail: `disconnected` + `AbortController.abort()` — DONE/RESULT yok; in-flight HTTP kesilir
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
- `vtContentIocDensity`
- `vtContentIocChip`
- `vtContentPanelScale`
- `vtPopupTheme`
- `vtContentIocBadges`
- `vtCopySummaryConfig`
- `vtCopySummaryFields` (legacy dual-read)

Kayıt: `registerContentSettingsBroadcast()` in `messaging/broadcast.ts`.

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
