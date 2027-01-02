/**
 * @vitest-environment happy-dom
 */
// URLScan kart görünürlük, chip ve bölümlü detay.

import { afterEach, describe, expect, it, vi } from 'vitest';

const sendToBackground = vi.hoisted(() => vi.fn());

vi.mock('@/ui/popup/helpers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/ui/popup/helpers')>();
  return { ...actual, sendToBackground };
});

import { dom } from '@/ui/popup/state';

import {
  renderUrlscanBlock,
  resetUrlscanSubmissionUiForTests,
  shouldShowUrlscanCard,
  urlscanChipSummary,
  urlscanSearchWindowDays,
} from './render-urlscan';

afterEach(() => {
  resetUrlscanSubmissionUiForTests();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.useRealTimers();
  dom.resultUrlscanBlock = null;
});

describe('shouldShowUrlscanCard', () => {
  it('hides for unsupported IoC kinds', () => {
    expect(
      shouldShowUrlscanCard({
        ok: true,
        iocKind: 'file',
        peerSlots: {
          urlscan: {
            status: 'ok',
            detail: { urlscan: { ok: true, found: false } },
          },
        },
      }),
    ).toBe(false);
  });

  it('hides when peer slot is disabled', () => {
    expect(
      shouldShowUrlscanCard({
        ok: true,
        iocKind: 'domain',
        peerSlots: { urlscan: { status: 'disabled' } },
      }),
    ).toBe(false);
  });

  it('hides on recent/history without urlscan data or pending flag', () => {
    expect(
      shouldShowUrlscanCard({
        ok: true,
        iocKind: 'url',
        ioc: 'https://example.com/',
      }),
    ).toBe(false);
  });

  it('shows when urlscan payload exists', () => {
    expect(
      shouldShowUrlscanCard({
        ok: true,
        iocKind: 'domain',
        peerSlots: {
          urlscan: {
            status: 'ok',
            detail: {
              urlscan: { ok: true, found: true, classification: 'unknown', total: 1 },
            },
          },
        },
      }),
    ).toBe(true);
  });

  it('shows error payloads so the detail panel can explain failure', () => {
    expect(
      shouldShowUrlscanCard({
        ok: true,
        iocKind: 'ip',
        peerSlots: {
          urlscan: {
            status: 'error',
            detail: {
              urlscan: { ok: false, errorKey: 'errorUrlscanNoKey' },
            },
          },
        },
      }),
    ).toBe(true);
  });
});

describe('urlscanSearchWindowDays', () => {
  it('uses searchDateLimitDays when positive', () => {
    expect(urlscanSearchWindowDays({ searchDateLimitDays: 90 })).toBe(90);
  });

  it('falls back to 365', () => {
    expect(urlscanSearchWindowDays({})).toBe(365);
    expect(urlscanSearchWindowDays(undefined)).toBe(365);
  });
});

describe('urlscanChipSummary', () => {
  it('shows malicious with score when present', () => {
    expect(
      urlscanChipSummary({
        ok: true,
        iocKind: 'domain',
        peerSlots: {
          urlscan: {
            status: 'ok',
            detail: {
              urlscan: {
                ok: true,
                found: true,
                classification: 'malicious',
                total: 4,
                latest: { score: 80 },
              },
            },
          },
        },
      }),
    ).toBe('Malicious · 80');
  });

  it('falls back to total when score missing', () => {
    expect(
      urlscanChipSummary({
        ok: true,
        iocKind: 'domain',
        peerSlots: {
          urlscan: {
            status: 'ok',
            detail: {
              urlscan: {
                ok: true,
                found: true,
                classification: 'legitimate',
                total: 3,
              },
            },
          },
        },
      }),
    ).toBe('Legitimate · 3');
  });

  it('uses brand for unclassified when score missing', () => {
    expect(
      urlscanChipSummary({
        ok: true,
        iocKind: 'url',
        peerSlots: {
          urlscan: {
            status: 'ok',
            detail: {
              urlscan: {
                ok: true,
                found: true,
                classification: 'unknown',
                total: 2,
                latest: { brands: ['PayPal'] },
              },
            },
          },
        },
      }),
    ).toBe('Unclassified · PayPal');
  });

  it('shows short empty label when not found', () => {
    expect(
      urlscanChipSummary({
        ok: true,
        iocKind: 'ip',
        peerSlots: {
          urlscan: {
            status: 'ok',
            detail: { urlscan: { ok: true, found: false, total: 0 } },
          },
        },
      }),
    ).toBe('No data');
  });
});

