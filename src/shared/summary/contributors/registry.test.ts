// Summary contributor registry.

import { beforeEach, describe, expect, it } from 'vitest';

import {
  clearSummaryContributorsForTests,
  getRegisteredSummaryContributors,
  registerSummaryContributor,
  type SummaryContributor,
} from './registry';
import { listAllSummarySections } from '../profiles';
import {
  ensureSummaryContributorsRegistered,
  resetSummaryContributorRegistrationForTests,
} from './register-all';

describe('summary contributor registry', () => {
  beforeEach(() => {
    clearSummaryContributorsForTests();
    resetSummaryContributorRegistrationForTests();
  });

  it('registers mock contributor sections into listAllSummarySections', () => {
    ensureSummaryContributorsRegistered();
    const mock: SummaryContributor = {
      id: 'mockpeer',
      order: 99,
      applies: () => true,
      sections: [
        {
          id: 'mockpeer.signal',
          group: 'sources',
          labelKey: 'optCopySectionMock',
          defaultOn: { triage: true, report: true },
        },
      ],
      contribute: () => ({ status: 'ok', data: {} }),
      renderSection: (_id, _slice, _t, _payload, _ctx) => ['mock'],
    };
    registerSummaryContributor(mock);
    const ids = listAllSummarySections().map((s) => s.id);
    expect(ids).toContain('mockpeer.signal');
    expect(getRegisteredSummaryContributors().some((c) => c.id === 'mockpeer')).toBe(true);
  });
});
