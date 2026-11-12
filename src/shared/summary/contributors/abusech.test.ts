import { describe, expect, it } from 'vitest';
import { abusechSummaryContributors } from './abusech';
import type { SummaryPayloadLike } from '../types';

describe('abuse.ch summary contributors', () => {
  for (const source of abusechSummaryContributors) {
    it(`${source.id} handles result, pending, disabled and error states`, () => {
      const kind = source.id === 'malwarebazaar' ? 'file' : 'domain';
      const payload = (status: string): SummaryPayloadLike => ({ ok: true, iocKind: kind,
        peerSlots: { [source.id]: { status, detail: { ok: true, found: false, matches: [] } } },
      });
      expect(source.applies(kind)).toBe(true);
      expect(source.contribute(payload('disabled'), { kind }).status).toBe('disabled');
      expect(source.contribute(payload('skipped'), { kind }).status).toBe('skipped');
      expect(source.contribute(payload('pending'), { kind }).status).toBe('pending');
      expect(source.contribute(payload('error'), { kind }).status).toBe('error');
      const slice = source.contribute(payload('ok'), { kind });
      const lines = source.renderSection(`${source.id}.status`, slice, key => key, payload('ok'), { profile: 'triage' });
      expect(lines).toHaveLength(1);
      expect(lines[0]).toBe('summaryAbusechStatus');
      expect(source.renderSection(`${source.id}.status`, { status: 'disabled' }, key => key, {}, { profile: 'report' })).toEqual([]);
    });
  }
});
