export * from './batch-csv';

export * from './batch-history';

export * from './file-input';

export * from './page-collect';

export * from './port-client';

export * from './scan-lifecycle';

export { repaintBatchLines } from './scan-ui-binder';

export * from './single-scan';

import { setPivotScanHandler } from '@/ui/popup/result';

import { t } from '@/i18n';
import { isScanBusy, showCopyToast } from '@/ui/popup/helpers';

import { setSavedRowScanHandler } from './batch-history';
import { runScan, scanValues } from './single-scan';

setSavedRowScanHandler((value) => void scanValues([value]));

setPivotScanHandler(() => {
  if (isScanBusy()) {
    showCopyToast(t('scanBusyNotice'));
    return;
  }
  runScan();
});
