import { describe, expect, it } from 'vitest';

import { escapeCsvField } from '@/shared/csv-escape';
import { batchExportRowFromMessage, buildBatchCsv, summarizeBatchRows } from '@/shared/scan/batch-export';

import { appendBatchSummaryRowFromMessage } from './batch-csv';
import { popupState } from '@/ui/popup/state';

describe('batch unknown verdicts', () => {
  it('does not turn a successful no-data response into a clean summary row', () => {
    popupState.lastBatchSummaryRows = [];
    // Client flattens nested wire `result` before summary rows (batch-port-controller).
    appendBatchSummaryRowFromMessage({
      type: 'BATCH_LINE',
      index: 0,
      ok: true,
      ioc: 'example.com',
      iocKind: 'domain',
    } as Parameters<typeof appendBatchSummaryRowFromMessage>[0]);
    expect(popupState.lastBatchSummaryRows[0]?.threat).toBe('unknown');
  });
  it('keeps unknown separate from explicit clean, error and empty counts', () => {
    const rows = ['clean', 'unknown', '', 'malicious', 'suspicious'].map(threat => ({ status: 'ok', threat, ioc: 'example.com', type: 'domain' }));
    rows.push({ status: 'error', threat: '', ioc: '', type: '' }, { status: 'empty', threat: '', ioc: '', type: '' });
    expect(summarizeBatchRows(rows)).toMatchObject({ total: 7,
      counts: { clean: 1, unknown: 2, malicious: 1, suspicious: 1, error: 1, empty: 1 },
      byKind: { domain: 5 }, topRiskItems: [{ threatLevel: 'malicious' }, { threatLevel: 'suspicious' }],
    });
  });
});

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

it('names the sources behind the verdict in the CSV', () => {
  const message = {
    ok: true, ioc: '1.10.16.5', iocKind: 'ip', threatLevel: 'suspicious',
    peerSlots: {
      vt: { status: 'ok', signals: { threatLevel: 'suspicious' } },
      dshield: { status: 'ok', signals: { threatLevel: 'unknown' } },
      spamhaus: { status: 'ok', signals: { threatLevel: 'suspicious' } },
    },
  } as unknown as Parameters<typeof batchExportRowFromMessage>[0];
  const row = batchExportRowFromMessage(message, '1.10.16.5', 0, { fileName: '', useAbuse: true });
  expect(row.flagged_by).toBe('VirusTotal, Spamhaus DROP');
  expect(buildBatchCsv([row])).toContain('"VirusTotal, Spamhaus DROP"');
});
