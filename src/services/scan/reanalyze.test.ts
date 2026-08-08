import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requestVtReanalysis } from './reanalyze';

vi.mock('@/services/integrations/vt', () => ({
  pollVtAnalysis: vi.fn(),
  urlToVtId: vi.fn((u: string) => `url-id:${u}`),
  vtFetch: vi.fn(),
}));

vi.mock('./orchestrator', () => ({
  scanIoc: vi.fn(),
  toWireScanPayload: (r: unknown) => r,
}));

import { vtFetch } from '@/services/integrations/vt';

describe('requestVtReanalysis', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects empty / unsupported IoC', async () => {
    await expect(requestVtReanalysis({ ioc: '', iocKind: 'ip' })).rejects.toMatchObject({
      errorKey: 'errorVtReanalyzeUnsupported',
    });
    await expect(requestVtReanalysis({ ioc: 'x', iocKind: 'email' })).rejects.toMatchObject({
      errorKey: 'errorVtReanalyzeUnsupported',
    });
  });

  it('rejects private IP before calling VT', async () => {
    await expect(
      requestVtReanalysis({ ioc: '10.0.0.1', iocKind: 'ip' }),
    ).rejects.toBeTruthy();
    expect(vtFetch).not.toHaveBeenCalled();
  });

  it('posts analyse for public IP', async () => {
    vi.mocked(vtFetch).mockResolvedValue({
      data: { id: 'analysis-1' },
    });
    const res = await requestVtReanalysis({ ioc: '8.8.8.8', iocKind: 'ip' });
    expect(res.ok).toBe(true);
    expect(res.analysisId).toBe('analysis-1');
    expect(vi.mocked(vtFetch).mock.calls[0]?.[0]).toContain('/ip_addresses/');
  });
});
