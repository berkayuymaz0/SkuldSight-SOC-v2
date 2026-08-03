// CSV hücre escape + OWASP formula injection koruması.

// Leading whitespace/NBSP/LF then =, +, -, @ — Excel/Sheets formül olarak yorumlanabilir.
const CSV_FORMULA_PREFIX_RE = /^[\t\r\n \u00a0]*[=+\-@]/;

/** CSV hücresini formül injection ve özel karakterlere karşı güvenli hale getirir. */
export function escapeCsvField(val: unknown): string {
  const s = val == null ? '' : String(val);
  const guarded = CSV_FORMULA_PREFIX_RE.test(s) ? `'${s}` : s;
  if (/[",\n\r]/.test(guarded)) {
    return `"${guarded.replace(/"/g, '""')}"`;
  }
  return guarded;
}
