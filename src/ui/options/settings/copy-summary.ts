// Options ayar formları — panoya kopyalama özeti alan matrisi.

import {
  copySummaryFieldKeys,
  copySummaryInputId,
  defaultCopySummaryFields,
  normalizeCopySummaryFields,
} from '@/shared/ioc';
import type { CopySummaryFields, CopySummaryKind } from '@/shared/ioc';

import { dom } from '../state';

/** Kayıtlı kopyalama alanlarını matris toggle'larına uygular. */
export function setCopySummaryFieldsToForm(configRaw: unknown): void {
  const cfg = normalizeCopySummaryFields(configRaw);
  (['ip', 'domain', 'url', 'file'] as const).forEach((kind) => {
    copySummaryFieldKeys().forEach((field) => {
      const el = document.getElementById(copySummaryInputId(kind, field));
      if (el) {
        const isOn = cfg[kind][field] === true;
        el.setAttribute('aria-pressed', isOn ? 'true' : 'false');
        el.classList.toggle('is-on', isOn);
      }
    });
  });
  syncCopySummaryPresetButtons(cfg);
}
/** Matristen IoC türüne göre panoya kopyalanacak alanları okur. */
export function readCopySummaryFieldsFromForm(): CopySummaryFields {
  const fallback = defaultCopySummaryFields();
  const out = defaultCopySummaryFields();
  (['ip', 'domain', 'url', 'file'] as const).forEach((kind) => {
    copySummaryFieldKeys().forEach((field) => {
      const el = document.getElementById(copySummaryInputId(kind, field));
      out[kind][field] = el
        ? el.getAttribute('aria-pressed') === 'true'
        : fallback[kind][field] === true;
    });
  });
  return out;
}
/** İki kopya özeti yapılandırmasının birebir aynı olup olmadığını kontrol eder. */
function copySummaryConfigsEqual(aRaw: unknown, bRaw: unknown): boolean {
  const a = normalizeCopySummaryFields(aRaw);
  const b = normalizeCopySummaryFields(bRaw);
  const kinds = ['ip', 'domain', 'url', 'file'] as const;
  for (const kind of kinds) {
    for (const field of copySummaryFieldKeys()) {
      if ((a[kind][field] === true) !== (b[kind][field] === true)) {
        return false;
      }
    }
  }
  return true;
}
/** Minimal, analyst veya full hazır kopya şablon yapılandırmasını üretir. */
function buildCopySummaryPresetConfig(presetName: 'minimal' | 'analyst' | 'full'): CopySummaryFields {
  const next = defaultCopySummaryFields();
  if (presetName === 'minimal') {
    (['ip', 'domain', 'url', 'file'] as const).forEach((kind) => {
      next[kind].ioc = true;
      next[kind].kind = true;
      next[kind].threatLevel = true;
      next[kind].vt = true;
      next[kind].detectionRatio = true;
      next[kind].reportLink = true;
      next[kind].time = false;
      next[kind].reputation = false;
      next[kind].suggestedThreat = false;
      next[kind].tags = false;
      next[kind].distinctLabels = false;
      next[kind].mitre = false;
    });
    next.ip.abuseScore = false;
    next.ip.abuseReports = false;
    return next;
  }
  if (presetName === 'analyst') {
    (['ip', 'domain', 'url', 'file'] as const).forEach((kind) => {
      next[kind].ioc = true;
      next[kind].kind = true;
      next[kind].threatLevel = true;
      next[kind].vt = true;
      next[kind].detectionRatio = true;
      next[kind].reputation = true;
      next[kind].suggestedThreat = true;
      next[kind].tags = true;
      next[kind].distinctLabels = true;
      next[kind].time = false;
      next[kind].reportLink = true;
    });
    next.ip.abuseScore = true;
    next.ip.abuseReports = false;
    next.file.mitre = true;
    return next;
  }
  (['ip', 'domain', 'url', 'file'] as const).forEach((kind) => {
    copySummaryFieldKeys().forEach((field) => {
      next[kind][field] = true;
    });
  });
  next.domain.abuseScore = false;
  next.domain.abuseReports = false;
  next.url.abuseScore = false;
  next.url.abuseReports = false;
  next.file.abuseScore = false;
  next.file.abuseReports = false;
  return next;
}
/** Hazır kopya şablonu düğmesinin aktif görünümünü ayarlar. */
function setPresetButtonState(button: HTMLButtonElement | null, active: boolean): void {
  if (!button) {
    return;
  }
  button.classList.toggle('is-active', !!active);
  button.setAttribute('aria-pressed', active ? 'true' : 'false');
}
/** Mevcut matris seçimine uygun hazır şablon düğmesini vurgular. */
function syncCopySummaryPresetButtons(configRaw: unknown): void {
  const config = normalizeCopySummaryFields(configRaw);
  const minimal = buildCopySummaryPresetConfig('minimal');
  const analyst = buildCopySummaryPresetConfig('analyst');
  const full = buildCopySummaryPresetConfig('full');
  const matched = copySummaryConfigsEqual(config, minimal)
    ? 'minimal'
    : copySummaryConfigsEqual(config, analyst)
      ? 'analyst'
      : copySummaryConfigsEqual(config, full)
        ? 'full'
        : '';
  setPresetButtonState(dom.btnCopyPresetMinimal, matched === 'minimal');
  setPresetButtonState(dom.btnCopyPresetAnalyst, matched === 'analyst');
  setPresetButtonState(dom.btnCopyPresetFull, matched === 'full');
}
/** Hazır kopya şablonunu (minimal/analyst/full) forma uygular. */
export function applyCopySummaryPreset(presetName: 'minimal' | 'analyst' | 'full'): void {
  setCopySummaryFieldsToForm(buildCopySummaryPresetConfig(presetName));
}
