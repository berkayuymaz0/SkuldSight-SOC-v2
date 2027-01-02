// Options sayfasındaki tarama preset kartları için HTML şablonları.

const PRESET_CARDS = [
  {
    name: 'quick',
    tier: 'Ⅰ',
    titleKey: 'scanPresetQuick',
    titleText: 'Quick mode',
    leadKey: 'optPresetRowQuickDesc',
    leadText: 'Fast path — core verdicts, minimal enrichment.',
    matrixLabel: 'Quick preset by IoC type',
  },
  {
    name: 'detailed',
    tier: 'Ⅱ',
    titleKey: 'scanPresetDetailed',
    titleText: 'Detailed mode',
    leadKey: 'optPresetRowDetailedDesc',
    leadText: 'Adds relationship context and file behaviour (MITRE).',
    matrixLabel: 'Detailed preset by IoC type',
  },
  {
    name: 'analyst',
    tier: 'Ⅲ',
    titleKey: 'scanPresetAnalyst',
    titleText: 'Analyst mode',
    leadKey: 'optPresetRowAnalystDesc',
    leadText: 'Full enrichment including per-engine detection text.',
    matrixLabel: 'Analyst preset by IoC type',
  },
] as const;

const PRESET_LINES = [
  {
    suffix: 'rel',
    nameKey: 'optExtraRelPrimary',
    nameText: 'Related IOCs (primary)',
    hintKey: 'optPresetColRelHint',
    hintText: 'Resolutions, contacted IPs/domains',
  },
  {
    suffix: 'relsec',
    nameKey: 'optExtraRelSecondary',
    nameText: 'Secondary pivots',
    hintKey: 'optPresetColRelSecHint',
    hintText: 'communicating_files, extra domains',
  },
  {
    suffix: 'engine',
    nameKey: 'optExtraEngineBreakdown',
    nameText: 'Threat labels',
    hintKey: 'optPresetColEngineHint',
    hintText: 'Consensus labels',
  },
  {
    suffix: 'mitre',
    nameKey: 'optExtraMitre',
    nameText: 'MITRE (files)',
    hintKey: 'optPresetColMitreHint',
    hintText: 'Sandbox tactics',
  },
] as const;

const ABUSE_FIELDS = [
  {
    suffix: 'abuse-window',
    labelKey: 'optPresetAbuseWindow',
    labelText: 'Report window (days)',
    hintKey: 'optPresetAbuseWindowHintShort',
    hintText: 'Reports API lookback',
    options: ['30', '90'],
  },
  {
    suffix: 'abuse-overall',
    labelKey: 'optPresetAbuseOverall',
    labelText: 'Check overview (days)',
    hintKey: 'optPresetAbuseOverallHintShort',
    hintText: 'Check API lookback',
    options: ['90', '180', '365'],
  },
] as const;

/** Preset kartında tek bir zenginleştirme seçeneği (checkbox + etiket) HTML'i üretir. */
function presetLineHtml(
  name: string,
  line: { suffix: string; nameKey: string; nameText: string; hintKey: string; hintText: string },
): string {
  const id = `preset-${name}-${line.suffix}`;
  return (
    `<label class="preset-line" for="${id}">` +
    '<span class="preset-line-copy">' +
    `<span class="preset-line-name" data-i18n="${line.nameKey}">${line.nameText}</span>` +
    `<span class="preset-line-hint" data-i18n="${line.hintKey}">${line.hintText}</span>` +
    '</span>' +
    `<input type="checkbox" id="${id}" class="preset-line-check" />` +
    '</label>'
  );
}
/** AbuseIPDB rapor penceresi veya genel bakış süresi için select alanı HTML'i üretir. */
function abuseFieldHtml(
  name: string,
  field: {
    suffix: string;
    labelKey: string;
    labelText: string;
    hintKey: string;
    hintText: string;
    options: readonly string[];
  },
): string {
  const id = `preset-${name}-${field.suffix}`;
  const options = field.options.map((val) => `<option value="${val}">${val}</option>`).join('');
  return (
    '<div class="preset-abuse-field">' +
    `<label class="preset-abuse-field-label" for="${id}" data-i18n="${field.labelKey}">${field.labelText}</label>` +
    `<p class="preset-abuse-field-hint" data-i18n="${field.hintKey}">${field.hintText}</p>` +
    `<select id="${id}" class="preset-abuse-select">${options}</select>` +
    '</div>'
  );
}

