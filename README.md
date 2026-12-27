<div align="center">

# SkuldSight SOC

**Threat intel, analyst-grade — right in your browser.**

Scan IPs, domains, URLs and file hashes via VirusTotal, AbuseIPDB, and URLScan.io, run batch triage, get on-page IOC highlights, follow security news (including USOM). Built for SOC workflows.

[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/mjdpoecgbpenpkadhnkkogifbmmfkjnn?style=for-the-badge&logo=googlechrome&logoColor=white&label=Chrome%20Web%20Store&color=4285F4)](https://chromewebstore.google.com/detail/skuldsight-soc/mjdpoecgbpenpkadhnkkogifbmmfkjnn)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-1f6feb?style=for-the-badge&logo=googlechrome&logoColor=white)
![VirusTotal](https://img.shields.io/badge/VirusTotal-API%20v3-394EFF?style=for-the-badge&logo=virustotal&logoColor=white)
![AbuseIPDB](https://img.shields.io/badge/AbuseIPDB-enrichment-FF5252?style=for-the-badge)
![URLScan.io](https://img.shields.io/badge/URLScan.io-search%20%2B%20on--demand%20scan-1B5E20?style=for-the-badge)
![WXT](https://img.shields.io/badge/WXT-0.20-646cff?style=for-the-badge)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![i18n](https://img.shields.io/badge/i18n-EN%20%7C%20TR-2ea043?style=for-the-badge)

<a href="https://chromewebstore.google.com/detail/skuldsight-soc/mjdpoecgbpenpkadhnkkogifbmmfkjnn">
  <img src="https://img.shields.io/badge/Add%20to%20Chrome-Install-34A853?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Add to Chrome" height="40" />
</a>

[Features](#-features) · [Install](#-install) · [Configuration](#-configuration) · [Project structure](#-project-structure) · [IoC detection](#-ioc-detection-pipeline) · [On-page IOC](#on-page-ioc-marking-pipeline) · [Security](#-security) · [Development](#-development)

</div>

---

## Why SkuldSight

> SOC analysts validate dozens of indicators a day — copy a hash, open a tab, paste, repeat. SkuldSight collapses that loop into one place: lookups from the toolbar popup, side panel, or context menu; batch triage; on-page IOC highlights; and a local analytics dashboard, with VirusTotal engine results plus optional AbuseIPDB and URLScan.io enrichment, all without leaving the page you're investigating.

- **One-click IoC lookup** from the popup, side panel, or context menu.
- **Direct-to-source** — scans go straight to VirusTotal / AbuseIPDB / URLScan.io; API keys live in your browser only.
- **SOC-tuned** — Quick / Detailed / Analyst presets, reanalyze, scan history, security feeds, and a local analytics dashboard.

---

## Features

### Every IoC's verdict in seconds

Look up any **IP, domain, URL, or file hash** from the popup or side panel and get the full picture in a single result card: reputation score, per-engine VirusTotal detections, and network intel (ASN, owner, country, last analysis).

- **Progressive (streaming) scan** — sync peers paint first; async peers (e.g. USOM address) update the card when ready.
- **VirusTotal API v3** engine breakdown — malicious / suspicious / undetected / clean.
- **AbuseIPDB enrichment** for IPs — confidence score, report counts, last-reported time.
- **URLScan.io search and on-demand scanning** — historical enrichment for IPs/domains/URLs; empty domain/URL results can be submitted explicitly as unlisted scans, then polled for verdict, infrastructure, and screenshot data.
- **USOM malicious-address** peer on the same result card (async phase).
- **Keyless sources** — Spamhaus DROP is checked on your device; Shodan InternetDB (ports, CVEs with CISA KEV marks), CIRCL hashlookup and SANS ISC can be turned on in Options.
- **Heimdall** composite verdict — SkuldSight's scoring layer on top of peer threat levels.
- **Reanalyze** straight from the card to force a fresh VirusTotal run (prior peer cards preserved).
- One-click **Copy summary** — peer contributor sections (VT / Abuse / URLScan / USOM) with triage & report profiles in Options.

- **SIEM query** — copy a Defender or Sentinel KQL, Splunk SPL, Sigma or QRadar AQL search for the scanned IoC; templates are editable in **Options → SIEM**.
- **Notes and tags** — remember your decision on an IoC. They never change the verdict and can be exported and imported as JSON.

### Triage a whole batch at once

Paste **hundreds of indicators** — one per line — and watch them resolve live. The queue is **rate-limit aware**, so you stay within VirusTotal / AbuseIPDB / URLScan quotas while every line gets a clear **malicious / suspicious / clean** label.

- The **Page** tab lists the IoCs of the open page, frames included: click one for a single scan, or tick several to scan or copy them together.
- Mixed IPs, domains, URLs, and hashes in the same batch.
- Live progress counter and per-row status (`PENDING` → verdict).
- Export results to CSV for incident logs.

### IOC marks, right on the page

On-page detection highlights **IPs, domains, URLs, and hashes** as you browse HTTPS pages. Hover a mark for a scan chip, then open the reputation panel — no copy-paste, no tab switching.

- Auto-detects indicators in page text as you read (HTTPS; Chrome 105+ / CSS Highlight).
- Non-destructive **CSS Highlight** marking — page DOM text is left intact; open shadow roots and nested HTTPS frames included.
- Hover scan chip + inline panel; kinds, density, chip, and blacklist/whitelist in **Options → On-page IOC**.
- Toggle the whole feature off in Settings when you don't need it.

Details: [On-page IOC marking pipeline](#on-page-ioc-marking-pipeline).

### Know your threat landscape

A **local-only** dashboard turns your scan history into insight — nothing leaves the browser.

- Totals for scans, malicious, and suspicious hits.
- **14-day activity** volume chart.
- Threat distribution (malicious / suspicious / clean) and a breakdown by IoC type.
- Latest-batch summary at a glance.

### Security news (incl. USOM)

Stay current without opening another tab. SkuldSight pulls **RSS security news** and **USOM official alerts** (as a catalog news source) from `siberguvenlik.gov.tr` into the popup News panel.

- Multi-source RSS feeds (BleepingComputer, CyberScoop, and more) with source/category filters, search, and read state.
- USOM incident alerts merged into the same News timeline (toggle in Options → News sources).
- Scan results still enrich IoCs against the USOM malicious-address list.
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
| URLScan.io API | No | Historical search for IP/domain/URL; explicit unlisted scan submission for empty domain/URL results |

Shodan InternetDB, CIRCL hashlookup, SANS ISC and Spamhaus DROP need no key (**Options → Integrations → Keyless**). The first three receive the scanned indicator and are off by default.

> [!IMPORTANT]
> API keys live in a **service-worker-only vault** (ADR-012): Options shows presence only; content scripts never see secrets. Keys stay in `chrome.storage.local` (configurable TTL in Options → General; default 14 days, choices 7/14/30/60/90) and are sent only to the matching provider. Private/reserved IPs are blocked before any outbound request. Rotate keys periodically — expired keys are cleared automatically.

**On a corporate network?** Run **Options → Integrations → Connection test** (bottom of the page). It shows which enabled sources this network can reach and why others fail, and copies a report and a domain list for your IT team. It sends no API key or indicator.

Per-integration rate limits are under each Options integration tab (catalog defaults). Global scan queue settings live under Behavior.

---

## Project structure

Built with WXT — entrypoints, manifest, and CSP are generated from [`wxt.config.ts`](wxt.config.ts).

```
src/
  entrypoints/     # WXT: background, popup, sidepanel, options, content
  background/      # Service worker wiring (init + handlers/)
  core/            # Chrome-free: ioc (detect + extract + validate), scoring, schemas
  services/
    integrations/  # vt/, abuse/, urlscan/, usom/ (malicious address), keyless/, _template/
    rate-limiter/  # Per-integration throttle + global scan queue
    scan/          # Orchestrator, fan-out, compose, result, presets-runtime, reanalyze
    feeds/         # RSS, news/ (USOM incident), alarms, cache
    storage.ts     # Typed chrome.storage
  messaging/       # @webext-core/messaging + sender guards + broadcast
  shared/          # Presets, summary/, storage-gateway, core constants
  i18n/            # messages/en.ts + tr.ts
  ui/              # Popup + options DOM logic
  content/         # highlight/, observe, page-ioc, inline-scan, panel/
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
- `content.ts` — HTTPS page IOC highlights + hover chip

WXT bundles TypeScript, resolves imports, and emits `.output/chrome-mv3/` (or `-dev/` with HMR). No manual script load order to maintain.

</details>

---

## IoC detection pipeline

SkuldSight uses **two complementary pipelines** to recognize indicators. Both share the same validation rules under `src/core/ioc/validate/` so popup classification and on-page highlights stay consistent.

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
    Ranges[IocRange marks]
    Input2 --> Refang --> Registry --> Ranges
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

Used by the **content script** to find indicators in visible page text and register highlight marks.

1. **Refang** — `refangTextWithMap` normalizes defanged text while preserving original character offsets for display.
2. **Extractor registry** — plugins run in priority order; each produces candidates from regex/heuristics.
3. **Occupied ranges** — higher-priority matches block overlapping lower-priority ones (e.g. URL hostname does not also get a domain mark).
4. **Validate** — PSL domain check (`tldts`), public-routable IP filter, URL/hash format rules.

Entry point: [`src/core/ioc/extract/collect-ranges.ts`](src/core/ioc/extract/collect-ranges.ts) · consumed by [`src/content/observe.ts`](src/content/observe.ts).

### Extractor priority

| Priority | Kind | Scannable | Role |
|----------|------|-----------|------|
| 10 | email | no | Marks range as occupied only — prevents local-part false positives |
| 20 | url | yes | HTTP(S) and defang URLs |
| 30 | ip | yes | Public routable IPv4/IPv6 only (on-page path) |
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

| Kind | Classify | On-page | Notes |
|------|----------|---------|-------|
| url | yes | yes | |
| ip | yes | yes | Private/reserved IPs blocked before external lookup |
| domain | yes | yes | Public Suffix List validation; rejects `readme.txt`-style FPs |
| file | yes | yes | MD5, SHA1, SHA256 |
| email | no | no | Occupied only — stops domain marks inside addresses |

### Tests

Golden cases live in [`src/core/ioc/extract/collect-ranges.test.ts`](src/core/ioc/extract/collect-ranges.test.ts) and [`src/core/ioc/detect.test.ts`](src/core/ioc/detect.test.ts) to keep classify and extract behavior aligned.

---

## On-page IOC marking pipeline

After extract produces `IocRange`s, the **content script** paints matches with the **CSS Custom Highlight API** (no page-DOM mutation) and shows a single **hover chip** for scan actions. Older versions used overlay badge buttons or wrapped matches in token `<span>`s.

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

  subgraph mark [CSS Highlight registry]
    Marks[IocMark textNode + Range + state]
    Reg["CSS.highlights vt-ioc-*"]
    Collect --> Marks --> Reg
  end

  subgraph act [Hover chip action]
    Move[mousemove rAF]
    Hit[markAtPoint caret hit-test]
    Chip[single hover chip]
    Panel[inline scan panel]
    Move --> Hit --> Chip --> Panel
  end

  Panel -->|verdict| Marks
```

### Scan and observe

Used when on-page IOC highlighting is enabled, the page passes the list gate (blacklist miss / whitelist hit), and `CSS.highlights` is available.

1. **Bootstrap** — `startDomainObserver` registers highlight buckets, scans `document.body` (including open shadow roots), then attaches a `MutationObserver` on the document and discovered open shadows. Content script runs in HTTPS frames (skips `about:` / tiny frames).
2. **Queue mutations** — changed subtrees land in `pendingMutationRoots`; extension-owned chip/panel nodes (and descendants) are ignored via `closest`. Open shadow roots are observed when discovered.
3. **Idle flush** — `requestIdleCallback` (or a 120ms timeout fallback) processes up to `MAX_MUTATION_ROOTS_PER_FLUSH` roots and `MAX_TEXT_NODES_PER_FLUSH` text nodes per tick; unprocessed roots are re-queued on capacity bail only when progress was made (avoids spin at full budget).
4. **Viewport gate** — both document and mutation scans prefer in-viewport text so offscreen SPA inserts cannot exhaust `MAX_MARKS`. Scroll flushes always include a full viewport pass.
   Text up to 200px outside the viewport is marked ahead, after everything on screen.
5. **Join split text** — neighbouring text nodes that read as one word are extracted together ([`text-runs.ts`](src/content/text-runs.ts), shared with the Page tab), so `evil<b>[.]</b>example.org` is one IoC, not `example.org`.
6. **Record marks** — for each `IocRange`, create a live `Range`, add it to the `pending`, `common` (well-known services and the page's own site) or cached verdict Highlight, and store an `IocMark`.

Entry point: [`src/content/observe.ts`](src/content/observe.ts) · marks in [`src/content/highlight/`](src/content/highlight/) · ranges from [`collectIocRanges`](src/core/ioc/extract/collect-ranges.ts).

### Highlight model (non-destructive)

| Piece | Role |
|-------|------|
| `IocMark` | Anchors a CSS Highlight range to one or more text nodes (offsets + `snapshot` each) and holds its `state` |
| `CSS.highlights` | Browser paints `::highlight(vt-ioc-*)` without layout shifts |
| Hover chip | Single demand-driven button; opens the existing inline panel |
| `snapshot` | Invalidates marks when the text node’s value changes |
| `MAX_MARKS` (600) | Cap on registered ranges; detached marks are reclaimed |

Clearing decorations clears highlight registries and removes the chip/panel without touching host page text. See [`src/content/state.ts`](src/content/state.ts).

### Interaction

- Hover over a marked IoC → caret hit-test resolves the mark → chip appears above the end of the text.
- Chip click → `SCAN_SINGLE` via the existing inline panel (API only on demand).
- Native page clicks (SOAR links, etc.) are not captured by highlights.
- Right-click **Scan selection** context menu remains available.

### Caps and timing

| Constant | Default | Purpose |
|----------|---------|---------|
| `MAX_MARKS` | 600 | Max CSS Highlight ranges |
| `MAX_TEXT_NODES_PER_FLUSH` | 400 | Text nodes scanned per flush |
| `MAX_MUTATION_ROOTS_PER_FLUSH` | 60 | Mutation roots per flush |
| `DOMAIN_SCAN_DEBOUNCE_MS` | 120 | Idle / timeout scan scheduling |
| `SCROLL_SCAN_DEBOUNCE_MS` | 180 | Rescan after scroll settles |
| `HOVER_CHIP_GRACE_MS` | 350 | Delay before hiding the chip |

### Tests

Hit-test mapping, mark state transitions, and snapshot pruning: [`src/content/badge-visibility.test.ts`](src/content/badge-visibility.test.ts).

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
| `npm run fitness` | Architecture fences (needs [ripgrep](https://github.com/BurntSushi/ripgrep) / `rg` on `PATH`) |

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
| [docs/MODUL_SINIRLARI.md](./docs/MODUL_SINIRLARI.md) | Layer import rules + fitness |
| [docs/MULTI_AGENT_CODE_REVIEW.md](./docs/MULTI_AGENT_CODE_REVIEW.md) | 16-agent Inspect-then-Plan review |
