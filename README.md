<div align="center">

# SkuldSight SOC

**Threat intel, analyst-grade — right in your browser.**

Scan IPs, domains, URLs and file hashes via VirusTotal and AbuseIPDB, run batch triage, get on-page IOC badges, follow security news and USOM alerts. Built for SOC workflows.

[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/mjdpoecgbpenpkadhnkkogifbmmfkjnn?style=for-the-badge&logo=googlechrome&logoColor=white&label=Chrome%20Web%20Store&color=4285F4)](https://chromewebstore.google.com/detail/skuldsight-soc/mjdpoecgbpenpkadhnkkogifbmmfkjnn)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-1f6feb?style=for-the-badge&logo=googlechrome&logoColor=white)
![VirusTotal](https://img.shields.io/badge/VirusTotal-API%20v3-394EFF?style=for-the-badge&logo=virustotal&logoColor=white)
![AbuseIPDB](https://img.shields.io/badge/AbuseIPDB-enrichment-FF5252?style=for-the-badge)
![WXT](https://img.shields.io/badge/WXT-0.20-646cff?style=for-the-badge)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![i18n](https://img.shields.io/badge/i18n-EN%20%7C%20TR-2ea043?style=for-the-badge)

<a href="https://chromewebstore.google.com/detail/skuldsight-soc/mjdpoecgbpenpkadhnkkogifbmmfkjnn">
  <img src="https://img.shields.io/badge/Add%20to%20Chrome-Install-34A853?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Add to Chrome" height="40" />
</a>

[Features](#-features) · [Install](#-install) · [Configuration](#-configuration) · [Project structure](#-project-structure) · [IoC detection](#-ioc-detection-pipeline) · [On-page badges](#-on-page-badge-pipeline) · [Security](#-security) · [Development](#-development)

</div>

---

## Why SkuldSight

> SOC analysts validate dozens of indicators a day — copy a hash, open a tab, paste, repeat. SkuldSight collapses that loop into one place: lookups from the toolbar popup, side panel, or context menu; batch triage; on-page badges; and a local analytics dashboard, with VirusTotal engine results and optional AbuseIPDB enrichment, all without leaving the page you're investigating.

- **One-click IoC lookup** from the popup, side panel, or context menu.
- **Direct-to-source** — scans go straight to VirusTotal / AbuseIPDB; API keys live in your browser only.
- **SOC-tuned** — Quick / Detailed / Analyst presets, reanalyze, scan history, security feeds, and a local analytics dashboard.

---

## Features

### Every IoC's verdict in seconds

Look up any **IP, domain, URL, or file hash** from the popup or side panel and get the full picture in a single result card: reputation score, per-engine VirusTotal detections, and network intel (ASN, owner, country, last analysis).

- **VirusTotal API v3** engine breakdown — malicious / suspicious / undetected / clean.
- **AbuseIPDB enrichment** for IPs — confidence score, report counts, last-reported time.
- **Heimdall** composite verdict — SkuldSight's scoring layer on top of VT/Abuse threat levels.
- **Reanalyze** straight from the card to force a fresh VirusTotal run.
- One-click **Copy summary** for ticket-ready notes.

### Triage a whole batch at once

Paste **hundreds of indicators** — one per line — and watch them resolve live. The queue is **rate-limit aware**, so you stay within VirusTotal / AbuseIPDB quotas while every line gets a clear **malicious / suspicious / clean** label.

- Mixed IPs, domains, URLs, and hashes in the same batch.
- Live progress counter and per-row status (`PENDING` → verdict).
- Export results to CSV for incident logs.

### IOC badges, right on the page

On-page detection highlights **IPs, domains, URLs, and hashes** as you browse HTTPS pages. Click any badge for an instant reputation panel — no copy-paste, no tab switching.

- Auto-detects indicators in page text as you read.
- Non-destructive **overlay badges** — page DOM text is left intact.
- Inline panel with the same VT + AbuseIPDB summary.
- Toggle the whole feature off in Settings when you don't need it.

Details: [On-page badge pipeline](#-on-page-badge-pipeline).

### Know your threat landscape

A **local-only** dashboard turns your scan history into insight — nothing leaves the browser.

- Totals for scans, malicious, and suspicious hits.
- **14-day activity** volume chart.
- Threat distribution (malicious / suspicious / clean) and a breakdown by IoC type.
- Latest-batch summary at a glance.

### Security news and USOM alerts

Stay current without opening another tab. SkuldSight pulls **RSS security news** and **USOM alerts** from `siberguvenlik.gov.tr` into the popup feed panel.

- Cyberscoop, BleepingComputer, The Hacker News, SecurityWeek, KrebsOnSecurity, and more.
- USOM official cyber-security advisories with search and copy.
- Optional desktop notifications when new items arrive on automatic refresh.

### Tune the depth: Quick → Analyst

Three presets control how deep each scan goes, balancing detail against API quota:

- **Quick** — report only, no extra VT relationship or MITRE calls.
- **Detailed** — full pivots (related IoCs, communicating files) plus file MITRE.
- **Analyst** — Detailed depth with extended AV labels and wider AbuseIPDB report/overview windows.

Checkboxes let you override individual pivots, threat labels, and AbuseIPDB lookback windows.

> [!TIP]
> The UI is fully **bilingual (English / Turkish)** — switch languages from the header at any time.

---

## Install

### From the Chrome Web Store (recommended)

**[Add to Chrome →](https://chromewebstore.google.com/detail/skuldsight-soc/mjdpoecgbpenpkadhnkkogifbmmfkjnn)**

### From source (development)

**Requirements:** Node.js 18+, npm 9+, Chrome 102+ (MV3 side panel support).

```bash
npm ci
npm run dev   # opens dev Chrome + HMR (see docs/GELISTIRME.md#dev-yapılandırması)
# or
npm run build
```

**Development (`npm run dev`):** WXT opens a separate Chrome window with a persistent profile (`.wxt/chrome-profile/`). Settings and scan history survive across restarts. Config: `web-ext.config.ts`, `wxt.config.ts`.

**Production:** load unpacked from `.output/chrome-mv3/` at `chrome://extensions`.

**Manual dev load** (optional): set `disabled: true` in `web-ext.config.ts`, then Load unpacked → `.output/chrome-mv3-dev/`.

> [!NOTE]
> v2.0 is built with [WXT](https://wxt.dev/) and TypeScript. A build step is required before loading the extension.

---

## Configuration

Open **Settings** and add your API keys:

| Key | Required | Purpose |
|-----|----------|--------|
| VirusTotal API | Yes | All scans |
| AbuseIPDB API | No | IP enrichment only |

> [!IMPORTANT]
> Keys are stored in `chrome.storage.local` only (14-day TTL) and are never logged or transmitted anywhere except VirusTotal / AbuseIPDB. Private/reserved IPs are blocked before any outbound request. Rotate keys periodically — expired keys are cleared automatically.

Rate limits are configurable under **Options → General → Behavior → Rate limits**. Defaults: VirusTotal enabled at 16s interval; AbuseIPDB disabled (5s interval when enabled).

---

## Project structure

Built with WXT — entrypoints, manifest, and CSP are generated from [`wxt.config.ts`](wxt.config.ts).

```
src/
  entrypoints/     # WXT: background, popup, sidepanel, options, content
  background/      # Service worker wiring (init + handlers/)
  core/            # Chrome-free: ioc (detect + extract + validate), scoring, schemas
  services/
    integrations/  # vt/, abuse/, _template/ (client + parse per provider)
    rate-limiter/  # Per-integration throttle + global scan queue
    scan/          # Orchestrator, presets-runtime, reanalyze, ip-providers
    feeds/         # RSS, USOM, alarms, cache
    storage.ts     # Typed chrome.storage
  messaging/       # @webext-core/messaging + sender guards + broadcast
  shared/          # Presets, summary/, storage-gateway, core constants
  i18n/            # messages/en.ts + tr.ts
  ui/              # Popup + options DOM logic
  content/         # page-ioc, observe, badge-visibility, content-scan, panel/
public/
  styles/          # Shared CSS (tokens, popup, options, content)
wxt.config.ts      # Manifest, CSP, permissions
```

<details>
<summary><b>WXT entrypoints</b></summary>

<br />

Unlike v1 (plain MV3 with manual `importScripts` ordering), v2.0 uses WXT entrypoints. Each surface is a separate entry under `src/entrypoints/`:

- `background.ts` — service worker hub
- `popup/` — toolbar popup UI
- `sidepanel.html` — same UI as popup, docked in Chrome's side panel
- `options/` — tabbed settings (analytics, integrations, general, data), API keys
- `content.ts` — HTTPS page IOC badges

WXT bundles TypeScript, resolves imports, and emits `.output/chrome-mv3/` (or `-dev/` with HMR). No manual script load order to maintain.

</details>

---

## IoC detection pipeline

SkuldSight uses **two complementary pipelines** to recognize indicators. Both share the same validation rules under `src/core/ioc/validate/` so popup classification and on-page badges stay consistent.

```mermaid
flowchart TB
  subgraph classify [Classify — single token]
    Input1[Popup / batch / context menu]
    Norm[normalizeIocInput]
    Detect[detectIoc]
    Input1 --> Norm --> Detect
  end

  subgraph extract [Extract — page text]
    Input2[Text node]
    Refang[refangTextWithMap]
    Registry[DEFAULT_EXTRACTORS]
    Badges[IocRange badges]
    Input2 --> Refang --> Registry --> Badges
  end

  subgraph validate [Shared validate]
    VDomain[domain PSL]
    VUrl[url]
    VIp[ip]
    VFile[file]
  end

  Detect --> validate
  Registry --> validate
```

### Classify (single token)

Used when you paste or type **one indicator** in the popup, batch file, or context menu.

1. `normalizeIocInput` strips quotes and refangs common defangs (`hxxps://`, `evil[.]com`).
2. `detectIoc` classifies the token as URL, IP, file hash, or domain (or `unknown`).

Entry point: [`src/core/ioc/detect.ts`](src/core/ioc/detect.ts) · wired through [`src/services/scan/orchestrator.ts`](src/services/scan/orchestrator.ts).

### Extract (page text)

Used by the **content script** to find indicators in visible page text and render badges.

1. **Refang** — `refangTextWithMap` normalizes defanged text while preserving original character offsets for display.
2. **Extractor registry** — plugins run in priority order; each produces candidates from regex/heuristics.
3. **Occupied ranges** — higher-priority matches block overlapping lower-priority ones (e.g. URL hostname does not also get a domain badge).
4. **Validate** — PSL domain check (`tldts`), public-routable IP filter, URL/hash format rules.

Entry point: [`src/core/ioc/extract/collect-ranges.ts`](src/core/ioc/extract/collect-ranges.ts) · consumed by [`src/content/observe.ts`](src/content/observe.ts).

### Extractor priority

| Priority | Kind | Scannable | Role |
|----------|------|-----------|------|
| 10 | email | no | Marks range as occupied only — prevents local-part false positives |
| 20 | url | yes | HTTP(S) and defang URLs |
| 30 | ip | yes | Public routable IPv4/IPv6 only (badge path) |
| 40 | domain | yes | PSL-validated domains |
| 50 | file | yes | MD5 / SHA1 / SHA256 |

### Module layout (`src/core/ioc/`)

```
core/ioc/
  detect.ts           # classify (popup / batch)
  normalize.ts        # refang for page extract
  validate/           # shared rules: domain, url, ip, file
  extract/            # registry + per-kind extractors
  patterns/           # shared regex constants
```

### Supported types today

| Kind | Classify | Page badge | Notes |
|------|----------|------------|-------|
| url | yes | yes | |
| ip | yes | yes | Private/reserved IPs blocked before external lookup |
| domain | yes | yes | Public Suffix List validation; rejects `readme.txt`-style FPs |
| file | yes | yes | MD5, SHA1, SHA256 |
| email | no | no | Occupied only — stops domain badges inside addresses |

### Tests

Golden cases live in [`src/core/ioc/extract/collect-ranges.test.ts`](src/core/ioc/extract/collect-ranges.test.ts) and [`src/core/ioc/detect.test.ts`](src/core/ioc/detect.test.ts) to keep classify and extract behavior aligned.

---

## On-page badge pipeline

After extract produces `IocRange`s, the **content script** turns them into clickable overlay badges without mutating page text. Older versions wrapped matches in token `<span>`s; the current path keeps live text nodes and paints badges in a fixed overlay root.

```mermaid
flowchart TB
  subgraph observe [Observe and scan]
    MutObs[MutationObserver]
    Queue[pendingMutationRoots]
    IdleScan[requestIdleCallback flush]
    Walker[Visible text nodes]
    Collect[collectIocRanges]
    MutObs --> Queue --> IdleScan --> Walker --> Collect
  end

  subgraph overlay [Overlay registry]
    Hits[IocHit textNode + offsets]
    Root[data-vt-badge-overlay]
    Collect --> Hits
    Hits --> Root
  end

  subgraph sync [Position and visibility]
    Scroll[scroll / resize]
    Raf[scheduleBadgeSync rAF]
    Position[pickFirstRenderableRect]
    Vis[isAnchorRenderable]
    Scroll --> Raf --> Position --> Vis
    Hits --> Raf
  end

  subgraph panel [Inline scan panel]
    Click[badge click]
    Cache[inlineScanCache]
    Bg[background SCAN_SINGLE]
    Click --> Cache
    Click --> Bg
  end

  Root --> Click
```

### Scan and observe

Used when badges are enabled and the page is not blacklisted.

1. **Bootstrap** — `startDomainObserver` scans `document.body`, creates the overlay root, then attaches a `MutationObserver` (`childList`, `subtree`, `characterData`, plus `style`/`class`).
2. **Queue mutations** — changed subtrees land in `pendingMutationRoots`; self-owned overlay nodes are ignored to avoid feedback loops.
3. **Idle flush** — `requestIdleCallback` (or a 120ms timeout fallback) processes up to `MAX_MUTATION_ROOTS_PER_FLUSH` roots and `MAX_TEXT_NODES_PER_FLUSH` text nodes per tick.
4. **Viewport gate** — full-document walks prefer in-viewport text; `code`/`pre` blocks also require a visible rect before extract runs.
5. **Record hits** — for each `IocRange`, create a badge button, append it to the overlay root, and store an `IocHit` (`textNode`, `start`/`end`, `snapshot`, `badge`).

Entry point: [`src/content/observe.ts`](src/content/observe.ts) · ranges from [`collectIocRanges`](src/core/ioc/extract/collect-ranges.ts).

### Overlay model (non-destructive)

Each hit is a live text-node range, not a rewritten DOM fragment:

| Piece | Role |
|-------|------|
| `IocHit` | Anchors a badge to `textNode` + character offsets + text `snapshot` |
| Overlay root | Fixed layer (`data-vt-badge-overlay`) — `pointer-events: none` except badges |
| `snapshot` | Invalidates hits when the text node’s value changes |
| `MAX_BADGES` (120) | Hard cap; detached / hidden hits are reclaimed to free slots |

Clearing decorations removes the overlay root and hit registry without touching host page text. See [`src/content/state.ts`](src/content/state.ts) and [`src/content/panel/mount.ts`](src/content/panel/mount.ts).

### Position and visibility

Scroll and resize do **not** rescan every frame. They schedule a coalesced sync:

1. **`scheduleBadgeSync`** — cancels any pending `requestAnimationFrame` and queues one `syncAllBadges` tick.
2. **`reclaimBadgeBudget`** — runs once per sync tick (not per scroll event).
3. **`positionBadge`** — builds a `Range`, reads `getClientRects`, and places the badge at the **first** renderable rect (`pickFirstRenderableRect`).
4. **`isAnchorRenderable`** — parent must be renderable; rect in viewport; not clipped by overflow ancestors; near the top, sticky/fixed headers are probed via `elementsFromPoint`.

Scroll also debounces a lighter domain rescan (`SCROLL_SCAN_DEBOUNCE_MS`) so newly visible text can gain badges after you stop moving.

Visibility helpers: [`src/content/badge-visibility.ts`](src/content/badge-visibility.ts).

### Click → panel → risk paint

1. Badge click opens the inline panel (`ensureDomainPanel`) next to the button.
2. Cached hits show immediately via `inlineScanCache`; otherwise the content script wakes the service worker and posts `SCAN_SINGLE` on a dedicated port.
3. On success, `applyBadgeRiskStateForAll` updates **matching `iocHits` only** (same kind + value), not a document-wide query.

Wired through [`src/content/content-scan.ts`](src/content/content-scan.ts) and [`src/content/page-ioc.ts`](src/content/page-ioc.ts).

### Module layout (`src/content/`)

```
content/
  observe.ts            # MutationObserver, scan flush, rAF badge sync
  badge-visibility.ts   # viewport, clip, sticky occlusion
  state.ts              # IocHit registry, caps, reclaim helpers
  page-ioc.ts           # overlay root, badge factory, risk paint, settings
  content-scan.ts       # skip rules, badge click → SCAN_SINGLE
  panel/                # mount, position, result HTML
```

### Caps and timing

| Constant | Default | Purpose |
|----------|---------|---------|
| `MAX_BADGES` | 120 | Max overlay buttons / hits |
| `MAX_TEXT_NODES_PER_FLUSH` | 400 | Text nodes scanned per flush |
| `MAX_MUTATION_ROOTS_PER_FLUSH` | 60 | Mutation roots per flush |
| `DOMAIN_SCAN_DEBOUNCE_MS` | 120 | Idle / timeout scan scheduling |
| `SCROLL_SCAN_DEBOUNCE_MS` | 180 | Rescan after scroll settles |

### Tests

Overlay visibility, first-rect selection, rAF coalescing, budget reclaim, and scoped risk updates: [`src/content/badge-visibility.test.ts`](src/content/badge-visibility.test.ts).

---

## Security

API keys are read only in the background service worker and never exposed to content scripts. Private/reserved IPs are blocked before outbound calls. Extension pages use a strict CSP with a `connect-src` whitelist. See [`docs/GUVENLIK.md`](docs/GUVENLIK.md) for the security checklist and manual smoke tests.

---

## Development

| Command | Description |
|---------|-------------|
| `npm run dev` | WXT dev server + HMR → `.output/chrome-mv3-dev/` |
| `npm run build` | Production build → `.output/chrome-mv3/` |
| `npm run zip` | Packaged `.zip` for Chrome Web Store |
| `npm test` | Vitest unit tests |
| `npm run typecheck` | `tsc --noEmit` |

Full setup, dev config, testing, and release workflow: [`docs/GELISTIRME.md`](docs/GELISTIRME.md) (see [Dev yapılandırması](docs/GELISTIRME.md#dev-yapılandırması)).

---

## Documentation

Engineering reference (Turkish): [`docs/README.md`](docs/README.md)

| Document | Description |
|----------|-------------|
| [docs/GIRIS.md](./docs/GIRIS.md) | Project overview |
| [docs/MIMARI.md](./docs/MIMARI.md) | Architecture |
| [docs/MESAJLASMA.md](./docs/MESAJLASMA.md) | Messaging protocol |
| [docs/DEPOLAMA.md](./docs/DEPOLAMA.md) | Storage model |
| [docs/ENTEGRASYONLAR.md](./docs/ENTEGRASYONLAR.md) | Threat intel integrations |
| [docs/GUVENLIK.md](./docs/GUVENLIK.md) | Security checklist |
| [docs/KATKI.md](./docs/KATKI.md) | Contributing guide |
