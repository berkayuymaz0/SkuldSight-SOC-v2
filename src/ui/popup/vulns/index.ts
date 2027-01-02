// Heimdal sekmesi: hangi ekranın göründüğü ve arka planla konuşma.

import { t } from '@/i18n';
import type { GetVulnResponse, SearchVulnsResponse, VulnActionResponse, VulnFailure, VulnStateResponse } from '@/messaging/protocol';
import { STORAGE_KEYS } from '@/shared/storage-keys';
import { createUiIcon } from '@/shared/ui-icons';
import { exactCve, heimdalUrlFor, MAX_VULN_QUERY, MAX_WATCHED, VULN_ERROR_KEYS, vulnProduct, type VulnBrief, type VulnDetail, type VulnPrefs, type VulnState } from '@/shared/vulns';
import { sendToBackground, showCopyToast } from '@/ui/popup/helpers';
import { logPopupError } from '@/ui/popup/helpers/safe-log';

import { renderChoices } from './choices';
import { renderDetail } from './detail';
import { button, el, externalLink } from './dom';
import { renderHome, renderResults, type ListActions } from './lists';

type Loaded<T> = { status: 'loading' } | { status: 'failed'; code: VulnFailure['code'] } | { status: 'ready'; value: T };
type View = { name: 'home' } | { name: 'settings' } | { name: 'detail'; cve: string; vuln: Loaded<VulnDetail> };
interface Search {
  query: string;
  result: Loaded<{ total: number; items: VulnBrief[] }>;
}

let state: VulnState | null = null;
let view: View = { name: 'home' };
let search: Search | null = null;
/** Asked for before Heimdal was started; opens after Start. */
let waitingCve = '';
let home: { form: HTMLFormElement; body: HTMLElement } | null = null;
let storageBound = false;

const root = (): HTMLElement | null => document.getElementById('panel-vulns');

async function ask<T extends { ok: true }>(type: Parameters<typeof sendToBackground>[0], data?: unknown): Promise<T | VulnFailure> {
  try {
    return (await sendToBackground<T | VulnFailure | undefined>(type, data)) ?? { ok: false, code: 'server' };
  } catch (err) {
    logPopupError(`vulns:${type}`, err);
    return { ok: false, code: 'server' };
  }
}

type Ok<T> = Extract<T, { ok: true }>;

const errorText = (code: VulnFailure['code'], cve = ''): string => t(VULN_ERROR_KEYS[code], { cve, max: MAX_WATCHED });

const loadingLine = (): HTMLElement => {
  const line = el('p', 'vuln-empty', t('vulnLoading'));
  line.setAttribute('role', 'status');
  return line;
};

function failure(code: VulnFailure['code'], retry: () => void, cve = ''): HTMLElement {
  const box = el('div', 'error vuln-failure', el('p', '', errorText(code, cve)),
    code === 'notFound' ? externalLink('linkish', t('vulnOpenSite'), heimdalUrlFor(cve)) : button('linkish', t('vulnRetry'), retry));
  box.setAttribute('role', 'alert');
  return box;
}

// ── Screens ─────────────────────────────────────────────────────────────────

function setupScreen(prefs: VulnPrefs): Node[] {
  let choice: Pick<VulnPrefs, 'minLevel' | 'trending'> = prefs;
  const start = button('btn btn-primary', t('vulnSetupStart'), () => {
    start.disabled = true;
    start.classList.add('is-loading');
    void savePrefs({ ...choice, enabled: true }).then(() => {
      const cve = waitingCve;
      waitingCve = '';
      if (cve && state?.prefs.enabled) void openVuln(cve);
    });
  });
  return [
    el('h2', 'vuln-setup-title', t('vulnSetupTitle')),
    el('p', 'vuln-setup-text', waitingCve ? t('vulnSetupForCve', { cve: waitingCve }) : t('vulnSetupIntro')),
    renderChoices(prefs, (next) => { choice = next; }),
    el('p', 'vuln-empty', t('vulnSetupTwice')),
    start,
    el('p', 'vuln-empty', t('vulnSetupPrivacy')),
  ];
}

function backButton(): HTMLElement {
  const back = button('linkish vuln-back', createUiIcon('chevron-up', 14, '2.2'), () => { closeVulnView(); });
  back.append(t('vulnBack'));
  return back;
}

