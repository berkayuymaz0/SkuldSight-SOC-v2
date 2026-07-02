// Dosya hash doğrulama — classify ve extract için paylaşılan kurallar.

import { isFileHashToken } from '@/shared/text-ranges';
import type { FileHashToken } from '@/shared/text-ranges';

export { isFileHashToken } from '@/shared/text-ranges';
export type { FileHashToken } from '@/shared/text-ranges';

/** Tam satır dosya hash token'ı olup olmadığını doğrular. */
export function isFileToken(raw: unknown): FileHashToken | null {
  return isFileHashToken(raw);
}
