# Entegrasyonlar (Threat Intel)

SkuldSight **peer entegrasyon** mimarisi kullanır: her sağlayıcı bağımsız `lookup` çalıştırır; orchestrator fan-out + merge yapar. VT zorunlu ana motor değildir — Abuse-only / URLScan-only / USOM-only / VT-only birinci sınıftır.

## Mevcut entegrasyonlar

| ID | Dizin | timing | Rate limit |
|----|-------|--------|------------|
| `vt` | `integrations/vt/` | sync | enabled, 16s |
| `abuse` | `integrations/abuse/` | sync (IP) | disabled, 5s |
| `urlscan` | `integrations/urlscan/` | sync (ip/domain/url) | enabled, 2s |
| `usom` | `integrations/usom/` | async | enabled, 3s (keyless) |

Meta (origins, capabilities, defaults): [`src/shared/integrations/catalog.ts`](../src/shared/integrations/catalog.ts).

## Mimari

```
detectIoc
  → birincil yüzeyler (vt-single / context-menu / batch): runPeerLookupsStreaming (phase=all)
    → her peer bitince SCAN_RESULT phase=partial + pendingPeers (batch: progress no-op)
    → son peer / cache: phase=final
  → reanalyze sync-only: Phase A + skipAsyncPeers (completeAsyncScanPeers yok)
```

- Canonical sonuç: [`src/services/scan/result.ts`](../src/services/scan/result.ts)
- Envelope (kanonik): [`src/core/integrations/peer-data.ts`](../src/core/integrations/peer-data.ts) — `{ signals?, detail }`  
  UI re-export: [`src/shared/integrations/peer-data.ts`](../src/shared/integrations/peer-data.ts)
- Compose: [`src/services/scan/compose.ts`](../src/services/scan/compose.ts)
- Legacy düz payload (history/CSV): [`src/services/scan/payload.ts`](../src/services/scan/payload.ts)
- Fan-out: [`src/services/scan/fan-out.ts`](../src/services/scan/fan-out.ts) — streaming primary; sync Phase A/B secondary (reanalyze); peer hang = `AbortSignal` + **`Promise.race`** (`errorPeerTimeout`). Plugin `lookup` **must** honour `LookupContext.signal`.
- Registry: [`src/services/integrations/registry.ts`](../src/services/integrations/registry.ts)
- One-off peer API: `RUN_INTEGRATION_LOOKUP` (history enrich vb.; tarama Phase B değil)

### Status sözlüğü

| status | Anlam |
|--------|--------|
| `ok` | Kullanılabilir sonuç |
| `pending` | Peer henüz bitmedi (`pendingPeers` / compose `pendingPeerIds`) |
| `skipped` | Kind / applicable değil |
| `disabled` | Kullanıcı kapalı veya key yok |
| `error` | Çağrı/parse başarısız |

## Plugin dosya yapısı

```
src/services/integrations/<id>/
├── client.ts / vt.ts / …
├── parse…
├── lookup.ts    # IntegrationLookupResult + peerData(detail, signals)
├── plugin.ts
└── index.ts
```

Şablon: [`integrations/_template/`](../src/services/integrations/_template/).

## Messaging (generic)

| Mesaj | Amaç |
|-------|------|
| `TEST_INTEGRATION_CONNECTION` | `{ integrationId, apiKey? }` — key yoksa SW storage |
| `SAVE_API_KEY` / `CLEAR_API_KEY` | SW-only secret vault (**options only** — ADR-012 / MESAJLASMA) |
| `HAS_API_KEY` | Presence-only DTO (options + popup; raw key yok) |
| `RUN_INTEGRATION_LOOKUP` | Tek peer one-off; cevap `{ status, data: PeerLookupData }` — tarama Phase B değil |
| `GET_URLSCAN_SCREENSHOT` | Popup-only; `{ uuid }` → güvenli boyut/mime kontrolüyle data URL (URLScan result screenshot) |
| `SUBMIT_URLSCAN_SCAN` | Popup-only; `{ ioc, iocKind: domain\|url }` → kullanıcı onayıyla `unlisted` scan UUID'si |
| `GET_URLSCAN_SCAN_RESULT` | Popup-only; `{ uuid }` → `pending` veya normalize edilmiş URLScan sonucu |

## Yeni entegrasyon ekleme

Agent skill (kanonik checklist): [`.cursor/skills/skuldsight-add-integration/`](../.cursor/skills/skuldsight-add-integration/) (`SKILL.md` + `touch-list.md` + `patterns.md`).

