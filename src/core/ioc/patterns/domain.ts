// Domain ve email regex sabitleri — sayfa extract için.

export const DOMAIN_TEXT_RE =
  /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\b/gi;

export const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

/** Dot or common defang forms (`[.]`, `(.)`) so evil[.]com still passes textMayContainIoc. */
export const DOMAIN_PREFILTER_RE =
  /(?:[a-z0-9-]+(?:\.|\[\.]|\(\.\)))+[a-z]{2,63}\b/i;

export const EMAIL_PREFILTER_RE = /\b[A-Za-z0-9._%+-]+@/;
