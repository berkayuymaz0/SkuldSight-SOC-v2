// Tarama formu, preset, kota ipucu ve hata/loading durumu.

import { resolveErrorMessage, t } from '@/i18n';
import { storageGet, storageSet } from '@/shared/storage-gateway';
import { buildSummaryLine } from '@/shared/summary';
import {
  detectIocKind,
  normalizeCopySummaryFields,
} from '@/shared/ioc';
import type { CopySummaryFields } from '@/shared/ioc';
import {
  estimateAbuseCallsForPreset,
  estimateVtCallsForPreset,
  normalizeScanPresetsStorage,
  resolvePresetForKind,
} from '@/shared/presets';
import type { ScanPresetsMap } from '@/shared/presets';
import { COPY_SUMMARY_FIELDS_KEY, SCAN_PRESET_KEY, SCAN_PRESETS_KEY, dom, isSidepanel, popupState } from '@/ui/popup/state';
import { safeJoinValues } from './clipboard-dom';
import { refreshVtQuotaHint } from './vt-status-cache';

// Storage'dan okunan tarama preset haritasını popup state'ine yazar.
export function applyPresetMap(rawMap: unknown): void {
  popupState.scanPresets = normalizeScanPresetsStorage(rawMap) as ScanPresetsMap;
}

// Aktif preset'e göre hızlı/detaylı/analist düğmelerinin görünümünü günceller.
export function syncPresetButtons(activePreset: string): void {
  const tipKeys: Record<string, string> = {
    quick: 'scanPresetQuickTip',
    detailed: 'scanPresetDetailedTip',
    analyst: 'scanPresetAnalystTip',
  };
  [dom.presetQuick, dom.presetDetailed, dom.presetAnalyst].forEach((btn) => {
    if (!btn) {
      return;
    }
    const id = btn.getAttribute('data-preset') || '';
    const isActive = id === activePreset;
    btn.classList.toggle('is-active', isActive);
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    const tipKey = tipKeys[id];
    if (tipKey) {
      const tip = t(tipKey);
      if (tip && tip !== tipKey) {
        btn.title = tip;
      }
    }
  });
}

// Seçili preset ve IoC türüne göre tahmini API çağrısı ipucunu gösterir.
export async function updateScanQuotaHint(presetId?: string): Promise<void> {
  if (!dom.scanQuotaHint) {
    return;
  }
  const data = await storageGet([SCAN_PRESET_KEY, SCAN_PRESETS_KEY]);
  const active =
    presetId ||
    (typeof data[SCAN_PRESET_KEY] === 'string' ? data[SCAN_PRESET_KEY] : '') ||
    'quick';
  applyPresetMap(data[SCAN_PRESETS_KEY]);
  const detected = detectIocKind(dom.input?.value ?? '');
  const kind = detected !== 'unknown' ? detected : 'file';
  const profile = resolvePresetForKind(popupState.scanPresets, active, kind);
  const n = estimateVtCallsForPreset(profile, kind);
  const abuseN = estimateAbuseCallsForPreset(profile, kind);
  let fullHint: string;
  let shortHint: string;
  if (kind === 'ip' && abuseN > 0) {
    fullHint = t('scanQuotaHintIp', { vt: n, abuse: abuseN });
    shortHint = t('scanQuotaHintIpShort', { vt: n, abuse: abuseN });
  } else {
    fullHint = t('scanQuotaHint', { n });
    shortHint = t('scanQuotaHintShort', { n });
  }
  dom.scanQuotaHint.textContent = isSidepanel() ? shortHint : fullHint;
  if (isSidepanel()) {
    dom.scanQuotaHint.title = fullHint;
  } else {
    dom.scanQuotaHint.removeAttribute('title');
  }
  dom.scanQuotaHint.hidden = false;
  await refreshVtQuotaHint();
}

// Seçilen tarama profilini uygular ve isteğe bağlı olarak storage'a kaydeder.
export function applyScanPreset(presetId: string, persistChoice = true): void {
  if (!popupState.scanPresets[presetId as keyof ScanPresetsMap]) {
    return;
  }
  syncPresetButtons(presetId);
  void updateScanQuotaHint(presetId);
  if (persistChoice) {
    void storageSet({ [SCAN_PRESET_KEY]: presetId });
  }
}

// Daraltılmış tarama alanında IoC girişinin önizleme metnini gösterir.
export function updateScanCompactPreview(): void {
  if (!dom.scanCompactPreview) {
    return;
  }
  const raw = dom.input ? String(dom.input.value || '').trim() : '';
  const firstLine =
    raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)[0] || '';
  if (firstLine) {
    dom.scanCompactPreview.textContent =
      firstLine.length > 52 ? `${firstLine.slice(0, 49)}…` : firstLine;
    dom.scanCompactPreview.classList.remove('is-empty');
    return;
  }
  dom.scanCompactPreview.textContent = t('scanCompactPreviewEmpty');
  dom.scanCompactPreview.classList.add('is-empty');
}

