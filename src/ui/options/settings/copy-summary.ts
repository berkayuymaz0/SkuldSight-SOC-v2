// Options — copy summary v2 (profil + section toggle + canlı önizleme).

import { t } from '@/i18n';
import {
  buildDefaultCopySummaryConfig,
  buildDefaultProfileFlags,
  ensureSummaryContributorsRegistered,
  listAllSummarySections,
  normalizeCopySummaryConfig,
  renderCopySummary,
  type CopySummaryConfig,
  type CopySummaryProfileId,
  type SummarySectionDef,
} from '@/shared/summary';

let editingProfile: CopySummaryProfileId = 'triage';
let draftConfig: CopySummaryConfig = buildDefaultCopySummaryConfig();
/** Son temiz (load/save) config — revert'te pasif profil bayraklarını da sıfırlar. */
let cleanConfig: CopySummaryConfig = buildDefaultCopySummaryConfig();

const GROUP_ORDER = ['identity', 'verdict', 'sources', 'context', 'artifacts', 'links'] as const;

const MOCK_PAYLOAD_BY_KIND: Record<string, Record<string, unknown>> = {
  ip: {
    ok: true,
    iocKind: 'ip',
    ioc: '1.2.3.4',
    threatLevel: 'suspicious',
    threatLevelVt: 'suspicious',
    threatLevelAbuse: 'suspicious',
    threatLevelUsom: 'clean',
    stats: { malicious: 3, suspicious: 2, undetected: 60, harmless: 10 },
    reputation: 12,
    permalink: 'https://www.virustotal.com/gui/ip-address/1.2.3.4',
    analysisFreshness: { days: 5, stale: false },
    details: [
      { id: 'detailCountry', value: 'US' },
      { id: 'detailAsn', value: '15169' },
      { id: 'detailAsOwner', value: 'Example AS' },
    ],
    threatContext: {
      suggestedLabel: 'phishing',
      popularNames: [{ value: 'PhishKit' }],
      distinctLabels: [{ label: 'malware', count: 2 }],
    },
    hero: { tagChips: [{ value: 'scanner' }] },
    peerSlots: { vt: { status: 'ok' }, abuse: { status: 'ok' }, usom: { status: 'ok' } },
    engineBreakdown: {
      engines: [
        { engine: 'Avast', category: 'malicious' },
        { engine: 'BitDefender', category: 'malicious' },
      ],
    },
    abuseipdb: {
      ok: true,
      score: 42,
      totalReports: 8,
      lastReportedAt: '2026-01-01',
      abuseLink: 'https://www.abuseipdb.com/check/1.2.3.4',
      categoryBreakdown: [
        { name: 'Brute-Force', count: 5 },
        { name: 'SSH', count: 2 },
      ],
    },
    usom: { ok: true, listed: false },
  },
  domain: {
    ok: true,
    iocKind: 'domain',
    ioc: 'example.com',
    threatLevel: 'suspicious',
    threatLevelVt: 'suspicious',
    threatLevelUsom: 'malicious',
    stats: { malicious: 3, suspicious: 2, undetected: 60, harmless: 10 },
    reputation: 12,
    permalink: 'https://www.virustotal.com/gui/ip-address/1.2.3.4',
    analysisFreshness: { days: 5, stale: false },
    details: [
      { id: 'detailRegistrar', value: 'Example Registrar' },
      { id: 'detailCreationDate', value: '2020-01-01' },
      { id: 'detailWhois', value: 'Example Registrar · created 2020-01-01 · updated 2024-06-01' },
    ],
    threatContext: {
      suggestedLabel: 'phishing',
      popularNames: [{ value: 'PhishKit' }],
      distinctLabels: [{ label: 'malware', count: 2 }],
    },
    hero: { tagChips: [{ value: 'scanner' }] },
    peerSlots: { vt: { status: 'ok' }, abuse: { status: 'ok' }, usom: { status: 'ok' } },
    engineBreakdown: {
      engines: [
        { engine: 'Avast', category: 'malicious' },
        { engine: 'BitDefender', category: 'malicious' },
      ],
    },
    usom: {
      ok: true,
      listed: true,
      match: { id: 99, type: 'phishing', source: 'USOM', date: '2026-06-01' },
    },
  },
  url: {
    ok: true,
    iocKind: 'url',
    ioc: 'https://evil.example/path',
    threatLevel: 'suspicious',
    threatLevelVt: 'suspicious',
    stats: { malicious: 3, suspicious: 2, undetected: 60, harmless: 10 },
    reputation: 12,
    permalink: 'https://www.virustotal.com/gui/ip-address/1.2.3.4',
    analysisFreshness: { days: 5, stale: false },
    details: [
      { id: 'detailFinalUrl', value: 'https://evil.example/path' },
      { id: 'detailHttpStatus', value: '200' },
    ],
    threatContext: {
      suggestedLabel: 'phishing',
      popularNames: [{ value: 'PhishKit' }],
      distinctLabels: [{ label: 'malware', count: 2 }],
    },
    hero: { tagChips: [{ value: 'scanner' }] },
    peerSlots: { vt: { status: 'ok' }, abuse: { status: 'ok' }, usom: { status: 'ok' } },
    engineBreakdown: {
      engines: [
        { engine: 'Avast', category: 'malicious' },
        { engine: 'BitDefender', category: 'malicious' },
      ],
    },
    usom: { ok: true, listed: false },
  },
  file: {
    ok: true,
    iocKind: 'file',
    ioc: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    threatLevel: 'suspicious',
    threatLevelVt: 'suspicious',
    stats: { malicious: 3, suspicious: 2, undetected: 60, harmless: 10 },
    reputation: 12,
    permalink: 'https://www.virustotal.com/gui/ip-address/1.2.3.4',
    analysisFreshness: { days: 5, stale: false },
    mitreTechniques: { ids: ['T1059', 'T1082'] },
    sandboxVerdicts: [{ name: 'SandboxA', category: 'malicious', malwareNames: ['Trojan'] }],
    details: [
      { id: 'detailFileName', value: 'sample.exe' },
      {
        id: 'detailSha256',
        value: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      },
      { id: 'detailSignatureStatus', value: 'invalid' },
    ],
    threatContext: {
      suggestedLabel: 'phishing',
      popularNames: [{ value: 'PhishKit' }],
      distinctLabels: [{ label: 'malware', count: 2 }],
    },
    hero: { tagChips: [{ value: 'scanner' }] },
    peerSlots: { vt: { status: 'ok' }, abuse: { status: 'ok' }, usom: { status: 'ok' } },
    engineBreakdown: {
      engines: [
        { engine: 'Avast', category: 'malicious' },
        { engine: 'BitDefender', category: 'malicious' },
      ],
    },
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
    kindOverrides: cfg.kindOverrides ? structuredClone(cfg.kindOverrides) : undefined,
  };
}

