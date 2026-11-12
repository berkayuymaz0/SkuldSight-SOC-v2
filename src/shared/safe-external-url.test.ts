import { describe, expect, it } from 'vitest';
import { normalizeExternalHttpUrl } from './safe-external-url';

describe('external URL boundary', () => {
  it.each(['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd', 'https://user:secret@example.com', '//example.com'])('rejects %s', url => {
    expect(normalizeExternalHttpUrl(url)).toBe('#');
  });
  it('preserves public report links', () => {
    expect(normalizeExternalHttpUrl('https://urlscan.io/result/test/')).toBe('https://urlscan.io/result/test/');
  });
});
