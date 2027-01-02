// Options ayar formları — tarama preset'leri ve özet matrisleri.

import { storageSet } from '@/shared/storage-gateway';
import {
  IOC_KINDS,
  abusePresetSummaryCode,
  getDefaultScanPresetsMap,
  normalizeScanPresetKind,
  normalizeScanPresetsMap,
  storagePayloadFromPresets,
} from '@/shared/presets';
import type { ScanPresetsMap } from '@/shared/presets';
import { checkboxesFromRelMode, relModeFromCheckboxes } from '@/shared/ioc';

import { iocKindLabel } from '@/shared/ioc';

import { KIND_ORDER, SCAN_PRESETS_KEY, dom, presetInputs, type PresetName } from '../state';
import { withFormSubmit } from '../form-dirty';
import { t } from './shared';

/** IoC türü kodunu yerelleştirilmiş etikete çevirir. */
export function kindLabel(kind: string): string {
  return iocKindLabel(kind, t);
}

/** İlişkili IoC modunu preset özet matrisi hücre kısaltmasına dönüştürür. */
function presetRelCode(relMode: string): string {
  if (relMode === 'full') return 'REL+';
  if (relMode === 'primary') return 'REL';
  return '—';
}

function matrixHost(presetName: PresetName, matrix: 'vt' | 'abuse'): Element | null {
  return document.querySelector(`.preset-ioc-matrix--${matrix}[data-preset="${presetName}"]`);
}

