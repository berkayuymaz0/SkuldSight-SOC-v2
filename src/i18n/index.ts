// Eklenti genelinde çeviri: dil seçimi, metin çözümleme ve hata mesajı üretimi.

import { messages, type LangCode, type MessageKey } from './messages';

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
  errorKey?: string;
  errorVars?: I18nVars;
  error?: string;
}

let currentLang: LangCode = 'en';

/** Seçili arayüz dilini döndürür (en veya tr). */
export function lang(): LangCode {
  return currentLang;
}

/** Arayüz dilini ayarlar; yalnızca en ve tr kabul edilir. */
export function setLang(code: string): void {
  currentLang = code === 'tr' ? 'tr' : 'en';
}

function interpolate(str: string, vars: I18nVars): string {
  return str.replace(/\{(\w+)\}/g, (_, k: string) =>
    Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : `{${k}}`,
  );
}

/** Mesaj anahtarına göre seçili dilde metin döndürür; {değişken} yer tutucularını doldurur. */
export function t(key: MessageKey | string, vars?: I18nVars): string {
  const table = messages[currentLang] ?? messages.en;
  const fallback = messages.en;
  let s: string | undefined = table[key as MessageKey] ?? fallback[key as MessageKey];
  if (s === undefined) {
    return key;
  }
  return vars ? interpolate(s, vars) : s;
}

/** Arka plan veya tarama hata yükünden kullanıcıya gösterilecek metni üretir. */
export function resolveErrorMessage(
  source: ErrorSource | string | null | undefined,
): string {
  if (source && typeof source === 'object') {
    if (source.errorKey) {
      const msg = t(source.errorKey, source.errorVars ?? {});
      if (msg && msg !== source.errorKey) {
        // errorVars eksikse {status}/{detail} sızmasın — ham error veya temiz metin
        if (/\{[a-zA-Z_]+\}/.test(msg)) {
          if (source.error && String(source.error).trim()) {
            return String(source.error);
          }
          return msg
            .replace(/\{[a-zA-Z_]+\}/g, '')
            .replace(/\(\s*\)/g, '')
            .replace(/\s{2,}/g, ' ')
            .replace(/\s+:/g, ':')
            .trim() || t('errorScanFailed');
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
