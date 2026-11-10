// Sonuç kartı hero bölümü ve VT motor/tehdit bağlamı listeleri.

import { t } from '@/i18n';

import { resolveSignatureState } from '@/shared/summary';
import { resolveVtUiField } from '@/shared/scan/peer-slot-read';

import { dom } from '@/ui/popup/state';
import type { ScanResultPayload } from '@/ui/popup/state';
import { appendFragment, clearElement } from '@/ui/popup/helpers';

import { severityChipLabel, vtSeverityToUiLevel } from './render-context-shared';

function suggestedLabelInHero(hero: ScanResultPayload['hero']): boolean {
  const chips = hero?.chips;
  return Array.isArray(chips) && chips.some((c) => c?.type === 'label' && c.value);
}

function threatContextHasExtraContent(
  tc: ScanResultPayload['threatContext'],
  hero: ScanResultPayload['hero'],
  extendedThreatLabels: boolean,
): boolean {
  if (!tc || typeof tc !== 'object') {
    return false;
  }
  const hasLabel = !!(tc.suggestedLabel && String(tc.suggestedLabel).trim()) && !suggestedLabelInHero(hero);
  const hasLists =
    (tc.popularNames && tc.popularNames.length > 0) ||
    (tc.popularCategories && tc.popularCategories.length > 0) ||
    (extendedThreatLabels && tc.distinctLabels && tc.distinctLabels.length > 0);
  return hasLabel || !!hasLists;
}

/** Sonuç kartı hero bölümünü IoC, alt satır, itibar ve chip'lerle doldurur. */
export function renderHeroFromPayload(payload: ScanResultPayload): void {
  const hero = resolveVtUiField<NonNullable<ScanResultPayload['hero']>>(payload, 'hero') || {};
  if (dom.resultIoc) {
    const fullIoc = payload.ioc || hero.iocDisplay || '';
    dom.resultIoc.textContent = fullIoc;
    if (fullIoc.length > 80) {
      dom.resultIoc.title = fullIoc;
    } else {
      dom.resultIoc.removeAttribute('title');
    }
    if (payload.iocKind) {
      dom.resultIoc.setAttribute('data-ioc-kind', payload.iocKind);
    }
  }
  if (dom.resultHeroSubline) {
    if (hero.subtitle) {
      dom.resultHeroSubline.hidden = false;
      dom.resultHeroSubline.textContent = hero.subtitle;
    } else {
      dom.resultHeroSubline.hidden = true;
      dom.resultHeroSubline.textContent = '';
    }
  }
  let repVal = '';
  const reputation = resolveVtUiField(payload, 'reputation');
  if (reputation !== undefined && reputation !== null && reputation !== '') {
    repVal = String(reputation);
  }
  const chips = Array.isArray(hero.chips) ? hero.chips : [];
  chips.forEach((c) => {
    if (c?.type === 'reputation' && c.value) {
      repVal = String(c.value);
    }
  });
  if (dom.resultReputation) {
    const rn = repVal !== '' ? Number(repVal) : NaN;
    const showRep = repVal !== '' && !(Number.isFinite(rn) && rn === 0);
    if (showRep) {
      dom.resultReputation.hidden = false;
      dom.resultReputation.textContent = t('heroReputation', { n: repVal });
      let cls = 'result-reputation';
      if (Number.isFinite(rn) && rn < 0) cls += ' is-rep-neg';
      else if (Number.isFinite(rn) && rn > 0) cls += ' is-rep-pos';
      else cls += ' is-rep-neu';
      dom.resultReputation.className = cls;
    } else {
      dom.resultReputation.hidden = true;
      dom.resultReputation.textContent = '';
    }
  }
  const tagChips = Array.isArray(hero.tagChips) ? hero.tagChips : [];
  if (dom.resultHeroTags) {
    clearElement(dom.resultHeroTags);
    if (tagChips.length) {
      dom.resultHeroTags.hidden = false;
      const shown = tagChips.slice(0, 3);
      const overflow = tagChips.length - shown.length;
      const nodes = shown.map((c) => {
        const el = document.createElement('span');
        const tone = c?.tone ? String(c.tone) : 'neutral';
        el.className = `result-hero-chip is-tag is-tag-${tone}`;
        el.textContent = c?.value ? String(c.value) : '';
        return el;
      });
      if (overflow > 0) {
        const more = document.createElement('span');
        more.className = 'result-hero-chip is-tag is-tag-neutral';
        more.textContent = `+${overflow}`;
        nodes.push(more);
      }
      appendFragment(dom.resultHeroTags, nodes);
    } else {
      dom.resultHeroTags.hidden = true;
    }
  }
  if (dom.resultHeroChips) {
    clearElement(dom.resultHeroChips);
    const visible = chips
      .filter(
        (c) =>
          c &&
          (c.type === 'signature' || c.type === 'severity') &&
          (c.value || c.type === 'signature' || c.type === 'severity'),
      )
      .slice(0, 2);
    if (visible.length) {
      dom.resultHeroChips.hidden = false;
      appendFragment(
        dom.resultHeroChips,
        visible.map((c) => {
          const el = document.createElement('span');
          el.className = `result-hero-chip is-${String(c.type || 'misc')}`;
          if (c.type === 'signature') {
            const st = c.state || resolveSignatureState({ verified: c.value });
            el.textContent = st === 'valid' ? t('heroSignatureVerified') : t('heroSignatureUnverified');
            el.className += st === 'valid' ? ' is-sig-valid' : ' is-sig-invalid';
          } else if (c.type === 'severity') {
            const raw = String(c.level || c.value || '');
            el.textContent = severityChipLabel(raw);
            el.className += ` is-severity is-sev-${vtSeverityToUiLevel(raw)}`;
          } else {
            el.textContent = String(c.value);
          }
          return el;
        }),
      );
    } else {
      dom.resultHeroChips.hidden = true;
    }
  }
}

