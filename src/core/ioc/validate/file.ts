// Dosya hash doğrulama — classify ve extract için paylaşılan kurallar.

import { isFileHashToken, type FileHashToken } from '@/core/ioc/text';

export { isFileHashToken } from '@/core/ioc/text';
export type { FileHashToken } from '@/core/ioc/text';

/** Tam satır dosya hash token'ı olup olmadığını doğrular. */
export function isFileToken(raw: unknown): FileHashToken | null {
  return isFileHashToken(raw);
}
