// Tarama formu, preset, kota ipucu ve hata/loading durumu.

import { resolveErrorMessage, t } from '@/i18n';
import { MAX_BATCH_LINES } from '@/messaging';
import { storageGet, storageSet } from '@/shared/storage-gateway';
import {
  detectIocKind,
} from '@/shared/ioc';
import { parseScanInput } from '@/shared/scan/input-lines';
import { batchMinutes, readVtPacing } from '@/shared/scan/vt-pace';
import {
  estimateAbuseCallsForPreset,
  estimateVtCallsForPreset,
  normalizeScanPresetsStorage,
  resolvePresetForKind,
} from '@/shared/presets';
import type { ScanPresetsMap } from '@/shared/presets';
import { SCAN_PRESET_KEY, SCAN_PRESETS_KEY, dom, isSidepanel, popupState } from '@/ui/popup/state';
import {
  clearScanEstimateHint,
  setScanEstimateHint,
  syncIocDescribedBy,
} from './quota-hint-combine';
import { refreshVtQuotaHint, syncScanButtonKeyGate } from './vt-status-cache';

export { syncIocDescribedBy } from './quota-hint-combine';

function nonemptyInputLines(): string[] {
  return parseScanInput(dom.input?.value || '').lines;
}

/** Aktif preset düğmesinden (veya varsayılan quick) preset id döndürür. */
export function getActiveScanPresetId(): string {
  const active = [dom.presetQuick, dom.presetDetailed, dom.presetAnalyst].find(
    (btn) => btn?.classList.contains('is-active') || btn?.getAttribute('aria-pressed') === 'true',
  );
  const id = active?.getAttribute('data-preset') || '';
  return id === 'detailed' || id === 'analyst' || id === 'quick' ? id : 'quick';
}

// Storage'dan okunan tarama preset haritasını popup state'ine yazar.
export function applyPresetMap(rawMap: unknown): void {
  popupState.scanPresets = normalizeScanPresetsStorage(rawMap) as ScanPresetsMap;
}

function syncPresetTip(activePreset: string): void {
  const tipEl = dom.scanPresetTip;
  const tipKeys: Record<string, string> = {
    quick: 'scanPresetQuickTip',
    detailed: 'scanPresetDetailedTip',
    analyst: 'scanPresetAnalystTip',
  };
  const tipKey = tipKeys[activePreset];
  const tip = tipKey ? t(tipKey) : '';
  if (!tipEl) {
    return;
  }
  if (!tip || tip === tipKey) {
    tipEl.hidden = true;
    tipEl.textContent = '';
    return;
  }
  tipEl.textContent = tip;
  tipEl.hidden = false;
}

// Aktif preset'e göre hızlı/detaylı/analist düğmelerinin görünümünü günceller.
export function syncPresetButtons(activePreset: string): void {
  const tipKeys: Record<string, string> = {
    quick: 'scanPresetQuickTip',
    detailed: 'scanPresetDetailedTip',
    analyst: 'scanPresetAnalystTip',
  };
  syncPresetTip(activePreset);
  const tipVisible = !!(dom.scanPresetTip && !dom.scanPresetTip.hidden);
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
    // Yalnız aktif preset tip’i duyurur (ortak #scan-preset-tip).
    if (isActive && tipVisible) {
      btn.setAttribute('aria-describedby', 'scan-preset-tip');
    } else {
      btn.removeAttribute('aria-describedby');
    }
  });
}

/** Textarea satır sayısını N / max olarak gösterir. */
export function updateScanLineCount(): void {
  if (!dom.scanLineCount) {
    return;
  }
  const { lines, duplicates } = parseScanInput(dom.input?.value || '');
  const n = lines.length;
  if (n === 0) {
    dom.scanLineCount.hidden = true;
    dom.scanLineCount.textContent = '';
    dom.scanLineCount.classList.remove('is-over');
    syncIocDescribedBy();
    return;
  }
  dom.scanLineCount.textContent = [
    t('scanLineCount', { n, max: MAX_BATCH_LINES }),
    duplicates ? t('scanDuplicates', { n: duplicates }) : '',
  ].filter(Boolean).join(' · ');
  dom.scanLineCount.classList.toggle('is-over', n > MAX_BATCH_LINES);
  dom.scanLineCount.hidden = false;
  syncIocDescribedBy();
}

let fileImportText: (() => string) | null = null;

