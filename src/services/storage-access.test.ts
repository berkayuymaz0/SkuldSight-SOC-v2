import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@webext-core/storage', () => ({ defineExtensionStorage: () => ({}) }));
beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

describe('vault storage access readiness', () => {
  function local(setAccessLevel?: ReturnType<typeof vi.fn>) {
    const area = { get: vi.fn(async () => ({})), set: vi.fn(async () => {}), remove: vi.fn(async () => {}),
      ...(setAccessLevel ? { setAccessLevel } : {}) };
    vi.stubGlobal('chrome', { storage: { local: area } });
    return area;
  }

  it('waits for trusted access before parallel secret reads/writes/clears', async () => {
    let ready!: () => void;
    const restrict = vi.fn(() => new Promise<void>(resolve => { ready = resolve; }));
    const area = local(restrict);
    const vault = await import('./storage');
    const pending = Promise.all([
      vault.getStoredApiKeyState('vt'), vault.saveStoredApiKey('abuse', 'test-key'),
      vault.clearStoredKey('urlscanApiKey', 'urlscanApiKeySavedAt'),
    ]);
    await Promise.resolve();
    expect(restrict).toHaveBeenCalledExactlyOnceWith({ accessLevel: 'TRUSTED_CONTEXTS' });
    expect(area.get).not.toHaveBeenCalled(); expect(area.set).not.toHaveBeenCalled();
    ready(); await pending;
    expect(area.get).toHaveBeenCalled(); expect(area.set).toHaveBeenCalled();
  });

  it('retries the access restriction after a failed attempt instead of caching the rejection', async () => {
    const restrict = vi.fn().mockRejectedValueOnce(new Error('transient')).mockResolvedValue(undefined);
    const area = local(restrict);
    const vault = await import('./storage');
    await expect(vault.getStoredApiKeyState('vt')).rejects.toThrow('transient');
    expect(area.get).not.toHaveBeenCalled();
    await expect(vault.getStoredApiKeyState('vt')).resolves.toEqual({ key: '', expired: false });
    expect(restrict).toHaveBeenCalledTimes(2);
  });

  it('fails closed when Chrome rejects the access restriction', async () => {
    const area = local(vi.fn().mockRejectedValue(new Error('access denied')));
    const vault = await import('./storage');
    const results = await Promise.allSettled([
      vault.getStoredApiKeyState('threatfox'), vault.saveStoredApiKey('vt', 'test-key'),
    ]);
    expect(results.every(result => result.status === 'rejected')).toBe(true);
    expect(area.get).not.toHaveBeenCalled(); expect(area.set).not.toHaveBeenCalled();
    expect(area.remove).not.toHaveBeenCalled();
  });

  it('does not save a secret when access-level APIs are unavailable', async () => {
    const area = local();
    const vault = await import('./storage');
    await expect(vault.saveStoredApiKey('urlscan', 'test-key')).rejects.toThrow('Trusted storage access is unavailable');
    expect(area.set).not.toHaveBeenCalled();
  });

  it('waits for the newer configureAccessLevel API too', async () => {
    const area = local();
    const configure = vi.fn(async () => {});
    Object.assign(chrome.storage, { configureAccessLevel: configure });
    const vault = await import('./storage');
    await vault.saveStoredApiKey('vt', 'test-key');
    expect(configure).toHaveBeenCalledWith({ accessLevel: 'TRUSTED_CONTEXTS' });
    expect(area.set).toHaveBeenCalled();
  });
});
