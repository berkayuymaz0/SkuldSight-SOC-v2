---
name: skuldsight-architecture-audit
description: >-
  Multi-agent architecture audit for SkuldSight: detects structural debt,
  layer/boundary violations, coupling hotspots, god modules, leaky abstractions,
  and proposes incremental or radical remediations with ADRs and C4 diagrams.
  Use when the user asks for mimari denetim, architecture audit, structural
  review, radical refactor, mimari hata, katman ihlali, coupling analysis,
  bounded context split, or references this skill. Distinct from
  skuldsight-multi-agent-review (bug/QA focused, minimal patches).
---

# SkuldSight Architecture Audit (Multi-Agent)

Mimari hataları **kanıtla** bul; gerekirse **radikal** yeniden yapılandırmayı seçenek + risk + migrasyon planı olarak sun. Kod inceleme (bug/QA) değil — yapı, sınır, bağımlılık ve evrim kapasitesi.

**Kaynak dokümanlar (zorunlu okuma, ihtiyaç oldukça):**
- [docs/MIMARI.md](../../../docs/MIMARI.md)
- [docs/MODUL_SINIRLARI.md](../../../docs/MODUL_SINIRLARI.md)
- [docs/MESAJLASMA.md](../../../docs/MESAJLASMA.md)
- [docs/ENTEGRASYONLAR.md](../../../docs/ENTEGRASYONLAR.md)
- [docs/GUVENLIK.md](../../../docs/GUVENLIK.md)

**Skill içi referanslar (progressive disclosure):**
- Agent rolleri → [agents.md](agents.md)
- Anti-pattern kataloğu → [anti-patterns.md](anti-patterns.md)
- Radikal düzeltme playbook → [remediation.md](remediation.md)
- Rapor şablonu → [report-template.md](report-template.md)

---

## When invoked

1. **Mod seç** (kullanıcı net değilse bir kez sor; varsayılan = `audit`):
   | Mod | Amaç | Kod değiştirir mi? |
   |-----|------|-------------------|
   | `audit` | Teşhis + öncelikli borç listesi + seçenekler | Hayır |
   | `plan` | Seçilen bulgular için migrasyon + ADR taslağı | Hayır (yalnız plan/ADR dosyası isteğe bağlı) |
   | `remediate` | Onaylı planı uygula | Evet — kullanıcı onayı şart |
2. **Kapsam** (varsayılan = `full-repo` structural; kullanıcı daraltabilir):
   - `full-repo` | `subsystem:<path>` | `diff` (yalnız uncommitted) | `branch`
3. **Kod review skill ile çakışma:** Bug/runtime/XSS için `skuldsight-multi-agent-review`. Bu skill yalnızca mimari. İkisi birlikte istenirse önce architecture audit, sonra QA review.

---

## Canonical target architecture (SkuldSight)

Bağımlılık yönü (içe doğru):

```text
entrypoints → ui | background | content
ui          → messaging, i18n, shared, core/schemas (tip)
content     → send-to-background, shared, core/ioc (tip)
background  → services, messaging, core
services    → core, messaging, shared(utils)
shared      → core
core        → yalnızca npm / diğer core  (Chrome-free)
```

**Yasak oklar (her zaman P0/P1 aday):**
- `ui|content → services|background` internals
- `core → ui|background|services|chrome`
- `messaging → services|ui`
- Circular: A→B→A üst seviye paketler arasında

Detay: `docs/MODUL_SINIRLARI.md`. Bilinçli split’leri (port-*, `ui/options/mount-bindings.ts` / `mount-*.ts`, result/render-*, `ui/popup/state/*`, `content/state.ts`, `content/highlight/*`, `content/panel/*`) “over-split” diye flagleme — ancak **yanlış katman** veya **çift kaynak gerçeği** varsa flagle.

---

## Orchestration (Inspect → Map → Rank → Propose → [Apply])

### Phase 0 — Context lock (orkestratör, paralel değil)

1. `git status` + scope kararı
2. `docs/MIMARI.md` + `docs/MODUL_SINIRLARI.md` özetini içselleştir
3. Üst seviye envanter (hızlı): `src/` altı dizinler, en büyük dosyalar, `services/scan`, `integrations`, `messaging`, `ui/popup`, `content`
4. Kullanıcı hedefini not et (örn. “USOM/VT peer birleşimi”, “scan pipeline sadeleştir”, “radikal serbest”)

### Phase 1 — Parallel specialist agents

Launch **12 parallel** `generalPurpose` agents (`run_in_background: true` if Multitask Mode). Her agent prompt’una ekle:

- Repo path + scope + mod (`audit`/`plan`)
- Bu skill’in kanonik katman kuralları (yukarıdaki kutu)
- Agent’ın checklist’i ([agents.md](agents.md) ilgili bölüm)
- **Kanıt kuralı:** yol + sembol/import zinciri; spekülatif “best practice” yok
- **Radikal serbestliği:** bulgu `severity` ile işaretlenebilir; uygulama Phase 3’e kadar yasak
- Çıktı formatı: [report-template.md](report-template.md) içindeki finding bloğu
- Kod değiştirme / commit yok

Agent listesi kısaca:

