// USOM uyarı feed'i — liste render, detay yükleme ve yenileme.

import { t } from '@/i18n';
import { createCopyIcon } from '@/shared/ui-icons';
import { usomItemKey } from '@/shared/feeds/usom-key';

import { dom, popupState, type FeedPayload } from '@/ui/popup/state';

import {
  appendFragment,
  clearElement,
  copyToClipboard,
  sendToBackground,
  showCopyToast,
} from '@/ui/popup/ui-helpers';

import { formatNewsDate, setUsomStatus } from './shared';

const USOM_DETAIL_CACHE_MAX = 50;

/** USOM detay önbelleğine LRU sınırıyla kayıt yazar. */
function setUsomDetailCache(key: string, item: Record<string, unknown>): void {
  if (!key) {
    return;
  }
  if (popupState.usomDetailCache[key]) {
    delete popupState.usomDetailCache[key];
  }
  popupState.usomDetailCache[key] = item;
  const keys = Object.keys(popupState.usomDetailCache);
  while (keys.length > USOM_DETAIL_CACHE_MAX) {
    delete popupState.usomDetailCache[keys[0]!];
    keys.shift();
  }
}

/** Genişletilmiş satırın CSS seçicisi için anahtarı kaçışlar. */
function usomRowSelector(key: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return `[data-usom-key="${CSS.escape(key)}"]`;
  }
  return `[data-usom-key="${key.replace(/"/g, '\\"')}"]`;
}

