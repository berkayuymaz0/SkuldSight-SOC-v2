// Sayfa içi panelde analist notu (salt okunur). Yalnız açık IoC'nin kaydı istenir.

import { ct } from '@/content/page-ioc';
import { sendToBackground } from '@/content/send-to-background';
import { tagLabel, type Annotation } from '@/shared/annotations';

let shown: { session: number; annotation: Annotation | null } | null = null;

function draw(panel: HTMLElement): void {
  panel.querySelector('.vt-panel-note')?.remove();
  const annotation = shown?.annotation;
  if (!annotation) {
    return;
  }
  const line = document.createElement('div');
  line.className = 'vt-panel-note';
  for (const tag of annotation.tags) {
    const chip = document.createElement('span');
    chip.className = 'vt-panel-note-tag';
    chip.textContent = tagLabel(tag, ct);
    line.append(chip);
  }
  if (annotation.note) {
    const text = document.createElement('p');
    text.className = 'vt-panel-note-text';
    text.textContent = annotation.note;
    line.append(text);
  }
  // The facts line (kind, dates) belongs to the indicator, so the note goes below it.
  (panel.querySelector('.vt-panel-facts') ?? panel.querySelector('.vt-panel-ioc-row'))?.after(line);
}

/**
 * Adds the note under the indicator. `session` changes with every opening, so a note is
 * asked for once per opening and redraws of the same panel reuse it.
 */
export function showPanelNote(
  panel: HTMLElement,
  target: { iocKind: string; ioc: string },
  session: number,
  isCurrent: () => boolean,
): void {
  if (shown?.session === session) {
    draw(panel);
    return;
  }
  shown = { session, annotation: null };
  void sendToBackground<{ ok?: boolean; annotation?: Annotation | null } | undefined>('GET_ANNOTATION', target)
    .then((res) => {
      if (shown?.session === session && isCurrent()) {
        shown.annotation = res?.ok ? (res.annotation ?? null) : null;
        draw(panel);
      }
    })
    // The note is an extra: without it the scan result still stands.
    .catch(() => undefined);
}
