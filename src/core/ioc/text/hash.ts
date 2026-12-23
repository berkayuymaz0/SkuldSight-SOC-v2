// Dosya hash token tanıma ve metin içi çıkarma.

export interface FileHashToken {
  value: string;
  hashType: 'md5' | 'sha1' | 'sha256';
}

export interface TextRange {
  start: number;
  end: number;
  value: string;
  kind: 'url' | 'file';
  hashType?: 'md5' | 'sha1' | 'sha256';
}

// `(?<![xX])`: `0x…` / `\x…` hex literals (e.g. Ethereum tx hashes) are not file hashes.
const FILE_HASH_TEXT_RE =
  /(?<![a-fA-F0-9xX])([a-fA-F0-9]{64}|[a-fA-F0-9]{40}|[a-fA-F0-9]{32})(?![a-fA-F0-9])/g;

export function isFileHashToken(raw: unknown): FileHashToken | null {
  const v = String(raw ?? '').trim().toLowerCase();
  if (/^[a-f0-9]{32}$/.test(v)) {
    return { value: v, hashType: 'md5' };
  }
  if (/^[a-f0-9]{40}$/.test(v)) {
    return { value: v, hashType: 'sha1' };
  }
  if (/^[a-f0-9]{64}$/.test(v)) {
    return { value: v, hashType: 'sha256' };
  }
  return null;
}

export function findFileHashesInText(text: unknown): TextRange[] {
  const src = String(text ?? '');
  const out: TextRange[] = [];
  FILE_HASH_TEXT_RE.lastIndex = 0;
  let m: RegExpExecArray | null = null;
  while ((m = FILE_HASH_TEXT_RE.exec(src))) {
    const token = m[1]!;
    const info = isFileHashToken(token);
    if (!info) {
      continue;
    }
    out.push({
      start: m.index,
      end: m.index + m[0].length,
      value: info.value,
      hashType: info.hashType,
      kind: 'file',
    });
  }
  return out;
}
