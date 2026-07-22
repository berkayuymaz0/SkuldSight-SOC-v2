# Remediation Playbook (Incremental → Radical)

Bu dosya yalnızca kullanıcı **açıkça** `remediate` / “uygula” / belirli seçeneği onayladığında yüklenir.

## Safety gates

1. **Onay kapısı:** Hangi finding ID’leri + hangi option (Conservative/Balanced/Radical) net değilse dur ve sor.
2. **Davranış kilidi:** Kullanıcı “davranış aynı kalsın” dediyse Radical’de bile dış sözleşme (mesaj şeması, storage key, UI wire) için compat adapter zorunlu.
3. **Güvenlik kilidi:** Layer violation fix’leri S0 — erteleme yok; Radical’i bekletme.
4. **Test kapısı:** Her dilim sonrası ilgili vitest + manuel smoke listesi.
5. **Docs kapısı:** Sınır değiştiyse `MODUL_SINIRLARI.md` / `MIMARI.md` aynı PR diliminde.
6. **Commit:** Kullanıcı istemeden commit yok.

---

## Strategy selection

| Option | Tipik taktik | Dilimleme |
|--------|--------------|-----------|
| Conservative | Import yönü düzelt, lokal extract, dual-write bırak | 1–2 PR |
| Balanced | Strangler: yeni sınır + adapter; eski yolu deprecate | 3–6 PR |
| Radical | Merge/split modules, pipeline reshape, breaking wire | ADR + 4–10 PR; feature flag öner |

**Strangler fig (tercih edilen radikal yol):**
1. Yeni doğru sınırda modül oluştur
2. Trafiği ince facade’den yeni yola al
3. Eski yolu thin deprecate wrapper yap
4. Call-site migrasyon
5. Eski kodu sil + docs

**Big-bang rewrite:** Yalnız kullanıcı özellikle isterse; blast radius + rollback planı yazmadan başlama.

---

## Playbooks by smell

### P-Layer: Yasak import
1. Bağımlılığı messaging/port/DTO’ya taşı
2. `rg` ile benzer ihlalleri tarayıp aynı PR’da temizle (aynı sınıf)
3. İsteğe bağlı fitness: CI’da `rg` fail script

### P-DualTruth: Peer / legacy / presentation
1. Kanonik modeli seç (genelde peer + presentation view)
2. Tek adaptör boundary’de: `toLegacyScanPayload` / `applyPresentationToFlatPayload` (presentation→flat); UI okuma: `composePresentation` / `presentation.cards`
3. UI’yı presentation’a kilitle; services raw’ı UI’dan kov
4. Eski flat yazım yollarını silmeden önce read-path migrate

### P-GodOrchestrator: scan/**
1. Policy (flags/cache) / execution (fan-out) / side-effects (persist) dosya sınırlarını netleştir
2. Public `runScan*` facade ince kalsın
3. Phase B ownership tek modüle
4. Test: flag matrisi + timeout partial success

### P-PluginDrift: integrations
1. Catalog alanlarını tek kaynak yap; registry türetilsin veya drift test
2. Provider parse’ı `integrations/<id>/` içinde tut
3. UI generic peer slot; provider-specific yalnızca render adapter

### P-Circular
1. Paylaşılan tipi aşağıya (`core`/`shared`) indir
2. Bir yönü event/callback/interface ile tersine çevir
3. Cycle kırılana kadar başka refactor yok

### P-UILeak
1. Port client yalnızca wire DTO görsün
2. Threat cards presentation’tan beslensin
3. Options: settings okuma gateway ile; services import yok

---

## ADR template (plan veya remediate başında)

`docs/adr/NNN-short-title.md` (kullanıcı path isterse ona uy):

```markdown
# ADR-NNN: <karar başlığı>

- Status: Proposed | Accepted | Superseded by ADR-XXX
- Date: YYYY-MM-DD
- Scope: <paths / subsystems>

## Context
<problem + forces>

## Decision
<seçilen option: Conservative | Balanced | Radical — ne yapılacak>

## Alternatives considered
- Conservative: …
- Balanced: …
- Radical: …
- Rejected: … (neden)

## Consequences
- Positive: …
- Negative / risk: …
- Migration steps: 1…n
- Rollback: …

## Fitness / verification
- [ ] yasak import rg clean
- [ ] vitest …
- [ ] manual smoke …
- [ ] docs updated
```

---

## C4 update rule

- Container diyagramı değiştiyse `docs/MIMARI.md` Mermaid güncelle
- Component detayı yalnızca etkilenen alt sistem için
- “To-be” diyagramını “As-is” ile yan yana koy; migrate bitince to-be → as-is

---

## Suggested PR slice sizes

1. **Fence:** yasak import’ları kes + test/fitness
2. **Seam:** yeni modül + adapter (henüz default path eski)
3. **Flip:** default yeni path
4. **Purge:** ölü kod + docs
5. **Hardening:** drift tests / rate-limit / peer timeout bulkhead

Her dilim merkeze alınabilir (mergeable) olmalı; “yarım migrate” main’de günlerce kalmasın — dual-write süresi bilinçli ve kısa.

---

## When to stop / escalate

- Kullanıcı scope dışına çıkan breaking wire istiyor ama consumers net değil → dur, inventory çıkar
- Güvenlik (XSS, key leak) mimari dilime karıştı → önce güvenlik fix, sonra yapı
- Agent’lar çelişiyor (A4 vs A10) → orkestratör tek karar + ADR’de kaydet
