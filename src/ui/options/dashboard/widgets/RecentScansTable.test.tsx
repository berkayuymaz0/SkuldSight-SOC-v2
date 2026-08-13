// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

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
});
