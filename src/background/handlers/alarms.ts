// chrome.alarms dinleyicisi.
// Haber ve USOM otomatik yenileme alarmlarını ilgili feed servislerine yönlendirir.

import {
  NEWS_AUTO_REFRESH_ALARM,
  refreshNewsWithOptionalNotification,
  refreshUsomWithOptionalNotification,
  USOM_AUTO_REFRESH_ALARM,
} from '@/services/feeds';
import { logBackgroundError } from '@/shared/log-background-error';

// RSS ve USOM alarm tetiklerini kayıtlı yenileme fonksiyonlarına bağlar.
export function registerFeedAlarms(): void {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (!alarm) {
      return;
    }
    if (alarm.name === NEWS_AUTO_REFRESH_ALARM) {
      void refreshNewsWithOptionalNotification(true).catch((err) =>
        logBackgroundError('alarms:news', err),
      );
      return;
    }
    if (alarm.name === USOM_AUTO_REFRESH_ALARM) {
      void refreshUsomWithOptionalNotification(true).catch((err) =>
        logBackgroundError('alarms:usom', err),
      );
    }
  });
}
