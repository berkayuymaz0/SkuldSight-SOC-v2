// Hızlı, Detaylı ve Analist tarama profillerinin saklanması ve VT/AbuseIPDB sorgu bayraklarına dönüşümü.

export const SCAN_PRESETS_VERSION = 3;
export const SCAN_PRESET_IDS = ['quick', 'detailed', 'analyst'] as const;
export const IOC_KINDS = ['ip', 'domain', 'url', 'file'] as const;

export type ScanPresetId = (typeof SCAN_PRESET_IDS)[number];
export type IocKind = (typeof IOC_KINDS)[number];
export type RelMode = 'none' | 'primary' | 'full';
export type LabelsMode = 'standard' | 'extended';

export interface ScanPresetKind {
  relMode: RelMode;
  labels: LabelsMode;
  mitre: boolean;
  abuseReports: boolean;
  abuseWindowDays: number;
  abuseOverallDays: number;
}

export type ScanPresetKindInput = Partial<ScanPresetKind> &
  Pick<ScanPresetKind, 'relMode' | 'labels' | 'mitre'>;

export type ScanPresetProfile = Record<IocKind, ScanPresetKind>;

export type ScanPresetProfileInput = Partial<Record<IocKind, ScanPresetKindInput>>;
export type ScanPresetsMap = Record<ScanPresetId, ScanPresetProfile>;

export interface ScanPresetsStoragePayload {
  version: number;
  presets: ScanPresetsMap;
}

export interface RuntimeFlags {
  relPreview: boolean;
  relSecondary: boolean;
  engineBreakdown: boolean;
  mitre: boolean;
}

export interface AbuseFlags {
  includeReports: boolean;
  maxAgeInDays: number;
  overallDays: number;
}

// IoC türü başına VT sorgu derinliği: ilişkili nesneler, etiket kapsamı ve MITRE dahil mi.
export const DEFAULT_SCAN_PRESETS = {
  quick: {
    ip: {
      relMode: 'none',
      labels: 'standard',
      mitre: false,
      abuseReports: false,
      abuseWindowDays: 30,
      abuseOverallDays: 90,
    },
    domain: { relMode: 'none', labels: 'standard', mitre: false },
    url: { relMode: 'none', labels: 'standard', mitre: false },
    file: { relMode: 'none', labels: 'standard', mitre: false },
  },
  detailed: {
    ip: {
      relMode: 'primary',
      labels: 'standard',
      mitre: false,
      abuseReports: true,
      abuseWindowDays: 30,
      abuseOverallDays: 180,
    },
    domain: { relMode: 'full', labels: 'standard', mitre: false },
    url: { relMode: 'primary', labels: 'standard', mitre: false },
    file: { relMode: 'full', labels: 'standard', mitre: true },
  },
  analyst: {
    ip: {
      relMode: 'full',
      labels: 'extended',
      mitre: false,
      abuseReports: true,
      abuseWindowDays: 90,
      abuseOverallDays: 365,
    },
    domain: { relMode: 'full', labels: 'extended', mitre: false },
    url: { relMode: 'primary', labels: 'extended', mitre: false },
    file: { relMode: 'full', labels: 'extended', mitre: true },
  },
} as const satisfies Record<
  ScanPresetId,
  Record<IocKind, Partial<ScanPresetKind> & Pick<ScanPresetKind, 'relMode' | 'labels' | 'mitre'>>
>;

export const ABUSE_WINDOW_DAY_CHOICES = [30, 90] as const;
export const ABUSE_OVERALL_DAY_CHOICES = [90, 180, 365] as const;

type PresetKindInput = {
  relMode?: unknown;
  labels?: unknown;
  mitre?: unknown;
  rel?: unknown;
  relSecondary?: unknown;
  engine?: unknown;
  abuseReports?: unknown;
  abuseWindowDays?: unknown;
  abuseOverallDays?: unknown;
};

function clampAbuseDays(
  value: unknown,
  fallback: unknown,
  allowed: readonly number[],
): number {
  const n = Number(value);
  if (isFinite(n) && allowed.indexOf(n) >= 0) {
    return n;
  }
  const fb = Number(fallback);
  if (isFinite(fb) && allowed.indexOf(fb) >= 0) {
    return fb;
  }
  return allowed[0]!;
}

