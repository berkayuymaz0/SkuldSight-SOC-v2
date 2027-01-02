// Hangi bildirimlerin geleceğini seçen kutular. Sunucu tek eşik aldığı için seviye kutuları birbirine bağlıdır.

import { t } from '@/i18n';
import type { VulnLevel, VulnPrefs } from '@/shared/vulns';

import { el, ladder } from './dom';

type Choice = Pick<VulnPrefs, 'minLevel' | 'trending'>;

const LEVELS = [[3, 'vulnNotifyLevel3'], [2, 'vulnNotifyLevel2'], [1, 'vulnNotifyLevel1']] as const;

/** E1 includes E2 and E3; without E3 there are no notifications at all. */
function toggleLevel(choice: Choice, level: 1 | 2 | 3, on: boolean): Choice {
  if (on) return { ...choice, minLevel: level };
  const minLevel = (level === 3 ? 0 : level + 1) as VulnLevel;
  return { minLevel, trending: choice.trending && minLevel > 0 };
}

export function renderChoices(initial: Choice, onChange: (choice: Choice) => void): HTMLElement {
  let choice: Choice = { minLevel: initial.minLevel, trending: initial.trending };
  const boxes = LEVELS.map(([level, key]) => {
    const input = checkbox((on) => { choice = toggleLevel(choice, level, on); });
    return { level, input, row: el('label', 'vuln-choice', input, el('span', '', t(key)), ladder(level)) };
  });
  const trending = checkbox((on) => { choice = { ...choice, trending: on }; });

  function checkbox(apply: (on: boolean) => void): HTMLInputElement {
    const input = el('input');
    input.type = 'checkbox';
    input.addEventListener('change', () => {
      apply(input.checked);
      sync();
      onChange(choice);
    });
    return input;
  }
  function sync(): void {
    for (const { level, input } of boxes) input.checked = choice.minLevel > 0 && level >= choice.minLevel;
    trending.checked = choice.trending;
    trending.disabled = choice.minLevel === 0;
  }
  sync();
  const legend = el('legend', 'vuln-choices-title', t('vulnSetupNotifyFor'));
  return el('fieldset', 'vuln-choices', legend,
    el('div', 'vuln-card', ...boxes.map(({ row }) => row), el('label', 'vuln-choice', trending, el('span', '', t('vulnNotifyTrending')))));
}
