// Summary contributor kayıtları — Chrome-free path (UI/content without services).
// SW also registers the same contributors via `registerIntegrationKit({ summary })`.

import { abuseSummaryContributor } from './abuse';
import { abusechSummaryContributors } from './abusech';
import { registerSummaryContributor, getRegisteredSummaryContributors } from './registry';
import { usomSummaryContributor } from './usom';
import { vtSummaryContributor } from './vt';
import { urlscanSummaryContributor } from './urlscan';

let registered = false;

export function ensureSummaryContributorsRegistered(): void {
  if (registered) {
    return;
  }
  registered = true;
  abusechSummaryContributors.forEach(registerSummaryContributor);
  registerSummaryContributor(vtSummaryContributor);
  registerSummaryContributor(abuseSummaryContributor);
  registerSummaryContributor(urlscanSummaryContributor);
  registerSummaryContributor(usomSummaryContributor);
}

/** Test: force re-register after clear. */
export function resetSummaryContributorRegistrationForTests(): void {
  registered = false;
}

export { getRegisteredSummaryContributors };
