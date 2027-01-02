// Options — copy summary v2 (profil + section toggle + canlı önizleme).

import { t } from '@/i18n';
import {
  buildDefaultCopySummaryConfig,
  buildDefaultProfileFlags,
  ensureSummaryContributorsRegistered,
  getRegisteredSummaryContributors,
  listAllSummarySections,
  normalizeCopySummaryConfig,
  renderCopySummary,
  sectionAppliesToKind,
  type CopySummaryConfig,
  type CopySummaryProfileId,
  type SummarySectionDef,
  type SummaryPayloadLike,
} from '@/shared/summary';

let editingProfile: CopySummaryProfileId = 'triage';
let draftConfig: CopySummaryConfig = buildDefaultCopySummaryConfig();
/** Son temiz (load/save) config — revert'te pasif profil bayraklarını da sıfırlar. */
let cleanConfig: CopySummaryConfig = buildDefaultCopySummaryConfig();

const GROUP_ORDER = ['identity', 'verdict', 'sources', 'context', 'artifacts', 'links'] as const;

const ABUSE_DETAIL_KEY = 'abuse' + 'ipdb';

const MOCK_BASE = {
  threatLevel: 'suspicious',
  threatLevelVt: 'suspicious',
  stats: { malicious: 3, suspicious: 2, undetected: 60, harmless: 10 },
  reputation: 12,
  analysisFreshness: { days: 5, stale: false },
  threatContext: {
    suggestedLabel: 'phishing',
    popularNames: [{ value: 'PhishKit' }],
    distinctLabels: [{ label: 'malware', count: 2 }],
  },
  hero: { tagChips: [{ value: 'scanner' }] },
  engineBreakdown: {
    engines: [
      { engine: 'Avast', category: 'malicious' },
      { engine: 'BitDefender', category: 'malicious' },
    ],
  },
};

