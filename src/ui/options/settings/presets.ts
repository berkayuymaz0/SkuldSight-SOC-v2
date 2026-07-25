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
import { chromeErrorMessage, setButtonBusy, showToast, t } from './shared';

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

/** Tüm preset formlarını ve özet matrislerini storage verisine göre doldurur. */
export function renderPresetInputs(map: unknown): void {
  const normalized = normalizeScanPresetsMap(map);
  (['quick', 'detailed', 'analyst'] as const).forEach((name) => {
    const profile = normalized[name];
    renderPresetMatrix(name, profile);
    const row = presetInputs[name];
    const chk = presetProfileToCheckboxes(profile);
    if (!row) {
      return;
    }
    if (row.rel) {
      row.rel.checked = chk.boxes.rel;
    }
    if (row.relSec) {
      row.relSec.checked = chk.boxes.relSecondary;
      row.relSec.disabled = !chk.boxes.rel;
    }
    if (row.engine) {
      row.engine.checked = chk.labelsExtended;
    }
    if (row.mitre) {
      row.mitre.checked = chk.mitreOn;
    }
    syncAbusePresetControls(name, profile.ip);
  });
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
  const map = mergeVtDefaultsIntoMap(readPresetInputs());
  renderPresetInputs(map);
  withFormSubmit(
    'vt-presets-form',
    dom.btnResetVtPresets,
    async () => {
      await storageSet({ [SCAN_PRESETS_KEY]: storagePayloadFromPresets(map) });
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
  const map = mergeAbuseDefaultsIntoMap(readPresetInputs());
  renderPresetInputs(map);
  withFormSubmit(
    'abuse-presets-form',
    dom.btnResetAbusePresets,
    async () => {
      await storageSet({ [SCAN_PRESETS_KEY]: storagePayloadFromPresets(map) });
    },
    {
      successToastKey: 'toastAbusePresetsReset',
      errToastKey: 'toastErrPresetReset',
      logTag: 'abusePresetsReset',
    },
  );
}

/** Tüm preset'leri fabrika ayarlarına sıfırlar (geriye dönük uyumluluk). */
export function resetScanPresetsToDefaults(): void {
  const map = getDefaultScanPresetsMap();
  renderPresetInputs(map);
  const btn = dom.btnResetVtPresets;
  setButtonBusy(btn, true);
  void storageSet({ [SCAN_PRESETS_KEY]: storagePayloadFromPresets(map) })
    .then(() => showToast(t('toastScanPresetsReset')))
    .catch((err) => {
      console.error('[SkuldSight:options:scanPresetsReset]', err);
      showToast(chromeErrorMessage(t('toastErrPresetReset')));
    })
    .finally(() => setButtonBusy(btn, false));
}

/** Form checkbox'larından üç preset'in tam profil haritasını okur. */
export function readPresetInputs(): ScanPresetsMap {
  function readRow(name: PresetName): ScanPresetsMap[PresetName] {
    const row = presetInputs[name];
    const relOn = !!row?.rel?.checked;
    const relSecOn = !!row?.relSec?.checked;
    const flat = {
      relMode: relModeFromCheckboxes(relOn, relSecOn),
      labels: row?.engine?.checked ? ('extended' as const) : ('standard' as const),
      mitre: !!row?.mitre?.checked,
    };
    const abuseReports = !!row?.abuseReports?.checked;
    const abuseWindowDays = row?.abuseWindow ? Number(row.abuseWindow.value) : 30;
    const abuseOverallDays = row?.abuseOverall ? Number(row.abuseOverall.value) : 90;
    const profile = {} as ScanPresetsMap[PresetName];
    (IOC_KINDS || KIND_ORDER).forEach((k) => {
      profile[k] = {
        relMode: flat.relMode,
        labels: flat.labels,
        mitre: flat.mitre,
        abuseReports: false,
        abuseWindowDays: 30,
        abuseOverallDays: 90,
      };
    });
    profile.ip = {
      ...profile.ip,
      abuseReports,
      abuseWindowDays,
      abuseOverallDays,
    };
    return profile;
  }
  return {
    quick: readRow('quick'),
    detailed: readRow('detailed'),
    analyst: readRow('analyst'),
  };
}