// Tek bir IoC türü için kullanıcı veya storage ayarını geçerli tarama profiline çevirir.
export function normalizeScanPresetKind(
  raw: unknown,
  fallback?: ScanPresetKindInput,
): ScanPresetKind {
  const fb: ScanPresetKind = {
    relMode: 'none',
    labels: 'standard',
    mitre: false,
    abuseReports: false,
    abuseWindowDays: 30,
    abuseOverallDays: 90,
    ...fallback,
  };
  const src =
    raw && typeof raw === 'object' ? (raw as PresetKindInput) : {};
  let relMode: RelMode = fb.relMode;
  if (src.relMode === 'none' || src.relMode === 'primary' || src.relMode === 'full') {
    relMode = src.relMode;
  } else if (src.rel === true) {
    relMode = src.relSecondary === false ? 'primary' : 'full';
  } else if (src.rel === false) {
    relMode = 'none';
  }
  let labels: LabelsMode = src.labels === 'extended' ? 'extended' : 'standard';
  if (src.engine === true) {
    labels = 'extended';
  } else if (src.engine === false) {
    labels = 'standard';
  } else if (src.labels !== 'extended' && src.labels !== 'standard') {
    labels = fb.labels;
  }
  const fbIp =
    fb.abuseReports !== undefined ? fb : DEFAULT_SCAN_PRESETS.quick.ip;
  return {
    relMode,
    labels,
    mitre: src.mitre === true ? true : src.mitre === false ? false : fb.mitre === true,
    abuseReports:
      src.abuseReports === true
        ? true
        : src.abuseReports === false
          ? false
          : fbIp.abuseReports === true,
    abuseWindowDays: clampAbuseDays(
      src.abuseWindowDays,
      fbIp.abuseWindowDays,
      ABUSE_WINDOW_DAY_CHOICES,
    ),
    abuseOverallDays: clampAbuseDays(
      src.abuseOverallDays,
      fbIp.abuseOverallDays,
      ABUSE_OVERALL_DAY_CHOICES,
    ),
  };
}

// Tüm IoC türleri için preset profilini birleştirir; eksik alanları varsayılanlarla doldurur.
export function normalizeScanPresetProfile(
  raw: unknown,
  fallbackProfile?: ScanPresetProfileInput,
): ScanPresetProfile {
  const fb = fallbackProfile ?? DEFAULT_SCAN_PRESETS.quick;
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  if (src.relMode || src.labels || src.mitre !== undefined || src.rel !== undefined) {
    const flat = normalizeScanPresetKind(src, fb.ip ?? fb.domain);
    const out = {} as ScanPresetProfile;
    IOC_KINDS.forEach((k) => {
      out[k] = flat;
    });
    return out;
  }
  const out = {} as ScanPresetProfile;
  IOC_KINDS.forEach((k) => {
    out[k] = normalizeScanPresetKind(src[k], fb[k]);
  });
  return out;
}

// Chrome storage'dan okunan preset paketini mevcut şemaya (v3) uyarlar; eski sürümlerde varsayılanlara döner.
export function normalizeScanPresetsStorage(raw: unknown): ScanPresetsMap {
  const wrapped =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  if (wrapped?.version === SCAN_PRESETS_VERSION && wrapped.presets) {
    return normalizeScanPresetsMap(wrapped.presets);
  }
  return normalizeScanPresetsMap(null);
}

// Fabrika çıkışı quick, detailed ve analyst profillerini döndürür.
export function getDefaultScanPresetsMap(): ScanPresetsMap {
  return normalizeScanPresetsMap({});
}

// Kısmi veya eski preset haritasını tam ve geçerli profile normalize eder.
export function normalizeScanPresetsMap(rawMap: unknown): ScanPresetsMap {
  const map =
    rawMap && typeof rawMap === 'object' ? (rawMap as Record<string, unknown>) : {};
  const out = {} as ScanPresetsMap;
  SCAN_PRESET_IDS.forEach((id) => {
    out[id] = normalizeScanPresetProfile(map[id], DEFAULT_SCAN_PRESETS[id]);
  });
  return out;
}

