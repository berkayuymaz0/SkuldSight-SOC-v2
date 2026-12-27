// Tarama sonuç kartı — hero, ilişki önizlemesi, sandbox/MITRE ve VT yeniden analiz akışı.

import { showScannedIoc } from '@/ui/popup/helpers/scan-form';
import { formatWhen } from '@/ui/popup/result/format-when';
import { defangIoc } from '@/core/ioc/defang';
import { t } from '@/i18n';
import { signatureStatusI18nKey } from '@/shared/summary';
import {
  dom,
  popupState,
} from '@/ui/popup/state';
import type { ScanResultPayload } from '@/ui/popup/state';
import {
  appendFragment,
  clearElement,
  collapseScanInput,
  hideError,
  markScanHadResult,
  sendToBackground,
  syncScanResultOpenClass,
} from '@/ui/popup/helpers';
import {
  needsPresentationSync,
  syncPresentationToRuntimePayload,
} from '@/shared/scan/presentation';
import { coverageGaps, hasFailedPeer } from '@/shared/scan/coverage';
import { hasAnyPendingPeer } from '@/shared/scan/peer-status';
import { mergePreservedPeersAfterVtReanalyze } from '@/shared/scan/merge-reanalyze-peers';
import { resolveVtDetails, resolveVtUiField } from '@/shared/scan/peer-slot-read';
import { syncResultFooterLinks } from './peer-footer';
import { noteScanned } from '@/ui/popup/scanned-iocs';
import { syncNoteBlock } from './note-block';
import { syncSiemMenu } from './siem-menu';
import {
  canVtReanalyze,
  renderEngineThreatBlock,
  renderHeroFromPayload,
  renderThreatDashboard,
  showVtReanalyzeStatus,
  buildResultLiveAnnounce,
} from './threat';
import { applyDominantPeerOpenPolicy } from './threat/peer-shell';
import { normalizeUiThreatLevel } from './threat/render-context-shared';
import { setUrlscanCompletedResultHandler } from './threat/render-urlscan';
import { mergeSubmittedUrlscanResult } from './threat/urlscan-result';
let pivotScanHandler: ((ioc: string) => void) | null = null;

/** İlişki önizlemesindeki IoC'ye tıklanınca tarama girişine yazılacak handler'ı kaydeder. */
export function setPivotScanHandler(handler: (ioc: string) => void): void {
  pivotScanHandler = handler;
}
/** Sonuç kartının kaydırılabilir üst ebeveyn konteynerini bulur. */
function getScrollContainer(el: HTMLElement | null): HTMLElement | null {
  let node = el?.parentElement ?? null;
  while (node && node !== document.body) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY;
    const scrollable = overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay';
    if (scrollable && node.scrollHeight > node.clientHeight + 1) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}
