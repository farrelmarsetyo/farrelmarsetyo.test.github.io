/**
 * focusable: what the Tab key can reach inside a part of the page, in order.
 * The phone sheet uses it to put the keyboard on its first control when it
 * comes up. (The windows that lie over the whole page are native <dialog>
 * elements: the browser keeps the keyboard inside those by itself.)
 * Farrel: you do not need to open this file.
 */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Everything inside `root` that Tab can reach, in order. */
export function focusableIn(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (element) => !element.hasAttribute('inert') && element.closest('[inert]') === null && element.getClientRects().length > 0,
  );
}

/**
 * A button that is about to disappear was pressed (the message it belonged to
 * goes away, or the part of the page it sat in is swapped for another). The
 * keyboard would be left on nothing, and the next Tab would start from the
 * top of the page. Call this after the press: once the page has been redrawn,
 * and only if the keyboard really was left on nothing, it is put on what
 * `target` returns.
 */
export function keepKeyboardPlace(target: () => HTMLElement | null | undefined): void {
  if (typeof document === 'undefined' || typeof requestAnimationFrame !== 'function') return;
  const lost = (): boolean => {
    const active = document.activeElement;
    return active === null || active === document.body || !active.isConnected || active.getClientRects().length === 0;
  };
  // Two frames: the first lets the parts redraw, the second sees the result.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (lost()) target()?.focus({ preventScroll: true });
    }),
  );
}