1. `_template` iskelet + **patterns/abuse/usom** kopyala → `integrations/<id>/` (`registerIntegrationKit`; meta = `getCatalogEntry(id)!`)
2. [`catalog.ts`](../src/shared/integrations/catalog.ts) satırı — `retry` zorunlu; opsiyonel `httpTimeoutMs` (set ise client’ta `integrationRequest({ timeoutMs })`); `resultCardOrder` dahil
3. [`register-all.ts`](../src/services/integrations/register-all.ts) + [`peer-to-flat.ts`](../src/shared/scan/peer-to-flat.ts) (`PEER_TO_FLAT`)
4. Key’li ise: vault `VAULT_INTEGRATION_IDS` ← catalog `requiresApiKey` + `API_KEY_STORAGE` mapping + Options api-keys (ADR-012); Options HTML hâlâ elle
5. i18n EN/TR
6. **Options** (`optionsTabId`): HTML panel + [`mount-bindings.ts`](../src/ui/options/mount-bindings.ts) enable/rate-save (+ key form) — load otomatik ≠ save otomatik
7. **Popup result kartı:** `registerPeerUiKit` — [`threat/peer-ui-kit.ts`](../src/ui/popup/result/threat/peer-ui-kit.ts) (iç API: `registerPeerCardRenderer` / [`threat/peer-registry.ts`](../src/ui/popup/result/threat/peer-registry.ts) / [`threat/cards.ts`](../src/ui/popup/result/threat/cards.ts))  
   - `chipSummary` / `chipLevel` / `isHostile` (uyum satırı + ızgara hücresi; gruplama: [`threat/peer-grid-group.ts`](../src/ui/popup/result/threat/peer-grid-group.ts))
   - `render(payload)` / `buildBody` — shell ızgara + tek detay paneli kurar ([`threat/peer-shell.ts`](../src/ui/popup/result/threat/peer-shell.ts)); HTML’e sabit peer kartı eklenmez
8. **Copy summary contributor:** `registerSummaryContributor` — [`shared/summary/contributors/`](../src/shared/summary/contributors/) + [`register-all.ts`](../src/shared/summary/contributors/register-all.ts)  
   - `applies(kind)` + `sections[]` (`defaultOn` triage/report)  
   - `contribute(payload) → PeerFactSlice` (önemli sinyaller; `disabled`/`skipped` → satır yok; `error` → peer'in **açık ilk** section'ında tek `summaryPeerError` satırı; `pending` → contributor satırı yok; engine başa `summaryPeersPending` koyar)  
   - `renderSection(sectionId, slice, t)`  
   - i18n: `optCopySection…` + `summary…` satır anahtarları  
   - Birim test: contribute + renderSection (mock slice)

**Dokunulmaz (ideal):** fan-out / compose; `wxt.config.ts` + `configs.ts` catalog’dan türetilir (elle origin/retry ekleme); yeni mesaj **tipi** yok (`TEST_*` / `RUN_*` generic). Vault enum key’li peer’da istisna.

## Kullanıcı enable

Storage: `integrationEnabled` (`INTEGRATION_ENABLED_KEY`; legacy `vtIntegrationEnabled` okunur). Options → her sekmenin ayar formunda enable; Save ile kayıt.

## Rate limiter

Defaults catalog `rateLimit.default`. Storage: `integrationRateLimits`. Options → her entegrasyon sekmesinde rate-limit kartı (VT / Abuse / URLScan / USOM).

## URLScan notu

URLScan önce historical search çalıştırır (`timing: sync`; IoC: ip/domain/url). Domain veya URL sonucu bulunamazsa popup, hedefi yalnız kullanıcı onayıyla `unlisted` tarama olarak `POST /api/v1/scan` endpoint'ine gönderebilir. IP/hash submit edilmez. Pending UUID, MV3 worker yeniden başlasa da duplicate submit'i engellemek için en fazla 10 dakika `chrome.storage.session` içinde tutulur. Sonuç ilk kez 30 saniye sonra UUID ile poll edilir; 404 “henüz hazır değil”, 410 “silinmiş/erişilemez” kabul edilir. Canonical-only (`PEER_TO_FLAT` boş). Popup detay paneli isteğe bağlı screenshot için `GET_URLSCAN_SCREENSHOT` kullanır.

## USOM notu

USOM **address** lookup: `timing: async` — streaming yüzeylerde diğer peer'larla birlikte (`phase=all`). Batch `BatchFast` `skipAsyncPeers` ile USOM'u skip listesine alır. USOM **incident** indeksi News kataloğudur. Options → USOM rate-limit kartı (`integrationRateLimits.usom`).

HTTP timeout: `httpTimeoutMs: 12_000` (catalog) — VT/Abuse'tan farklı olarak USOM için ayrıca tanımlıdır (resmi bir SLA olmadığından diğer peer'lardan bağımsız, daha kısa bir bulkhead).

## Heimdall

Gizli stub — Options/popup UI yok; `scoreIoc` bağlanmadı. Compose `customVerdict` yazmaz.