| # | Rol |
|---|-----|
| A1 | Layer & import law |
| A2 | Coupling & cohesion map |
| A3 | Boundary & public API |
| A4 | Scan pipeline topology |
| A5 | Integration plugin fitness |
| A6 | Messaging/port contracts |
| A7 | UI surface architecture |
| A8 | Data ownership & storage |
| A9 | Resilience & failure domains |
| A10 | Abstraction quality & duplication |
| A11 | Evolution & testability seams |
| A12 | Docs vs reality (C4/ADR drift) |

Kullanıcı daraltabilir: “yalnız A1, A2, A4, A10”.

### Phase 2 — Consolidate (orkestratör)

Tüm agent’lar bitince **tek rapor** üret ([report-template.md](report-template.md)):

1. Executive verdict (1 paragraf): mimari sağlık + en büyük 3 risk
2. C4 Container Mermaid (as-is) + isteğe bağlı to-be
3. Dedup findings: severity `S0`–`S3` (aşağıda)
4. Dependency hotspot tablosu
5. **Seçenek seti** her S0/S1 için: Conservative / Balanced / Radical
6. Önerilen apply sırası (strangler-friendly)
7. Explicit: “Radikal değişiklik önerildi mi? Evet/Hayır + gerekçe”

### Phase 3 — Remediate (yalnız `remediate` + açık onay)

Kullanıcı “şunu uygula / radical balanced uygula / P0 uygula” demeden **hiçbir yapısal patch atma**.

Onay sonrası [remediation.md](remediation.md) playbook’unu izle:

1. ADR taslağı (karar + alternatifler + rollback)
2. Fitness checks (import yasakları, test yeşili)
3. İnkremental commit-boyutu PR dilimleri (kullanıcı commit isterse ayrı)
4. Docs sync: `MIMARI.md` / `MODUL_SINIRLARI.md` güncelle

---

## Severity (architecture-specific)

| Sev | Anlam | Örnek |
|-----|-------|-------|
| **S0** | Mimari kırılma; doğru davranış veya güvenlik sınırını bozar | UI→services import; core’da Chrome; secrets UI’da |
| **S1** | Yüksek borç; her feature’ı pahalılaştırır / yanlış dual-source | God orchestrator; circular packages; presentation+legacy çift gerçeği kontrolsüz |
| **S2** | Orta; sınır bulanık, ölçeklenemez | Chatty ports; unbounded shared util; plugin contract drift |
| **S3** | Düşük / kozmetik yapı | Naming tutarsızlığı; doküman lag (davranış doğru) |

Priority order when remediating: **S0 → S1 → S2 → S3**. Runtime bug’ları bu skill’in dışında bırak; QA skill’e yönlendir.

---

## Option framing (zorunlu — radikal dahil)

Her S0/S1 bulgusu için **üç seçenek**:

| Option | Ne zaman | Risk |
|--------|----------|------|
| **Conservative** | Minimal yerel düzeltme, davranış aynı | Düşük |
| **Balanced** | Sınır netleştir + tek kaynak gerçeği; strangler | Orta |
| **Radical** | Modül birleştir/ayır, pipeline yeniden şekillendir, public API kır | Yüksek — migrasyon + rollback şart |

Radikal seçenek **yasak değil**; ama her zaman: blast radius, migrasyon adımları, geri dönüş, doküman/ADR ihtiyacı yazılmalı. Over-engineering’i “Golden Hammer” olarak flagle ([anti-patterns.md](anti-patterns.md)).

---

## Evidence gathering (önerilen komutlar)

Orkestratör veya agent’lar ihtiyaç oldukça çalıştırır:

```bash
# Üst yapı
find src -type d -maxdepth 3 | head -80

# En büyük dosyalar (god-object adayı)
find src -name '*.ts' -not -path '*/node_modules/*' | xargs wc -l | sort -rn | head -25

# Yasak katman import kokuları (örnek)
rg -n "from ['\"]@/services" src/ui src/content || true
rg -n "from ['\"]@/background" src/ui src/content src/core || true
rg -n "chrome\\." src/core || true

# Çift kaynak / legacy köprüleri
rg -n "toLegacy|fromLegacy|LegacyScan|peer-to-flat|hydrate" src --glob '*.ts'
```

Metrik yoksa uydurma; “ölçülemedi” de.

---

## Multitask

Multitask Mode açıksa: 12 agent’ı background’da başlat, turn’ü bitir, bildirim gelince sentezle. Agent işini foreground’da tekrarlama.

---

## Anti-goals

- Diff’teki her satırı “mimari sorun” sayma
- Speculative microservices / event-sourcing dayatma (MV3 extension bağlamına uymuyorsa)
- QA/runtime bug avı (ayrı skill)
- Kullanıcı onayı olmadan radikal rewrite
- Bilinçli SRP split’lerini “over-engineering” diye cezalandırma

---

## After the report

Kullanıcı şunlardan birini derse Phase 3’e geç:

- “Balanced uygula”
- “Radical planı ADR + migrasyon yaz”
- “S0/S1 düzelt”
- “Şu seçeneği uygula: …”

Aksi halde yalnızca raporu bırak.