/** Sonuç kartını compact giriş modunda bile görünür kalacak şekilde kaydırır. */
function alignResultCardInScrollView(opts: { force?: boolean } = {}): void {
  if (!dom.resultWrap || dom.resultWrap.hidden) {
    return;
  }
  const scrollRoot =
    (dom.panelScan && dom.panelScan.scrollHeight > dom.panelScan.clientHeight + 1 ? dom.panelScan : null) ||
    getScrollContainer(dom.resultWrap);
  const anchor = dom.resultWrap;
  if (!scrollRoot) {
    (dom.resultCard || dom.resultWrap).scrollIntoView({ block: 'start', behavior: opts.force ? 'auto' : 'smooth' });
    return;
  }
  const rootRect = scrollRoot.getBoundingClientRect();
  const anchorRect = anchor.getBoundingClientRect();
  const paddingTop = 8;
  const belowLookupGap = 12;
  let desiredScrollTop = scrollRoot.scrollTop + (anchorRect.top - rootRect.top) - paddingTop;
  if (dom.inputSurfaceCard?.classList.contains('is-compact')) {
    const lookup =
      dom.btnScanInputExpand && !dom.btnScanInputExpand.hidden ? dom.btnScanInputExpand : dom.inputSurfaceCard;
    const lookupRect = lookup.getBoundingClientRect();
    const lookupVisible = lookupRect.bottom > rootRect.top + 2 && lookupRect.top < rootRect.bottom - 2;
    if (lookupVisible) {
      desiredScrollTop = scrollRoot.scrollTop + (anchorRect.top - lookupRect.bottom - belowLookupGap);
    }
  }
  const maxScroll = Math.max(0, scrollRoot.scrollHeight - scrollRoot.clientHeight);
  const nextTop = Math.max(0, Math.min(desiredScrollTop, maxScroll));
  if (!opts.force && Math.abs(scrollRoot.scrollTop - nextTop) < 3) {
    return;
  }
  scrollRoot.scrollTo({ top: nextTop, behavior: opts.force ? 'auto' : 'smooth' });
}
/** Tarama sonucu göründükten sonra kartı görünür alana kaydırır; compact modda gecikmeli çalışır. */
function scrollResultIntoView(opts: { force?: boolean } = {}): void {
  if (!dom.resultWrap || dom.resultWrap.hidden) {
    return;
  }
  if (popupState.scrollResultDelayTimer !== null) {
    window.clearTimeout(popupState.scrollResultDelayTimer);
    popupState.scrollResultDelayTimer = null;
  }
  const run = () => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => alignResultCardInScrollView(opts));
    });
  };
  const isCompact = dom.inputSurfaceCard?.classList.contains('is-compact');
  const UI_SCROLL_DELAY_MS = 260;
  if (isCompact && !opts.force) {
    popupState.scrollResultDelayTimer = window.setTimeout(run, UI_SCROLL_DELAY_MS);
    return;
  }
  if (isCompact && opts.force) {
    popupState.scrollResultDelayTimer = window.setTimeout(run, 40);
    return;
  }
  run();
}
/** VT ilişki önizlemesindeki IoC satırlarını pivot tarama düğmeleriyle listeler. */
function appendRelationshipListItems(
  listEl: HTMLUListElement,
  items: Array<{ label?: string; malicious?: number; suspicious?: number; iocKind?: string }> | undefined,
  onPivot: (label: string) => void,
): void {
  (items || []).forEach((item) => {
    const label = item?.label ? String(item.label) : '';
    if (!label) {
      return;
    }
    const li = document.createElement('li');
    li.className = 'result-extra-li result-rel-li';
    const mal = Number(item.malicious) || 0;
    const susp = Number(item.suspicious) || 0;
    if (mal > 0 || susp > 0) {
      li.classList.add(mal > 0 ? 'is-mal' : 'is-susp');
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'result-rel-pivot';
    btn.textContent = label;
    if (mal > 0 || susp > 0) {
      const malLabel = t('domainBadgeMalShort').charAt(0);
      const suspSuffix = susp > 0 ? ` ${t('domainBadgeSuspShort').charAt(0)}${susp}` : '';
      btn.textContent += ` (${malLabel}${mal}${suspSuffix})`;
    }
    btn.addEventListener('click', () => onPivot(label));
    li.appendChild(btn);
    listEl.appendChild(li);
  });
}
/** VirusTotal'te mevcut IoC için yeniden analiz isteği gönderir ve sonucu kartta günceller. */
export async function handleVtReanalyzeClick(): Promise<void> {
  const payload = popupState.lastResultPayload;
  if (!canVtReanalyze(payload) || dom.btnVtReanalyze?.getAttribute('aria-busy') === 'true') {
    return;
  }
  const sessionAtStart = popupState.scanSessionId;
  const iocAtStart = String(payload!.ioc || '');
  const iocKindAtStart = payload!.iocKind;
  if (dom.btnVtReanalyze) {
    dom.btnVtReanalyze.disabled = true;
    dom.btnVtReanalyze.setAttribute('aria-busy', 'true');
  }
  showVtReanalyzeStatus(t('vtReanalyzePending'), 'pending');
  try {
    const res = await sendToBackground<{
      ok?: boolean;
      scan?: ScanResultPayload;
      poll?: { ok?: boolean };
      errorKey?: string;
      errorVars?: Record<string, string | number>;
    }>('VT_REANALYZE', {
      iocKind: payload!.iocKind,
      ioc: payload!.ioc,
      vtObjectId: String(resolveVtUiField(payload!, 'vtObjectId') || ''),
      waitForCompletion: true,
    });
    const stillSameResult =
      sessionAtStart === popupState.scanSessionId &&
      popupState.lastResultPayload?.ioc === iocAtStart &&
      popupState.lastResultPayload?.iocKind === iocKindAtStart;
    if (!stillSameResult) {
      return;
    }
    if (res?.ok && res.scan?.ok) {
      // Yalnız VT yenilendi — diğer peer kartlarını koru.
      const merged = mergePreservedPeersAfterVtReanalyze(
        popupState.lastResultPayload as Record<string, unknown> | null,
        res.scan as Record<string, unknown>,
      ) as ScanResultPayload;
      renderResult(merged, { preserveScroll: true });
      showVtReanalyzeStatus(t('vtReanalyzeComplete'), 'success');
      return;
    }
    if (res?.ok && res.scan) {
      // Analysis finished but its report could not be read: the shown result stays.
      showVtReanalyzeStatus(t(res.scan.errorKey || 'errorVtReanalyzeFailed', res.scan.errorVars), 'error');
      return;
    }
    if (res?.ok && res.poll?.ok === false) {
      showVtReanalyzeStatus(t('vtReanalyzePollTimeout'), 'success');
      return;
    }
    if (res?.ok) {
      showVtReanalyzeStatus(t('vtReanalyzeQueued'), 'success');
      return;
    }
    const key = res?.errorKey || 'errorVtReanalyzeFailed';
    showVtReanalyzeStatus(t(key, res?.errorVars), 'error');
  } catch {
    if (
      sessionAtStart === popupState.scanSessionId &&
      popupState.lastResultPayload?.ioc === iocAtStart &&
      popupState.lastResultPayload?.iocKind === iocKindAtStart
    ) {
      showVtReanalyzeStatus(t('errorVtReanalyzeFailed'), 'error');
    }
  } finally {
    if (
      sessionAtStart === popupState.scanSessionId &&
      popupState.lastResultPayload?.ioc === iocAtStart &&
      popupState.lastResultPayload?.iocKind === iocKindAtStart &&
      dom.btnVtReanalyze
    ) {
      dom.btnVtReanalyze.disabled = false;
      dom.btnVtReanalyze.removeAttribute('aria-busy');
    }
  }
}
/** Offered where the shown answer is old or has a gap; a complete fresh one needs no second scan. */
function syncRescanButton(payload: ScanResultPayload): void {
  if (dom.btnRescan) {
    dom.btnRescan.hidden = hasAnyPendingPeer(payload) ||
      !(payload.savedAt || hasFailedPeer(payload) || coverageGaps(payload).stopped.length);
  }
}
/** Tek IoC tarama sonucunu hero, tehdit paneli, ilişki ve detay bloklarıyla çizer. */
export function renderResult(payload: ScanResultPayload, opts: { preserveScroll?: boolean } = {}): void {
  hideError();
  const runtime = payload as unknown as Record<string, unknown>;
  if (needsPresentationSync(runtime) && payload.presentation) {
    syncPresentationToRuntimePayload(runtime, payload.presentation);
  }
  popupState.lastResultPayload = payload;
  setUrlscanCompletedResultHandler((result) => {
    const current = popupState.lastResultPayload;
    if (current) renderResult(mergeSubmittedUrlscanResult(current, result), { preserveScroll: true });
  });
  if (dom.resultWrap) {
    dom.resultWrap.hidden = false;
  }
  if (dom.resultCard) {
    dom.resultCard.hidden = false;
  }
  syncScanResultOpenClass();
  if (payload.ioc && !popupState.inputHasDraft) {
    showScannedIoc(payload.ioc);
  }
  markScanHadResult();
  collapseScanInput();
  dom.resultCard?.setAttribute('data-level', normalizeUiThreatLevel(payload.threatLevel));
  if (dom.resultKind) {
    dom.resultKind.textContent = (payload.iocKind || '').toUpperCase();
  }
  if (dom.btnCopyIocSafe) {
    // Hashes and bare IPv6 have nothing to make unclickable.
    dom.btnCopyIocSafe.hidden =
      !payload.ioc || defangIoc(payload.ioc, payload.iocKind ?? '') === payload.ioc;
  }
  syncRescanButton(payload);
  noteScanned(payload);
  syncNoteBlock(payload);
  syncSiemMenu(payload);
  renderHeroFromPayload(payload);
  renderThreatDashboard(payload);
  renderEngineThreatBlock(payload);

  if (dom.resultRelBlock && dom.resultRelError && dom.resultRelList) {
    const rp = resolveVtUiField<ScanResultPayload['relationshipPreview']>(
      payload,
      'relationshipPreview',
    );
    const rp2 = resolveVtUiField<ScanResultPayload['relationshipPreviewSecondary']>(
      payload,
      'relationshipPreviewSecondary',
    );
    let anyRel = false;
    clearElement(dom.resultRelList);
    dom.resultRelError.hidden = true;
    dom.resultRelError.textContent = '';
    if (dom.resultRelCaption) dom.resultRelCaption.textContent = '';
    const pivot = (label: string) => {
      if (dom.input && label) {
        dom.input.value = label;
        hideError();
        pivotScanHandler?.(label);
      }
    };
    if (rp && (rp.error || (Array.isArray(rp.items) && rp.items.length > 0))) {
      dom.resultRelBlock.hidden = false;
      anyRel = true;
      if (dom.resultRelCaption) {
        const relKey = `relPreview_${String(rp.relationship || 'unknown').replace(/[^a-z0-9_]/gi, '_')}`;
        let capText = t(relKey);
        if (capText === relKey) {
          capText = String(rp.relationship || '');
        }
        if (rp.count != null && !Number.isNaN(Number(rp.count))) {
          capText += ` — ${t('relationshipTotalKnown', { n: rp.count })}`;
        }
        dom.resultRelCaption.textContent = capText;
      }
      if (rp.error) {
        dom.resultRelError.hidden = false;
        dom.resultRelError.textContent = rp.errorKey
          ? t(rp.errorKey, rp.errorVars)
          : t('relationshipPreviewError', { rel: rp.relationship || '', msg: String(rp.error).slice(0, 400) });
      } else {
        dom.resultRelError.hidden = true;
        dom.resultRelError.textContent = '';
      }
      appendRelationshipListItems(dom.resultRelList, rp.items, pivot);
    }
    if (rp2 && (rp2.error || (Array.isArray(rp2.items) && rp2.items.length > 0))) {
      dom.resultRelBlock.hidden = false;
      anyRel = true;
      if (rp2.error) {
        const secondary = rp2.errorKey
          ? t(rp2.errorKey, rp2.errorVars)
          : t('relationshipPreviewError', {
              rel: rp2.relationship || '',
              msg: String(rp2.error).slice(0, 400),
            });
        if (dom.resultRelError.textContent) {
          dom.resultRelError.hidden = false;
          dom.resultRelError.textContent = `${dom.resultRelError.textContent} · ${secondary}`;
        } else {
          dom.resultRelError.hidden = false;
          dom.resultRelError.textContent = secondary;
        }
      }
      const hdr = document.createElement('li');
      hdr.className = 'result-extra-section-title';
      const relKey2 = `relPreview_${String(rp2.relationship || 'unknown').replace(/[^a-z0-9_]/gi, '_')}`;
      let cap2 = t(relKey2);
      if (cap2 === relKey2) {
        cap2 = String(rp2.relationship || '');
      }
      hdr.textContent = cap2;
      dom.resultRelList.appendChild(hdr);
      appendRelationshipListItems(dom.resultRelList, rp2.items, pivot);
    }
    if (!anyRel) {
      dom.resultRelBlock.hidden = true;
      dom.resultRelError.hidden = true;
      if (dom.resultRelCaption) {
        dom.resultRelCaption.textContent = '';
      }
    }
  }

  if (dom.resultSandboxBlock && dom.resultSandboxList) {
    const sand = resolveVtUiField<ScanResultPayload['sandboxVerdicts']>(
      payload,
      'sandboxVerdicts',
    );
    if (Array.isArray(sand) && sand.length > 0) {
      dom.resultSandboxDetails && (dom.resultSandboxDetails.hidden = false);
      dom.resultSandboxBlock.hidden = false;
      clearElement(dom.resultSandboxList);
      sand.forEach((row) => {
        const li = document.createElement('li');
        li.className = `result-extra-li${row.category === 'malicious' ? ' is-mal' : row.category === 'suspicious' ? ' is-susp' : ''}`;
        let line = row.name || '';
        if (row.category) line += ` · ${row.category}`;
        if (row.confidence != null && Number.isFinite(row.confidence)) line += ` (${row.confidence}%)`;
        if (row.malwareNames?.length) {
          line += ` — ${t('sandboxMalwareNames', { names: row.malwareNames.join(', ') })}`;
        }
        li.textContent = line;
        dom.resultSandboxList!.appendChild(li);
      });
    } else {
      if (dom.resultSandboxDetails) dom.resultSandboxDetails.hidden = true;
      dom.resultSandboxBlock.hidden = true;
      clearElement(dom.resultSandboxList);
    }
  }

  if (dom.resultMitreBlock && dom.resultMitreError && dom.resultMitreMeta && dom.resultMitreList) {
    const mt = resolveVtUiField<ScanResultPayload['mitreTechniques']>(payload, 'mitreTechniques');
    if (mt && (mt.error || (Array.isArray(mt.ids) && mt.ids.length > 0))) {
      dom.resultMitreBlock.hidden = false;
      if (mt.error) {
        dom.resultMitreError.hidden = false;
        dom.resultMitreError.textContent = t('mitreError', { msg: String(mt.error).slice(0, 400) });
        dom.resultMitreMeta.textContent = '';
        clearElement(dom.resultMitreList);
      } else {
        dom.resultMitreError.hidden = true;
        dom.resultMitreError.textContent = '';
        dom.resultMitreMeta.textContent =
          mt.source === 'object'
            ? t('mitreObjectCount', { n: mt.ids!.length })
            : t('mitreSandboxCount', { n: mt.sandboxCount || 0 });
        clearElement(dom.resultMitreList);
        appendFragment(
          dom.resultMitreList,
          mt.ids!.map((id) => {
            const li = document.createElement('li');
            li.className = 'mitre-id';
            li.textContent = id;
            return li;
          }),
        );
      }
    } else {
      dom.resultMitreBlock.hidden = true;
      dom.resultMitreError.hidden = true;
      dom.resultMitreMeta.textContent = '';
      clearElement(dom.resultMitreList);
    }
  }

  if (dom.resultDetailsEl && dom.resultDetailsBlock) {
    const rows = resolveVtDetails(payload);
    clearElement(dom.resultDetailsEl);
    if (!Array.isArray(rows) || rows.length === 0) {
      dom.resultDetailsBlock.hidden = true;
    } else {
      dom.resultDetailsBlock.hidden = false;
      appendFragment(
        dom.resultDetailsEl,
        rows.map((row) => {
          const wrap = document.createElement('div');
          wrap.className = 'detail-row';
          const lab = document.createElement('span');
          lab.className = 'detail-label';
          lab.textContent = t(row.id);
          const val = document.createElement('span');
          val.className = 'detail-value';
          if (row.id === 'detailSignatureStatus') {
            const st = row.value;
            val.textContent =
              st === 'valid' || st === 'invalid' || st === 'unknown'
                ? t(signatureStatusI18nKey(st))
                : row.value;
          } else {
            val.textContent = formatWhen(row.value);
          }
          wrap.appendChild(lab);
          wrap.appendChild(val);
          return wrap;
        }),
      );
    }
  }

  syncResultFooterLinks(payload);

  const syncDeepOpen = (
    details: HTMLDetailsElement | null | undefined,
    blockHidden: boolean,
    openOpts?: { defaultOpen?: boolean },
  ): void => {
    if (!details) {
      return;
    }
    const wasHidden = details.hidden;
    const wasOpen = details.open;
    details.hidden = blockHidden;
    if (blockHidden) {
      details.open = false;
    } else if (wasHidden && openOpts?.defaultOpen) {
      details.open = true;
    } else {
      details.open = wasOpen;
    }
  };

  syncDeepOpen(dom.resultEngineDetails, !!(dom.resultEngineBlock?.hidden));
  syncDeepOpen(dom.resultRelDetails, !!(dom.resultRelBlock?.hidden));
  syncDeepOpen(dom.resultMitreDetails, !!(dom.resultMitreBlock?.hidden));
  syncDeepOpen(dom.resultSandboxDetails, !!(dom.resultSandboxBlock?.hidden));
  syncDeepOpen(dom.resultDetailsCollapsible, !!(dom.resultDetailsBlock?.hidden), {
    defaultOpen: true,
  });

  applyDominantPeerOpenPolicy(payload);

  if (dom.resultLiveAnnounce) {
    dom.resultLiveAnnounce.textContent = '';
    requestAnimationFrame(() => {
      if (dom.resultLiveAnnounce) {
        dom.resultLiveAnnounce.textContent = buildResultLiveAnnounce(payload);
      }
    });
  }
  if (opts.preserveScroll !== true) {
    scrollResultIntoView({ force: true });
  }
}
