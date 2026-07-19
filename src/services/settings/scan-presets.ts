// Scan preset profilini storage'dan okur (VT enrich + Abuse bayrakları ortak).

import { storageGet } from '@/services/storage';
import { STORAGE_KEYS } from '@/shared/core';
import {
  normalizeScanPresetsStorage,
  resolvePresetForKind,
  type ScanPresetKind,
} from '@/shared/presets';

export async function loadScanPresetProfile(kind: string): Promise<ScanPresetKind> {
  const data = await storageGet([
    STORAGE_KEYS.scanPreset,
    STORAGE_KEYS.scanPresets,
  ]);
  let presetId = data[STORAGE_KEYS.scanPreset];
  if (presetId !== 'quick' && presetId !== 'detailed' && presetId !== 'analyst') {
    presetId = 'quick';
  }
  const map = normalizeScanPresetsStorage(data[STORAGE_KEYS.scanPresets]);
  return resolvePresetForKind(map, presetId, kind);
}