/** Dosya import durum satırını gösterir veya gizler; metin dil değişince yeniden üretilir. */
export function setFileImportStatus(source: (() => string) | null): void {
  fileImportText = source;
  if (!dom.fileImportStatus) {
    return;
  }
  const text = source?.();
  if (!text) {
    dom.fileImportStatus.hidden = true;
    dom.fileImportStatus.textContent = '';
    return;
  }
  dom.fileImportStatus.textContent = text;
  dom.fileImportStatus.hidden = false;
}

// Seçili preset ve IoC türüne göre tahmini API çağrısı ipucunu gösterir.
let quotaHintRequest = 0;

export async function updateScanQuotaHint(presetId?: string): Promise<void> {
  const request = ++quotaHintRequest;
  updateScanLineCount();
  if (!dom.scanQuotaHint) {
    return;
  }
  const lines = nonemptyInputLines();
  if (lines.length === 0) {
    clearScanEstimateHint();
    await refreshVtQuotaHint();
    return;
  }

  const data = await storageGet([SCAN_PRESET_KEY, SCAN_PRESETS_KEY]);
  const active =
    presetId ||
    (typeof data[SCAN_PRESET_KEY] === 'string' ? data[SCAN_PRESET_KEY] : '') ||
    'quick';
  applyPresetMap(data[SCAN_PRESETS_KEY]);
  const detected = detectIocKind(lines[0]!);
  const kind = detected !== 'unknown' ? detected : 'file';
  const profile = resolvePresetForKind(popupState.scanPresets, active, kind);
  const count = lines.length;
  // A batch asks each source once per line; the preset's extra requests are for single scans.
  const n = count > 1 ? count : estimateVtCallsForPreset(profile, kind);
  const abuseN =
    count > 1
      ? popupState.batchUseAbuse ? lines.filter((line) => detectIocKind(line) === 'ip').length : 0
      : estimateAbuseCallsForPreset(profile, kind);
  let fullHint: string;
  let shortHint: string;
  if (abuseN > 0) {
    if (count > 1) {
      fullHint = t('scanQuotaHintIpMulti', { count, vt: n, abuse: abuseN });
      shortHint = t('scanQuotaHintIpMultiShort', { count, vt: n, abuse: abuseN });
    } else {
      fullHint = t('scanQuotaHintIp', { vt: n, abuse: abuseN });
      shortHint = t('scanQuotaHintIpShort', { vt: n, abuse: abuseN });
    }
  } else if (count > 1) {
    fullHint = t('scanQuotaHintMulti', { count, n });
    shortHint = t('scanQuotaHintMultiShort', { count, n });
  } else {
    fullHint = t('scanQuotaHint', { n });
    shortHint = t('scanQuotaHintShort', { n });
  }
  const pacing = count > 1 ? await readVtPacing().catch(() => null) : null;
  const minutes = pacing ? batchMinutes(count, pacing) : 0;
  if (request !== quotaHintRequest) {
    return; // the input changed meanwhile
  }
  const time = minutes >= 1 ? ` · ${t('scanMinutes', { n: Math.ceil(minutes) })}` : '';
  setScanEstimateHint(fullHint + time, shortHint + time);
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
  const afterResult = !!(
    popupState.lastResultPayload ||
    dom.inputSurfaceCard?.getAttribute('data-had-result') === 'true'
  );
  dom.scanCompactPreview.textContent = afterResult
    ? t('scanCompactPreviewEmpty')
    : t('scanCompactPreviewEmptyFresh');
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
  if (dom.btnScanInputCollapse) {
    dom.btnScanInputCollapse.hidden = !isExpanded;
  }
  if (dom.input) {
    dom.input.rows = isSidepanel() ? 3 : 4;
    dom.input.removeAttribute('aria-expanded');
  }
  if (!isExpanded) {
    updateScanCompactPreview();
  }
}

// Tarama girişini kompakt önizleme moduna daraltır.
export function collapseScanInput(): void {
  setScanInputExpanded(false);
}

/** Sonuç gösterildikten sonra compact empty metnini “another IoC” yap. */
export function markScanHadResult(): void {
  dom.inputSurfaceCard?.setAttribute('data-had-result', 'true');
}

export function clearScanHadResult(): void {
  dom.inputSurfaceCard?.removeAttribute('data-had-result');
}

/**
 * Compact iken gizli textarea/file’a focus atılmaz — önce expand, sonra görünür hedef.
 */
