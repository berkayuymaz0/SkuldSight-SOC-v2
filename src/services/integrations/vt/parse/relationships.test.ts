// VT relationship preview parse birim testleri.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  inferRelItemKind,
  parseRelationshipPreviewResponse,
  relationshipPreviewPath,
} from './relationships';

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), '__fixtures__');

function loadFixture(name: string): unknown {
  return JSON.parse(readFileSync(join(fixtureDir, name), 'utf8'));
}

describe('vt parse relationships', () => {
  it('builds domain relationship preview path', () => {
    expect(relationshipPreviewPath('domain', 'example.com', { relationship: 'resolutions', limit: 5 })).toBe(
      '/domains/example.com/resolutions?limit=5',
    );
  });

  it('parses relationship preview fixture items', () => {
    const preview = parseRelationshipPreviewResponse(
      'domain',
      'resolutions',
      loadFixture('vt-relationships.json'),
    );

    expect(preview.count).toBe(2);
    expect(preview.items).toHaveLength(2);
    expect(preview.items[0]?.label).toBe('8.8.8.8');
    expect(preview.items[0]?.iocKind).toBe('ip');
    expect(preview.items[0]?.suspicious).toBe(1);
    expect(preview.items[1]?.malicious).toBe(3);
  });

  it('shows the hostname side of a resolution for an IP, with that side\'s stats', () => {
    const [item] = parseRelationshipPreviewResponse('ip', 'resolutions', {
      data: [{
        type: 'resolution',
        id: '1.2.3.4evil.example',
        attributes: {
          host_name: 'evil.example',
          host_name_last_analysis_stats: { malicious: 9, suspicious: 2 },
          ip_address: '1.2.3.4',
          ip_address_last_analysis_stats: { malicious: 1, suspicious: 0 },
        },
      }],
    }).items;
    expect(item).toEqual({ label: 'evil.example', iocKind: 'domain', malicious: 9, suspicious: 2 });
  });

  it('infers related item kinds from entry metadata', () => {
    expect(inferRelItemKind('ip_address', { id: '1.2.3.4' }, 'domain')).toBe('ip');
    expect(inferRelItemKind('resolution', { id: 'x' }, 'ip')).toBe('domain');
    expect(inferRelItemKind('', { id: 'deadbeef'.repeat(4) }, 'domain')).toBe('file');
  });
});
