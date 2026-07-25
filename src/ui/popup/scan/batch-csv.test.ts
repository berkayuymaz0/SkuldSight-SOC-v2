import { describe, expect, it } from 'vitest';

import { escapeCsvField } from './batch-csv';

describe('escapeCsvField', () => {
  it('leaves plain values untouched', () => {
    expect(escapeCsvField('malicious')).toBe('malicious');
    expect(escapeCsvField(42)).toBe('42');
    expect(escapeCsvField(null)).toBe('');
    expect(escapeCsvField(undefined)).toBe('');
  });

  it('quotes values containing commas, quotes or newlines', () => {
    expect(escapeCsvField('a,b')).toBe('"a,b"');
    expect(escapeCsvField('a"b')).toBe('"a""b"');
    expect(escapeCsvField('a\nb')).toBe('"a\nb"');
  });

  it('prefixes formula-injection payloads with a single quote (OWASP CSV injection)', () => {
    expect(escapeCsvField('=cmd|/c calc.exe')).toBe("'=cmd|/c calc.exe");
    expect(escapeCsvField('+1+1')).toBe("'+1+1");
    expect(escapeCsvField('-1+1')).toBe("'-1+1");
  });

  it('prefixes and still quotes when the guarded value also needs quoting', () => {
    expect(escapeCsvField('@sum(1,1)')).toBe('"\'@sum(1,1)"');
    expect(escapeCsvField('=A1,"x"')).toBe('"\'=A1,""x"""');
  });

  it('guards tab/CR when they prefix a formula character', () => {
    expect(escapeCsvField('\t=cmd')).toBe("'\t=cmd");
    expect(escapeCsvField('\r+1+1')).toBe('"\'\r+1+1"');
  });

  it('guards formula after leading whitespace/NBSP/LF (OWASP CSV injection)', () => {
    expect(escapeCsvField(' =cmd')).toBe("' =cmd");
    expect(escapeCsvField('\n=cmd')).toBe('"\'\n=cmd"');
    expect(escapeCsvField('\u00a0+1+1')).toBe("'\u00a0+1+1");
    expect(escapeCsvField('  @sum(1)')).toBe("'  @sum(1)");
  });
});