const MOCK_PAYLOAD_BY_KIND: Record<string, SummaryPayloadLike> = {
  ip: {
    ...MOCK_BASE,
    ok: true,
    iocKind: 'ip',
    ioc: '1.2.3.4',
    threatLevelAbuse: 'suspicious',
    threatLevelUsom: 'clean',
    permalink: 'https://www.virustotal.com/gui/ip-address/1.2.3.4',
    details: [
      { id: 'detailCountry', value: 'US' },
      { id: 'detailAsn', value: '15169' },
      { id: 'detailAsOwner', value: 'Example AS' },
      { id: 'detailNetwork', value: '1.2.3.0/24' },
      { id: 'detailRir', value: 'ARIN' },
      { id: 'detailLastAnalysis', value: '2026-01-15' },
    ],
    peerSlots: {
      vt: { status: 'ok' },
      abuse: {
        status: 'ok',
        detail: {
          [ABUSE_DETAIL_KEY]: {
            ok: true,
            score: 42,
            totalReports: 8,
            lastReportedAt: '2026-01-01',
            abuseLink: 'https://example.com/check/1.2.3.4',
            categoryBreakdown: [
              { name: 'Brute-Force', count: 5 },
              { name: 'SSH', count: 2 },
            ],
          },
        },
      },
      usom: {
        status: 'ok',
        detail: { usom: { ok: true, listed: false } },
      },
      urlscan: {
        status: 'ok',
        signals: { threatLevel: 'suspicious' },
        detail: {
          urlscan: {
            ok: true,
            found: true,
            total: 3,
            classification: 'unknown',
            searchDateLimitDays: 365,
            latest: {
              score: 12,
              brands: ['ExampleBank'],
              scannedAt: '2026-01-12T08:00:00.000Z',
              title: 'Login',
              domain: 'evil.example',
              pageUrl: 'https://evil.example/login',
              submittedUrl: 'https://evil.example/',
              redirected: 'yes',
              httpStatus: '200',
              categories: ['phishing'],
              tags: ['login'],
              ip: '1.2.3.4',
              country: 'US',
              asn: 'AS15169',
              asnName: 'Example AS',
              server: 'nginx',
              domainAgeDays: 40,
              resultUrl: 'https://urlscan.io/result/0196d976-07f6-7aae-8a57-aa019145f31c/',
            },
          },
        },
      },
    },
  },
  domain: {
    ...MOCK_BASE,
    ok: true,
    iocKind: 'domain',
    ioc: 'example.com',
    threatLevelUsom: 'malicious',
    permalink: 'https://www.virustotal.com/gui/domain/example.com',
    details: [
      { id: 'detailRegistrar', value: 'Example Registrar' },
      { id: 'detailCreationDate', value: '2020-01-01' },
      { id: 'detailCategories', value: 'phishing' },
      { id: 'detailWhois', value: 'Example Registrar · created 2020-01-01 · updated 2024-06-01' },
      { id: 'detailLastAnalysis', value: '2026-01-10' },
    ],
    peerSlots: {
      vt: { status: 'ok' },
      usom: {
        status: 'ok',
        detail: {
          usom: {
            ok: true,
            listed: true,
            match: { id: 99, type: 'phishing', source: 'USOM', date: '2026-06-01' },
          },
        },
      },
      urlscan: {
        status: 'ok',
        signals: { threatLevel: 'malicious' },
        detail: {
          urlscan: {
            ok: true,
            found: true,
            total: 5,
            classification: 'malicious',
            searchDateLimitDays: 365,
            latest: {
              score: 80,
              brands: ['PayPal'],
              scannedAt: '2026-01-11T09:30:00.000Z',
              title: 'Sign in',
              domain: 'example.com',
              pageUrl: 'https://example.com/signin',
              submittedUrl: 'https://example.com/',
              httpStatus: '200',
              categories: ['phishing'],
              tags: ['brand'],
              ip: '93.184.216.34',
              country: 'US',
              asn: 'AS15133',
              asnName: 'EdgeCast',
              server: 'ECS',
              domainAgeDays: 1200,
              resultUrl: 'https://urlscan.io/result/0196d976-07f6-7aae-8a57-aa019145f31c/',
            },
          },
        },
      },
    },
  },
  url: {
    ...MOCK_BASE,
    ok: true,
    iocKind: 'url',
    ioc: 'https://evil.example/path',
    permalink: 'https://www.virustotal.com/gui/url/https%3A%2F%2Fevil.example%2Fpath',
    details: [
      { id: 'detailFinalUrl', value: 'https://evil.example/path' },
      { id: 'detailHttpStatus', value: '200' },
      { id: 'detailRedirectChain', value: 'https://evil.example → https://evil.example/path' },
      { id: 'detailPageTitle', value: 'Login' },
    ],
    peerSlots: {
      vt: { status: 'ok' },
      usom: {
        status: 'ok',
        detail: { usom: { ok: true, listed: false } },
      },
      urlscan: {
        status: 'ok',
        signals: { threatLevel: 'malicious' },
        detail: {
          urlscan: {
            ok: true,
            found: true,
            total: 2,
            classification: 'malicious',
            searchDateLimitDays: 365,
            latest: {
              score: 70,
              brands: [],
              scannedAt: '2026-01-09T12:00:00.000Z',
              title: 'Login',
              domain: 'evil.example',
              pageUrl: 'https://evil.example/path',
              submittedUrl: 'https://evil.example/path',
              httpStatus: '200',
              categories: ['malware'],
              tags: [],
              ip: '203.0.113.10',
              country: 'NL',
              asn: 'AS64500',
              asnName: 'Example Host',
              server: 'cloudflare',
              domainAgeDays: 12,
              resultUrl: 'https://urlscan.io/result/0196d976-07f6-7aae-8a57-aa019145f31c/',
            },
          },
        },
      },
    },
  },
  file: {
    ...MOCK_BASE,
    ok: true,
    iocKind: 'file',
    ioc: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    permalink:
      'https://www.virustotal.com/gui/file/e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    mitreTechniques: { ids: ['T1059', 'T1082'] },
    sandboxVerdicts: [{ name: 'SandboxA', category: 'malicious', malwareNames: ['Trojan'] }],
    details: [
      { id: 'detailFileName', value: 'sample.exe' },
      { id: 'detailFileType', value: 'PE32' },
      { id: 'detailFileSize', value: '102400' },
      {
        id: 'detailSha256',
        value: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      },
      { id: 'detailMd5', value: 'd41d8cd98f00b204e9800998ecf8427e' },
      { id: 'detailSha1', value: 'da39a3ee5e6b4b0d3255bfef95601890afd80709' },
      { id: 'detailSignatureStatus', value: 'invalid' },
    ],
    peerSlots: { vt: { status: 'ok' } },
  },
};

