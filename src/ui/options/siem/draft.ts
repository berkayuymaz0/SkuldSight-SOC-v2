// SIEM şablonlarının düzenlenen (henüz kaydedilmemiş) hâli.

import {
  DEFAULT_SIEM_DAYS,
  DEFAULT_SIEM_TEMPLATES,
  normalizeSiemDays,
  normalizeSiemOverrides,
  SIEM_KINDS,
  SIEM_PLATFORMS,
  siemTemplateFor,
  siemTemplateProblem,
  type SiemKind,
  type SiemPlatform,
  type SiemTemplateOverrides,
  type SiemTemplateProblem,
} from '@/shared/siem';

export const SIEM_REVERT_EVENT = 'siem-revert';

let saved: SiemTemplateOverrides = {};
let draft: SiemTemplateOverrides = {};
let savedDays = DEFAULT_SIEM_DAYS;
let days = DEFAULT_SIEM_DAYS;

/** Takes the stored value as both the saved and the edited state. */
export function setSavedSiemDays(raw: unknown): void {
  savedDays = normalizeSiemDays(raw);
  days = savedDays;
}

export function editSiemDays(value: number): void {
  days = value;
}

export function readSiemDays(): number {
  return days;
}

export function setSavedSiemTemplates(raw: unknown): void {
  saved = normalizeSiemOverrides(raw);
  draft = structuredClone(saved);
}

/** After a save; edits made while it ran stay in the draft. */
export function markSiemTemplatesSaved(templates: SiemTemplateOverrides, savedWithDays: number): void {
  saved = templates;
  savedDays = savedWithDays;
}

export function revertSiemDraft(): void {
  draft = structuredClone(saved);
  days = savedDays;
}

export function readSiemDraft(platform: SiemPlatform, kind: SiemKind): string {
  return siemTemplateFor(draft, platform, kind);
}

export function editSiemDraft(platform: SiemPlatform, kind: SiemKind, template: string): void {
  const kinds = { ...draft[platform] };
  if (template === DEFAULT_SIEM_TEMPLATES[platform][kind]) {
    delete kinds[kind];
  } else {
    kinds[kind] = template;
  }
  draft = { ...draft, [platform]: kinds };
}

export function isSiemDraftChanged(platform: SiemPlatform, kind: SiemKind): boolean {
  return draft[platform]?.[kind] !== undefined;
}

export interface SiemDraftProblem {
  platform: SiemPlatform;
  kind: SiemKind;
  problem: SiemTemplateProblem;
}

export function firstSiemDraftProblem(): SiemDraftProblem | null {
  for (const platform of SIEM_PLATFORMS) {
    for (const kind of SIEM_KINDS) {
      const problem = siemTemplateProblem(platform, kind, readSiemDraft(platform, kind));
      if (problem) {
        return { platform, kind, problem };
      }
    }
  }
  return null;
}

/** What goes to storage: changed templates only. */
export function siemDraftPayload(): SiemTemplateOverrides {
  return normalizeSiemOverrides(draft);
}

export function siemDraftFingerprint(): string {
  return JSON.stringify([
    days,
    ...SIEM_PLATFORMS.map((platform) => SIEM_KINDS.map((kind) => draft[platform]?.[kind] ?? null)),
  ]);
}
