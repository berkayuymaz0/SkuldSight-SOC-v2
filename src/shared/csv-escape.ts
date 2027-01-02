// CSV hücre escape + OWASP formula injection koruması.

// Leading whitespace/NBSP/LF/ZWSP/BOM/LTR-RTL marks then =, +, -, @ — Excel/Sheets formül olarak yorumlanabilir.
const CSV_FORMULA_PREFIX_RE =
  /^[\t\r\n \u00a0\u200b\u200c\u200d\u200e\u200f\ufeff]*[=+\-@]/;

/** CSV hücresini formül injection ve özel karakterlere karşı güvenli hale getirir. */
export function escapeCsvField(val: unknown): string {
  // A finite number is never a formula: keep negatives (VT reputation) numeric in Excel.
  if (typeof val === 'number' && Number.isFinite(val)) {
    return String(val);
  }
  const s = val == null ? '' : String(val);
  const guarded = CSV_FORMULA_PREFIX_RE.test(s) ? `'${s}` : s;
  if (/[",\n\r]/.test(guarded)) {
    return `"${guarded.replace(/"/g, '""')}"`;
  }
  return guarded;
}
