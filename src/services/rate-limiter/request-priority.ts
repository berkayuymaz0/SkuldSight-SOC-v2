// Bind throttle priority to peer AbortSignals (concurrent batch vs interactive).

const INTERACTIVE_PRIORITY = 10;
const BATCH_PRIORITY = 0;

const priorityBySignal = new WeakMap<AbortSignal, number>();

export function interactiveThrottlePriority(): number {
  return INTERACTIVE_PRIORITY;
}

export function batchThrottlePriority(): number {
  return BATCH_PRIORITY;
}

/** Associate queue priority with a peer/request AbortSignal. */
export function bindThrottlePriority(signal: AbortSignal, priority: number): void {
  priorityBySignal.set(signal, priority);
}

/** Priority for a signal, or undefined when unbound. */
export function peekThrottlePriority(signal: AbortSignal | undefined): number | undefined {
  if (!signal) {
    return undefined;
  }
  return priorityBySignal.get(signal);
}
