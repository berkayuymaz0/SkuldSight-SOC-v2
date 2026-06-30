// Heimdall scoring özelliğinin etkin olup olmadığını storage değerinden çözer.

export function isHeimdallEnabled(value: unknown): boolean {
  return value === true;
}
