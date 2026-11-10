# Verification — yeni entegrasyon kabul kriterleri

## Otomatik

```bash
# Drift (catalog ↔ registry ↔ PEER_TO_FLAT ↔ RETRY_CONFIGS)
npx vitest run src/services/integrations/registry.drift.test.ts

# Peer birim testleri
npx vitest run src/services/integrations/<id>/

# Summary contributor (summary varsayılan evet ise zorunlu)
npx vitest run src/shared/summary/contributors/

# Popup kart visibility (kart üretildiyse)
npx vitest run src/ui/popup/result/threat/render-<id>.test.ts
```

Beklenen drift assert’leri (`registry.drift.test.ts` ile hizalı):
- sorted catalog ids === registered plugin ids
- her catalog id → `PEER_TO_FLAT[id]` function
- her catalog id → `RETRY_CONFIGS[id]` **ve** `RETRY_CONFIGS[id]` ≡ `catalog.retry` (yoksa FALLBACK) — `maxAttempts` / backoff*
- plugin `capabilities.timing` === catalog timing
- (ikisi tanımlıysa) `plugin.rateLimit.default` === `catalog.rateLimit.default`

Contributor test sözleşmesi (`<id>` için):
- `applies(kind)` doğru kinds
- `ok` → satır(lar)
- `error` → tek `summaryPeerError` uyarı
- `disabled` / `skipped` → `[]`

Render visibility (kart varsa): `disabled` gizle; data varken göster; pending sınırları.

## Manuel / smoke

### Options
- [ ] Yeni sekme görünür (`optTab*`)
- [ ] Enable checkbox kaydı + dirty bar (`TRACKED_FORM_IDS`)
- [ ] Rate-limit slider + enable **kaydı** (`integrationRateLimits` — mount-bindings submit)
- [ ] (Key’li) Test/save/clear; presence; vault enum’da `<id>`; 14g TTL / expired→missing
- [ ] (Key’li) UI’da raw key `storageGet` yok (ADR-012) — messaging SAVE/HAS/CLEAR allowlist
- [ ] (Key’li) integration status + toast (`toast*TestOk/Fail` vb.)

### Popup / scan
- [ ] Uygun kind → peer slot `ok` veya beklenen `skipped`
- [ ] Yanlış kind → `skipped`
- [ ] Key yok / disabled → `disabled`
- [ ] Provenance chip + kart body; pending/error chip tonları
- [ ] Streaming: peer bitince partial; hepsi bitince final
- [ ] Partial’ta `pendingPeers` ↔ `peerSlots[id].status=pending` (yalnız global `asyncPeersPending` değil)
- [ ] Abort/cancel veya Phase B timeout/disconnect → pending demote, loading false (`finalizePendingScanPayload`)
- [ ] IP peer: private/RFC1918 IoC dış API’ye gitmez

### Copy summary
- [ ] Options copy-section listesinde yeni section’lar
- [ ] Triage/report defaultOn
- [ ] error → tek uyarı; disabled → sessiz

### Manifest
- [ ] Build sonrası `host_permissions` ⊂ catalog `hostPermissions`
- [ ] Build sonrası CSP `connect-src` ⊂ catalog `origins`
- [ ] İstek permission hatası değil (CORS/404 ayrı)

## Güvenlik hızlı tarama

```bash
# ADR-012: UI raw key storageGet (DOM id / SAVE_API_KEY mesajları beklenen)
rg -n "storageGet" src/ui
# Vault enum / presence
rg -n "z\\.enum\\(\\['vt'|getStoredApiKeyState|API_KEY_STORAGE" src/messaging src/services/storage.ts

# Secret query string
rg -n "api[_-]?key=" src/services/integrations/<id>

# Peer render XSS
rg -n "innerHTML|insertAdjacentHTML" src/ui/popup/result/threat/render-<id>.ts

# Key material in logs / error surface
rg -n "console\\.(log|error|warn)|logBackgroundError" src/services/integrations/<id>
```

Beklenen:
- UI raw key yok; SAVE/HAS/CLEAR messaging
- services header auth; query’de secret yok
- render: `textContent` only
- key log/toast/analytics’te yok; timeout → `errorPeerTimeout` i18n

## Dokunulmaz regresyon

- [ ] `fan-out.ts` / `compose.ts` değişmedi (veya generic + gerekçe)
- [ ] Keyless: protocol vault şemaları değişmedi; key’li: vault enum/storage genişlemesi **beklenen**
- [ ] Mevcut VT/Abuse/URLScan/USOM drift + lookup testleri yeşil

## Rapor şablonu (bitiş mesajı)

1. **id** + timing + kinds + auth
2. Dokunulan dosya sayısı / gruplar
3. Bilinçli atlanan opsiyoneller
4. Test komutları + sonuç
5. Kalan manuel smoke
