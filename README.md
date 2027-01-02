<div align="center">

<a href="https://chromewebstore.google.com/detail/skuldsight-soc/mjdpoecgbpenpkadhnkkogifbmmfkjnn"><img src="docs/images/hero.png" alt="SkuldSight SOC: indicator triage without leaving the tab. The popup shows a malicious IP address in front of the dashboard." width="100%"></a>

**A Chrome extension for security analysts. Look up IPs, domains, URLs and file hashes in up to 12 threat intelligence sources and get one verdict, without leaving the page.**

[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/mjdpoecgbpenpkadhnkkogifbmmfkjnn?label=Chrome%20Web%20Store&color=34d399&logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/skuldsight-soc/mjdpoecgbpenpkadhnkkogifbmmfkjnn)
[![CI](https://github.com/berkayuymaz0/SkuldSight-SOC-v2/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/berkayuymaz0/SkuldSight-SOC-v2/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-38bdf8)](LICENSE)
![Manifest V3](https://img.shields.io/badge/manifest-V3-64748b)

**[Add to Chrome](https://chromewebstore.google.com/detail/skuldsight-soc/mjdpoecgbpenpkadhnkkogifbmmfkjnn)** · [Features](#features) · [Sources](#sources) · [Privacy](#privacy-and-security) · [Development](#development)

English · [Türkçe](README.tr.md)

</div>

<br>

<p align="center">
  <img src="docs/images/demo.gif" alt="Animation: the pointer moves to a marked IP address in an incident ticket, the scan button is clicked, and a panel shows the verdict Malicious with results from VirusTotal, AbuseIPDB, USOM and Spamhaus." width="860">
  <br>
  <sub>Point at a marked indicator, click, read the verdict. The screens on this page use made-up data.</sub>
</p>

## Features

<table>
  <tr>
    <td width="33%" valign="top"><img src="docs/images/result-card.png" alt="Result card for a malicious IP address, with one cell per source and the VirusTotal engine counts"></td>
    <td width="33%" valign="top"><img src="docs/images/page-tab.png" alt="Page tab listing six indicators found on the open page, two of them ticked"></td>
    <td width="33%" valign="top"><img src="docs/images/bulk-scan.png" alt="Finished bulk scan of eight indicators with a verdict on each line"></td>
  </tr>
  <tr>
    <td valign="top"><b>One verdict</b><br>Every source answers in the same card. Open a source for its details, or copy a summary for your ticket.</td>
    <td valign="top"><b>Everything on the page</b><br>The Page tab lists the indicators of the open page. Click one to scan it, or tick several to scan or copy them together.</td>
    <td valign="top"><b>Whole lists</b><br>Paste up to 250 indicators or choose a file. The queue keeps to each source's rate limit, and the results export as CSV.</td>
  </tr>
</table>

### Marks on the page

Turn on on-page marking to highlight indicators in the text of any HTTPS page. After a scan, the mark shows the verdict with a colour and an underline style. Defanged forms such as `hxxps://` and `evil[.]com` are recognised. The page's own content is not changed.

### A dashboard that stays on your device

<img src="docs/images/dashboard.png" alt="Dashboard with scan totals, a threat trend chart and the share of each indicator type">

### Also included

- **SIEM queries.** Copy a Defender or Sentinel KQL, Splunk SPL, Sigma or QRadar AQL search for the scanned indicator. Your last platform stays selected, and you can edit the templates.
- **Notes and tags.** Record what you decided about an indicator. Notes never change the verdict, and they export and import as JSON.
- **Scan depth.** Quick, Detailed and Analyst presets trade detail for API quota.
- **Security news.** Follow selected feeds and USOM alerts in the News tab.
- **Heimdal vulnerability tracking.** Optional. Get a notification when a CVE starts being exploited, look a CVE up from the scan box, the right-click menu, a web page or the Page tab, see its level next to security news, and follow the ones that matter to you. Uses [heimdal-eye.site](https://heimdal-eye.site); nothing is sent there until you start it. Notifications need Chrome 121 or later.
- **Connection test.** See which sources a corporate network blocks, and copy a report for your IT team.
- **Popup or side panel**, light or dark theme, English or Turkish.

## Sources

| Source | IP | Domain | URL | Hash | API key | Default |
|--------|:--:|:------:|:---:|:----:|---------|---------|
| VirusTotal | ✓ | ✓ | ✓ | ✓ | Your own | On |
| AbuseIPDB | ✓ | | | | Your own | On |
| URLScan.io | ✓ | ✓ | ✓ | | Your own | On |
| abuse.ch ThreatFox | ✓ | ✓ | ✓ | ✓ | Your own, shared by the abuse.ch sources | On |
| abuse.ch URLhaus | ✓ | ✓ | ✓ | | Shared abuse.ch key | On |
| abuse.ch MalwareBazaar | | | | ✓ | Shared abuse.ch key | On |
| AlienVault OTX | ✓ | ✓ | ✓ | ✓ | Your own | On |
| USOM | ✓ | ✓ | ✓ | | Not needed | On |
| Spamhaus DROP | ✓ | | | | Not needed, checked on your device | On |
| Shodan InternetDB | ✓ | | | | Not needed | Off |
| SANS Internet Storm Center | ✓ | | | | Not needed | Off |
| Layer3 Intel Open API | ✓ (IPv4) | | | | Not needed | Off |
| CIRCL hashlookup | | | | ✓ | Not needed | Off |

A source that needs a key is used only after you add one.

## Getting started

1. **[Install SkuldSight SOC from the Chrome Web Store](https://chromewebstore.google.com/detail/skuldsight-soc/mjdpoecgbpenpkadhnkkogifbmmfkjnn).** It needs Chrome 105 or later.
2. Open **Settings → Integrations** and add your API keys. A VirusTotal key is the best one to start with, because it covers every indicator type.
3. Press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> or click the toolbar icon, then paste an indicator. You can also select text on a page and use the right-click menu.

> [!TIP]
> Many failed lookups on a corporate network? Run **Settings → Integrations → Connection test**. It sends no API key and no indicator.

## Privacy and security

There is no SkuldSight server, account or telemetry. Your browser talks directly to the sources you turn on.

- **Keys** stay in Chrome's extension storage on your device and expire after 14 days by default. Only the background service worker reads them, and each key goes only to its own service.
- **Private and reserved IP addresses** are never looked up.
- **URLs** lose the part after `?` or `#` before a lookup, unless you turn on "Send full URLs to services".
- **History, notes and statistics** stay on your device.

> [!IMPORTANT]
> When you scan a single URL that VirusTotal does not know, the extension submits it to VirusTotal, which may share it with its users and partners. Do not scan addresses that contain confidential information. Bulk scans never submit URLs.

Read the full [privacy policy](docs/PRIVACY.md) and the [security notes](docs/GUVENLIK.md) (Turkish).

## Development

You need Node.js 22.13 or later and Chrome. The project uses [WXT](https://wxt.dev/) and TypeScript.

```bash
npm ci
npm run dev     # separate Chrome window with hot reload
npm run build   # production build in .output/chrome-mv3/
```

To try a production build, open `chrome://extensions`, turn on Developer mode and choose **Load unpacked** → `.output/chrome-mv3/`.

| Command | What it does |
|---------|--------------|
| `npm test` | Unit tests |
| `npm run typecheck` | Type check |
| `npm run lint` and `npm run lint:css` | Code and style checks |
| `npm run fitness` | Architecture rules (needs [ripgrep](https://github.com/BurntSushi/ripgrep)) |
| `npm run smoke:ui` and `npm run smoke:security` | Checks in real Chrome, after a build |
| `npm run zip` | Package for the Chrome Web Store |

### How it works

<details>
<summary><b>Project structure</b></summary>

<br>

WXT generates the manifest, permissions and content security policy from [`wxt.config.ts`](wxt.config.ts) and the [source catalog](src/shared/integrations/catalog.ts).

```
src/
  entrypoints/     # background, popup, side panel, options, content script
  background/      # service worker: message handlers and startup
  core/            # no Chrome APIs: indicator detection, scoring, schemas
  services/
    integrations/  # one folder per source, plus _template/
    rate-limiter/  # limits per source and the scan queue
    scan/          # runs a scan and combines the answers
    feeds/         # security news
    vulns/         # Heimdal: notifications, inbox, followed CVEs
  messaging/       # typed messages and sender checks
  shared/          # code used by several layers
  content/         # on-page marks, scan button and panel
  ui/              # popup and options logic
  i18n/            # English and Turkish texts
public/styles/     # CSS
```

Import rules between these folders are checked by `npm run fitness`; see [MODUL_SINIRLARI.md](docs/MODUL_SINIRLARI.md).

</details>

<details>
<summary><b>How indicators are detected</b></summary>

<br>

One path classifies a single value, the other finds indicators in text. Both use the rules in [`src/core/ioc/validate/`](src/core/ioc/validate), so the popup and the page agree.

```mermaid
flowchart LR
  A[Popup, bulk list, context menu] --> B[normalizeIocInput] --> C[detectIoc] --> V
  D[Page text] --> E[Refang, keep offsets] --> F[Extractors by priority] --> V
  V[Shared validation: domain, URL, IP, hash]
```

**Single value.** `normalizeIocInput` removes quotes and refangs the input, then [`detectIoc`](src/core/ioc/detect.ts) returns URL, IP, file hash, domain or unknown.

**Page text.** [`collectIocRanges`](src/core/ioc/extract/collect-ranges.ts) refangs the text while keeping the original positions, then runs the extractors in order. A match blocks later ones in the same place, so the host of a URL is not marked again as a domain.

| Priority | Kind | Scanned | Notes |
|---------:|------|:-------:|-------|
| 10 | Email | No | Only reserves the text, so its domain is not marked |
| 20 | URL | Yes | HTTP(S), including defanged forms |
| 30 | IP | Yes | Public IPv4 and IPv6 only |
| 40 | Domain | Yes | Checked against the Public Suffix List; rejects names such as `readme.txt` |
| 50 | File hash | Yes | MD5, SHA-1, SHA-256 |

Tests: [`collect-ranges.test.ts`](src/core/ioc/extract/collect-ranges.test.ts) and [`detect.test.ts`](src/core/ioc/detect.test.ts).

</details>

<details>
<summary><b>How marks are drawn on a page</b></summary>

<br>

The content script paints matches with the CSS Custom Highlight API, so it does not edit the page's own elements. One scan button appears next to the mark under the pointer.

```mermaid
flowchart LR
  A[Page changes or scrolls] --> B[Queue] --> C[Idle scan of visible text] --> D[Find indicators] --> E[CSS highlights]
  E --> F[Pointer over a mark] --> G[Scan button] --> H[Panel with the verdict] --> E
```

1. **Start.** [`observe.ts`](src/content/observe.ts) runs when marking is on and the page passes your block or allow list. It covers HTTPS frames and open shadow roots.
2. **Scan when idle.** Changed parts of the page wait in a queue. Text on screen comes first, then text up to 200 px outside it.
3. **Join split text.** Neighbouring text that reads as one word is examined together ([`text-runs.ts`](src/content/text-runs.ts)), so `evil<b>[.]</b>example.org` is one domain.
4. **Mark.** Each match becomes a live range ([`highlight/`](src/content/highlight)). Well-known services and the page's own site get a quieter style.
5. **Act.** The scan button opens a panel. The verdict then colours every mark of that indicator. Clicks on the page itself keep working.

| Limit | Value | Purpose |
|-------|------:|---------|
| `MAX_MARKS` | 600 | Marks on one page |
| `MAX_TEXT_NODES_PER_FLUSH` | 400 | Text nodes per scan step |
| `MAX_MUTATION_ROOTS_PER_FLUSH` | 60 | Changed page parts per step |
| `DOMAIN_SCAN_DEBOUNCE_MS` | 120 | Wait before a scan step |
| `SCROLL_SCAN_DEBOUNCE_MS` | 180 | Wait after scrolling |
| `HOVER_CHIP_GRACE_MS` | 350 | Wait before the scan button hides |

Constants: [`state.ts`](src/content/state.ts). Tests: [`observe.test.ts`](src/content/observe.test.ts) and [`marks.test.ts`](src/content/highlight/marks.test.ts).

</details>

## Documentation

The engineering documentation is in Turkish and starts at [docs/README.md](docs/README.md). Good entry points are the [architecture](docs/MIMARI.md), the [integration guide](docs/ENTEGRASYONLAR.md) and the [release notes](docs/SURUM_NOTLARI.md).

## Contributing

Report a problem or suggest an idea in [Issues](https://github.com/berkayuymaz0/SkuldSight-SOC-v2/issues). Before a pull request, read the [contributing guide](docs/KATKI.md) (Turkish) and run the checks above. Never include real API keys or confidential indicators.

## License

[Apache License 2.0](LICENSE). The license does not grant rights to the SkuldSight name or logo.

SkuldSight SOC is an independent project. It is not affiliated with or endorsed by the services it connects to; their names belong to their owners, and their own terms apply to your API keys.