describe('renderUrlscanBlock', () => {
  it('renders empty window copy and sectioned hit layout', () => {
    const host = document.createElement('div');
    dom.resultUrlscanBlock = host;

    renderUrlscanBlock({
      ok: true,
      iocKind: 'domain',
      peerSlots: {
        urlscan: {
          status: 'ok',
          detail: {
            urlscan: { ok: true, found: false, searchDateLimitDays: 180 },
          },
        },
      },
    });
    expect(host.textContent).toContain('180');
    expect(host.querySelector('[role="status"]')).toBeTruthy();

    renderUrlscanBlock({
      ok: true,
      iocKind: 'domain',
      peerSlots: {
        urlscan: {
          status: 'ok',
          detail: {
            urlscan: {
              ok: true,
              found: true,
              classification: 'malicious',
              total: 2,
              searchDateLimitDays: 365,
              latest: {
                uuid: '0196d976-07f6-7aae-8a57-aa019145f31c',
                score: 90,
                scannedAt: '2026-01-02T03:04:05.000Z',
                title: 'Example',
                domain: 'example.com',
                submittedUrl: 'https://evil.example/',
                pageUrl: 'https://evil.example/login',
                redirected: 'yes',
                httpStatus: '200',
                tags: ['phishing'],
                ip: '1.2.3.4',
                country: 'US',
                asn: 'AS1',
                asnName: 'Example ASN',
                server: 'nginx',
                tlsIssuer: 'Let\'s Encrypt',
                tlsValidFrom: '2025-01-01T00:00:00.000Z',
                tlsValidDays: 90,
                method: 'api',
                source: 'manual',
                ptr: 'x.example.net',
                dataLength: 2048,
                resultUrl: 'https://urlscan.io/result/0196d976-07f6-7aae-8a57-aa019145f31c/',
              },
            },
          },
        },
      },
    });

    expect(host.querySelectorAll('.result-urlscan-section-title').length).toBeGreaterThanOrEqual(3);
    expect(host.textContent).toContain('Verdict');
    expect(host.textContent).toContain('Page');
    expect(host.textContent).toContain('Hosting');
    expect(host.textContent).toContain('TLS');
    expect(host.textContent).toContain('TLS valid from');
    expect(host.querySelector('.result-urlscan-more')).toBeTruthy();
    expect(host.querySelector('.usom-detail-value.is-emphasis')).toBeTruthy();
    expect(host.querySelector('.result-urlscan-screenshot-button')).toBeTruthy();
    expect(
      host.querySelector('.result-urlscan-screenshot-status')?.getAttribute('aria-live'),
    ).toBe('polite');
  });

  it('explains a found scan whose verdict could not be fetched', () => {
    const host = document.createElement('div');
    dom.resultUrlscanBlock = host;
    renderUrlscanBlock({
      ok: true,
      iocKind: 'domain',
      peerSlots: {
        urlscan: {
          status: 'ok',
          detail: {
            urlscan: {
              ok: true, found: true, classification: 'unknown', total: 1, verdictUnavailable: true,
              latest: { uuid: '0196d976-07f6-7aae-8a57-aa019145f31c', domain: 'example.com' },
            },
          },
        },
      },
    });
    expect(host.textContent).toContain('verdict could not be fetched');
    expect(host.querySelector('.result-usom-status.is-clean')).toBeNull();
  });

  it('offers an explicit unlisted scan only for empty domain and URL results', () => {
    const host = document.createElement('div');
    dom.resultUrlscanBlock = host;

    renderUrlscanBlock({
      ok: true,
      ioc: 'example.com',
      iocKind: 'domain',
      peerSlots: {
        urlscan: {
          status: 'ok',
          detail: { urlscan: { ok: true, found: false, searchDateLimitDays: 90 } },
        },
      },
    });

    expect(host.querySelector('.result-urlscan-submit-button')).toBeTruthy();
    expect(host.textContent).toContain('unlisted');
    expect(host.textContent).toContain('sensitive query parameters');

    renderUrlscanBlock({
      ok: true,
      ioc: '1.1.1.1',
      iocKind: 'ip',
      peerSlots: {
        urlscan: {
          status: 'ok',
          detail: { urlscan: { ok: true, found: false } },
        },
      },
    });
    expect(host.querySelector('.result-urlscan-submit-button')).toBeNull();
  });

  it('submits after confirmation and renders the completed polled result', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('confirm', vi.fn(() => true));
    sendToBackground
      .mockResolvedValueOnce({
        ok: true,
        uuid: '0196d976-07f6-7aae-8a57-aa019145f31c',
        resultUrl: 'https://urlscan.io/result/0196d976-07f6-7aae-8a57-aa019145f31c/',
        submittedUrl: 'https://example.com/',
        visibility: 'unlisted',
        reused: false,
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 'complete',
        result: {
          ok: true,
          found: true,
          total: 1,
          classification: 'malicious',
          searchDateLimitDays: null,
          latest: {
            uuid: '0196d976-07f6-7aae-8a57-aa019145f31c',
            score: 95,
            domain: 'example.com',
            resultUrl: 'https://urlscan.io/result/0196d976-07f6-7aae-8a57-aa019145f31c/',
          },
        },
      });

    const host = document.createElement('div');
    document.body.appendChild(host);
    dom.resultUrlscanBlock = host;
    const payload = {
      ok: true,
      ioc: 'example.com',
      iocKind: 'domain',
      peerSlots: {
        urlscan: {
          status: 'ok',
          detail: { urlscan: { ok: true, found: false } },
        },
      },
    } as const;

    renderUrlscanBlock(payload);
    (host.querySelector('.result-urlscan-submit-button') as HTMLButtonElement).click();
    const progress = host.querySelector('.result-urlscan-submit-status.is-progress');
    expect(progress?.textContent).toContain('Scan in progress');
    expect(progress?.textContent).toContain('Submitting scan');
    expect(progress?.getAttribute('aria-atomic')).toBe('true');
    expect(host.querySelector('.result-urlscan-submit')?.firstElementChild).toBe(progress);
    expect(host.querySelector('.result-urlscan-submit-button')).toBeNull();
    await Promise.resolve();
    await Promise.resolve();

    expect(sendToBackground).toHaveBeenNthCalledWith(1, 'SUBMIT_URLSCAN_SCAN', {
      ioc: 'example.com',
      iocKind: 'domain',
    });
    expect(host.textContent).toContain('processing');
    expect(host.querySelector('.result-urlscan-submit-status.is-progress')?.textContent).toContain('automatically');
    expect(host.querySelector('.result-urlscan-submit-link')?.getAttribute('rel')).toContain(
      'noopener',
    );

    await vi.advanceTimersByTimeAsync(30_000);
    await Promise.resolve();

    expect(sendToBackground).toHaveBeenNthCalledWith(2, 'GET_URLSCAN_SCAN_RESULT', {
      uuid: '0196d976-07f6-7aae-8a57-aa019145f31c',
    });
    expect(host.textContent).toContain('Malicious');
    expect(host.textContent).toContain('95');
    expect(host.querySelector('.result-urlscan-submit-status.is-progress')).toBeNull();
    host.remove();
  });
});
