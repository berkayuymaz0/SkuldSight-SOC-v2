/** @vitest-environment happy-dom */
// Panel düğmeleri: kısa yanıt yazısı ve IOC kopyalama.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('@/content/send-to-background', () => ({ sendToBackground: vi.fn() }));
import { sendToBackground } from '@/content/send-to-background';
import { cs } from '@/content/state';
import { attachPanelHandlers } from './events';
import { renderPanelResult } from './render';

const copy = vi.fn(async () => undefined);

/** Page script cannot do this; only the test marks its event as the user's. */
async function press(btn: Element): Promise<void> {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'isTrusted', { value: true });
  btn.dispatchEvent(event);
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  copy.mockClear();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: copy }, configurable: true });
  cs.domainPanel = document.createElement('div');
  cs.panelAnchorMark = { kind: 'domain', value: 'evil.example' } as typeof cs.panelAnchorMark;
  cs.panelLastScanResult = { ok: true, ioc: 'evil.example', iocKind: 'domain', threatLevel: 'malicious' };
  renderPanelResult(cs.domainPanel, 'evil.example', cs.panelLastScanResult, 'domain');
  attachPanelHandlers('evil.example');
});
afterEach(() => vi.useRealTimers());

it('gives the button its own label back after two quick presses', async () => {
  const btn = cs.domainPanel!.querySelector('[data-vt-copy-summary]')!;
  const label = btn.textContent;
  await press(btn);
  expect(btn.textContent).not.toBe(label);
  await vi.advanceTimersByTimeAsync(700);
  await press(btn);
  await vi.advanceTimersByTimeAsync(1400);
  expect(btn.textContent).toBe(label);
});

it('copies the indicator as it is and in its safe form, and says so', async () => {
  const raw = cs.domainPanel!.querySelector('[data-vt-copy-ioc="raw"]')!;
  await press(raw);
  await press(cs.domainPanel!.querySelector('[data-vt-copy-ioc="safe"]')!);
  expect(copy.mock.calls).toEqual([['evil.example'], ['evil[.]example']]);
  expect(cs.domainPanel!.querySelector('[role="status"]')?.textContent).toContain('evil[.]example');
  await vi.advanceTimersByTimeAsync(1400);
  expect(raw.querySelector('svg')).toBeTruthy();
});

it('announces a copied summary to screen readers', async () => {
  await press(cs.domainPanel!.querySelector('[data-vt-copy-summary]')!);
  const said = cs.domainPanel!.querySelector('[role="status"]')?.textContent;
  expect(said).toBe(cs.domainPanel!.querySelector('[data-vt-copy-summary]')!.textContent);
});

it('opens the indicator of this panel, not the last scanned one', async () => {
  vi.mocked(sendToBackground).mockResolvedValue({ ok: true });
  await press(cs.domainPanel!.querySelector('[data-vt-open-ui]')!);
  expect(sendToBackground).toHaveBeenLastCalledWith('OPEN_UI', { iocKind: 'domain', ioc: 'evil.example' });
});

it('offers another try only when a source failed', async () => {
  expect(cs.domainPanel!.querySelector('[data-vt-retry]')).toBeNull();
  const failed = { ok: true, ioc: 'evil.example', iocKind: 'domain', threatLevel: 'unknown', presentation: {
    ioc: 'evil.example', iocKind: 'domain', ok: true, cards: [{ id: 'vt', status: 'error', detail: null }],
  } } as NonNullable<typeof cs.panelLastScanResult>;
  renderPanelResult(cs.domainPanel!, 'evil.example', failed, 'domain');
  attachPanelHandlers('evil.example');
  cs.panelRescan = vi.fn();
  await press(cs.domainPanel!.querySelector('[data-vt-retry]')!);
  expect(cs.panelRescan).toHaveBeenCalledOnce();
});

it('never shows a stopped or expired source as clean', () => {
  const res = { ok: true, ioc: '1.2.3.4', iocKind: 'ip', threatLevel: 'unknown', presentation: {
    ioc: '1.2.3.4', iocKind: 'ip', ok: true, cards: [
      { id: 'vt', status: 'disabled', errorKey: 'errorVtKeyExpired', detail: null },
      { id: 'usom', status: 'skipped', errorKey: 'errorPeerStopped', detail: null },
    ],
  } } as NonNullable<typeof cs.panelLastScanResult>;
  renderPanelResult(cs.domainPanel!, '1.2.3.4', res, 'ip');
  const text = cs.domainPanel!.textContent;
  expect(text).toContain('Incomplete');
  expect(text).toContain('Not asked: saved key expired');
  expect(text).toContain('Stopped before an answer');
});
