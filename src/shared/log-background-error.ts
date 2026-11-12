/** MV3 service worker loglarına bağlam etiketiyle hata yazar. */
export function logBackgroundError(context: string, error: unknown): void {
  // Messages, stacks, causes and Request objects can contain keys or private IOC URLs.
  const name = error instanceof Error ? error.name : '';
  const category = ['AbortError', 'TimeoutError', 'TypeError', 'SyntaxError'].includes(name)
    ? name : 'Error';
  console.error(`[SkuldSight:${context}]`, category);
}
