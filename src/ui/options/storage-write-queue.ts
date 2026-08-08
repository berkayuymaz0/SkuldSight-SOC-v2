// Options storage yazımlarını sıraya al — peer form RMW lost-update önleme.

let optionsWriteChain: Promise<unknown> = Promise.resolve();

/** Serileştirilmiş storage yazımı (enable map / rate-limit RMW). */
export function enqueueOptionsWrite<T>(run: () => Promise<T>): Promise<T> {
  const result = optionsWriteChain.then(run, run);
  optionsWriteChain = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}
