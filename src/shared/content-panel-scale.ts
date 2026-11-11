// Sayfa içi skor kartının kalıcı, orantılı ölçek sınırları.

export const CONTENT_PANEL_SCALE_DEFAULT = 1;
export const CONTENT_PANEL_SCALE_MIN = 0.75;
export const CONTENT_PANEL_SCALE_MAX = 2;

/** Storage veya pointer girdisini güvenli ölçek aralığına indirger. */
export function normalizeContentPanelScale(value: unknown): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return CONTENT_PANEL_SCALE_DEFAULT;
  }
  const clamped = Math.min(CONTENT_PANEL_SCALE_MAX, Math.max(CONTENT_PANEL_SCALE_MIN, numeric));
  return Math.round(clamped * 100) / 100;
}
