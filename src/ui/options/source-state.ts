// Entegrasyon sekmelerinde kaynağın açık/kapalı hali ve kayıtlı anahtarın bitiş tarihi.

import { lang } from '@/i18n';
import { sendMessage } from '@/messaging/protocol';
import { INTEGRATION_CATALOG } from '@/shared/integrations/catalog';
import { isKeylessSourceId, KEYLESS_SOURCES } from '@/shared/integrations/keyless';
import { KEY_EXPIRY_WARNING_DAYS, KEY_OWNERS, keyDaysLeft } from '@/shared/integrations/key-owners';

import { loadIntegrationEnabledMap } from './integrations';
import { registerStatusRepaint } from './integration-status';
import { t } from './settings';

/** A badge next to the status line, created on first use. */
function badge(statusId: string, name: string): HTMLElement | null {
  const status = document.getElementById(statusId);
  if (!status) {
    return null;
  }
  const id = `${statusId}-${name}`;
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement('span');
    el.id = id;
    el.className = `source-${name}`;
    el.hidden = true;
    status.after(el);
  }
  return el;
}

/** What each source is really doing: a saved key says nothing while the source is off. */
export async function paintSourceStates(): Promise<void> {
  const enabled = await loadIntegrationEnabledMap();
  for (const { id, capabilities } of INTEGRATION_CATALOG) {
    if (isKeylessSourceId(id)) {
      continue;
    }
    const statusId = `${id}-integration-status`;
    const off = enabled[id] === false;
    const el = badge(statusId, 'off');
    if (el) {
      const paint = () => { el.textContent = t('optStatusOff'); };
      paint();
      registerStatusRepaint(el, paint);
      el.hidden = !off;
    }
    if (!capabilities.requiresApiKey) {
      // "Ready" would contradict the badge.
      const status = document.getElementById(statusId);
      if (status) status.hidden = off;
    }
  }
  const keyless = document.getElementById('keyless-integration-status');
  if (keyless) {
    const on = KEYLESS_SOURCES.filter(({ id }) => enabled[id] === true).length;
    const paint = () => { keyless.textContent = t('optStatusKeylessCount', { on, total: KEYLESS_SOURCES.length }); };
    keyless.className = `conn-status ${on ? 'conn-status-ok' : 'conn-status-muted'}`;
    // Counted here, not a fixed text.
    keyless.removeAttribute('data-i18n');
    paint();
    registerStatusRepaint(keyless, paint);
  }
}

const formatDate = (ms: number): string =>
  new Intl.DateTimeFormat(lang(), { day: 'numeric', month: 'long', year: 'numeric' }).format(ms);

/** Says until when each saved key is kept. */
export async function paintKeyExpiries(): Promise<void> {
  await Promise.all(
    KEY_OWNERS.map(async ({ id, tab }) => {
      const el = badge(`${tab}-integration-status`, 'expiry');
      if (!el) {
        return;
      }
      const expiresAt = (await sendMessage('HAS_API_KEY', { integrationId: id }))?.expiresAt;
      el.hidden = !expiresAt;
      if (!expiresAt) {
        return;
      }
      const paint = () => { el.textContent = t('optKeyExpiresOn', { date: formatDate(expiresAt) }); };
      paint();
      registerStatusRepaint(el, paint);
      el.classList.toggle('is-soon', keyDaysLeft(expiresAt) <= KEY_EXPIRY_WARNING_DAYS);
    }),
  );
}

/** Names of the keys that a shorter retention period would delete at once. */
export async function keysLostBy(newDays: number, oldDays: number): Promise<string[]> {
  if (newDays >= oldDays) {
    return [];
  }
  const shorterMs = (oldDays - newDays) * 24 * 60 * 60 * 1000;
  const lost = await Promise.all(
    KEY_OWNERS.map(async ({ id, nameKey }) => {
      const expiresAt = (await sendMessage('HAS_API_KEY', { integrationId: id }))?.expiresAt;
      return expiresAt && expiresAt - shorterMs <= Date.now() ? t(nameKey) : '';
    }),
  );
  return lost.filter(Boolean);
}
