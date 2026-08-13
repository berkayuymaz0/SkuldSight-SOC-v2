// VT last_analysis_stats totals — aligned with popup result cards.

export type EngineTotals = {
  mal: number;
  susp: number;
  und: number;
  harmless: number;
  other: number;
  sum: number;
  detected: number;
};

export function engineTotals(
  stats: Record<string, number | undefined> | undefined,
): EngineTotals {
  const s = stats || {};
  const mal = Number(s.malicious) || 0;
  const susp = Number(s.suspicious) || 0;
  const und = Number(s.undetected) || 0;
  const harmless = Number(s.harmless) || 0;
  const timeout = Number(s.timeout) || 0;
  const failure = Number(s.failure) || 0;
  const confirmedTimeout = Number(s.confirmedTimeout) || 0;
  const typeUnsupported = Number(s.typeUnsupported) || 0;
  const other = harmless + timeout + failure + confirmedTimeout + typeUnsupported;
  const sum = mal + susp + und + other;
  return {
    mal,
    susp,
    und,
    harmless,
    other,
    sum,
    detected: mal + susp,
  };
}
