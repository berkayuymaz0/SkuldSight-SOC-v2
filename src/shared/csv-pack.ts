// Batch geçmişi CSV'si: gzip+base64 paketleme ve satır sınırında kesme (storage kotası için).

/** Cuts `csv` to at most `max` chars without leaving a partial last row. */
export function truncateCsvAtRowBoundary(csv: string, max: number): { csv: string; truncated: boolean } {
  if (csv.length <= max) {
    return { csv, truncated: false };
  }
  const head = csv.slice(0, max);
  const cut = head.lastIndexOf('\n');
  // Rows end with "\r\n"; quoted fields keep "\n" inside quotes only for multi-line values,
  // which buildBatchCsv never produces, so the last newline is a row boundary.
  return { csv: cut > 0 ? head.slice(0, head[cut - 1] === '\r' ? cut - 1 : cut) : '', truncated: true };
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipe(bytes: Uint8Array, transform: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(transform);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** UTF-8 text → gzip → base64 (CompressionStream; Chrome 80+, also in the service worker). */
export async function gzipToBase64(text: string): Promise<string> {
  return bytesToBase64(await pipe(new TextEncoder().encode(text), new CompressionStream('gzip')));
}

export async function gunzipFromBase64(b64: string): Promise<string> {
  return new TextDecoder().decode(await pipe(base64ToBytes(b64), new DecompressionStream('gzip')));
}
