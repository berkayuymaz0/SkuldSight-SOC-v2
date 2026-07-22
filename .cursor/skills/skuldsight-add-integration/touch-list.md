# Touch list — yeni peer entegrasyonu

Her satır: **zorunlu** / **koşullu** / **dokunma**.

ADR-013 kit (Dengeli): plugin + summary → `registerIntegrationKit` in `register-all.ts`.  
Peer cards → `registerPeerUiKit` in `threat/cards.ts`. Options HTML hâlâ elle.

## Zorunlu (her peer)

| Dosya | Değişiklik |
|-------|------------|
| `src/shared/integrations/catalog.ts` | Catalog satırı — `retry: { maxAttempts, backoffBaseMs, backoffMaxMs }` zorunlu; opsiyonel `httpTimeoutMs`; key’li ise `requiresApiKey: true` |
| `src/services/integrations/<id>/` | client/parse/lookup/plugin/index (+ test). Lookup’ı `plugin.ts` içinden ayır (abuse modeli); `_template` iskelet. Catalog’da `httpTimeoutMs` varsa client’ta `integrationRequest({ timeoutMs: … })` bağla. Lookup **must** honour `ctx.signal`; fan-out additionally `Promise.race`s peer timeout |
| `src/services/integrations/register-all.ts` | `ALL_KITS` + `registerIntegrationKit({ plugin, summary })` |
| `src/shared/summary/contributors/<id>.ts` | contributor (+ shared `register-all` Chrome-free path — aynı contributor) |
| `src/shared/scan/peer-to-flat.ts` | Mapper + `PEER_TO_FLAT` entry (legacy bag; plugin `toLegacyFields` = same fn) |
| `src/i18n/messages/en.ts` | Tab + UI + summary (+ toast) keys |
| `src/i18n/messages/tr.ts` | Aynı anahtarlar (placeholder adları birebir) |
| `docs/ENTEGRASYONLAR.md` | Tablo satırı |

Şablon: `src/services/integrations/_template/` + **patterns.md** + abuse/usom.

`RETRY_CONFIGS` / `configs.ts`: **dokunma** — catalog.retry derive. Drift doğrular.

## Koşullu — API key (vault = catalog `requiresApiKey`)

Vault SoT: `VAULT_INTEGRATION_IDS` / protocol Zod catalog’dan. Yeni key’li peer:

| Dosya | Değişiklik |
|-------|------------|
| `src/shared/storage-keys.ts` | `<ID>_API_KEY`, `<ID>_API_KEY_SAVED_AT` |
| `plugin.storage` | Metadata |
| `src/services/storage.ts` | `API_KEY_STORAGE` map + schema/TTL |
| `src/ui/options/settings/api-keys.ts` | generic save/clear/has (id string) |
| `src/ui/options/state.ts` | key input + test/clear/status DOM refs |
| `src/ui/options/integration-status.ts` | `refresh*` + tab badge |
| `src/ui/options/mount-bindings.ts` | key form save/test/clear + toast |
| Options HTML | key form (`#<id>-api-key`, …) |
| `docs/DEPOLAMA.md` (+ gerekirse `GUVENLIK.md`) | key tablosu / TTL |

**Dokunma:** `protocol.ts` vault enum (catalog-derived); `TEST_INTEGRATION_CONNECTION` / `RUN_INTEGRATION_LOOKUP` generic; scan handlers generic vault id.

UI’da raw key `storageGet` yasak (ADR-012).

## Koşullu — Options paneli (`optionsTabId` set)

| Dosya | Değişiklik |
|-------|------------|
| `src/entrypoints/options/index.html` | Tab + `#panel-integration-<id>` + form id’leri |
| `src/ui/options/integrations/<id>/index.ts` | `*_OPTIONS_ID`, enabled input id helper |
| `src/ui/options/integrations/index.ts` | re-export |
| `src/ui/options/form-dirty.ts` | `TRACKED_FORM_IDS` |
| `src/ui/options/mount-bindings.ts` | enable + **`mergeIntegrationRateLimits(id)`** + toast |
| `src/ui/options/state.ts` | form/btn DOM refs |

Rate-limit DOM (catalog `rateLimit` varsa): `#rate-<id>-enabled`, `#rate-<id>-interval`, `#rate-<id>-interval-label`.

## Koşullu — Popup result kartı

| Dosya | Değişiklik |
|-------|------------|
| `src/ui/popup/result/threat/render-<id>.ts` | body + render + `shouldShowPeerCard` + pending/error |
| `src/ui/popup/result/threat/render-<id>.test.ts` | visibility |
| `src/ui/popup/result/threat/cards.ts` | `registerPeerUiKit([{ id, … }])` |
| DOM refs | shell `querySelector` veya `bindPeerDomRefs` |
| (gerekirse) CSS | shell reuse |

Okuma: `peer-slot-read`. Flat yalnızca legacy `PEER_TO_FLAT`.

## Koşullu — Copy summary

| Dosya | Değişiklik |
|-------|------------|
| `src/shared/summary/contributors/<id>.ts` | contributor |
| `register-all.ts` (services kit **ve** shared contributors) | aynı contributor objesi |
| `*.test.ts` | applies / ok / error / disabled |

## Koşullu — Legacy flat / Zod

Presentation / `peerSlots` kanonik. Flat yazıyorsan Abuse/USOM parity + Zod.

## Otomatik (elle dokunma)

| Dosya | Not |
|-------|-----|
| `wxt.config.ts` | host_permissions / connect origins from catalog |
| `src/services/rate-limiter/configs.ts` | RETRY_CONFIGS derive |
| `registry.drift.test.ts` | catalog↔plugin↔flat↔retry↔summary↔vault |
| `fan-out.ts` / `compose.ts` | dokunma |

## Referans peer dosyaları

| İhtiyaç | Örnek |
|---------|--------|
| Key + IP-only + sync | `integrations/abuse/*`, `render-abuse.ts`, `contributors/abuse.ts` |
| Keyless + async | `integrations/usom/*` — `peerSlots` / `isPeerPending` |
| Çok kind | `integrations/vt/*` |

## Feature shotgun

Hedef: `registerIntegrationKit` + plugin klasörü + UI `registerPeerUiKit` + Options HTML.  
Codegen yok — HTML/i18n hâlâ elle (ADR-013 bilinçli sınır).
