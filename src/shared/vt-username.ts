// VirusTotal user name typed in Options. It becomes part of a request path, so it is checked
// both where it is saved and where it is used.

/**
 * Up to 47 characters, which keeps out an API key (64 hex) pasted into the wrong field.
 * "me" is another person's account, not an alias for the caller.
 */
export function isVtUsername(value: unknown): value is string {
  return typeof value === 'string' && value !== 'me' && /^[\p{L}\p{N}_][\p{L}\p{N}_.@+-]{0,46}$/u.test(value);
}
