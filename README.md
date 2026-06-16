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

[Features](#-features) · [Install](#-install) · [Configuration](#-configuration) · [Project structure](#-project-structure) · [Security](#-security) · [Development](#-development)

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

On-page detection highlights **IPs, domains, URLs, and hashes** as you browse HTTPS pages. Hover any badge for an instant reputation summary — no copy-paste, no tab switching.

- Auto-detects indicators in page text as you read.
- Inline hover panel with the same VT + AbuseIPDB summary.
- Toggle the whole feature off in Settings when you don't need it.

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
  core/            # Chrome-free: ioc, scoring (Heimdall), zod schemas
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
  content/         # page-ioc, content-scan, panel/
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
