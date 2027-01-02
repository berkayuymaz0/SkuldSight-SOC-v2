import { describe, expect, it } from 'vitest';

import { gunzipFromBase64, gzipToBase64, truncateCsvAtRowBoundary } from './csv-pack';

describe('csv-pack', () => {
  it('round-trips unicode text through gzip+base64', async () => {
    const text = `Satır no,Tespit oranı\r\n${'1,https://örnek.example/ğüş\r\n'.repeat(5000)}`;
    const packed = await gzipToBase64(text);
    expect(packed.length).toBeLessThan(text.length / 10);
    expect(await gunzipFromBase64(packed)).toBe(text);
  });

  it('cuts only at row boundaries', () => {
    const csv = 'h1,h2\r\na,b\r\nc,d';
    expect(truncateCsvAtRowBoundary(csv, 100)).toEqual({ csv, truncated: false });
    expect(truncateCsvAtRowBoundary(csv, 14)).toEqual({ csv: 'h1,h2\r\na,b', truncated: true });
    expect(truncateCsvAtRowBoundary(csv, 9)).toEqual({ csv: 'h1,h2', truncated: true });
    expect(truncateCsvAtRowBoundary(csv, 3)).toEqual({ csv: '', truncated: true });
  });
});
