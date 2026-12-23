import { describe, expect, it } from 'vitest';

import { escapeCsvField } from './csv-escape';

describe('escapeCsvField', () => {
  it('passes through plain values', () => {
    expect(escapeCsvField('malicious')).toBe('malicious');
    expect(escapeCsvField(42)).toBe('42');
    expect(escapeCsvField(null)).toBe('');
    expect(escapeCsvField(undefined)).toBe('');
  });

  it('keeps finite numbers numeric (negative VT reputation) but still guards numeric-looking strings', () => {
    expect(escapeCsvField(-12)).toBe('-12');
    expect(escapeCsvField(-0.5)).toBe('-0.5');
    expect(escapeCsvField('-12')).toBe("'-12");
    expect(escapeCsvField(Number.NaN)).toBe('NaN');
  });

  it('prefixes formula-injection payloads with a single quote', () => {
    expect(escapeCsvField('=cmd|/c calc.exe')).toBe("'=cmd|/c calc.exe");
    expect(escapeCsvField('+1+1')).toBe("'+1+1");
    expect(escapeCsvField('-1+1')).toBe("'-1+1");
    expect(escapeCsvField('@sum(1,1)')).toBe('"\'@sum(1,1)"');
  });

  it('guards formula after whitespace/NBSP/LF', () => {
    expect(escapeCsvField(' =cmd')).toBe("' =cmd");
    expect(escapeCsvField('\t=cmd')).toBe("'\t=cmd");
    expect(escapeCsvField('\n=cmd')).toBe('"\'\n=cmd"');
    expect(escapeCsvField('\u00a0+1+1')).toBe("'\u00a0+1+1");
  });

  it('guards formula after ZWSP/ZWNJ/ZWJ/LTR/RTL/BOM marks', () => {
    expect(escapeCsvField('\u200b=cmd')).toBe("'\u200b=cmd");
    expect(escapeCsvField('\u200c+1+1')).toBe("'\u200c+1+1");
    expect(escapeCsvField('\u200d-1+1')).toBe("'\u200d-1+1");
    expect(escapeCsvField('\u200e@sum(1)')).toBe("'\u200e@sum(1)");
    expect(escapeCsvField('\u200f=HYPERLINK')).toBe("'\u200f=HYPERLINK");
    expect(escapeCsvField('\ufeff=cmd')).toBe("'\ufeff=cmd");
    expect(escapeCsvField('\u200b\ufeff\u200e=cmd')).toBe("'\u200b\ufeff\u200e=cmd");
  });
});
