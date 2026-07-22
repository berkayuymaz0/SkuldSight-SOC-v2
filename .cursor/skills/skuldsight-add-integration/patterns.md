# Patterns — peer entegrasyon kod kalıpları

Referans: `abuse` (key+sync), `usom` (keyless+async). `_template` = iskelet; abort/kit/lookup için bu dosya + gold peer.

## Catalog satırı

```ts
{
  id: 'greynoise',
  displayNameKey: 'optTabGreynoise',
  origins: ['https://api.greynoise.io'],
  hostPermissions: ['https://api.greynoise.io/*'],
  capabilities: {
    iocKinds: ['ip'],
    requiresApiKey: true,
    timing: 'sync', // sync | async | either
  },
  retry: { maxAttempts: 2, backoffBaseMs: 2_000, backoffMaxMs: 8_000 },
  // httpTimeoutMs: 12_000, // yavaş/async API için opsiyonel (USOM modeli)
  rateLimit: {
    default: { enabled: true, intervalMs: 5_000, intervalCap: 1 },
  },
  optionsTabId: 'greynoise',
  resultCardOrder: 40,
  enabledByDefault: true,
},
```

- `origins` → CSP `connect-src`; `hostPermissions` → MV3 (ikisi de catalog SoT)
- Tek provider origin; `https://*/*` / gereksiz wildcard host yok; path mümkün olduğunca dar
- `retry` zorunlu — `RETRY_CONFIGS` türetilir (`configs.ts`’e dokunma)
- Timing: yavaş indeks → `async`; hızlı API → `sync`
- `httpTimeoutMs` set ise client’ta `integrationRequest({ timeoutMs })`’e bağla (aşağıda)

## Plugin (catalog meta + kit)

```ts
import { registerIntegrationKit } from '../register-kit';

const meta = getCatalogEntry('greynoise')!;

export const greynoisePlugin: IntegrationPlugin = {
  id: 'greynoise',
  displayNameKey: meta.displayNameKey,
  origins: [...meta.origins],
  capabilities: meta.capabilities,
  rateLimit: meta.rateLimit,
  // storage = metadata only; vault = SW SAVE/CLEAR/HAS + API_KEY_STORAGE
  storage: { apiKey: GREYNOISE_API_KEY, apiKeySavedAt: GREYNOISE_API_KEY_SAVED_AT },
  lookup: lookupGreynoise,
  testConnection: async (apiKey) => testGreynoiseConnection(apiKey ?? ''),
  toLegacyFields: greynoiseToLegacyFields,
};

registerIntegrationKit(greynoisePlugin);
```

`register-all.ts`: import + `ALL_PLUGINS`. Kit idempotent; çıplak `registerPlugin` çift kayıtta throw eder.

## HTTP timeout (catalog → request)

Catalog’da `httpTimeoutMs` varsa client/lookup’ta USOM gibi `integrationRequest`’e geçir; set değilse opsiyonel bırak (ky default).

```ts
import { getCatalogEntry } from '@/shared/integrations/catalog';

function peerHttpTimeoutMs(): number | undefined {
  const fromCatalog = getCatalogEntry('greynoise')?.httpTimeoutMs;
  if (typeof fromCatalog === 'number' && fromCatalog > 0) {
    return fromCatalog;
  }
  return undefined;
}

// integrationFetch / lookup içinde:
const timeoutMs = peerHttpTimeoutMs();
await integrationRequest({
  id: 'greynoise',
  url,
  signal: ctx.signal,
  ...(timeoutMs != null ? { timeoutMs } : {}),
});
```

## Lookup

```ts
import { assertPublicRoutableIp } from '@/core/ioc/detect';
import { toLookupError } from '@/core/integrations/provider-error';

async function lookupGreynoise(ctx: LookupContext): Promise<IntegrationLookupResult> {
  if (!meta.capabilities.iocKinds.includes(ctx.detected.kind as IocKindId)) {
    return { integrationId: 'greynoise', status: 'skipped' };
  }
  if (!(await hasApiKey())) {
    // errorKey EN+TR’de olmalı (`errorNoKey` / `errorNoProvider` veya peer-özel)
    return { integrationId: 'greynoise', status: 'disabled', errorKey: 'errorNoKey' };
  }
  try {
    if (ctx.detected.kind === 'ip') {
      assertPublicRoutableIp(ctx.detected.value); // private/RFC1918 → dış API yok
    }
    const json = await providerFetch(ctx.detected.value, { signal: ctx.signal });
    const detail = parseResponse(json);
    return {
      integrationId: 'greynoise',
      status: 'ok',
      data: peerData(detail, {
        threatLevel: detail.threatLevel,
        score: detail.score,
        listed: detail.listed,
      }),
    };
  } catch (e) {
    if (ctx.signal?.aborted) throw e;
    return {
      integrationId: 'greynoise',
      status: 'error',
      ...toLookupError(e, 'GreyNoise lookup failed'), // errorPeerTimeout vb.
    };
  }
}
```

