# Chrome Web Store assets

Reproducible pipeline for the SkuldSight SOC store listing. Everything in `out/` is generated
from the real production build, so refreshing the listing after a release is one command:

```bash
npm run store:assets     # build + capture + compose
```

Nothing here is imported by the extension. `store-assets/` sits outside `src/`, so `npm run lint`,
`npm run fitness:*` and the vitest `src/**` include pattern are unaffected.

## What gets produced

| File | Store field | Size |
| --- | --- | --- |
| `out/screenshot-1-result-card.png` | Screenshot 1 | 1280x800 |
| `out/screenshot-2-on-page-iocs.png` | Screenshot 2 | 1280x800 |
| `out/screenshot-3-dashboard.png` | Screenshot 3 | 1280x800 |
| `out/screenshot-4-batch-scan.png` | Screenshot 4 | 1280x800 |
| `out/screenshot-5-side-panel.png` | Screenshot 5 | 1280x800 |
| `out/tile-small-440x280.png` | Small promo tile | 440x280 |
| `out/tile-marquee-1400x560.png` | Marquee promo tile | 1400x560 |

`npm run store:compose` also writes the README images to `docs/images/`: `hero.png` (a copy of the
marquee tile), `result-card.png`, `page-tab.png`, `bulk-scan.png` and `dashboard.png`. The README
animation, `demo.gif`, is made separately from the captured frames and needs Python with Pillow:

```bash
python3 store-assets/gif.py
```

The files in `out/` are 8-bit RGB PNG with no alpha channel, which is what the store's "24-bit PNG (no alpha)"
requirement means in practice. Verify before uploading:

```bash
sips -g pixelWidth -g pixelHeight -g hasAlpha out/*.png
```

## Commands

| Command | Purpose |
| --- | --- |
| `npm run store:probe` | Pre-flight: confirms Chrome reaches the mock API and a live scan renders a malicious card |
| `npm run store:capture` | Writes raw 2x UI screenshots to `raw/` |
| `npm run store:capture -- --only=page-ioc,popup-result` | Re-captures a subset |
| `npm run store:compose` | Lays `raw/` onto the branded canvases, writes `out/` |
| `npm run store:assets` | All of the above, after a fresh `npm run build` |

`raw/` and `.cache/` (Chrome profile, mock TLS certificate, generated HTML) are gitignored; `out/`
is committed so the uploaded assets are reviewable in version control.

## How it works

1. **`mock-api.mjs`** serves canned VirusTotal / AbuseIPDB / USOM / Spamhaus responses over HTTPS on
   `127.0.0.1:8443` with a self-signed certificate generated on first run.
2. **`lib/session.mjs`** launches the installed Chrome with
   `--host-resolver-rules=MAP * 127.0.0.1:8443` and
   `--ignore-certificate-errors`, so the extension keeps using its real URLs, host permissions and
   CSP `connect-src` while every request lands on the mock. Product code is untouched.
3. The build is installed through the browser-level CDP `Extensions.loadUnpacked`, unlocked by
   `--enable-unsafe-extension-debugging`. Chrome 137+ ignores `--load-extension`, and passing it
   alongside actively breaks the CDP path — see the notes below.
4. `chrome.storage.local` is seeded with backdated history from `fixtures/demo-data.mjs`; API keys
   are typed into the real Options forms, because `SAVE_API_KEY` is guarded to the options sender.
5. **`capture.mjs`** drives real scans and screenshots eight surfaces and the animation frames at `deviceScaleFactor: 2`.
6. **`compose.mjs`** computes exact pixel geometry, renders `templates/*.html` at the target size
   with `deviceScaleFactor: 1`, then rewrites each PNG through `pngjs` as `colorType: 2` to drop
   the alpha channel Chrome always emits.

## Gotchas worth remembering

- **Playwright adds `--disable-extensions`** to its default args, which leaves Chrome unable to
  host any extension. `ignoreDefaultArgs: ['--disable-extensions']` is required.
- **Chrome's own component extensions register service workers**, so the extension id is matched
  against the built manifest's `background.service_worker` name rather than the first worker found.
- **Capture order matters.** The Analytics dashboard is captured before any live scan, otherwise
  the event table fills with instant mock hits sharing one timestamp. The Integrations panel is
  captured last, after restoring the catalog rate limits — the capture run itself needs throttling
  off, but a screenshot advertising "rate limiting: off" would misrepresent the product.
- **The popup restores its last tab** from `vtPopupActiveTab`, so the scan surface is reopened
  explicitly before typing.
- **The on-page panel prefers opening above its mark.** `demo-page.html` keeps the summary
  paragraph high in the viewport so the panel opens downwards instead of covering the heading.

## Demo data choices

Indicators are constrained by the product's own validators and by not wanting to defame anyone:

- **IPv4** must pass `isPublicRoutableIpv4` (`src/core/ioc/validate/ip.ts`), which rejects the
  RFC 5737 documentation ranges (`198.51.100/24`, `203.0.113/24`). Live-scanned addresses therefore
  come from IANA special-purpose blocks that belong to no organisation: `192.175.48/24` (AS112,
  RFC 7534), `192.31.196/24` (AS112-v2, RFC 7535) and `192.52.193/24` (AMT, RFC 7450).
- **Domains** must be PSL-registrable (`isDomainToken`), so `example.com` subdomains are used —
  reserved for documentation by RFC 2606.
- **The file hash** is EICAR, the industry-standard harmless test sample.
- **News headlines** are generic; no real organisation is named as a victim or an actor.
- **Promo tiles name third-party services as text chips only**, never with their logos.
- No real API key is ever visible: the Options panel shows its masked "Key saved" state.
- `vtThreatFromStats` escalates to malicious as soon as `malicious > 0`, so fixtures meant to read
  as *suspicious* keep that bucket empty.

## Upload checklist

1. `npm run store:assets`
2. Confirm sizes and `hasAlpha: no` with the `sips` command above.
3. Screenshots upload in order 1-5; the store shows the first one largest, so keep
   `screenshot-1-result-card.png` first.
4. Small tile is used in search results and category listings — check it still reads at 220x140.
5. Marquee tile is only used if the extension is featured; the left 60% must carry the message
   because the right side gets cropped in some placements.
