// Shared by startup and vault operations; listeners still register synchronously.
let accessReady: Promise<void> | undefined;

export function ensureTrustedStorageAccess(): Promise<void> {
  if (!accessReady) {
    accessReady = (async () => {
      const storage = chrome.storage as typeof chrome.storage & {
        configureAccessLevel?: (opts: { accessLevel: 'TRUSTED_CONTEXTS' }) => Promise<void>;
      };
      if (typeof storage.configureAccessLevel === 'function') {
        await storage.configureAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
      } else if (typeof storage.local?.setAccessLevel === 'function') {
        await storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
      } else {
        throw new Error('Trusted storage access is unavailable');
      }
    })();
    // Still fail closed for every caller of this attempt, but let the next vault call retry
    // instead of caching one transient rejection until the service worker restarts.
    accessReady.catch(() => {
      accessReady = undefined;
    });
  }
  return accessReady;
}
