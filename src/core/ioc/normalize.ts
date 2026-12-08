// Defang edilmiş metni refang'a çevirir; extract öncesi normalizasyon katmanı.

export interface RefangMap {
  text: string;
  toOriginalRange(start: number, end: number): { start: number; end: number };
}

interface RefangRule {
  pattern: RegExp;
  replacement: string | ((match: string) => string);
}

const REFANG_RULES: RefangRule[] = [
  { pattern: /\[\.\]/g, replacement: '.' },
  { pattern: /\(\.\)/g, replacement: '.' },
  { pattern: /\[:?\]/g, replacement: ':' },
  { pattern: /hxxps?:\/\//gi, replacement: (m) => m.replace(/xx/gi, 'tt') },
  { pattern: /\[at\]/gi, replacement: '@' },
  { pattern: /\(at\)/gi, replacement: '@' },
];

function ruleReplacement(rule: RefangRule, match: string): string {
  if (typeof rule.replacement === 'function') {
    return rule.replacement(match);
  }
  return rule.replacement;
}

/**
 * Paste / tek-token yolu için defang kurallarını uygular (offset eşlemesi yok).
 * `normalizeIocInput` ve `normalizeUrlCandidate` bunu çağırır.
 */
export function applyPasteDefang(raw: string): string {
  let s = String(raw ?? '');
  if (!s) {
    return s;
  }
  for (const rule of REFANG_RULES) {
    rule.pattern.lastIndex = 0;
    s = s.replace(rule.pattern, (match) => ruleReplacement(rule, match));
  }
  return s;
}

/** Defang edilmiş metni refang'a çevirir (offset eşlemesi olmadan). */
export function refangText(text: string): string {
  return refangTextWithMap(text).text;
}

/** Refang metni ve refang → orijinal offset eşlemesini üretir. */
export function refangTextWithMap(original: string): RefangMap {
  const refangChars: string[] = [];
  const origStartForRefang: number[] = [];
  const origEndForRefang: number[] = [];

  let i = 0;
  while (i < original.length) {
    let matched = false;
    for (const rule of REFANG_RULES) {
      // Avoid per-char `original.slice(i)` (O(n²)); seek on the full string instead.
      rule.pattern.lastIndex = i;
      const m = rule.pattern.exec(original);
      if (m && m.index === i) {
        const raw = m[0];
        const replacement = ruleReplacement(rule, raw);
        for (let j = 0; j < replacement.length; j++) {
          refangChars.push(replacement[j]!);
          origStartForRefang.push(i);
          origEndForRefang.push(i + raw.length);
        }
        i += raw.length;
        matched = true;
        break;
      }
    }
    if (!matched) {
      refangChars.push(original[i]!);
      origStartForRefang.push(i);
      origEndForRefang.push(i + 1);
      i++;
    }
  }

  return {
    text: refangChars.join(''),
    toOriginalRange(start: number, end: number) {
      if (refangChars.length === 0) {
        return { start: 0, end: 0 };
      }
      const safeStart = Math.max(0, Math.min(start, refangChars.length - 1));
      const safeEnd = Math.max(safeStart + 1, Math.min(end, refangChars.length));
      return {
        start: origStartForRefang[safeStart] ?? 0,
        end: origEndForRefang[safeEnd - 1] ?? original.length,
      };
    },
  };
}