// Local preview fixtures only; no API requests or saved key are needed.
const MOCK_ADDITIONAL_PEERS: NonNullable<SummaryPayloadLike['peerSlots']> = {
  threatfox: {
    status: 'ok',
    signals: { threatLevel: 'malicious' },
    detail: {
      ok: true, found: true,
      matches: [{ malware: 'Example malware', confidence: 90,
        firstSeen: '2026-01-10T08:00:00.000Z', lastSeen: '2026-01-12T08:00:00.000Z' }],
    },
  },
  urlhaus: {
    status: 'ok',
    signals: { threatLevel: 'unknown' },
    detail: { ok: true, found: false, matches: [] },
  },
  malwarebazaar: {
    status: 'ok',
    signals: { threatLevel: 'malicious' },
    detail: {
      ok: true, found: true,
      matches: [{ malware: 'Example malware', firstSeen: '2026-01-10T08:00:00.000Z' }],
    },
  },
  otx: {
    status: 'ok',
    signals: { threatLevel: 'unknown' },
    detail: { ok: true, found: true, pulseCount: 1, pulses: [{ name: 'Example research pulse' }] },
  },
  internetdb: {
    status: 'ok',
    signals: { threatLevel: 'unknown' },
    detail: { ok: true, found: true, ports: [22, 443], cves: ['CVE-2021-44228'], cveCount: 1,
      kev: ['CVE-2021-44228'], kevCount: 1, kevState: 'fresh' },
  },
  hashlookup: {
    status: 'ok',
    signals: { threatLevel: 'unknown' },
    detail: { ok: true, found: true, fileName: 'example.dll', product: 'Example product', database: 'nsrl_modern_rds' },
  },
  dshield: {
    status: 'ok',
    signals: { threatLevel: 'unknown' },
    detail: { ok: true, found: true, reports: 42, targets: 7, lastSeen: '2026-01-12' },
  },
  layer3intel: {
    status: 'ok',
    signals: { threatLevel: 'unknown' },
    detail: { ok: true, found: true, score: 20, level: 'low', addressType: 'corporate_proxy', reasons: ['corporate_proxy'] },
  },
  spamhaus: {
    status: 'ok',
    signals: { threatLevel: 'unknown', listed: false },
    detail: { ok: true, found: false, listed: false },
  },
};

function cloneCopySummaryConfig(cfg: CopySummaryConfig): CopySummaryConfig {
  return {
    version: 2,
    activeProfile: cfg.activeProfile,
    profiles: {
      triage: { ...cfg.profiles.triage },
      report: { ...cfg.profiles.report },
    },
  };
}

function groupLabelKey(group: string): string {
  return `optCopyGroup_${group}`;
}

function syncTogglePressed(
  selector: string,
  isPressed: (el: HTMLButtonElement) => boolean,
): void {
  document.querySelectorAll<HTMLButtonElement>(selector).forEach((btn) => {
    btn.setAttribute('aria-pressed', isPressed(btn) ? 'true' : 'false');
  });
}

function readToggleFlagsIntoDraft(profile: CopySummaryProfileId): void {
  document.querySelectorAll<HTMLButtonElement>('.copy-section-row[data-section-id]').forEach((btn) => {
    const id = btn.dataset.sectionId || '';
    if (!id) return;
    draftConfig.profiles[profile][id] = btn.getAttribute('aria-pressed') === 'true';
  });
}

function previewKind(): string {
  const sel = document.getElementById('copy-summary-preview-kind') as HTMLSelectElement | null;
  return sel?.value || 'ip';
}

function syncSectionApplicability(kind: string): void {
  const sections = listAllSummarySections();
  document.querySelectorAll<HTMLButtonElement>('.copy-section-row[data-section-id]').forEach((btn) => {
    const id = btn.dataset.sectionId || '';
    const sec = sections.find((s) => s.id === id);
    if (!sec) return;
    const applies = sectionAppliesToKind(sec, kind);
    btn.classList.toggle('copy-section-row--inactive', !applies);
    btn.removeAttribute('aria-disabled');
    if (!applies) {
      const hint = t('optCopySectionInactiveKind');
      btn.title = hint;
      btn.setAttribute('aria-description', hint);
    } else {
      btn.removeAttribute('title');
      btn.removeAttribute('aria-description');
    }
  });
}

/** Dirty fingerprint — both profiles + activeProfile (form-dirty uses this). */
export function copySummaryDirtyFingerprint(): string {
  readToggleFlagsIntoDraft(editingProfile);
  return JSON.stringify({
    v: 2,
    activeProfile: draftConfig.activeProfile,
    triage: draftConfig.profiles.triage,
    report: draftConfig.profiles.report,
  });
}

export function mountCopySummarySections(): void {
  ensureSummaryContributorsRegistered();
  const host = document.getElementById('copy-summary-sections');
  if (!host) return;
  host.replaceChildren();

  const sections = listAllSummarySections();
  const byGroup = new Map<string, SummarySectionDef[]>();
  for (const g of GROUP_ORDER) byGroup.set(g, []);
  for (const s of sections) {
    const list = byGroup.get(s.group) || [];
    list.push(s);
    byGroup.set(s.group, list);
  }

  for (const g of GROUP_ORDER) {
    const list = byGroup.get(g) || [];
    if (!list.length) continue;
    const block = document.createElement('div');
    block.className = 'copy-section-group';
    const title = document.createElement('h3');
    title.className = 'copy-section-group-title';
    title.dataset.i18n = groupLabelKey(g);
    title.textContent = t(groupLabelKey(g));
    block.appendChild(title);
    const row = document.createElement('div');
    row.className = 'copy-section-list';
    for (const sec of list) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'copy-section-row';
      btn.dataset.sectionId = sec.id;
      const label = document.createElement('span');
      label.className = 'copy-section-row-label';
      label.dataset.i18n = sec.labelKey;
      label.textContent = t(sec.labelKey);
      const mark = document.createElement('span');
      mark.className = 'copy-section-row-mark';
      mark.setAttribute('aria-hidden', 'true');
      btn.append(label, mark);
      btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', () => {
        const on = btn.getAttribute('aria-pressed') !== 'true';
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        draftConfig.profiles[editingProfile][sec.id] = on;
        refreshCopySummaryPreview();
        host.dispatchEvent(new Event('input', { bubbles: true }));
      });
      row.appendChild(btn);
    }
    block.appendChild(row);
    host.appendChild(block);
  }
  syncSectionApplicability(previewKind());
}