export function ensureScanInputExpandedAndFocus(target: 'input' | 'file' = 'input'): void {
  if (dom.inputSurfaceCard?.classList.contains('is-compact')) {
    setScanInputExpanded(true);
  }
  if (target === 'file') {
    dom.btnFileAction?.focus();
    return;
  }
  dom.input?.focus();
}

/** What the visible error says, kept so it can be said again in another language. */
let errorSource: (() => unknown) | null = null;

let rescanLine = '';

/** "Scan again" beside an error that the input itself did not cause; '' takes it away. */
export function offerRescan(line: string): void {
  rescanLine = line;
  if (dom.btnErrorRescan) {
    dom.btnErrorRescan.hidden = !line;
  }
}

export function offeredRescan(): string {
  return rescanLine;
}

/** Writes the error line only; the result area stays as it is. */
export function setErrorText(source: unknown): void {
  errorSource = typeof source === 'function' ? (source as () => unknown) : () => source;
  if (!dom.errorMsg) {
    return;
  }
  const value = errorSource();
  dom.errorMsg.textContent = resolveErrorMessage(
    typeof value === 'object' && value !== null ? (value as { error?: string }) : { error: String(value) },
  );
  dom.errorMsg.hidden = false;
}

/** After a language change: the visible error and file status are written again. */
export function repaintScanMessages(): void {
  if (errorSource) {
    setErrorText(errorSource);
  }
  if (fileImportText) {
    setFileImportStatus(fileImportText);
  }
}

// Hata mesajı alanını gizler ve içeriğini temizler.
export function hideError(): void {
  errorSource = null;
  offerRescan('');
  if (dom.errorMsg) {
    dom.errorMsg.hidden = true;
    dom.errorMsg.textContent = '';
  }
  if (dom.input) {
    dom.input.removeAttribute('aria-invalid');
    dom.input.removeAttribute('aria-errormessage');
  }
}

/** Sonuç kartı açık/kapalı → Recent yoğunluk sınıfı (#panel-scan.is-result-open). */
export function syncScanResultOpenClass(): void {
  const open = !!(dom.resultWrap && !dom.resultWrap.hidden);
  dom.panelScan?.classList.toggle('is-result-open', open);
}

// Hata metnini gösterir ve sonuç panelini gizler.
export function showError(source: unknown): void {
  offerRescan('');
  setErrorText(source);
  if (dom.input) {
    dom.input.setAttribute('aria-invalid', 'true');
    dom.input.setAttribute('aria-errormessage', 'error-msg');
  }
  if (dom.resultWrap) {
    dom.resultWrap.hidden = true;
  }
  syncScanResultOpenClass();
}

/** Girdinin kendisi hatalıysa alan açık ve odakta kalır ki düzeltilebilsin. */
export function showInputError(source: unknown): void {
  showError(source);
  ensureScanInputExpandedAndFocus('input');
}

/** Tarama sırasında Scan düğmesinin busy olup olmadığını döndürür. */
export function isScanBusy(): boolean {
  return dom.btnScan?.getAttribute('aria-busy') === 'true';
}

// Tarama sırasında düğme ve giriş alanının meşgul durumunu ayarlar.
export function setLoading(on: boolean): void {
  if (dom.btnScan) {
    dom.btnScan.classList.toggle('is-loading', on);
    dom.btnScan.setAttribute('aria-busy', on ? 'true' : 'false');
    dom.btnScan.textContent = on ? t('scanning') : t('scan');
    if (on) {
      dom.btnScan.disabled = true;
    } else {
      syncScanButtonKeyGate();
    }
  }
  if (dom.input) {
    dom.input.setAttribute('aria-busy', on ? 'true' : 'false');
    dom.input.readOnly = on;
  }
  [dom.presetQuick, dom.presetDetailed, dom.presetAnalyst].forEach((btn) => {
    if (btn) {
      btn.disabled = on;
    }
  });
  if (dom.btnFileAction) {
    dom.btnFileAction.disabled = on;
  }
}

/**
 * Puts a scanned indicator in the field. The field can have the focus already (it does when a side
 * panel opens), so the text is selected here too: what is typed or pasted next replaces it.
 */
export function showScannedIoc(ioc: string): void {
  if (!dom.input) {
    return;
  }
  dom.input.value = ioc;
  if (document.activeElement === dom.input) {
    dom.input.select();
  }
}
