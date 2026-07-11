// Ambient types for CSS Custom Highlight API (Chrome 105+).

interface Highlight {
  add(range: AbstractRange): void;
  clear(): void;
  delete(range: AbstractRange): boolean;
  has(range: AbstractRange): boolean;
  readonly size: number;
  entries(): IterableIterator<[AbstractRange, AbstractRange]>;
  keys(): IterableIterator<AbstractRange>;
  values(): IterableIterator<AbstractRange>;
  forEach(
    callbackfn: (value: AbstractRange, key: AbstractRange, parent: Highlight) => void,
    thisArg?: unknown,
  ): void;
  [Symbol.iterator](): IterableIterator<AbstractRange>;
}

declare var Highlight: {
  prototype: Highlight;
  new (...initialRanges: AbstractRange[]): Highlight;
};

interface HighlightRegistry {
  readonly size: number;
  clear(): void;
  delete(name: string): boolean;
  get(name: string): Highlight | undefined;
  has(name: string): boolean;
  set(name: string, value: Highlight): HighlightRegistry;
  entries(): IterableIterator<[string, Highlight]>;
  keys(): IterableIterator<string>;
  values(): IterableIterator<Highlight>;
  forEach(
    callbackfn: (value: Highlight, key: string, parent: HighlightRegistry) => void,
    thisArg?: unknown,
  ): void;
  [Symbol.iterator](): IterableIterator<[string, Highlight]>;
}

interface CSS {
  readonly highlights: HighlightRegistry;
}
