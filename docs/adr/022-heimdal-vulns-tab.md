# ADR-022: Heimdal vulnerability tab

- Status: Accepted
- Date: 2026-12-29
- Scope: `src/services/vulns/`, `src/shared/vulns/`, `src/core/schemas/vulns.ts`, `src/background/handlers/vulns.ts`, `src/ui/popup/vulns/`, `src/content/cve-card.ts`

## Context

Heimdal (`https://heimdal-eye.site`) rates CVEs from E0 to E3 by evidence of exploitation and sends Web Push notifications. The extension should bring the right CVE to the analyst while they work on something else, and answer "what is this CVE?" where they meet it. Deep analysis stays on the site.

## Decision

1. **Not an integration.** Heimdal answers about CVEs, not indicators. It is not in the source catalog and never affects a verdict. Its requests still go through `http-client.ts` (ADR-018).
2. **Opt-in.** The client refuses every request until the user presses Start.
3. **Web Push with `userVisibleOnly: false`, shown through `chrome.notifications`.** Clicks then use the path that already opens the popup or side panel for scans and news. This needs Chrome 121; older versions get the status `unsupported` and keep the rest of the tab.
4. **The background shortens the answer.** A detail can be 200 KB; the UI receives a few KB grouped by source.
5. **A CVE is not an indicator.** It is its own mark kind and its own field in the page list, so it cannot reach the scan path.
6. **Pages ask on a press only; news asks by itself.** The CVEs on a page would tell the server what the user reads. The news list is nearly the same for everyone, so its first 30 CVEs are asked for while the News tab is open. A content script may ask for one CVE at a time, within the tab's scan limit, and gets a short card.
7. **Links from the server are not trusted.** If Heimdal were taken over, its text could be wrong but must not lead users astray under an official name. The name of an official source is a link only when the address is on that source's own site (`src/shared/vulns/links.ts`; on GitHub and Google Docs also under its own path). Other sources show the site beside their name. Only https addresses become links.
8. **Name `vulns` in code.** `src/shared/heimdall/` and `src/core/scoring/` are the unrelated, disabled scoring skeleton.

## Alternatives considered

- Polling `/api/events`: works on networks that block push, but is late and costs requests all day.
- `registration.showNotification`: no Chrome 121 limit, but a second click path next to `chrome.notifications`.
- Embedding the site: no notifications, no lookup from the scan box, and a remote page inside the extension.

## Consequences

- One new origin in `host_permissions` and `connect-src`; no new permission.
- The push endpoint is a secret: it is never logged or shown.
- Networks that block the browser's push service get no notifications; the tab says so and offers a retry. Search, detail and the hourly check of followed CVEs still work.