Kurallar:
- Abort yutma — `ctx.signal?.aborted` → rethrow; HTTP’ye `ctx.signal` geçir
- HTTP: yalnız `integrationRequest` (`services/integrations/http.ts`); client ince sarmalayıcı olabilir (`integrationFetch` template-local — `http.ts` export’u değil)
- Secret URL/query’de yok; header-only; key’i log/`error` string’e koyma
- IP kind: `assertPublicRoutableIp` zorunlu (Abuse/VT)
- Timeout UI: paylaşılan `errorPeerTimeout` — yeni soft-timeout key uydurma
- `detail` provider-özel; fan-out yalnız `signals`

## PEER_TO_FLAT (legacy bag)

Kanonik UI: `peerSlots` / `presentation.cards`. Flat alan yazıyorsan Zod + `ScanPayload` / `fromLegacyScanPayload` (+ CSV) ile senkron et; aksi halde unknown key strip / dual-truth.

```ts
export function greynoiseToLegacyFields(data: PeerLookupData | unknown): Record<string, unknown> {
  const { detail, signals } = unwrapPeerData(data);
  // Abuse/USOM parity: typed schema alanları; rastgele flat key icat etme
  // …
  return fields;
}

// PEER_TO_FLAT = { …, greynoise: greynoiseToLegacyFields }
```

Plugin `toLegacyFields` aynı fonksiyonu paylaşabilir. “Presentation bridge” ≠ serbest flat invent.

## Retry (catalog SoT)

```ts
// catalog.ts içinde — configs.ts’e elle entry yok
retry: {
  maxAttempts: 2,
  backoffBaseMs: 2_000, // ≈ rateLimit.intervalMs ile uyumlu
  backoffMaxMs: 8_000,
},
```

## Peer card renderer

```ts
registerPeerCardRenderer({
  id: 'greynoise',
  order: 40,
  shortId: 'GN',
  applies: (p) => /* kind + shouldShowPeerCard */,
  chipSummary: (p) => /* pending → … ; error → ! ; ok → kısa */,
  chipLevel: (p) => normalizeUiThreatLevel(peerSignals(p, 'greynoise')?.threatLevel || 'neutral'),
  isHostile: (p) => {
    const level = normalizeUiThreatLevel(peerSignals(p, 'greynoise')?.threatLevel);
    return level === 'malicious' || level === 'suspicious';
  },
  hasData: (p) => peerHasRenderableData(p, 'greynoise'),
  buildBody: buildGreynoiseBody,
  displayTitle: () => t('greynoiseBlockTitle'),
  syncVisibility: syncGreynoiseCardVisibility,
  render: renderGreynoiseBlock,
});
```

- DOM: local `#result-peer-<id>` **veya** `bindPeerDomRefs` genişlet — aksi halde `dom.result*` null → boş kart
- Provider/detail string → yalnız `textContent` / text node; `innerHTML` / `insertAdjacentHTML` yasak
- Rapor URL: `https:` + hostname(+path) allowlist (`peer-footer` / `applySafeExternalLink` kalıbı)
- Dual-read: `peerSlots` / `presentation.cards` önce

## Summary contributor

```ts
export const greynoiseSummaryContributor: SummaryContributor = {
  id: 'greynoise',
  order: 40,
  applies: (kind) => kind === 'ip',
  sections: [
    {
      id: 'greynoise.verdict',
      group: 'sources',
      labelKey: 'optCopySectionGreynoiseVerdict',
      appliesTo: ['ip'],
      defaultOn: { triage: true, report: true },
    },
  ],
  contribute: (payload) => { /* disabled/skipped → []; error → summaryPeerError; ok → data */ },
  renderSection: (sectionId, slice, t) => {
    // t('summary…', { score, reports, peer }) — placeholder EN=TR birebir
    return [];
  },
};
```

Async pending: `peerSlots` / `pendingPeers` / `isPeerPending(id)` — yalnız `asyncPeersPending` ile uydurma (USOM legacy).

## Options HTML id sözleşmesi

| Amaç | Id |
|------|-----|
| Tab | `tab-integration-<id>` |
| Panel | `panel-integration-<id>` |
| Enable | `integration-enabled-<id>` |
| Rate enable | `rate-<id>-enabled` |
| Rate interval | `rate-<id>-interval` |
| Rate label | `rate-<id>-interval-label` |
| API key input | `<id>-api-key` |
| Test btn | `btn-test-<id>-api` |
| Forms | `<id>-key-form`, `<id>-integration-form` → `TRACKED_FORM_IDS` |

`data-integration="<id>"` tab button’da zorunlu.

## Messaging

- `TEST_INTEGRATION_CONNECTION` / `RUN_INTEGRATION_LOOKUP` — yeni **tip** yok; `RUN_*` catalog `INTEGRATION_IDS` ile genişler
- Key’li peer: `SAVE_API_KEY` / `CLEAR_API_KEY` / `HAS_API_KEY` payload enum + storage vault **genişlet** (touch-list)
- Background `testConnection` generic — yeni case tipi ekleme

## Katman kuralları

- `services/integrations/*` → Chrome UI import etmez
- `ui/*` → `services/integrations` internals import etmez (messaging + shared)
- Envelope: `@/core/integrations` (`peerData`); UI re-export `@/shared/integrations/peer-data`
