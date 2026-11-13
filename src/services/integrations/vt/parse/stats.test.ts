// extractStats ve threatLevel için Vitest birim testleri (vt-ip fixture ile).

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { extractStats, threatLevel } from '@/services/integrations/vt/parse/stats';

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), '__fixtures__');

function loadFixture(name: string): unknown {
  return JSON.parse(readFileSync(join(fixtureDir, name), 'utf8'));
}

describe('vt parse stats', () => {
  it('extracts last_analysis_stats from vt-ip fixture', () => {
    const stats = extractStats(loadFixture('vt-ip.json'));
    expect(stats).toEqual({
      malicious: 5,
      suspicious: 2,
      undetected: 60,
      harmless: 0,
      timeout: 0,
      failure: 1,
      confirmedTimeout: 0,
      typeUnsupported: 0,
    });
    expect(threatLevel(stats)).toBe('malicious');
  });

  it('returns zeroed stats when analysis block is missing', () => {
    const stats = extractStats({ data: { attributes: {} } });
    expect(stats.malicious).toBe(0);
    expect(stats.suspicious).toBe(0);
    expect(threatLevel(stats)).toBe('unknown');
  });

  it('classifies suspicious-only stats', () => {
    expect(
      threatLevel({
        malicious: 0,
        suspicious: 1,
        undetected: 0,
        harmless: 70,
        timeout: 0,
        failure: 0,
        confirmedTimeout: 0,
        typeUnsupported: 0,
      }),
    ).toBe('suspicious');
  });

  it('coerces invalid stat fields and hyphenated keys', () => {
    const stats = extractStats({
      data: {
        attributes: {
          last_analysis_stats: {
            malicious: 'n/a',
            suspicious: null,
            undetected: undefined,
            harmless: 0,
            failure: '',
            'confirmed-timeout': 2,
            'type-unsupported': 1,
          },
        },
      },
    });
    expect(stats).toEqual({
      malicious: 0,
      suspicious: 0,
      undetected: 0,
      harmless: 0,
      timeout: 0,
      failure: 0,
      confirmedTimeout: 2,
      typeUnsupported: 1,
    });
    expect(threatLevel(stats)).toBe('unknown');
  });
});