/** Açıklama satırları VT zenginleştirmesini anlatır; AbuseIPDB kartında gösterilmez. */
function presetCardHeaderHtml(cfg: (typeof PRESET_CARDS)[number], peer: 'vt' | 'abuse'): string {
  const n = cfg.name;
  return (
    '<header class="preset-card-header">' +
    `<span class="preset-card-tier preset-card-tier--${n}" aria-hidden="true">${cfg.tier}</span>` +
    '<div class="preset-card-intro">' +
    `<h3 class="preset-card-title" id="preset-card-title-${peer}-${n}" data-i18n="${cfg.titleKey}">${cfg.titleText}</h3>` +
    (peer === 'vt' ? `<p class="preset-card-lead" data-i18n="${cfg.leadKey}">${cfg.leadText}</p>` : '') +
    '</div>' +
    '</header>'
  );
}

/** VirusTotal preset kartı — REL, labels, MITRE alanları. */
function presetCardVtHtml(cfg: (typeof PRESET_CARDS)[number]): string {
  const n = cfg.name;
  let lines = '';
  PRESET_LINES.forEach((line) => {
    lines += presetLineHtml(n, line);
  });
  return (
    `<article class="preset-card preset-card--${n}" aria-labelledby="preset-card-title-vt-${n}">` +
    presetCardHeaderHtml(cfg, 'vt') +
    '<div class="preset-card-body">' +
    `<div class="preset-ioc-matrix preset-ioc-matrix--vt" data-preset="${n}" data-matrix="vt" role="table" aria-label="${cfg.matrixLabel}"></div>` +
    '<p class="preset-override-note" data-i18n="optPresetOverrideNote">Checkboxes below apply the same profile to all IoC types when saved.</p>' +
    lines +
    '</div>' +
    '</article>'
  );
}

/** AbuseIPDB preset kartı — IP zenginleştirme alanları. */
function presetCardAbuseHtml(cfg: (typeof PRESET_CARDS)[number]): string {
  const n = cfg.name;
  let abuseFields = '';
  ABUSE_FIELDS.forEach((field) => {
    abuseFields += abuseFieldHtml(n, field);
  });
  return (
    `<article class="preset-card preset-card--${n}" aria-labelledby="preset-card-title-abuse-${n}">` +
    presetCardHeaderHtml(cfg, 'abuse') +
    '<div class="preset-card-body">' +
    `<div class="preset-ioc-matrix preset-ioc-matrix--abuse" data-preset="${n}" data-matrix="abuse" role="table" aria-label="${cfg.matrixLabel}"></div>` +
    '<div class="preset-abuse-block">' +
    '<p class="preset-abuse-heading" data-i18n="optPresetAbuseHeading">AbuseIPDB (IP scans)</p>' +
    presetLineHtml(n, {
      suffix: 'abuse-reports',
      nameKey: 'optPresetAbuseReports',
      nameText: 'Category reports',
      hintKey: 'optPresetAbuseReportsHint',
      hintText: '+1 call: newest 100 reports, category breakdown',
    }) +
    `<div class="preset-abuse-fields">${abuseFields}</div>` +
    '</div>' +
    '</div>' +
    '</article>'
  );
}

/** Statik HTML'e preset kartlarını yerleştirir. */
export function buildOptionsTemplates(): void {
  const vtHost = document.querySelector('.vt-preset-cards');
  if (vtHost) {
    vtHost.innerHTML = PRESET_CARDS.map((cfg) => presetCardVtHtml(cfg)).join('');
  }

  const abuseHost = document.querySelector('.abuse-preset-cards');
  if (abuseHost) {
    abuseHost.innerHTML = PRESET_CARDS.map((cfg) => presetCardAbuseHtml(cfg)).join('');
  }
}
