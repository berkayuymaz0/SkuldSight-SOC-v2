/** Popup logları — yalnızca etiket + Error.name (mesaj/stack yok). */
export function logPopupError(tag: string, err: unknown): void {
  const name = err instanceof Error ? err.name : 'Error';
  console.error(`[SkuldSight:${tag}]`, name);
}