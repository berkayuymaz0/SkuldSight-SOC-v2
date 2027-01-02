// API anahtarı metni: kopyalamada gelen görünmez karakterler ve HTTP başlığına sığmayanlar.

/** Removes spaces and the invisible characters that come along when a key is copied. */
export function cleanApiKey(raw: string): string {
  return raw.replace(/[\s\u200b-\u200f\u2060\ufeff]/g, '');
}

/** HTTP headers carry printable ASCII only. */
export function isSendableKey(key: string): boolean {
  return /^[\x20-\x7e]+$/.test(key);
}