/** VT preset özet matrisini çizer. */
export function renderVtPresetMatrix(presetName: PresetName, profile: unknown): void {
  const host = matrixHost(presetName, 'vt');
  if (!host) {
    return;
  }
  const defaults = getDefaultScanPresetsMap();
  const prof = (profile ?? defaults[presetName]) as ScanPresetsMap[PresetName];
  const kinds = IOC_KINDS || KIND_ORDER;
  const table = document.createElement('table');
  table.className = 'preset-matrix-table';
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  [t('optPresetMatrixKind'), t('optPresetColRelCode'), t('optPresetColLblCode'), t('optPresetColMitreCode')].forEach(
    (label) => {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = label;
      hr.appendChild(th);
    },
  );
  thead.appendChild(hr);
  table.appendChild(thead);
  const tbody = document.createElement('tbody');
  kinds.forEach((kind) => {
    const rowCfg = normalizeScanPresetKind(prof[kind], defaults[presetName][kind]);
    const tr = document.createElement('tr');
    const tdKind = document.createElement('th');
    tdKind.scope = 'row';
    tdKind.textContent = kindLabel(kind);
    tr.appendChild(tdKind);
    [
      presetRelCode(rowCfg.relMode),
      rowCfg.labels === 'extended' ? 'EXT' : 'STD',
      rowCfg.mitre ? '✓' : '—',
    ].forEach((cell) => {
      const td = document.createElement('td');
      td.textContent = cell;
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  host.replaceChildren(table);
}

/** Abuse preset özet matrisini çizer (yalnızca IP satırı). */
export function renderAbusePresetMatrix(presetName: PresetName, profile: unknown): void {
  const host = matrixHost(presetName, 'abuse');
  if (!host) {
    return;
  }
  const defaults = getDefaultScanPresetsMap();
  const prof = (profile ?? defaults[presetName]) as ScanPresetsMap[PresetName];
  const rowCfg = normalizeScanPresetKind(prof.ip, defaults[presetName].ip);
  const table = document.createElement('table');
  table.className = 'preset-matrix-table';
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  [t('optPresetMatrixKind'), t('optPresetColAbuseCode')].forEach((label) => {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = label;
    hr.appendChild(th);
  });
  thead.appendChild(hr);
  table.appendChild(thead);
  const tbody = document.createElement('tbody');
  const tr = document.createElement('tr');
  const tdKind = document.createElement('th');
  tdKind.scope = 'row';
  tdKind.textContent = kindLabel('ip');
  tr.appendChild(tdKind);
  const td = document.createElement('td');
  td.textContent = abusePresetSummaryCode(rowCfg);
  tr.appendChild(td);
  tbody.appendChild(tr);
  table.appendChild(tbody);
  host.replaceChildren(table);
}

/** Her iki entegrasyon özet matrisini günceller. */
export function renderPresetMatrix(presetName: PresetName, profile: unknown): void {
  renderVtPresetMatrix(presetName, profile);
  renderAbusePresetMatrix(presetName, profile);
}

/** Kayıtlı preset profilinden üst düzey checkbox durumunu türetir. */
function presetProfileToCheckboxes(profile: ScanPresetsMap[PresetName]): {
  boxes: ReturnType<typeof checkboxesFromRelMode>;
  labelsExtended: boolean;
  mitreOn: boolean;
} {
  const kinds = IOC_KINDS || KIND_ORDER;
  let relMode: 'none' | 'primary' | 'full' = 'none';
  kinds.forEach((k) => {
    const rm = profile[k]?.relMode;
    if (rm === 'full') {
      relMode = 'full';
    } else if (rm === 'primary' && relMode !== 'full') {
      relMode = 'primary';
    }
  });
  return {
    boxes: checkboxesFromRelMode(relMode),
    labelsExtended: kinds.some((k) => profile[k]?.labels === 'extended'),
    mitreOn: kinds.some((k) => profile[k]?.mitre === true),
  };
}

/** IP için AbuseIPDB seçeneklerini preset satırı kontrollerine yansıtır. */
function syncAbusePresetControls(name: PresetName, ipProfile: unknown): void {
  const row = presetInputs[name];
  if (!row) {
    return;
  }
  const defaults = getDefaultScanPresetsMap();
  const ip = normalizeScanPresetKind(ipProfile, defaults[name].ip);
  if (row.abuseReports) {
    row.abuseReports.checked = ip.abuseReports === true;
  }
  if (row.abuseWindow) {
    row.abuseWindow.value = String(ip.abuseWindowDays);
    row.abuseWindow.disabled = !ip.abuseReports;
  }
  if (row.abuseOverall) {
    row.abuseOverall.value = String(ip.abuseOverallDays);
    row.abuseOverall.disabled = !ip.abuseReports;
  }
}

const PRESET_NAMES = ['quick', 'detailed', 'analyst'] as const;

/** Which of the two preset forms owns a field; both share one storage key. */
export type PresetScope = 'vt' | 'abuse';

/** Last map read from storage. The form shows less than it holds (one box per row, not per IOC kind). */
let savedPresets: ScanPresetsMap = getDefaultScanPresetsMap();

function renderVtRow(name: PresetName, profile: ScanPresetsMap[PresetName]): void {
  renderVtPresetMatrix(name, profile);
  const row = presetInputs[name];
  const chk = presetProfileToCheckboxes(profile);
  if (row?.rel) {
    row.rel.checked = chk.boxes.rel;
  }
  if (row?.relSec) {
    row.relSec.checked = chk.boxes.relSecondary;
    row.relSec.disabled = !chk.boxes.rel;
  }
  if (row?.engine) {
    row.engine.checked = chk.labelsExtended;
  }
  if (row?.mitre) {
    row.mitre.checked = chk.mitreOn;
  }
}

/** Storage verisini forma yazar; `skip` ile kaydedilmemiş düzenlemesi olan form korunur. */
export function renderPresetInputs(map: unknown, skip: readonly PresetScope[] = []): void {
  savedPresets = normalizeScanPresetsMap(map);
  PRESET_NAMES.forEach((name) => {
    if (!skip.includes('vt')) {
      renderVtRow(name, savedPresets[name]);
    }
    if (!skip.includes('abuse')) {
      renderAbusePresetMatrix(name, savedPresets[name]);
      syncAbusePresetControls(name, savedPresets[name].ip);
    }
  });
}

/** Puts the saved values of one form back on screen. */
export function revertPresetInputs(scope: PresetScope): void {
  renderPresetInputs(savedPresets, [scope === 'vt' ? 'abuse' : 'vt']);
}

function mergeVtDefaultsIntoMap(map: ScanPresetsMap): ScanPresetsMap {
  const defaults = getDefaultScanPresetsMap();
  const next = normalizeScanPresetsMap(map);
  (['quick', 'detailed', 'analyst'] as const).forEach((name) => {
    const kinds = IOC_KINDS || KIND_ORDER;
    kinds.forEach((kind) => {
      const def = defaults[name][kind];
      next[name][kind] = {
        ...next[name][kind],
        relMode: def.relMode,
        labels: def.labels,
        mitre: def.mitre,
      };
    });
  });
  return next;
}

function mergeAbuseDefaultsIntoMap(map: ScanPresetsMap): ScanPresetsMap {
  const defaults = getDefaultScanPresetsMap();
  const next = normalizeScanPresetsMap(map);
  (['quick', 'detailed', 'analyst'] as const).forEach((name) => {
    const def = defaults[name].ip;
    next[name].ip = {
      ...next[name].ip,
      abuseReports: def.abuseReports,
      abuseWindowDays: def.abuseWindowDays,
      abuseOverallDays: def.abuseOverallDays,
    };
  });
  return next;
}

/** VT preset alanlarını fabrika ayarlarına sıfırlar. */
export function resetVtScanPresetsToDefaults(): void {
  const previous = savedPresets;
  const map = mergeVtDefaultsIntoMap(previous);
  renderPresetInputs(map, ['abuse']);
  withFormSubmit(
    'vt-presets-form',
    dom.btnResetVtPresets,
    async () => {
      try {
        await storageSet({ [SCAN_PRESETS_KEY]: storagePayloadFromPresets(map) });
      } catch (err) {
        renderPresetInputs(previous, ['abuse']);
        throw err;
      }
    },
    {
      successToastKey: 'toastVtPresetsReset',
      errToastKey: 'toastErrPresetReset',
      logTag: 'vtPresetsReset',
    },
  );
}

/** Abuse preset alanlarını fabrika ayarlarına sıfırlar. */
export function resetAbuseScanPresetsToDefaults(): void {
  const previous = savedPresets;
  const map = mergeAbuseDefaultsIntoMap(previous);
  renderPresetInputs(map, ['vt']);
  withFormSubmit(
    'abuse-presets-form',
    dom.btnResetAbusePresets,
    async () => {
      try {
        await storageSet({ [SCAN_PRESETS_KEY]: storagePayloadFromPresets(map) });
      } catch (err) {
        renderPresetInputs(previous, ['vt']);
        throw err;
      }
    },
    {
      successToastKey: 'toastAbusePresetsReset',
      errToastKey: 'toastErrPresetReset',
      logTag: 'abusePresetsReset',
    },
  );
}

/**
 * Saved map plus the edits of the given form(s). A box that was not changed keeps the
 * saved per-kind values: writing it to every kind would, for example, turn a preset's
 * "domain: full, URL: primary" into "full" for both and cost extra VT requests.
 */
export function readPresetInputs(scopes: readonly PresetScope[] = ['vt', 'abuse']): ScanPresetsMap {
  const next = normalizeScanPresetsMap(savedPresets);
  PRESET_NAMES.forEach((name) => {
    const row = presetInputs[name];
    if (scopes.includes('vt')) {
      const saved = presetProfileToCheckboxes(savedPresets[name]);
      const relMode = relModeFromCheckboxes(!!row?.rel?.checked, !!row?.relSec?.checked);
      const savedRelMode = relModeFromCheckboxes(saved.boxes.rel, saved.boxes.relSecondary);
      const extended = !!row?.engine?.checked;
      const mitre = !!row?.mitre?.checked;
      IOC_KINDS.forEach((kind) => {
        const cfg = next[name][kind];
        next[name][kind] = {
          ...cfg,
          relMode: relMode === savedRelMode ? cfg.relMode : relMode,
          labels:
            extended === saved.labelsExtended ? cfg.labels : extended ? 'extended' : 'standard',
          mitre: mitre === saved.mitreOn ? cfg.mitre : mitre,
        };
      });
    }
    if (scopes.includes('abuse')) {
      next[name].ip = {
        ...next[name].ip,
        abuseReports: !!row?.abuseReports?.checked,
        abuseWindowDays: row?.abuseWindow ? Number(row.abuseWindow.value) : 30,
        abuseOverallDays: row?.abuseOverall ? Number(row.abuseOverall.value) : 90,
      };
    }
  });
  return next;
}