// Seçili preset ve IoC türüne göre VT ve AbuseIPDB sorgu parametrelerini belirler.
export function resolvePresetForKind(
  presetMap: Partial<ScanPresetsMap> | null | undefined,
  presetId: unknown,
  iocKind: unknown,
): ScanPresetKind {
  const map = presetMap ?? {};
  const id: ScanPresetId =
    presetId === 'detailed' || presetId === 'analyst' || presetId === 'quick'
      ? presetId
      : 'quick';
  const profile = map[id] ?? DEFAULT_SCAN_PRESETS[id];
  const kind: IocKind =
    typeof iocKind === 'string' && (IOC_KINDS as readonly string[]).includes(iocKind)
      ? (iocKind as IocKind)
      : 'file';
  return normalizeScanPresetKind(profile[kind], DEFAULT_SCAN_PRESETS[id][kind]);
}

// Preset'teki ilişki, etiket ve MITRE seçimlerini arka plan tarama bayraklarına çevirir.
export function presetToRuntimeFlags(profile: unknown): RuntimeFlags {
  const p = normalizeScanPresetKind(profile, DEFAULT_SCAN_PRESETS.quick.ip);
  return {
    relPreview: p.relMode !== 'none',
    relSecondary: p.relMode === 'full',
    engineBreakdown: p.labels === 'extended',
    mitre: p.mitre === true,
  };
}

// IP taraması için AbuseIPDB sorgu kapsamını (raporlar ve zaman penceresi) ayarlar.
export function presetToAbuseFlags(profile: unknown): AbuseFlags {
  const p = normalizeScanPresetKind(profile, DEFAULT_SCAN_PRESETS.quick.ip);
  return {
    includeReports: p.abuseReports === true,
    maxAgeInDays: p.abuseWindowDays,
    overallDays: p.abuseOverallDays,
  };
}

// Ayarlar panelinde abuse profil özetini kısa kod olarak gösterir (ör. CHK veya R30/90).
export function abusePresetSummaryCode(profile: unknown): string {
  const p = normalizeScanPresetKind(profile, DEFAULT_SCAN_PRESETS.quick.ip);
  if (!p.abuseReports) {
    return 'CHK';
  }
  return 'R' + p.abuseWindowDays + '/' + p.abuseOverallDays;
}

// IP taramasındaki AbuseIPDB API çağrı sayısını tahmin eder; kota uyarısı için kullanılır.
export function estimateAbuseCallsForPreset(profile: unknown, iocKind: unknown): number {
  if (iocKind !== 'ip') {
    return 0;
  }
  const p = normalizeScanPresetKind(profile, DEFAULT_SCAN_PRESETS.quick.ip);
  return p.abuseReports ? 2 : 1;
}

// Preset'leri chrome.storage'a yazılacak sürümlü formata paketler.
export function storagePayloadFromPresets(map: unknown): ScanPresetsStoragePayload {
  return {
    version: SCAN_PRESETS_VERSION,
    presets: normalizeScanPresetsMap(map),
  };
}

// Seçilen profile göre VirusTotal istek sayısını tahmin eder; hız sınırı ve kota planlaması için.
export function estimateVtCallsForPreset(profile: unknown, iocKind: unknown): number {
  const kind: IocKind =
    typeof iocKind === 'string' && (IOC_KINDS as readonly string[]).includes(iocKind)
      ? (iocKind as IocKind)
      : 'file';
  const p = normalizeScanPresetKind(profile, DEFAULT_SCAN_PRESETS.quick[kind]);
  let max: number;
  if (iocKind === 'url') {
    max = 4;
  } else {
    max = 1;
  }
  if (p.relMode === 'primary') {
    max += 1;
  } else if (p.relMode === 'full') {
    max += 2;
  }
  if (p.mitre && (!iocKind || iocKind === 'file')) {
    max += 1;
  }
  return max;
}
