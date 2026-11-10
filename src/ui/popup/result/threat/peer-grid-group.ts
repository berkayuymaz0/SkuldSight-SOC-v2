// Peer ızgara gruplaması — hostile / error / pending / clean / hidden (saf).

export type PeerGridBucket = 'hostile' | 'error' | 'pending' | 'clean' | 'hidden';

export type PeerGridClassifyInput = {
  applies: boolean;
  status?: string | null;
  pending?: boolean;
  isHostile?: boolean;
};

export type PeerGridEntry = {
  id: string;
  bucket: PeerGridBucket;
  /** Catalog / renderer order (lower first within a bucket). */
  order: number;
  /** Threat level when bucket is hostile (malicious vs suspicious). */
  chipLevel?: string | null;
};

export type PeerGridGroups = {
  primary: string[];
  clean: string[];
  /** Visible peers only (excludes hidden). */
  visible: string[];
  /** IDs for the always-visible grid (primary, or all when allClean). */
  flatGrid: string[];
  /** IDs for the clean <details> group (empty when allClean). */
  cleanGroupIds: string[];
  hostileCount: number;
  maliciousCount: number;
  suspiciousCount: number;
  errorCount: number;
  pendingCount: number;
  cleanCount: number;
  allClean: boolean;
};

/** Tek peer’ı bucket’a ayırır. */
export function classifyPeerForGrid(input: PeerGridClassifyInput): PeerGridBucket {
  if (!input.applies) {
    return 'hidden';
  }
  const status = input.status || undefined;
  if (status === 'disabled' || status === 'skipped') {
    return 'hidden';
  }
  if (status === 'error') {
    return 'error';
  }
  if (status === 'pending' || input.pending === true) {
    return 'pending';
  }
  if (input.isHostile === true) {
    return 'hostile';
  }
  return 'clean';
}

const BUCKET_RANK: Record<Exclude<PeerGridBucket, 'hidden'>, number> = {
  hostile: 0,
  error: 1,
  pending: 2,
  clean: 3,
};

function sortVisible(entries: PeerGridEntry[]): PeerGridEntry[] {
  return [...entries].sort((a, b) => {
    const ar = BUCKET_RANK[a.bucket as Exclude<PeerGridBucket, 'hidden'>] ?? 99;
    const br = BUCKET_RANK[b.bucket as Exclude<PeerGridBucket, 'hidden'>] ?? 99;
    if (ar !== br) return ar - br;
    return a.order - b.order;
  });
}

function hostileTone(level: string | null | undefined): 'malicious' | 'suspicious' {
  const s = String(level || '')
    .trim()
    .toLowerCase();
  if (s === 'suspicious') return 'suspicious';
  return 'malicious';
}

/** Görünür peer’ları primary (hostile→error→pending) ve clean gruplarına ayırır. */
export function groupPeersForGrid(entries: PeerGridEntry[]): PeerGridGroups {
  const visibleEntries = entries.filter((e) => e.bucket !== 'hidden');
  const sorted = sortVisible(visibleEntries);

  const primary: string[] = [];
  const clean: string[] = [];
  let hostileCount = 0;
  let maliciousCount = 0;
  let suspiciousCount = 0;
  let errorCount = 0;
  let pendingCount = 0;
  let cleanCount = 0;

  for (const e of sorted) {
    if (e.bucket === 'clean') {
      clean.push(e.id);
      cleanCount += 1;
    } else {
      primary.push(e.id);
      if (e.bucket === 'hostile') {
        hostileCount += 1;
        if (hostileTone(e.chipLevel) === 'suspicious') {
          suspiciousCount += 1;
        } else {
          maliciousCount += 1;
        }
      } else if (e.bucket === 'error') {
        errorCount += 1;
      } else if (e.bucket === 'pending') {
        pendingCount += 1;
      }
    }
  }

  const visible = [...primary, ...clean];
  const allClean = visible.length > 0 && hostileCount === 0 && errorCount === 0 && pendingCount === 0;
  const flatGrid = allClean ? visible : primary;
  const cleanGroupIds = allClean ? [] : clean;

  return {
    primary,
    clean,
    visible,
    flatGrid,
    cleanGroupIds,
    hostileCount,
    maliciousCount,
    suspiciousCount,
    errorCount,
    pendingCount,
    cleanCount,
    allClean,
  };
}