/** VT tehdit bağlamı listelerini ve motor bazlı tespit dağılımını çizer. */
export function renderEngineThreatBlock(payload: ScanResultPayload): void {
  if (!dom.resultEngineBlock || !dom.resultEngineSummary || !dom.resultEngineList) {
    return;
  }
  const hero = resolveVtUiField<ScanResultPayload['hero']>(payload, 'hero');
  const tc = resolveVtUiField<ScanResultPayload['threatContext']>(payload, 'threatContext');
  const eb = resolveVtUiField<ScanResultPayload['engineBreakdown']>(payload, 'engineBreakdown');
  const extendedThreatLabels = !!resolveVtUiField(payload, 'extendedThreatLabels');
  const hasTc = tc && threatContextHasExtraContent(tc, hero, extendedThreatLabels);
  const hasEb = eb && Array.isArray(eb.engines) && eb.engines.length > 0;
    if (hasTc || hasEb) {
    dom.resultEngineBlock.hidden = false;
    clearElement(dom.resultEngineSummary);
    clearElement(dom.resultEngineList);
    const addSection = (titleKey: string, rows: unknown[], formatter: (row: unknown) => string) => {
      if (!rows.length) {
        return;
      }
      const hdr = document.createElement('li');
      hdr.className = 'result-extra-section-title';
      hdr.textContent = t(titleKey);
      dom.resultEngineList!.appendChild(hdr);
      rows.forEach((row) => {
        const li = document.createElement('li');
        li.className = 'result-extra-li';
        li.textContent = formatter(row);
        dom.resultEngineList!.appendChild(li);
      });
    };
    if (hasTc && tc) {
      const labelsHdr = document.createElement('li');
      labelsHdr.className = 'result-extra-section-title';
      labelsHdr.textContent = t('threatLabelsHeading');
      dom.resultEngineList!.appendChild(labelsHdr);
      if (tc.suggestedLabel && !suggestedLabelInHero(hero)) {
        const sug = document.createElement('div');
        sug.className = 'threat-suggested';
        sug.textContent = tc.suggestedLabel;
        dom.resultEngineSummary!.appendChild(sug);
      }
      addSection('threatPopularNamesHeading', tc.popularNames || [], (it) => {
        const row = it as { value: string; count?: number };
        const c = Number(row.count) || 0;
        return row.value + (c > 1 ? ` (${c}×)` : '');
      });
      addSection('threatPopularCategoriesHeading', tc.popularCategories || [], (it) => {
        const row = it as { value: string; count?: number };
        const c = Number(row.count) || 0;
        return row.value + (c > 1 ? ` (${c}×)` : '');
      });
      if (extendedThreatLabels) {
        addSection('threatDistinctLabelsHeading', tc.distinctLabels || [], (it) => {
          const row = it as { label: string; count?: number };
          const c = Number(row.count) || 0;
          return row.label + (c > 1 ? ` (${c}×)` : '');
        });
      }
    }
    if (hasEb && eb?.engines) {
      const hdr = document.createElement('li');
      hdr.className = 'result-extra-section-title';
      hdr.textContent = t('detectingEnginesHeading');
      dom.resultEngineList!.appendChild(hdr);
      eb.engines.forEach((row) => {
        const li = document.createElement('li');
        const cat = row.category || '';
        li.className = `result-extra-li${cat === 'malicious' ? ' is-mal' : cat === 'suspicious' ? ' is-susp' : ''}`;
        const name = document.createElement('span');
        name.className = 'result-extra-engine';
        name.textContent = row.engine || '';
        const res = document.createElement('span');
        res.className = 'result-extra-result';
        res.textContent = row.result ? String(row.result) : '';
        li.appendChild(name);
        li.appendChild(res);
        dom.resultEngineList!.appendChild(li);
      });
    }
  } else {
    dom.resultEngineBlock.hidden = true;
    clearElement(dom.resultEngineSummary);
    clearElement(dom.resultEngineList);
  }
}
