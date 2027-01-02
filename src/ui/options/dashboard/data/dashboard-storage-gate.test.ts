import { describe, expect, it } from 'vitest';

import { shouldHandleDashboardStorage } from './dashboard-storage-gate';

describe('dashboard storage pause gate', () => {
  it('ignores storage churn while Analytics is hidden', () => {
    expect(shouldHandleDashboardStorage('integrations')).toBe(false);
    expect(shouldHandleDashboardStorage('general')).toBe(false);
  });

  it('accepts storage refresh on the Analytics tab', () => {
    expect(shouldHandleDashboardStorage('analytics')).toBe(true);
  });
});
