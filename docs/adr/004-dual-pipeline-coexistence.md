# ADR-004: Dual pipeline coexistence (streaming vs sync+B)

- Status: Superseded by ADR-011 (pending)
- Date: 2026-07-21
- Scope: `orchestrator`, `with-side-effects`, batch/context-menu

## Context

İki topoloji var: streaming `phase:all` ve sync+Phase B. Cache key async-inclusion taşımıyor; Phase B gate side-effects’te.

## Decision

**Balanced (Faz A):** `ScanPolicy` presets; Phase B orchestrator’da; cache key async bit. Dual path kalır ama sahiplik net.

**Faz B:** ADR-011 ile supersede — tek streaming.

## Alternatives considered

- Conservative: Cache key bit only.
- Balanced: (Faz A seçildi) ScanPolicy + ownership.
- Radical: Tek path (ADR-011).

## Consequences

- Positive: Çağrı matrisi isimlendirilmiş.
- Negative: İki path bakım maliyeti Faz A’da sürer.
- Rollback: Eski boolean flag’ler.

## Fitness / verification

- [ ] Named policy call-sites
- [ ] Cache key tests
