---
name: skuldsight-multi-agent-review
description: >-
  Runs SkuldSight's 16-agent Inspect-then-Plan code review (static, runtime,
  MV3 security, perf, architecture, tests, messaging/ports, scan pipeline,
  integrations, content IoC, popup/options UI, storage/privacy, i18n, Zod/wire
  types, observability, docs). Use when the user asks for multi-agent review,
  multi agent QA, 16 agent review, Inspect-then-Plan, kod inceleme orkestrasyonu,
  SkuldSight code review agents, or references docs/MULTI_AGENT_CODE_REVIEW.md.
---

# SkuldSight Multi-Agent Code Review

## When invoked

1. **Read** the canonical prompt: [docs/MULTI_AGENT_CODE_REVIEW.md](../../../docs/MULTI_AGENT_CODE_REVIEW.md) (Prompt section). Follow it as source of truth.
2. **Scope** (default): uncommitted changes — `git status`, `git diff`, untracked files. Override if user says branch / PR / full repo.
3. **Do not** commit or apply fixes unless the user explicitly asks after the report.

## Orchestration

Launch **16 parallel** `generalPurpose` background agents (one per role below). Each agent prompt must include:

- Repo path and scope (uncommitted / branch / PR)
- That agent’s role checklist from the doc
- Inspect-then-Plan rules (evidence-only; no speculative refactors; don’t flag intentional SRP splits)
- Output format: `[SORUN]` / `[DOSYA]` / `[KÖK NEDEN/RİSK]` / `[ÇÖZÜM]` / `[ÖNCELİK]`; or exactly `Tüm metrikler standartlara uygun. Müdahale gerekmiyor.`
- No code changes / no commits

After all 16 finish, produce **one consolidated report**:

1. Summary table (agent → findings count / clean)
2. Deduplicated P0 → P3 list (merge overlaps; note source agents)
3. Suggested apply order (3–7 steps)
4. Explicit security clean/not-clean line

Priority: **P0 runtime/security → P1 behavior/perf → P2 maintainability → P3 test/docs/i18n**.

## Agent roster (16)

| # | Role | Primary paths |
|---|------|----------------|
| 1 | Statik Analiz & Temizlik | changed TS |
| 2 | Runtime & Edge-Case QA | ports, scan session, pending peers |
| 3 | Extension Güvenlik (OWASP+MV3) | DOM, sender-guards, CSV, secrets |
| 4 | Performans & Kaynak | content hot-path, mark budget, storage IPC, AbortSignal/throttle, unbounded maps, popup redraw (checklist = `docs/MULTI_AGENT_CODE_REVIEW.md` §Agent 4) |
| 5 | Mimari & Clean Code | MODUL_SINIRLARI, DRY, error handling |
| 6 | Test & Coverage | `*.test.ts`, vitest.config |
| 7 | Messaging & Port | `messaging/`, `background/handlers/ports.ts`, `*-port-client.ts` |
| 8 | Scan Pipeline | `services/scan/**` |
| 9 | Entegrasyon & Rate-Limit | integrations, catalog, rate-limiter |
| 10 | Content & Page IoC | `content/**`, `core/ioc/**` |
| 11 | Popup / Options UI | `ui/popup/**`, `ui/options/**` |
| 12 | Storage & Privacy | storage keys, news prune, API keys |
| 13 | i18n | `i18n/messages/en.ts`, `tr.ts` |
| 14 | Tip & Şema | `core/schemas/**`, presentation/legacy |
| 15 | Observability | catch/log tags, persist vs UI errors |
| 16 | Docs & Regresyon | `docs/**` vs behavior changes |

User may narrow: e.g. “yalnız Agent 3, 7, 8”.

## Multitask

If Multitask Mode is on: start all agents with `run_in_background: true`, end turn, synthesize when notified. Do not re-do agent work in the foreground.

## After the report

If user says “düzeltmeleri uygula” / “P0 uygula”: switch to implementation; keep patches minimal and evidence-based.

## Related

Structural debt, layer violations, radical reshape → [`skuldsight-architecture-audit`](../skuldsight-architecture-audit/SKILL.md) (not this skill).
