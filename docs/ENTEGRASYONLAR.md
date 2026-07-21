# Entegrasyonlar (Threat Intel)

SkuldSight **peer entegrasyon** mimarisi kullanır: her sağlayıcı bağımsız `lookup` çalıştırır; orchestrator fan-out + merge yapar. VT zorunlu ana motor değildir — Abuse-only / USOM-only / VT-only birinci sınıftır.

## Mevcut entegrasyonlar

| ID | Dizin | timing | Rate limit |
|----|-------|--------|------------|
| `vt` | `integrations/vt/` | sync | enabled, 16s |
| `abuse` | `integrations/abuse/` | sync (IP) | disabled, 5s |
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
- Fan-out: [`src/services/scan/fan-out.ts`](../src/services/scan/fan-out.ts) — streaming primary; sync Phase A/B secondary (reanalyze)
- Registry: [`src/services/integrations/registry.ts`](../src/services/integrations/registry.ts)
- One-off peer API: `RUN_INTEGRATION_LOOKUP` (history enrich vb.; tarama Phase B değil)

### Status sözlüğü

| status | Anlam |
|--------|--------|
| `ok` | Kullanılabilir sonuç |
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
| `SAVE_API_KEY` / `CLEAR_API_KEY` / `HAS_API_KEY` | SW-only secret vault (options/popup) |
| `RUN_INTEGRATION_LOOKUP` | Tek peer one-off; cevap `{ status, data: PeerLookupData }` — tarama Phase B değil |

## Yeni entegrasyon ekleme

1. `_template` kopyala → `integrations/<id>/`
2. [`catalog.ts`](../src/shared/integrations/catalog.ts) satırı (`resultCardOrder` dahil)
3. `plugin.ts` + [`register-all.ts`](../src/services/integrations/register-all.ts)
4. i18n EN/TR
5. **Popup result kartı:** `registerPeerCardRenderer` — [`threat/peer-registry.ts`](../src/ui/popup/result/threat/peer-registry.ts) / [`threat/cards.ts`](../src/ui/popup/result/threat/cards.ts)  
   - `chipSummary` / `chipLevel` / `isHostile` (provenance rail)
   - `render(payload)` body (shell dinamik; HTML’e `<details>` eklenmez)
6. **Copy summary contributor:** `registerSummaryContributor` — [`shared/summary/contributors/`](../src/shared/summary/contributors/) + [`register-all.ts`](../src/shared/summary/contributors/register-all.ts)  
   - `applies(kind)` + `sections[]` (`defaultOn` triage/report)  
   - `contribute(payload) → PeerFactSlice` (önemli sinyaller; `disabled`/`skipped` → satır yok; `error` → triage’de tek uyarı)  
   - `renderSection(sectionId, slice, t)`  
   - i18n: `optCopySection…` + `summary…` satır anahtarları  
   - Birim test: contribute + renderSection (mock slice)
7. (opsiyonel) Options panel

**Dokunulmaz (ideal):** fan-out döngüsü, protocol generic mesajlar, compose, wxt origins.

## Kullanıcı enable

Storage: `integrationEnabled` (`INTEGRATION_ENABLED_KEY`; legacy `vtIntegrationEnabled` okunur). Options → her sekmenin ayar formunda enable; Save ile kayıt.

## Rate limiter

Defaults catalog `rateLimit.default`. Storage: `integrationRateLimits`. Options → her entegrasyon sekmesinde rate-limit kartı (VT / Abuse / USOM).

## USOM notu

USOM **address** lookup: `timing: async` — streaming yüzeylerde diğer peer'larla birlikte (`phase=all`). Batch `BatchFast` `skipAsyncPeers` ile USOM'u skip listesine alır. USOM **incident** indeksi News kataloğudur. Options → USOM rate-limit kartı (`integrationRateLimits.usom`).

## Heimdall

Gizli stub — Options/popup UI yok; `scoreIoc` bağlanmadı. Compose `customVerdict` yazmaz.
