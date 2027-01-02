# Privacy Policy — SkuldSight SOC

_Last updated: 2 January 2027 · Applies to version 2.5.3_

SkuldSight SOC is a Chrome extension that lets security analysts look up the
reputation of indicators of compromise (IP addresses, domains, URLs and file
hashes) in threat intelligence services.

**In short:** the extension has no account, no analytics and no advertising. When
you scan an indicator, it is sent directly from your browser to the services that
are turned on. The developer receives none of your data unless you start the
optional **Heimdal** tab, which uses the developer's own vulnerability tracker.
Everything else stays on your device.

## What is sent, to whom, and when

An indicator is sent **only when you start a scan**: in the popup or side panel,
from the right-click menu, or by clicking the scan button of an indicator marked
on a page. It goes only to services that are turned on and support that type of
indicator. You can turn each one off in **Options → Integrations**.

| Service | What it receives | Default |
|---------|------------------|---------|
| VirusTotal | IP address, domain, URL or file hash; your VirusTotal API key | On, needs your key |
| AbuseIPDB | IP address; your AbuseIPDB API key | On, needs your key |
| URLScan.io | IP address, domain or URL; your URLScan.io API key | On, needs your key |
| abuse.ch — ThreatFox | IP address, domain, URL or file hash; your abuse.ch key | On, needs your key |
| abuse.ch — URLhaus | IP address, domain or URL; your abuse.ch key | On, needs your key |
| abuse.ch — MalwareBazaar | File hash; your abuse.ch key | On, needs your key |
| AlienVault OTX | IP address, domain, URL or file hash; your OTX key | On, needs your key |
| USOM (siberguvenlik.gov.tr) | IP address, domain or URL | On, no key needed |
| Shodan InternetDB | IP address | **Off** until you turn it on |
| SANS Internet Storm Center | IP address | **Off** until you turn it on |
| Layer3 Intel Open API | Public IPv4 address | **Off** until you turn it on |
| CIRCL hashlookup | File hash | **Off** until you turn it on |
| Spamhaus DROP | No indicator: a public list is downloaded and compared on your device | On, no key needed |

An API key is sent only to the service it belongs to, over HTTPS, and is never
placed in a web address. Private and local IP addresses are not looked up.

### URLs

- By default, the part of a URL after `?` or `#` is removed before a lookup,
  because it can contain personal data or access tokens. If you turn on the
  setting "Send full URLs to services", the complete URL goes to **every** service that
  is turned on and supports URLs, not only to VirusTotal. User names and passwords inside a URL are always removed.
- If VirusTotal does not know a URL you scan on its own, the extension
  **submits that URL to VirusTotal for analysis**. VirusTotal may share submitted
  URLs with its partners and users. Bulk scans do not submit unknown URLs. A new
  analysis of a known indicator is requested only when you click for it.
- A new URLScan.io scan is started only after you confirm it. The address shown
  in the confirmation is sent as an **unlisted** scan, and URLScan.io visits it.

Do not scan addresses that contain confidential information.

### Heimdal vulnerability tracking

Heimdal (`heimdal-eye.site`) is run by the developer of this extension. It is
**off until you press Start in the Heimdal tab**; before that nothing is sent to it.
While it is on, it receives:

- the CVE number or text you search for, and the CVE numbers you open, including
  one you press on a web page or in the Page tab;
- up to 30 CVE numbers found in the titles and summaries of the news list, sent
  automatically when you open the News tab, to show their level;
- the CVE numbers you follow, checked about once an hour while the browser runs;
- the notification address that the browser creates for this extension, with your
  choice of levels. Heimdal uses it only to send the notifications you chose.
  Notifications travel through the browser maker's push service (Google for
  Chrome) and are encrypted on the way.

CVE numbers on a web page are marked and listed without asking Heimdal; one is sent
only when you press it, without the address of the page.
Scanned IP addresses, domains, URLs and file hashes are never sent to Heimdal.
Turning Heimdal off in its settings stops all requests and asks Heimdal to delete
the notification address.

### Other connections

These requests contain no indicator you scanned:

- **Security news:** the news sources that are turned on are downloaded about
  once an hour and when you open or refresh the news list. You can choose the
  sources in Options.
