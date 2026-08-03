import { createRoot, type Root } from 'react-dom/client';

import { App } from './App';
import './dashboard.css';

let root: Root | null = null;

/** Options analytics paneline React dashboard island'ını mount eder. */
export function mountDashboard(container: HTMLElement | null): void {
  if (!container) return;
  if (root) {
    root.render(<App />);
    return;
  }
  root = createRoot(container);
  root.render(<App />);
}
