// Heimdal sekmesine geçip bir CVE'yi ya da gelen kutusunu açar (tarama kutusu, sağ tık, bildirim).

import { setActiveTab } from '@/ui/popup/feeds';

import { closeVulnView, openVuln } from './index';

/** Without a CVE the inbox opens. */
export function showVulnTab(cve: string): void {
  setActiveTab('vulns');
  if (cve) {
    void openVuln(cve);
  } else {
    closeVulnView();
  }
}
