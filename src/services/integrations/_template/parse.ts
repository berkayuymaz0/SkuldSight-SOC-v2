// Şablon parse — provider yanıtını IntegrationLookupResult.data şekline çevirir.

export interface ExampleLookupData {
  ok: boolean;
  summary?: string;
  score?: number;
}

export function parseExampleResponse(json: unknown): ExampleLookupData {
  if (!json || typeof json !== 'object') {
    return { ok: false };
  }
  const src = json as Record<string, unknown>;
  return {
    ok: true,
    summary: src.summary != null ? String(src.summary) : undefined,
    score: typeof src.score === 'number' ? src.score : undefined,
  };
}
