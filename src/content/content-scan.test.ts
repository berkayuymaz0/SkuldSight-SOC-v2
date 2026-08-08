/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from 'vitest';

import { shouldSkipTextNode } from '@/content/content-scan';

describe('shouldSkipTextNode', () => {
  it('skips contenteditable=true and bare/plaintext-only editors', () => {
    document.body.innerHTML = `
      <div id="a" contenteditable="true">hello world token</div>
      <div id="b" contenteditable="">hello world token</div>
      <div id="c" contenteditable>hello world token</div>
      <div id="d" contenteditable="plaintext-only">hello world token</div>
      <div id="e" contenteditable="false">hello world token</div>
      <p id="f">hello world token</p>
    `;
    const textOf = (id: string) => document.getElementById(id)!.firstChild as Text;
    expect(shouldSkipTextNode(textOf('a'))).toBe(true);
    expect(shouldSkipTextNode(textOf('b'))).toBe(true);
    expect(shouldSkipTextNode(textOf('c'))).toBe(true);
    expect(shouldSkipTextNode(textOf('d'))).toBe(true);
    expect(shouldSkipTextNode(textOf('e'))).toBe(false);
    expect(shouldSkipTextNode(textOf('f'))).toBe(false);
  });
});
