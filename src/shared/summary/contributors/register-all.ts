// Tüm summary contributor kayıtları.

import { abuseSummaryContributor } from './abuse';
import { registerSummaryContributor, getRegisteredSummaryContributors } from './registry';
import { usomSummaryContributor } from './usom';
import { vtSummaryContributor } from './vt';

let registered = false;

export function ensureSummaryContributorsRegistered(): void {
  if (registered) {
    return;
  }
  registered = true;
  registerSummaryContributor(vtSummaryContributor);
  registerSummaryContributor(abuseSummaryContributor);
  registerSummaryContributor(usomSummaryContributor);
}

/** Test: force re-register after clear. */
export function resetSummaryContributorRegistrationForTests(): void {
  registered = false;
}

export { getRegisteredSummaryContributors };
