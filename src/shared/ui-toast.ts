export type UiToastOptions = {
  message: string;
  duration?: number;
  inline?: boolean;
  element?: HTMLElement | null;
  textElement?: HTMLElement | null;
  onShow?: (root: HTMLElement) => void;
  onHide?: (root: HTMLElement) => void;
};

type ToastController = {
  hideTimerId: number;
  fadeTimerId: number;
};

const controllers = new WeakMap<HTMLElement, ToastController>();

function clearToastTimers(root: HTMLElement): void {
  const state = controllers.get(root);
  if (!state) {
    return;
  }
  if (state.hideTimerId) {
    window.clearTimeout(state.hideTimerId);
  }
  if (state.fadeTimerId) {
    window.clearTimeout(state.fadeTimerId);
  }
  controllers.delete(root);
}

/** Popup inline veya options fixed toast için ortak gösterim API'si. */
export function showUiToast(opts: UiToastOptions): void {
  const root = opts.element;
  if (!root) {
    return;
  }
  const textEl = opts.textElement ?? root;
  textEl.textContent = opts.message || '';
  root.hidden = false;
  clearToastTimers(root);

  if (opts.inline) {
    root.classList.add('toast--inline', 'visible');
    opts.onShow?.(root);
    const duration = opts.duration ?? 2200;
    if (duration > 0) {
      const fadeTimerId = window.setTimeout(() => {
        root.classList.remove('visible');
        const hideTimerId = window.setTimeout(() => {
          root.hidden = true;
          opts.onHide?.(root);
          controllers.delete(root);
        }, 180);
        controllers.set(root, { hideTimerId, fadeTimerId: 0 });
      }, duration);
      controllers.set(root, { hideTimerId: 0, fadeTimerId });
    }
    return;
  }

  requestAnimationFrame(() => {
    root.classList.add('visible');
    opts.onShow?.(root);
  });
  const duration = opts.duration ?? 2200;
  const fadeTimerId = window.setTimeout(() => {
    root.classList.remove('visible');
    const hideTimerId = window.setTimeout(() => {
      root.hidden = true;
      opts.onHide?.(root);
      controllers.delete(root);
    }, 180);
    controllers.set(root, { hideTimerId, fadeTimerId: 0 });
  }, duration);
  controllers.set(root, { hideTimerId: 0, fadeTimerId });
}
