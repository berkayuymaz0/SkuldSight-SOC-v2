// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import type { ScanEvent } from '@/shared/scan-events';
import { RecentScansTable } from '@/ui/options/dashboard/widgets/RecentScansTable';

vi.mock('@/ui/options/dashboard/charts/echarts', () => ({
  useEcharts: () => ({ current: null }),
  echarts: {},
  baseChartTextStyle: () => ({}),
}));

const t = (key: string, vars?: Record<string, string | number>) => {
  if (key === 'optDashDurationMs' && vars?.n != null) return `${vars.n} ms`;
  return key;
};

describe('RecentScansTable', () => {
  afterEach(cleanup);

  it('shows collecting empty state when no events exist', () => {
    render(<RecentScansTable events={[]} hasEvents={false} t={t} />);
    const status = screen.getByRole('status');
    expect(status.textContent).toContain('optDashCollecting');
    expect(screen.queryAllByText('optDashCollecting').length).toBe(1);
  });

  it('renders event rows', () => {
    const events: ScanEvent[] = [
      {
        v: 1,
        id: '1',
        ts: Date.now(),
        ioc: 'example.com',
        kind: 'domain',
        verdict: 'clean',
        source: 'popup',
        peers: [],
        durationMs: 120,
      },
    ];
    render(<RecentScansTable events={events} hasEvents t={t} />);
    expect(screen.getByText('example.com')).toBeTruthy();
    expect(screen.getByText('120 ms')).toBeTruthy();
  });

  it('searches every event in the range by IoC only, also with defanged input', () => {
    const events: ScanEvent[] = Array.from({ length: 300 }, (_, i) => ({
      v: 1, id: String(i), ts: 1_700_000_000_000 - i, ioc: i === 299 ? 'evil.com' : `ok-${i}.net`,
      kind: 'domain', verdict: i === 299 ? 'malicious' : 'clean', source: 'popup', peers: [],
    }));
    render(<RecentScansTable events={events} hasEvents t={t} />);
    expect(screen.getByText('optDashRecentTruncated')).toBeTruthy();
    const box = screen.getByLabelText('optDashSearch');
    fireEvent.change(box, { target: { value: 'evil[.]com' } });
    expect(screen.getByText('evil.com')).toBeTruthy();
    fireEvent.change(box, { target: { value: '1700000' } });
    expect(screen.getByText('optDashNoMatches')).toBeTruthy();
    fireEvent.change(box, { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('optDashColVerdict'), { target: { value: 'malicious' } });
    expect(screen.getByText('evil.com')).toBeTruthy();
  });
});