/** Yalnızca genişletilmiş USOM satırının görünümünü günceller. */
function collapseExpandedUsomRow(): void {
  if (!popupState.expandedUsomKey || !dom.usomList) {
    return;
  }
  const prev = dom.usomList.querySelector(usomRowSelector(popupState.expandedUsomKey));
  if (prev) {
    prev.classList.remove('is-expanded');
    const prevDetail = prev.querySelector('.usom-item-detail');
    if (prevDetail instanceof HTMLElement) {
      prevDetail.hidden = true;
    }
  }
}
/** USOM açıklama HTML'ini güvenli alt küme etiketlerine indirger; dış linkleri noopener ile açar. */
function sanitizeUsomHtml(rawHtml: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(String(rawHtml || ''), 'text/html');
  const allowed: Record<string, boolean> = {
    P: true,
    BR: true,
    A: true,
    UL: true,
    OL: true,
    LI: true,
    STRONG: true,
    B: true,
    EM: true,
    I: true,
    H3: true,
    H4: true,
  };
  function walk(node: Node): void {
    const children = Array.from(node.childNodes || []);
    children.forEach((child) => {
      if (child.nodeType !== Node.ELEMENT_NODE) {
        return;
      }
      const el = child as HTMLElement;
      if (!allowed[el.tagName]) {
        const text = doc.createTextNode(el.textContent || '');
        el.replaceWith(text);
        return;
      }
      Array.from(el.attributes || []).forEach((attr) => {
        const name = String(attr.name || '').toLowerCase();
        if (el.tagName === 'A' && name === 'href') {
          const href = String(attr.value || '').trim();
          if (/^https?:\/\//i.test(href)) {
            el.setAttribute('target', '_blank');
            el.setAttribute('rel', 'noopener noreferrer');
          } else {
            el.removeAttribute('href');
          }
          return;
        }
        el.removeAttribute(attr.name);
      });
      walk(el);
    });
  }
  walk(doc.body);
  return doc.body.innerHTML;
}
/** Haber linkini yalnızca http(s) protokolüne izin vererek normalize eder. */
function normalizeExternalHttpUrl(rawUrl: string): string {
  const href = String(rawUrl || '').trim();
  if (!href) {
    return '#';
  }
  try {
    const parsed = new URL(href);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    /* ignore */
  }
  return '#';
}
/** USOM HTML gövdesini panoya kopyalanabilir düz metne çevirir. */
function usomHtmlToPlainText(rawHtml: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(String(rawHtml || ''), 'text/html');
  return String((doc.body && doc.body.textContent) || '')
    .replace(/\s+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
/** Genişletilmiş USOM satırının detay gövdesini ve kopyala düğmesini doldurur. */
function fillUsomItemDetail(detailNode: HTMLElement, item: Record<string, unknown>): void {
  detailNode.innerHTML = '';
  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'usom-copy-btn';
  copyBtn.appendChild(createCopyIcon());
  copyBtn.title = t('usomCopyAlert');
  copyBtn.setAttribute('aria-label', t('usomCopyAlert'));
  copyBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const title = item?.title ? String(item.title) : '';
    const date = item?.date ? String(item.date) : '';
    const tags = item && Array.isArray(item.tags) && item.tags.length ? item.tags.join(', ') : '';
    const body = usomHtmlToPlainText(item?.desc ? String(item.desc) : '');
    const fullText = [
      title ? `${t('usomCopyTitle')} ${title}` : '',
      date ? `${t('usomCopyDate')} ${date}` : '',
      tags ? `${t('usomCopyTags')} ${tags}` : '',
      body,
    ]
      .filter(Boolean)
      .join('\n\n');
    void copyToClipboard(fullText)
      .then(() => showCopyToast(t('usomCopyDone')))
      .catch(() => showCopyToast(t('usomErrorLoad')));
  });

  const body = document.createElement('div');
  body.className = 'usom-item-detail-body';
  body.innerHTML = sanitizeUsomHtml(item?.desc ? String(item.desc) : '');
  detailNode.appendChild(copyBtn);
  detailNode.appendChild(body);
}
/** Önbellekte varsa USOM detayını gösterir; yoksa background'dan tam metni ister. */
function loadUsomDetailInto(item: Record<string, unknown>, detailNode: HTMLElement): void {
  if (!item || !detailNode) {
    return;
  }
  const key = usomItemKey(item);
  if (key && popupState.usomDetailCache[key]) {
    fillUsomItemDetail(detailNode, popupState.usomDetailCache[key]!);
    return;
  }
  fillUsomItemDetail(detailNode, item);
  void sendToBackground<{ ok?: boolean; item?: Record<string, unknown> }>('GET_USOM_DETAIL', {
    id: item.id as number | undefined,
    slug: item.slug as string | undefined,
  })
    .then((res) => {
      if (!res?.ok || !res.item) {
        setUsomStatus(t('usomErrorLoad'), true);
        return;
      }
      if (key) {
        setUsomDetailCache(key, res.item);
      }
      if (!detailNode.isConnected || (key && popupState.expandedUsomKey !== key)) {
        return;
      }
      fillUsomItemDetail(detailNode, res.item);
    })
    .catch(() => setUsomStatus(t('usomErrorLoad'), true));
}
/** USOM uyarı listesini arama filtresi ve genişletilebilir satırlarla çizer. */
export function renderUsom(payload: FeedPayload | null): void {
  if (!dom.usomList || !dom.usomEmpty || !dom.usomUpdatedAt) {
    return;
  }
  popupState.lastUsomPayload = payload;
  const allItems = payload && Array.isArray(payload.items) ? payload.items : [];
  const q = popupState.usomSearchValue.trim().toLowerCase();
  const items = (allItems as Array<Record<string, unknown>>).filter((item) => {
    if (!q) {
      return true;
    }
    const title = String(item?.title ?? '').toLowerCase();
    const tags = Array.isArray(item?.tags) ? item.tags.join(' ').toLowerCase() : '';
    return title.includes(q) || tags.includes(q);
  });

  if (popupState.expandedUsomKey) {
    const stillVisible = items.some((item) => usomItemKey(item) === popupState.expandedUsomKey);
    if (!stillVisible) {
      popupState.expandedUsomKey = '';
    }
  }

  clearElement(dom.usomList);
  if (!items.length) {
    dom.usomEmpty.hidden = false;
    popupState.expandedUsomKey = '';
  } else {
    dom.usomEmpty.hidden = true;
    const rows: HTMLLIElement[] = [];
    items.forEach((item) => {
      const key = usomItemKey(item);
      const li = document.createElement('li');
      li.className = 'usom-item';
      if (key) {
        li.setAttribute('data-usom-key', key);
      }
      const title = document.createElement('p');
      title.className = 'usom-item-title';
      title.textContent = String(item.title || '');
      const meta = document.createElement('p');
      meta.className = 'usom-item-meta';
      meta.textContent = [
        formatNewsDate(item.date),
        (Array.isArray(item.tags) ? item.tags : []).slice(0, 3).join(', '),
      ]
        .filter(Boolean)
        .join(' · ');
      const detail = document.createElement('div');
      detail.className = 'usom-item-detail';
      detail.hidden = true;
      li.appendChild(title);
      li.appendChild(meta);
      li.appendChild(detail);
      if (popupState.expandedUsomKey && popupState.expandedUsomKey === key) {
        li.classList.add('is-expanded');
        detail.hidden = false;
        loadUsomDetailInto(item, detail);
      }
      li.addEventListener('click', () => {
        const isExpanded = !detail.hidden;
        if (isExpanded) {
          detail.hidden = true;
          li.classList.remove('is-expanded');
          if (popupState.expandedUsomKey === key) {
            popupState.expandedUsomKey = '';
          }
          return;
        }
        collapseExpandedUsomRow();
        popupState.expandedUsomKey = key;
        li.classList.add('is-expanded');
        detail.hidden = false;
        loadUsomDetailInto(item, detail);
      });
      rows.push(li);
    });
    appendFragment(dom.usomList, rows);
  }

  if (payload?.fetchedAt) {
    dom.usomUpdatedAt.textContent = t('usomUpdatedAt', { time: formatNewsDate(payload.fetchedAt) });
  } else {
    dom.usomUpdatedAt.textContent = '';
  }
  if (payload?.warning && (payload.cached || payload.stale)) {
    setUsomStatus(t('usomUsingCache'), false);
  } else {
    setUsomStatus('', false);
  }
}
/** Background'dan USOM feed'ini çeker; isteğe bağlı zorunlu yenileme yapar. */
export async function loadUsom(forceRefresh: boolean): Promise<void> {
  if (popupState.usomLoading) {
    return;
  }
  popupState.usomLoading = true;
  if (dom.btnUsomRefresh) {
    dom.btnUsomRefresh.disabled = true;
  }
  setUsomStatus(t('usomLoading'), false);
  try {
    const res = await sendToBackground<Record<string, unknown>>(
      forceRefresh ? 'REFRESH_USOM' : 'GET_USOM',
    );
    if (!res?.ok) {
      setUsomStatus(t('usomErrorLoad'), true);
      return;
    }
    renderUsom(res);
    popupState.lastUsomFetchAt = Date.now();
  } catch {
    setUsomStatus(t('usomErrorLoad'), true);
  } finally {
    popupState.usomLoading = false;
    if (dom.btnUsomRefresh) {
      dom.btnUsomRefresh.disabled = false;
    }
  }
}
