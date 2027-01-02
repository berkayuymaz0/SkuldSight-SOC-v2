// The on-page chip and panel live in closed shadow roots, which page selectors cannot reach.
// DevTools can: this reads them from outside, so the product needs no test hook.

/** Returns `find(selector)`: class, text, state and centre of the first visible match, or null. */
export async function closedUi(page) {
  const cdp = await page.context().newCDPSession(page);
  const closedRoots = (node, out = []) => {
    for (const root of node.shadowRoots ?? []) {
      if (root.shadowRootType === 'closed') out.push(root.backendNodeId);
      closedRoots(root, out);
    }
    for (const child of node.children ?? []) closedRoots(child, out);
    return out;
  };
  /** Calls `fn(element, arg)` in the extension's own tree on the first visible match, or returns null. */
  const evaluate = async (selector, fn, arg) => {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    for (const backendNodeId of closedRoots(root)) {
      const { object } = await cdp.send('DOM.resolveNode', { backendNodeId });
      const { result } = await cdp.send('Runtime.callFunctionOn', {
        objectId: object.objectId,
        returnByValue: true,
        arguments: [{ value: selector }, { value: arg }],
        functionDeclaration: `function (selector, arg) {
          for (const el of this.querySelectorAll(selector)) {
            const box = el.getBoundingClientRect();
            if (box.width && box.height) {
              return { value: (${fn})(el, arg) ?? null };
            }
          }
          return null;
        }`,
      });
      if (result.value) return result.value.value;
    }
    return null;
  };
  const find = (selector) =>
    evaluate(selector, (el) => {
      const box = el.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2, left: box.x, top: box.y,
        width: box.width, height: box.height, text: el.innerText, className: el.className,
        state: el.getAttribute('data-vt-state') };
    });
  const waitFor = async (selector, accept = () => true, timeout = 10_000) => {
    const deadline = Date.now() + timeout;
    for (;;) {
      const found = await find(selector);
      if (found && accept(found)) return found;
      if (Date.now() > deadline) throw new Error(`closed UI: ${selector} not found (last: ${JSON.stringify(found)})`);
      await page.waitForTimeout(80);
    }
  };
  /** A real mouse click: the panel ignores events made by script. */
  const click = async (selector) => {
    const { x, y } = await waitFor(selector);
    await page.mouse.click(x, y);
  };
  return { evaluate, find, waitFor, click };
}
