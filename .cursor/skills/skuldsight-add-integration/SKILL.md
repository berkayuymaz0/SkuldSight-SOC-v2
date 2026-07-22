---
name: skuldsight-add-integration
description: >-
  Adds a new SkuldSight threat-intel peer integration end-to-end: catalog,
  plugin/lookup, host permissions, rate limits, secrets, Options panel, popup
  peer card, copy-summary contributor, PEER_TO_FLAT, i18n, tests, and docs.
  Use when the user asks to add a new integration, yeni entegrasyon ekle,
  peer provider ekle, ThreatFox/OTX/GreyNoise/etc. bağla, or configure all
  settings for a new peer. Distinct from skuldsight-architecture-audit and
  skuldsight-multi-agent-review.
---

# SkuldSight — Yeni Entegrasyon Ekle

Peer entegrasyon ekle: bağımsız `lookup` + fan-out merge. VT zorunlu değil.
Kaynak: [docs/ENTEGRASYONLAR.md](../../../docs/ENTEGRASYONLAR.md), şablon
[`src/services/integrations/_template/`](../../../src/services/integrations/_template/)
(iskelet). Lookup/abort/kit için [patterns.md](patterns.md) + `abuse`/`usom`.

**Skill içi referanslar (ihtiyaca göre oku):**
- Dokunulacak dosyalar → [touch-list.md](touch-list.md)
- Kod kalıpları → [patterns.md](patterns.md)
- Doğrulama / fitnes → [verification.md](verification.md)

---

## When invoked

1. **Intake** — kullanıcı vermediyse bir kez sor (eksiklerle ilerleme):
   | Alan | Örnek |
   |------|--------|
   | `id` (kısa, lowercase) | `greynoise` |
   | Display name + i18n keys | GreyNoise |
   | Origins + host permissions | Tek host; `/*` path; **wildcard host yok** (`https://*/*` yasak) |
   | IoC kinds | `ip` \| `domain` \| `url` \| `file` |
   | Auth | API key (header adı) / keyless |
   | Timing | `sync` \| `async` \| `either` |
   | Rate limit default | enabled + intervalMs |
   | Options paneli? | key form + enable + rate-limit (varsayılan: evet) |
   | Popup kart + summary? | varsayılan: evet |
2. **Referans peer seç:** API-key’li → `abuse`; keyless → `usom`; çok türlü IoC → `vt`.
3. Checklist’i kopyala, adım adım işaretle. **Commit etme** — kullanıcı istemedikçe.

---

## Progress checklist

```
Yeni entegrasyon (<id>):
- [ ] 0 Intake kilitlendi
- [ ] 1 src/shared/integrations/catalog.ts satırı (origins, hostPermissions, capabilities,
        retry, rateLimit, optionsTabId, resultCardOrder, enabledByDefault; opsiyonel httpTimeoutMs)
- [ ] 2 Key’li ise: storage-keys + protocol vault enum + API_KEY_STORAGE/TTL + SW handler +
        Options api-keys/state/integration-status (ADR-012; UI storageGet yok)
- [ ] 3 integrations/<id>/ (client, parse, lookup.ts ayrı tercih, plugin, index) —
        abort rethrow + ctx.signal; IP → assertPublicRoutableIp; toLookupError;
        catalog.httpTimeoutMs set ise → integrationRequest({ timeoutMs }) (USOM modeli)
- [ ] 4 register-all.ts + registerIntegrationKit (side-effect)
- [ ] 5 src/shared/scan/peer-to-flat.ts mapper (flat yazıyorsan Zod/ScanPayload senkron)
- [ ] 6 catalog.retry → RETRY_CONFIGS otomatik türetilir — configs.ts’e dokunma
- [ ] 7 testConnection (requiresApiKey ise) → TEST_INTEGRATION_CONNECTION
- [ ] 8 Options HTML (#tab-integration-<id>, panel, enable, rate-*, forms)
- [ ] 9 Options: integrations/<id>/ + form-dirty TRACKED_FORM_IDS + mount-bindings
        (enable/rate/toast; key’li ise save/test/status) + state.ts refs
- [ ] 10 Popup: render-<id>.ts (+ .test.ts) + registerPeerCardRenderer; DOM refs / shouldShowPeerCard
- [ ] 11 Summary: contributors/<id>.ts + register-all + contributors.test.ts + i18n
- [ ] 12 i18n EN + TR (optTab*, kart, errorKey, summary, toast*; placeholder birebir)
- [ ] 13 docs/ENTEGRASYONLAR.md (+ key’li: DEPOLAMA.md)
- [ ] 14 Testler: lookup (+ connection) + drift + contributor + render visibility
- [ ] 15 Doğrulama (verification.md) — CSP connect-src + host_permissions
```

