/** MV3 service worker loglarına bağlam etiketiyle hata yazar. */
export function logBackgroundError(context: string, error: unknown): void {
  const detail = error instanceof Error ? error.message : String(error);
  console.error(`[SkuldSight:${context}]`, detail, error);
}