// Tarama giriş panelini genişletilmiş veya kompakt moda alır.
export function setScanInputExpanded(expanded: boolean): void {
  if (!dom.inputSurfaceCard) {
    return;
  }
  const isExpanded = expanded !== false;
  dom.inputSurfaceCard.classList.toggle('is-compact', !isExpanded);
  dom.inputSurfaceCard.setAttribute('data-scan-input-expanded', isExpanded ? 'true' : 'false');
  if (dom.btnScanInputExpand) {
    dom.btnScanInputExpand.hidden = isExpanded;
    dom.btnScanInputExpand.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
    dom.btnScanInputExpand.setAttribute('aria-label', t('scanInputCompactHint'));
  }
  if (dom.input) {
    dom.input.rows = 4;
    dom.input.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
  }
  if (!isExpanded) {
    updateScanCompactPreview();
  }
}

// Tarama girişini kompakt önizleme moduna daraltır.
export function collapseScanInput(): void {
  setScanInputExpanded(false);
}

// Hata mesajı alanını gizler ve içeriğini temizler.
export function hideError(): void {
  if (!dom.errorMsg) {
    return;
  }
  dom.errorMsg.hidden = true;
  dom.errorMsg.textContent = '';
}

// Hata metnini gösterir ve sonuç panelini gizler.
export function showError(text: unknown): void {
  if (dom.errorMsg) {
    dom.errorMsg.textContent = resolveErrorMessage(
      typeof text === 'object' && text !== null ? (text as { error?: string }) : { error: String(text) },
    );
    dom.errorMsg.hidden = false;
  }
  if (dom.resultWrap) {
    dom.resultWrap.hidden = true;
  }
}

// Tarama sırasında düğme ve giriş alanının meşgul durumunu ayarlar.
export function setLoading(on: boolean): void {
  if (dom.btnScan) {
    dom.btnScan.disabled = on;
    dom.btnScan.classList.toggle('is-loading', on);
  }
  if (dom.input) {
    dom.input.setAttribute('aria-busy', on ? 'true' : 'false');
  }
}

// Tek tarama zamanlayıcısını iptal eder ve null döndürür.
export function clearSingleScanTimer(timer: ReturnType<typeof setTimeout> | null): null {
  if (timer !== null) {
    window.clearTimeout(timer);
  }
  return null;
}

// Tarama sonucundan özet şablonu için alan-değer eşlemesi üretir.
export function buildSummaryTemplateValues(payload: Record<string, unknown>) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const stats = (p.stats as Record<string, number>) || {};
  const totalEngines =
    (Number(stats.malicious) || 0) +
    (Number(stats.suspicious) || 0) +
    (Number(stats.undetected) || 0) +
    (Number(stats.harmless) || 0) +
    (Number(stats.timeout) || 0) +
    (Number(stats.failure) || 0);
  const tc = (p.threatContext as Record<string, unknown>) || {};
  const abuse = (p.abuseipdb as Record<string, unknown>) || {};
  const hero = (p.hero as { tagChips?: Array<{ value?: string }> }) || {};
  const mitre = (p.mitreTechniques as { ids?: string[] }) || {};
  return {
    summary: buildSummaryLine(p as Parameters<typeof buildSummaryLine>[0], t),
    ioc: p.ioc ? String(p.ioc) : '',
    kind: p.iocKind ? String(p.iocKind) : '',
    threatLevel: p.threatLevel ? String(p.threatLevel) : 'clean',
    malicious: String(Number(stats.malicious) || 0),
    suspicious: String(Number(stats.suspicious) || 0),
    undetected: String(Number(stats.undetected) || 0),
    detectionRatio:
      totalEngines > 0
        ? `${String((Number(stats.malicious) || 0) + (Number(stats.suspicious) || 0))}/${String(totalEngines)}`
        : '—',
    reputation:
      p.reputation !== undefined && p.reputation !== null && p.reputation !== ''
        ? String(p.reputation)
        : '—',
    suggestedThreat:
      tc.suggestedLabel && String(tc.suggestedLabel).trim()
        ? String(tc.suggestedLabel).trim()
        : '—',
    tags: safeJoinValues(
      Array.isArray(hero.tagChips) ? hero.tagChips.map((chip) => chip?.value ?? '') : [],
      '—',
    ),
    distinctLabels: safeJoinValues(
      Array.isArray(tc.distinctLabels)
        ? (tc.distinctLabels as Array<{ label?: string }>).map((row) => row?.label ?? '')
        : [],
      '—',
    ),
    abuseScore:
      abuse.ok === true && abuse.score !== undefined && abuse.score !== null
        ? String(abuse.score)
        : '—',
    abuseReports:
      abuse.ok === true && abuse.totalReports !== undefined && abuse.totalReports !== null
        ? String(abuse.totalReports)
        : '—',
    mitre: safeJoinValues(Array.isArray(mitre.ids) ? mitre.ids : [], '—'),
    time: new Date().toISOString(),
    reportLink: p.permalink ? String(p.permalink).trim() : '—',
  };
}

// IoC türüne göre kopyalanacak özet alanlarını belirler.
export function enabledSummaryFieldsForKind(kind: string): CopySummaryFields[keyof CopySummaryFields] {
  const cfg = normalizeCopySummaryFields(popupState.copySummaryFields);
  if (kind === 'ip' || kind === 'domain' || kind === 'url' || kind === 'file') {
    return cfg[kind];
  }
  return cfg.domain;
}