function pushProblem(prefs: VulnPrefs, push: VulnState['push']): HTMLElement | null {
  if (push !== 'failed' && push !== 'unsupported') return null;
  const box = el('div', 'hint vuln-failure', el('p', '', t(push === 'failed' ? 'vulnPushFailed' : 'vulnPushUnsupported')));
  const retry = button('linkish', t('vulnRetry'), () => {
    retry.disabled = true;
    void savePrefs(prefs);
  });
  box.append(retry);
  box.setAttribute('role', 'alert');
  return box;
}

function settingsScreen({ prefs, push }: VulnState): Node[] {
  const status = el('p', 'vuln-empty');
  status.setAttribute('role', 'status');
  const test = button('btn btn-secondary btn-small', t('vulnSettingsTest'), () => {
    test.disabled = true;
    void ask<Ok<VulnActionResponse>>('TEST_VULN_PUSH').then((answer) => {
      test.disabled = false;
      status.textContent = answer.ok ? t('vulnSettingsTestSent') : errorText(answer.code);
    });
  });
  test.disabled = push !== 'on';
  const off = button('btn btn-danger btn-small', t('vulnSettingsOff'), () => {
    off.disabled = true;
    view = { name: 'home' };
    search = null;
    void savePrefs({ ...prefs, enabled: false });
  });
  return [
    backButton(), el('h2', 'vuln-setup-title', t('vulnSettings')),
    ...[pushProblem(prefs, push)].filter((node) => node !== null),
    renderChoices(prefs, (choice) => { void savePrefs({ ...choice, enabled: true }); }),
    test, status,
    el('div', 'vuln-off', off, el('p', 'vuln-empty', t('vulnSettingsOffHint'))),
  ];
}

const actions: ListActions = {
  open: (cve) => void openVuln(cve),
  markRead: () => void ask<Ok<VulnActionResponse>>('MARK_VULNS_READ').then(loadState),
};

function searchForm(): HTMLFormElement {
  const input = el('input', 'vuln-search');
  input.type = 'search';
  input.maxLength = MAX_VULN_QUERY;
  input.placeholder = t('vulnSearchPlaceholder');
  input.setAttribute('aria-label', t('vulnSearchAria'));
  input.value = search?.query ?? '';
  // Emptying the field, also with its clear button, brings the inbox back.
  input.addEventListener('input', () => {
    if (!input.value.trim() && search) {
      search = null;
      paintHome();
    }
  });
  const submit = button('btn-icon', createUiIcon('search', 16, '2'), () => undefined);
  submit.type = 'submit';
  submit.setAttribute('aria-label', t('vulnSearchAria'));
  submit.title = t('vulnSearchAria');
  const gear = button('btn-icon', createUiIcon('settings'), () => {
    view = { name: 'settings' };
    paint();
  });
  gear.setAttribute('aria-label', t('vulnSettings'));
  gear.title = t('vulnSettings');
  const form = el('form', 'vuln-bar', input, submit, gear);
  form.setAttribute('role', 'search');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const query = input.value.trim();
    const cve = exactCve(query);
    if (cve) void openVuln(cve);
    else if (query) void runSearch(query);
  });
  return form;
}

/** Only the part below the search field changes, so typing is never interrupted. */
function paintHome(): void {
  const panel = root();
  if (!panel || !state) return;
  if (!home?.form.isConnected) {
    home = { form: searchForm(), body: el('div', 'vuln-body') };
    panel.replaceChildren(home.form, home.body);
  }
  if (!search) {
    const problem = pushProblem(state.prefs, state.push);
    home.body.replaceChildren(...(problem ? [problem] : []), ...renderHome(state, actions));
    return;
  }
  const { query, result } = search;
  home.body.replaceChildren(...(result.status === 'loading' ? [loadingLine()]
    : result.status === 'failed' ? [failure(result.code, () => void runSearch(query))]
      : renderResults(query, result.value.total, result.value.items, actions)));
}

function detailScreen(current: Extract<View, { name: 'detail' }>): Node[] {
  const { cve, vuln } = current;
  if (vuln.status === 'ready') {
    const followed = !!state?.watch.some((item) => item.cve === cve);
    return [backButton(), ...renderDetail(vuln.value, followed, (on) => void follow(vuln.value, on))];
  }
  return [backButton(), el('h2', 'vuln-cve', cve), vuln.status === 'loading' ? loadingLine() : failure(vuln.code, () => void openVuln(cve), cve)];
}

