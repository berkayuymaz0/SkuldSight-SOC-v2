// chrome.alarms dinleyicisi.
// Haber otomatik yenileme alarmını ilgili feed servisine yönlendirir.

import {
  NEWS_AUTO_REFRESH_ALARM,
  refreshNewsWithOptionalNotification,
} from '@/services/feeds';
import { logBackgroundError } from '@/shared/log-background-error';

// Haber alarm tetiklerini kayıtlı yenileme fonksiyonuna bağlar.
export function registerFeedAlarms(): void {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (!alarm) {
      return;
    }
    if (alarm.name === NEWS_AUTO_REFRESH_ALARM) {
      void refreshNewsWithOptionalNotification(true).catch((err) =>
        logBackgroundError('alarms:news', err),
      );
    }
  });
}