function groupLabelKey(group: string): string {
  return `optCopyGroup_${group}`;
}

/** Toggle satırlarını draft ile senkronla (tek helper). */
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

/** Storage / dış kaynaktan forma uygula. */
export function setCopySummaryConfigToForm(raw: unknown): void {
  draftConfig = normalizeCopySummaryConfig(raw);
  cleanConfig = cloneCopySummaryConfig(draftConfig);
  editingProfile = draftConfig.activeProfile;
  syncProfileButtons();
  syncSectionTogglesFromDraft();
  refreshCopySummaryPreview();
}

/** Formdan kayıt edilecek config. */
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
    kindOverrides: draftConfig.kindOverrides
      ? structuredClone(draftConfig.kindOverrides)
      : undefined,
  };
}

export function setEditingCopySummaryProfile(profile: CopySummaryProfileId): void {
  readToggleFlagsIntoDraft(editingProfile);
  editingProfile = profile;
  draftConfig.activeProfile = profile;
  syncProfileButtons();
  syncSectionTogglesFromDraft();
  refreshCopySummaryPreview();
  document.getElementById('copy-summary-form')?.dispatchEvent(new Event('input', { bubbles: true }));
}

export function resetActiveCopySummaryProfile(): void {
  draftConfig.profiles[editingProfile] = buildDefaultProfileFlags(editingProfile);
  syncSectionTogglesFromDraft();
  refreshCopySummaryPreview();
  document.getElementById('copy-summary-form')?.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Sticky revert / tab discard sonrası DOM → draftConfig senkronu. */
function revertCopySummaryFromForm(): void {
  draftConfig = cloneCopySummaryConfig(cleanConfig);
  const report = document.getElementById('btn-copy-profile-report');
  editingProfile = report?.getAttribute('aria-pressed') === 'true' ? 'report' : 'triage';
  draftConfig.activeProfile = editingProfile;
  syncProfileButtons();
  readToggleFlagsIntoDraft(editingProfile);
  refreshCopySummaryPreview();
}

let copySummaryRevertBound = false;

/** copy-summary-revert (form-dirty) dinleyicisini bağlar. */
export function bindCopySummaryForm(): void {
  if (copySummaryRevertBound) return;
  copySummaryRevertBound = true;
  document.getElementById('copy-summary-form')?.addEventListener('copy-summary-revert', () => {
    revertCopySummaryFromForm();
  });
}

function mockPayloadForKind(kind: string): Record<string, unknown> {
  return MOCK_PAYLOAD_BY_KIND[kind] || MOCK_PAYLOAD_BY_KIND.file!;
}

export function refreshCopySummaryPreview(): void {
  const pre = document.getElementById('copy-summary-preview');
  const sel = document.getElementById('copy-summary-preview-kind') as HTMLSelectElement | null;
  if (!pre) return;
  const kind = sel?.value || 'ip';
  const cfg = readCopySummaryConfigFromForm();
  cfg.activeProfile = editingProfile;
  pre.textContent = renderCopySummary(mockPayloadForKind(kind), {
    translate: t,
    config: cfg,
    profile: editingProfile,
  });
}