- **Public lists:** the Spamhaus DROP list, and the CISA list of known exploited
  vulnerabilities if Shodan InternetDB is turned on. They are downloaded when
  needed for a scan and kept for reuse.
- **VirusTotal account details:** when you test your key or view your quota. If
  you enter the optional VirusTotal user name, it is sent only to VirusTotal.
- **Connection test:** only when you start it. It contacts the sources that are
  turned on without an API key and without an indicator.

As with any internet connection, the servers contacted can see your IP address
and standard browser information.

## Page content

- **On-page marking** is off until you turn it on. It reads the text of HTTPS
  pages inside your browser to mark indicators, and CVE numbers while Heimdal is on.
- **The Page tab** reads the text and the link addresses of the open page when you
  open the tab, when you refresh the list, or when the page changes while the tab
  is open in the side panel. It shows the indicators and CVE numbers they contain.
- **The right-click menu** uses the text you selected.

Page text and link addresses are processed on your device. It is not stored and not sent anywhere.
Only an indicator that you choose to scan, or a CVE number that you press while
Heimdal is on, is sent, as described above. The
extension does not record which pages you visit.

## What is stored on your device

This data is kept in Chrome's local extension storage and is not synchronised by
the extension:

| Data | Kept until |
|------|------------|
| Settings, on-page marking rules, SIEM templates, optional VirusTotal user name | You change them or remove the extension |
| API keys | You clear them, or they expire: after 14 days by default, adjustable from 7 to 360 days. An expired key is deleted when it is next needed |
| Recent lookups with their results | You clear them; at most 100 entries |
| Bulk scan history | You clear it; at most 10 scans |
| Scan log for the Options dashboard (indicator, verdict, time) | You clear the lookup history; at most 180 days or 5,000 scans |
| Usage counts for the Options dashboard | You clear the lookup history; daily counts at most 60 days |
| Notes and tags you write | You delete them; clearing the history does not remove them |
| Heimdal settings, notification address and the CVEs you follow | The address until you turn Heimdal off; the rest until you change it or remove the extension |
| Heimdal inbox | 30 days, at most 100 entries |
| Downloaded news and public lists | They are replaced by newer copies |

Unsaved drafts and connection counters per source are kept in memory only and
disappear when the browser closes. The counters contain no indicators, addresses
or keys.

API keys are not given to web pages and are not written to logs. Chrome's
extension storage is not encrypted by the extension, so anyone with access to
your browser profile may be able to read it.

Notes, bulk scan results, SIEM queries, summaries and connection reports leave the
extension only when you copy or export them.

Removing the extension deletes all data it stored. Data already sent to a service
is kept under that service's own policy.

## What we do not do

- We do not collect or sell your data. We receive only what the Heimdal section
  above lists, and only while you have it turned on.
- We do not track your browsing history or location.
- We do not use your data for advertising, creditworthiness, or any purpose other
  than the features described here.
- We do not transfer your data to anyone except the services listed above, to
  provide the lookups and notifications you ask for.

The use of information by SkuldSight SOC complies with the
[Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/limited-use),
including the Limited Use requirements.

## Policies of the services

- [VirusTotal](https://docs.virustotal.com/docs/privacy-policy)
- [AbuseIPDB](https://www.abuseipdb.com/privacy)
- [URLScan.io](https://urlscan.io/privacy/)
- [abuse.ch](https://abuse.ch/privacy-policy/)
- [AlienVault OTX](https://otx.alienvault.com/)
- [USOM](https://siberguvenlik.gov.tr/)
- [Shodan](https://account.shodan.io/privacy)
- [SANS Internet Storm Center](https://isc.sans.edu/privacy.html)
- [Layer3 Intel](https://layer3intel.com/privacy-policy)
- [CIRCL](https://www.circl.lu/privacy/)
- [Spamhaus](https://www.spamhaus.org/privacy-notice/)
- [CISA](https://www.cisa.gov/privacy-policy)

## Changes

If the extension starts sending data to another service or storing new kinds of
data, this page is updated and the date at the top changes.

## Contact

Questions or concerns: https://github.com/berkayuymaz0/SkuldSight/issues
