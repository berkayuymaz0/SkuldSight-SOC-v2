// Summary contributor kayıtları — Chrome-free path (UI/content without services).
// SW also registers the same contributors via `registerIntegrationKit({ summary })`.

import { ALL_SUMMARY } from './all';
import { registerSummaryContributor, getRegisteredSummaryContributors } from './registry';

let registered = false;

export function ensureSummaryContributorsRegistered(): void {
  if (registered) {
    return;
  }
  registered = true;
  for (const contributor of ALL_SUMMARY) {
    registerSummaryContributor(contributor);
  }
}

/** Test: force re-register after clear. */
export function resetSummaryContributorRegistrationForTests(): void {
  registered = false;
}

export { getRegisteredSummaryContributors };
