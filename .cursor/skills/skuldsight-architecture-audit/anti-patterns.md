# Architecture Anti-Pattern Catalog (SkuldSight-tuned)

Kaynak sentezi: community architecture-review skills, structural-integrity checklists, modular-decomposition coupling patterns — MV3 extension bağlamına uyarlandı.

Her madde: **Belirti → Etki → Tipik sev → İlk müdahale**.

---

## Structural

### Big Ball of Mud
- **Belirti:** Her paket her paketi import eder; sınır yok.
- **Etki:** Değişiklik maliyeti öngörülemez.
- **Sev:** S0–S1
- **Müdahale:** Önce yasak import fitness; sonra strangler ile bounded modules.

### Circular Dependencies
- **Belirti:** A→B→A (veya 3-cycle) üst paketlerde.
- **Etki:** Test/init sırası kırılır; refactor imkânsız.
- **Sev:** S1
- **Müdahale:** Ortak tipi `core`/`shared`’e çek; yönü tek taraflı yap.

### God Module / God Orchestrator
- **Belirti:** 800+ LOC tek dosya; scan+IO+mapping+policy bir arada.
- **Etki:** Her değişiklikte regresyon.
- **Sev:** S1
- **Müdahale:** Policy / IO / mapping ayır; public facade ince kalsın.

### God Package / Util Dump
- **Belirti:** `shared/` veya `helpers/` sınırsız büyüyor; domain logic içeride.
- **Etki:** Gizli coupling.
- **Sev:** S2
- **Müdahale:** Domain’e geri taşı; shared’de yalnızca gerçekten çapraz kesit.

### Layer Violation
- **Belirti:** UI/content → services; core → chrome.
- **Etki:** Güvenlik + test + bundle sınırı çöker.
- **Sev:** S0
- **Müdahale:** Anında kes; messaging/port üzerinden konuş.

---

## Boundary & Contract

### Leaky Abstraction
- **Belirti:** UI VT raw JSON / storage internal shape biliyor.
- **Etki:** Provider değişince UI cascade.
- **Sev:** S1
- **Müdahale:** Presentation/DTO boundary; anti-corruption adapter.

### Dual Source of Truth
- **Belirti:** Peer model + legacy flat + presentation hydrate paralel “kanonik”.
- **Etki:** Sync bug’ları, yarım migrasyon.
- **Sev:** S1
- **Müdahale:** Tek yazım modeli seç; diğerleri derived + tek adapter.

### Catalog / Registry Drift
- **Belirti:** Catalog’da var, registry yok (veya timeout/capability uyumsuz).
- **Etki:** “Enabled” ama çalışmaz / sessiz no-op.
- **Sev:** S1–S2
- **Müdahale:** Tek generator veya CI drift test.

### Spaghetti Integration
- **Belirti:** Her provider için özel UI+scan+handler kopyası, ortak plugin yok.
- **Etki:** N. provider maliyeti lineer değil üstel.
- **Sev:** S1
- **Müdahale:** Plugin contract güçlendir; UI generic peer shell.

### Implicit Runtime Dependency
- **Belirti:** Init sırası / side-effect import’a bağlı gizli kayıt.
- **Etki:** Tree-shake veya test’te “yok”.
- **Sev:** S2
- **Müdahale:** Explicit register; test’te reset seam.

---

## Coupling smells

### Chatty Interface
- **Belirti:** İnce taneli onlarca mesaj / storage round-trip.
- **Etki:** SW thrash, race.
- **Sev:** S2
- **Müdahale (ayır):** (1) storage/settings → batch read / tek snapshot DTO; (2) port → tek bağlantı üzerinde progressive event stream (`partial|final`, ADR-011). Partial’ları birleştirip “tek final”e indirgeme / streaming’i iptal etme **yasak**.

### Feature Shotgun
- **Belirti:** Basit özellik 8+ dizinde dokunuş.
- **Etki:** Parallel work çatışır.
- **Sev:** S1–S2
- **Müdahale:** Feature-oriented cluster veya facade.

### Premature Abstraction
- **Belirti:** Tek kullanım için generic framework.
- **Etki:** Anlaşılmazlık.
- **Sev:** S3 (bazen S2)
- **Müdahale:** Inline et; 2. kullanımda extract.

### Missing Abstraction
- **Belirti:** 3+ kopya aynı error/timeout mapping.
- **Etki:** Drift.
- **Sev:** S2
- **Müdahale:** Shared helper — ama katman doğru yerde.

### Golden Hammer
- **Belirti:** Her şeye port / her şeye plugin / gereksiz event-sourcing.
- **Etki:** Over-engineering.
- **Sev:** S2–S3
- **Müdahale:** Problem fit’i ölç; simpler path seç.

---

## Resilience / ownership

### Shared Mutable Brain
- **Belirti:** Global session map / cs state herkes yazar.
- **Etki:** Race, stuck UI.
- **Sev:** S1
- **Müdahale:** Tek owner + explicit transitions.

### No Failure Bulkhead
- **Belirti:** Bir peer timeout tüm Phase B’yi veya UI’yı kilitler (tasarım olarak).
- **Etki:** Cascading failure.
- **Sev:** S1
- **Müdahale:** Per-peer timeout + partial success first-class.

### Accidental Vendor Lock-in
- **Belirti:** VirusTotal şekli domain modeli olmuş.
- **Etki:** İkinci provider uyumsuz.
- **Sev:** S1–S2
- **Müdahale:** Neutral peer model; VT adapter’da kalsın.

### Config-in-Code Sprawl
- **Belirti:** Timeout/limit magic number dağınık.
- **Etki:** Tutarsız davranış.
- **Sev:** S2
- **Müdahale:** catalog / rate-limits tek kaynak.

---

## Documentation

### Docs Rot / Phantom Architecture
- **Belirti:** MIMARI.md ile kod uyumsuz.
- **Etki:** Yanlış kararlar.
- **Sev:** S2–S3
- **Müdahale:** C4 as-is güncelle; karar için ADR.

### Undocumented One-Way Door
- **Belirti:** Geri dönüşü pahalı karar ADR’siz.
- **Etki:** Tekrar tartışma / regress.
- **Sev:** S2
- **Müdahale:** ADR yaz (plan modu).

---

## Severity quick map

| Pattern | Default |
|---------|---------|
| Layer violation / secrets in UI / core+chrome | S0 |
| Circular, god orchestrator, dual truth, leaky provider in UI | S1 |
| Chatty, util dump, catalog drift (non-fatal), docs rot | S2 |
| Naming, premature abstraction (zararsız) | S3 |