---

## Dokunulmaz (ideal)

Değiştirme / özel-case ekleme:

- Fan-out (`fan-out.ts`) — generic
- Compose / orchestrator — peer-agnostic
- Yeni mesaj **tipi** yok (`TEST_*` / `RUN_*` generic). Key’li vault **enum/storage** genişlemesi dokunulmaz değil — bkz. touch-list
- `wxt.config.ts` / `configs.ts` — catalog’dan türetilir; elle ekleme

Yalnız gerçekten peer-özel davranış gerekiyorsa dar, belgelenmiş istisna.

---

## Phase guide (özet)

### 1 — Catalog (tek SoT meta)

`src/shared/integrations/catalog.ts` → satır.
`resultCardOrder`: max + 10 (vt=10, abuse=20, usom=30 → ≈ 40).
`retry` zorunlu; `wxt` host_permissions + CSP `connect-src` otomatik.

### 2 — Plugin paketi

```text
src/services/integrations/<id>/
  client.ts | <provider>.ts   # fetch + hasApiKey; signal geçir
  parse.ts
  lookup.ts                   # tercih (abuse modeli); _template’de gömülü olabilir
  plugin.ts                   # IntegrationPlugin; registerIntegrationKit
  index.ts
  *.test.ts
```

Status: `ok` | `skipped` | `disabled` | `error`.
`data` = `peerData(detail, signals?)`. Detay: [patterns.md](patterns.md).

**Uyarı:** `_template/plugin.ts` iskelet — abort/kit için patterns + abuse/usom kopyala.

### 3 — Wiring

| Dosya | Ne |
|-------|-----|
| `register-all.ts` | `ALL_PLUGINS` + import |
| `peer-to-flat.ts` | `PEER_TO_FLAT[<id>]` |
| `catalog.retry` | `RETRY_CONFIGS` derive — `configs.ts` dokunma |

`registry.drift.test.ts` zorunlu kılar.

### 4 — Secrets

- `plugin.storage` = metadata; zorunlu yol = SW vault (`SAVE`/`CLEAR`/`HAS`) + TTL
- Vault bugün `vt`\|`abuse` — key’li peer’da protocol/storage/handler/Options genişlet
- HTTP: `integrationRequest` + header auth
- ADR-012: UI raw key `storageGet` yok
- Keyless: `requiresApiKey: false`, vault/key form yok (USOM)

### 5 — Options UI

1. HTML — Abuse/USOM kopyala; id’leri `<id>` yap
2. Rate DOM + **mount-bindings save** (load otomatik ≠ save otomatik)
3. `TRACKED_FORM_IDS` + `state.ts` refs
4. Key’li: api-keys + integration-status + toast i18n

### 6 — Popup kart

- `render-<id>.ts` + `.test.ts` + `registerPeerCardRenderer`
- Shell id / `bindPeerDomRefs`; `shouldShowPeerCard` + pending/error
- `textContent` only; link allowlist

### 7 — Copy summary

- `contributors/<id>.ts` + register + **birim test**
- `disabled`/`skipped` → []; `error` → tek uyarı

### 8 — i18n + docs

- EN + TR: `optTab*`, kart, her `errorKey`, summary (+ `{vars}`), toast ailesi (key’li)
- `docs/ENTEGRASYONLAR.md`; key’li → `DEPOLAMA.md`

---

## Status sözlüğü (lookup)

| status | Ne zaman |
|--------|----------|
| `ok` | Kullanılabilir sonuç |
| `skipped` | Kind / applicable değil |
| `disabled` | Kullanıcı kapalı veya key yok |
| `error` | Çağrı/parse başarısız |

---

## Done criteria

1. `registry.drift.test.ts` geçiyor
2. Lookup (+ connection) + contributor + render testleri yeşil
3. Options: enable, rate save, dirty bar, (varsa) key/status/toast
4. Popup: kart + chip; pending tutarlılığı
5. Manifest: `host_permissions` **ve** CSP `connect-src`
6. [verification.md](verification.md) tamam

Eksik opsiyonel yüzey varsa raporda yaz.