function paintCount(): void {
  const unread = state?.prefs.enabled ? state.inbox.filter(({ read }) => !read).length : 0;
  const count = document.getElementById('tab-vulns-count');
  if (count) {
    count.hidden = unread === 0;
    count.textContent = unread > 99 ? '99+' : String(unread);
    count.title = t('vulnInboxTitle', { count: unread });
  }
}

function paint(): void {
  const panel = root();
  if (!panel) return;
  paintCount();
  if (!state) {
    panel.replaceChildren(loadingLine());
  } else if (!state.prefs.enabled) {
    panel.replaceChildren(...setupScreen(state.prefs));
  } else if (view.name === 'home') {
    paintHome();
  } else {
    panel.replaceChildren(...(view.name === 'settings' ? settingsScreen(state) : detailScreen(view)));
  }
}

// ── Actions ─────────────────────────────────────────────────────────────────

function takeState(answer: Ok<VulnStateResponse> | VulnFailure): void {
  if (answer.ok) {
    state = answer.state;
  } else if (!state) {
    root()?.replaceChildren(failure(answer.code, () => void loadState()));
    return;
  }
  paint();
}

async function loadState(): Promise<void> {
  takeState(await ask<Ok<VulnStateResponse>>('GET_VULN_STATE'));
}

async function savePrefs(prefs: VulnPrefs): Promise<void> {
  takeState(await ask<Ok<VulnStateResponse>>('SET_VULN_PREFS', prefs));
}

async function runSearch(query: string): Promise<void> {
  const current: Search = { query, result: { status: 'loading' } };
  search = current;
  paintHome();
  const answer = await ask<Ok<SearchVulnsResponse>>('SEARCH_VULNS', { query });
  if (search !== current) return;
  current.result = answer.ok ? { status: 'ready', value: answer } : { status: 'failed', code: answer.code };
  if (view.name === 'home') paintHome();
}

async function follow(vuln: VulnDetail, on: boolean): Promise<void> {
  const { cve, level, title, kev, kevDue } = vuln;
  const answer = await ask<Ok<VulnActionResponse>>('SET_VULN_WATCHED', { cve, on, level, title, product: vulnProduct(vuln), kev, kevDue });
  showCopyToast(answer.ok ? t(on ? 'vulnFollowed' : 'vulnUnfollowed') : errorText(answer.code));
  await loadState();
}

/** Called whenever the tab is shown. */
export function openVulnTab(): Promise<void> {
  return loadState();
}

/** Shows one CVE; before Heimdal is started it is kept until the user presses Start. */
export async function openVuln(cve: string): Promise<void> {
  const current: View = { name: 'detail', cve, vuln: { status: 'loading' } };
  view = current;
  if (!state) await loadState();
  if (!state) {
    root()?.replaceChildren(failure('server', () => void openVuln(cve)));
    return;
  }
  if (!state.prefs.enabled) {
    waitingCve = cve;
    view = { name: 'home' };
    paint();
    return;
  }
  if (view !== current) return;
  paint();
  root()?.scrollTo({ top: 0 });
  const answer = await ask<Ok<GetVulnResponse>>('GET_VULN', { cve });
  current.vuln = answer.ok ? { status: 'ready', value: answer.vuln } : { status: 'failed', code: answer.code };
  if (view === current) paint();
}

/** Back to the inbox or the search results; false when they are on screen already. */
export function closeVulnView(): boolean {
  if (view.name === 'home') return false;
  view = { name: 'home' };
  home = null;
  paint();
  return true;
}

/** After a language change. */
export function repaintVulns(): void {
  if (!state) return;
  home = null;
  paint();
}

export function mountVulns(): void {
  state = null;
  view = { name: 'home' };
  search = null;
  home = null;
  waitingCve = '';
  if (storageBound) return;
  storageBound = true;
  chrome.storage.onChanged.addListener((changes, area) => {
    const keys = [STORAGE_KEYS.vulnPrefs, STORAGE_KEYS.vulnPush, STORAGE_KEYS.vulnInbox, STORAGE_KEYS.vulnWatch];
    if (area !== 'local' || !state || !keys.some((key) => changes[key])) return;
    void ask<Ok<VulnStateResponse>>('GET_VULN_STATE').then((answer) => {
      if (!answer.ok) return;
      state = answer.state;
      // Repainting an open detail would fold its sections again.
      if (view.name === 'home') paint();
      else paintCount();
    });
  });
}
