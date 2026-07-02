// IoC extractor plugin arayüzü ve paylaşılan extract tipleri.

export type ContentIocKind = 'domain' | 'ip' | 'url' | 'file';

export type ExtractKind = ContentIocKind | 'email';

export interface IocRange {
  start: number;
  end: number;
  value: string;
  kind: ContentIocKind;
  display?: string;
}

export interface ExtractContext {
  text: string;
  original: string;
  occupied: Array<{ start: number; end: number }>;
  toOriginalRange(start: number, end: number): { start: number; end: number };
}

export interface IocCandidate {
  start: number;
  end: number;
  value: string;
  display?: string;
  meta?: Record<string, unknown>;
}

export interface IocExtractor<K extends ExtractKind = ExtractKind> {
  kind: K;
  priority: number;
  scannable: boolean;
  prefilterPattern?: RegExp;
  findCandidates(ctx: ExtractContext): IocCandidate[];
  validate(candidate: IocCandidate, ctx: ExtractContext): boolean;
}
