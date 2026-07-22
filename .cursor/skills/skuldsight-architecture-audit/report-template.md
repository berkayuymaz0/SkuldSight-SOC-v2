# Architecture Audit Report Template

Orkestratör final raporu bu iskeleti doldurur. Agent ara çıktıları da finding bloğunu kullanır.

---

## Agent finding block (her bulgu)

````markdown
### [FINDING-ID] <kısa başlık>
- **Agent:** A#
- **Severity:** S0 | S1 | S2 | S3
- **Smell:** <anti-patterns.md adı>
- **Evidence:** `path/file.ts` (+ sembol / import zinciri)
- **Impact:** <değişiklik maliyeti / failure / güvenlik sınırı>
- **Options:**
  - Conservative: …
  - Balanced: …
  - Radical: …
- **Recommended:** Conservative | Balanced | Radical
- **Dependencies:** <diğer FINDING-ID’ler>
````

Temiz agent: `Bu boyutta mimari ihlal bulunmadı.`

---

## Consolidated report

Aşağıyı kopyala; iç içe mermaid için dört backtick kullan (dış markdown fence ile çakışmasın).

````markdown
# Architecture Audit — <repo/scope> — <date>

## Verdict
<1 paragraf: sağlık + en büyük 3 risk. Radikal öneri var mı?>

## Scope & mode
- Mode: audit | plan | remediate
- Scope: full-repo | subsystem | diff | branch
- Agents run: A1–A12 (veya subset)
- Intentional non-issues: <bilinçli split’ler vb.>

## C4 — Container (as-is)
```mermaid
flowchart TB
  …
```

## C4 — Container (to-be)  <!-- yalnızca öneri varsa -->
```mermaid
flowchart TB
  …
```

## Summary table
| Agent | Findings | Highest sev | Notes |
|-------|----------|-------------|-------|
| A1 | n | S? | |

## Hotspots
| Area | Signal | Why it matters |
|------|--------|----------------|
| … | LOC / import density / dual truth | … |

## Findings (dedup, S0→S3)
### S0
…
### S1
…
### S2
…
### S3
…

## Recommended roadmap
| Step | Findings | Option | Blast radius | Prerequisite |
|------|----------|--------|--------------|--------------|
| 1 | … | … | … | … |

## Fitness functions to add
- [ ] `rg` yasak import CI
- [ ] catalog↔registry drift test
- [ ] …

## ADR candidates
- ADR: …
- ADR: …

## Explicit non-goals / deferred
- QA/runtime → skuldsight-multi-agent-review
- …

## Next user action
Audit tamam. Uygulama için: “S0 Balanced uygula” / “Radical için ADR yaz” / “Yalnız plan”.
````

---

## Dedup rules

- Aynı root cause → tek FINDING; `Kaynak agent’lar: A1, A10`
- Layer violation vs leaky abstraction ayrıysa ayrı tut; roadmap’te sıraya koy
- S3’leri roadmap’e şişirme; “batch cosmetic” diye grupla
