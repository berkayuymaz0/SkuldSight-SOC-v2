// Heimdal'ın Web Push bildirimlerine abonelik. Abonelik adresi gizlidir: günlüğe, hataya ve arayüze yazılmaz.

import { storageGet, storageSet } from '@/services/storage';
import { logBackgroundError } from '@/shared/log-background-error';
import { STORAGE_KEYS } from '@/shared/storage-keys';
import type { VulnPrefs, VulnPushStatus } from '@/shared/vulns';

import { callPush, fetchPushKey, VulnError } from './client';
import { getVulnPrefs } from './store';

interface SavedPush {
  status: VulnPushStatus;
  /** Last registered address; needed to move the registration when the browser replaces it. */
  endpoint: string;
}

/** A network that swallows the push service's packets would leave the user waiting for minutes. */
const SUBSCRIBE_TIMEOUT_MS = 20_000;

const pushManager = (): PushManager => (globalThis as unknown as { registration: ServiceWorkerRegistration }).registration.pushManager;

async function readSaved(): Promise<SavedPush> {
  const saved = (await storageGet(STORAGE_KEYS.vulnPush))[STORAGE_KEYS.vulnPush] as Partial<SavedPush> | undefined;
  return { status: saved?.status ?? 'off', endpoint: saved?.endpoint ?? '' };
}
const save = (saved: SavedPush): Promise<void> => storageSet({ [STORAGE_KEYS.vulnPush]: saved });

export const getPushStatus = async (): Promise<VulnPushStatus> => (await readSaved()).status;

let queue: Promise<unknown> = Promise.resolve();
/** Two overlapping changes could leave a subscription that nobody deletes. */
function exclusive<T>(run: () => Promise<T>): Promise<T> {
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}

function decodeKey(key: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));
}

async function subscribeInBrowser(): Promise<PushSubscription> {
  const existing = await pushManager().getSubscription();
  if (existing) return existing;
  const applicationServerKey = decodeKey(await fetchPushKey());
  let timer: ReturnType<typeof setTimeout> | undefined;
  let gaveUp = false;
  // Extensions may handle a push without a web notification (Chrome 121+). chrome.notifications
  // shows it instead, because only that click can open the side panel.
  const subscribing = pushManager().subscribe({ userVisibleOnly: false, applicationServerKey });
  // Chrome may still finish after the limit; without this the server would never learn the address.
  subscribing.then(() => (gaveUp ? syncVulnPush() : undefined)).catch(() => undefined);
  try {
    return await Promise.race([
      subscribing,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          gaveUp = true;
          reject(new Error('push_timeout'));
        }, SUBSCRIBE_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function register(subscription: PushSubscription, prefs: VulnPrefs): Promise<void> {
  const { status } = await callPush('subscribe', {
    subscription: subscription.toJSON(), min_level: prefs.minLevel, notify_trending: prefs.trending,
  });
  if (status !== 200) throw new VulnError('server');
  await save({ status: 'on', endpoint: subscription.endpoint });
}

async function drop(): Promise<void> {
  const subscription = await pushManager()?.getSubscription();
  const endpoint = subscription?.endpoint || (await readSaved()).endpoint;
  await save({ status: 'off', endpoint: '' });
  // Locally first: from here on no push can arrive, even when the server cannot be told.
  await subscription?.unsubscribe();
  if (endpoint) {
    await callPush('unsubscribe', { endpoint }).catch(() => undefined);
  }
}

async function attempt(work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (error) {
    logBackgroundError('vulns:pushSync', error);
    const unsupported = (error as Error | undefined)?.name === 'NotAllowedError' || !pushManager();
    await save({ ...(await readSaved()), status: unsupported ? 'unsupported' : 'failed' });
  }
}

/** Makes the subscription match the saved choice. Failure is a state for the user, not an exception. */
export function syncVulnPush(): Promise<void> {
  return exclusive(() => attempt(async () => {
    const prefs = await getVulnPrefs();
    if (!prefs.enabled || prefs.minLevel === 0) {
      await drop();
      return;
    }
    await register(await subscribeInBrowser(), prefs);
  }));
}

/** At browser start: registers again when the browser or the server lost the subscription. */
export async function repairVulnPush(): Promise<void> {
  const prefs = await getVulnPrefs();
  if (!prefs.enabled || prefs.minLevel === 0) return;
  const subscription = await pushManager()?.getSubscription();
  if (subscription && (await getPushStatus()) === 'on') {
    const { status, data } = await callPush('status', { endpoint: subscription.endpoint });
    const known = data as { known?: boolean; min_level?: number; notify_trending?: boolean } | null;
    // No clear answer says nothing about the registration.
    if (status !== 200 || !known) return;
    if (known.known && known.min_level === prefs.minLevel && known.notify_trending === prefs.trending) return;
  }
  await syncVulnPush();
}

/** `pushsubscriptionchange`: the browser replaced the address; the server keeps the choices under the new one. */
export function movePushSubscription(): Promise<void> {
  return exclusive(() => attempt(async () => {
    const prefs = await getVulnPrefs();
    if (!prefs.enabled || prefs.minLevel === 0) return;
    const { endpoint: old } = await readSaved();
    const subscription = await subscribeInBrowser();
    if (old) {
      const { status } = await callPush('renew', { old_endpoint: old, subscription: subscription.toJSON() });
      if (status === 200) {
        await save({ status: 'on', endpoint: subscription.endpoint });
        return;
      }
    }
    await register(subscription, prefs);
  }));
}

export async function sendTestPush(): Promise<void> {
  const subscription = await pushManager()?.getSubscription();
  if (!subscription) throw new VulnError('server');
  const { status } = await callPush('test', { endpoint: subscription.endpoint });
  if (status !== 200) throw new VulnError(status === 429 ? 'rateLimited' : 'server');
}
