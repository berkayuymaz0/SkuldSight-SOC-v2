// Eklenti genelinde çeviri: dil seçimi, metin çözümleme ve hata mesajı üretimi.

import { messages, type LangCode, type MessageKey } from './messages';
import { isErrorMessageKey, type ErrorMessageKey } from './error-keys';

export { messages, type LangCode, type MessageKey, type MessageTable } from './messages';
export {
  ERROR_MESSAGE_KEYS,
  isErrorMessageKey,
  type ErrorMessageKey,
} from './error-keys';

export type I18nVars = Record<string, string | number>;

export type TranslateFn = (key: string, vars?: I18nVars) => string;

export interface ApplyI18nOptions {
  titleKey?: MessageKey | string;
  titleSuffixKey?: MessageKey | string;
  titleJoiner?: string;
}

export interface ErrorSource {
  /** Prefer ErrorMessageKey; unknown keys fall through to `error` / default. */
  errorKey?: ErrorMessageKey | string;
  errorVars?: I18nVars;
  error?: string;
}

type LocaleTable = (typeof messages)[LangCode];

let currentLang: LangCode = 'en';
/** Active locale table pointer — refreshed only in setLang (hot-path cache). */
let activeTable: LocaleTable = messages.en;
const fallbackTable: LocaleTable = messages.en;

const UNRESOLVED_PLACEHOLDER_RE = /\{[a-zA-Z_]+\}/;

/** Seçili arayüz dilini döndürür (en veya tr). */
export function lang(): LangCode {
  return currentLang;
}

/** Arayüz dilini ayarlar; yalnızca en ve tr kabul edilir. */
export function setLang(code: string): void {
  currentLang = code === 'tr' ? 'tr' : 'en';
  activeTable = messages[currentLang] ?? messages.en;
}

/** Browser UI language tag, e.g. `tr-TR`; empty where the API is missing (tests). */
function browserUiLanguage(): string {
  try {
    return globalThis.chrome?.i18n?.getUILanguage?.() ?? '';
  } catch {
    return '';
  }
}

/** The saved choice wins; without one the browser's own language decides. */
export function resolveUiLang(saved: unknown): LangCode {
  if (saved === 'tr' || saved === 'en') {
    return saved;
  }
  return /^tr\b/i.test(browserUiLanguage()) ? 'tr' : 'en';
}

/** Locale for dates: the browser's region when it speaks the UI language, else the language itself. */
export function uiLocale(): string {
  const browser = browserUiLanguage();
  return browser.toLowerCase().split('-')[0] === currentLang ? browser : currentLang;
}

/** `keyOne` for exactly one item. Both tables carry the pair, so any translate function works. */
export function pluralKey(key: string, n: unknown): string {
  return Number(n) === 1 ? `${key}One` : key;
}

function interpolate(str: string, vars: I18nVars): string {
  return str.replace(/\{(\w+)\}/g, (_, k: string) =>
    Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : `{${k}}`,
  );
}

/** Mesaj anahtarına göre seçili dilde metin döndürür; {değişken} yer tutucularını doldurur. */
export function t(key: MessageKey | string, vars?: I18nVars): string {
  let s: string | undefined = activeTable[key as MessageKey] ?? fallbackTable[key as MessageKey];
  if (s === undefined) {
    return key;
  }
  return vars ? interpolate(s, vars) : s;
}

/**
 * After unresolved {vars} are removed, scrub leftover junk such as
 * `( days)`, `(HTTP )`, trailing `:` / `: .` fragments.
 */
function scrubUnresolvedErrorTemplate(msg: string): string {
  return msg
    .replace(/\{[a-zA-Z_]+\}/g, '')
    // (), ( ), (HTTP), (HTTP ), (HTTP:), (HTTP :) — not "(HTTP 400)"
    .replace(/\(\s*(?:HTTP\s*)?:?\s*\)/gi, '')
    // ( days), (gün), (d) — letter-only unit leftovers (digits keep real codes)
    .replace(/\(\s*[A-Za-zÀ-ÖØ-öø-ÿ.]+\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+:/g, ':')
    .replace(/:\s*\./g, '.')
    .replace(/:\s*$/g, '')
    .replace(/\s+\./g, '.')
    .replace(/\.\s*\./g, '.')
    .trim();
}

/** True when scrub still left a broken / empty user-facing fragment. */
function isBrokenScrubbedError(msg: string): boolean {
  if (!msg) {
    return true;
  }
  if (UNRESOLVED_PLACEHOLDER_RE.test(msg)) {
    return true;
  }
  if (/\(\s*(?:HTTP\s*)?:?\s*\)/i.test(msg)) {
    return true;
  }
  if (/:\s*\.?$/.test(msg)) {
    return true;
  }
  // Truncated payload fragments like "VirusTotal error" after losing (HTTP {status}): {detail}
  if (!/[.!?…]/.test(msg) && msg.split(/\s+/).filter(Boolean).length <= 3) {
    return true;
  }
  return false;
}

/** Arka plan veya tarama hata yükünden kullanıcıya gösterilecek metni üretir. */
export function resolveErrorMessage(
  source: ErrorSource | string | null | undefined,
): string {
  if (source && typeof source === 'object') {
    if (isErrorMessageKey(source.errorKey)) {
      const vars = source.errorVars;
      const msg = vars ? t(source.errorKey, vars) : t(source.errorKey);
      if (msg && msg !== source.errorKey) {
        // errorVars eksikse {status}/{detail} sızmasın — ham error, scrub, veya güvenli fallback
        if (UNRESOLVED_PLACEHOLDER_RE.test(msg)) {
          if (source.error && String(source.error).trim()) {
            return String(source.error);
          }
          const cleaned = scrubUnresolvedErrorTemplate(msg);
          if (!isBrokenScrubbedError(cleaned)) {
            return cleaned;
          }
          return t('errorScanFailed');
        }
        return msg;
      }
    }
    if (source.error) {
      return String(source.error);
    }
  }
  if (typeof source === 'string' && source) {
    return source;
  }
  return t('errorScanFailed');
}