function syncProfileButtons(): void {
  const triage = document.getElementById('btn-copy-profile-triage');
  const report = document.getElementById('btn-copy-profile-report');
  triage?.setAttribute('aria-pressed', editingProfile === 'triage' ? 'true' : 'false');
  report?.setAttribute('aria-pressed', editingProfile === 'report' ? 'true' : 'false');
}

function syncSectionTogglesFromDraft(): void {
  const flags = draftConfig.profiles[editingProfile] || {};
  syncTogglePressed('.copy-section-row[data-section-id]', (btn) => {
    const id = btn.dataset.sectionId || '';
    return flags[id] === true;
  });
}

export function setCopySummaryConfigToForm(raw: unknown): void {
  draftConfig = normalizeCopySummaryConfig(raw);
  cleanConfig = cloneCopySummaryConfig(draftConfig);
  editingProfile = draftConfig.activeProfile;
  syncProfileButtons();
  syncSectionTogglesFromDraft();
  refreshCopySummaryPreview();
}

export function readCopySummaryConfigFromForm(): CopySummaryConfig {
  draftConfig.activeProfile = editingProfile;
  readToggleFlagsIntoDraft(editingProfile);
  return {
    version: 2,
    activeProfile: draftConfig.activeProfile,
    profiles: {
      triage: { ...draftConfig.profiles.triage },
      report: { ...draftConfig.profiles.report },
    },
  };
}

export function setEditingCopySummaryProfile(profile: CopySummaryProfileId): void {
  readToggleFlagsIntoDraft(editingProfile);
  editingProfile = profile;
  draftConfig.activeProfile = profile;
  syncProfileButtons();
  syncSectionTogglesFromDraft();
  syncSectionApplicability(previewKind());
  refreshCopySummaryPreview();
  document.getElementById('copy-summary-form')?.dispatchEvent(new Event('input', { bubbles: true }));
}

export function resetActiveCopySummaryProfile(): void {
  draftConfig.profiles[editingProfile] = buildDefaultProfileFlags(editingProfile);
  syncSectionTogglesFromDraft();
  refreshCopySummaryPreview();
  document.getElementById('copy-summary-form')?.dispatchEvent(new Event('input', { bubbles: true }));
}

function revertCopySummaryFromForm(): void {
  draftConfig = cloneCopySummaryConfig(cleanConfig);
  editingProfile = cleanConfig.activeProfile;
  syncProfileButtons();
  syncSectionTogglesFromDraft();
  syncSectionApplicability(previewKind());
  refreshCopySummaryPreview();
}

export function bindCopySummaryForm(): void {
  const form = document.getElementById('copy-summary-form');
  if (!form || form.hasAttribute('data-copy-summary-bound')) return;
  form.setAttribute('data-copy-summary-bound', '1');
  form.addEventListener('copy-summary-revert', () => {
    revertCopySummaryFromForm();
  });
}

function mockPayloadForKind(kind: string): SummaryPayloadLike {
  const base = MOCK_PAYLOAD_BY_KIND[kind] || MOCK_PAYLOAD_BY_KIND.file!;
  const peerSlots = { ...base.peerSlots };
  for (const contributor of getRegisteredSummaryContributors()) {
    const fixture = MOCK_ADDITIONAL_PEERS[contributor.id];
    if (fixture && contributor.applies(base.iocKind || '')) {
      peerSlots[contributor.id] = fixture;
    }
  }
  return { ...base, peerSlots };
}

export function refreshCopySummaryPreview(): void {
  const pre = document.getElementById('copy-summary-preview');
  const sel = document.getElementById('copy-summary-preview-kind') as HTMLSelectElement | null;
  if (!pre) return;
  const kind = sel?.value || 'ip';
  syncSectionApplicability(kind);
  const cfg = readCopySummaryConfigFromForm();
  cfg.activeProfile = editingProfile;
  pre.textContent = renderCopySummary(mockPayloadForKind(kind), {
    translate: t,
    config: cfg,
    profile: editingProfile,
  });
}

export function onCopySummaryPreviewKindChange(): void {
  refreshCopySummaryPreview();
}
