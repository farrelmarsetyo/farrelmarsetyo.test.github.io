/**
 * page: the few things the commands and the keyboard shortcuts have to look
 * up on the page itself: the search box of the content column, the "About
 * this simulation" button, whether the visitor is typing, and whether this
 * is an Apple computer (Cmd+K instead of Ctrl+K).
 * Farrel: you do not need to open this file.
 *
 * Every function is safe to call where there is no page (while the site is
 * built): it then answers "not there".
 */

/** The search box above the cards. The right column may mark it with data-content-search; any search box in the content counts. */
const CONTENT_SEARCH = '#content [data-content-search], #content input[type="search"]';
/** The button that opens the "About this simulation" window (the AboutSimulation part). */
const ABOUT_SIMULATION = 'button.about-simulation__trigger';

/** Can the visitor see and use this element right now? */
function onScreen(element: HTMLElement): boolean {
  if (element.closest('[inert]') !== null) return false;
  if (typeof element.checkVisibility === 'function' && !element.checkVisibility({ visibilityProperty: true })) return false;
  const box = element.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return false;
  // A closed sheet is parked below the screen.
  return box.bottom > 0 && box.right > 0 && box.top < window.innerHeight && box.left < window.innerWidth;
}

/** The content column's search box, if one is on screen. */
export function contentSearchField(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  for (const field of document.querySelectorAll<HTMLElement>(CONTENT_SEARCH)) {
    if (!(field instanceof HTMLInputElement && field.disabled) && onScreen(field)) return field;
  }
  return null;
}

/** Put the cursor in the content column's search box. False if there is none on screen. */
export function focusContentSearch(): boolean {
  const field = contentSearchField();
  if (!field) return false;
  field.focus();
  if (field instanceof HTMLInputElement) field.select();
  return true;
}

/**
 * The "About this simulation" button, if the page has one. With
 * `visibleOnly` it must also be on screen (it is not while the side columns
 * are hidden, and on a phone it sits behind "More").
 */
export function aboutSimulationButton(visibleOnly = false): HTMLButtonElement | null {
  if (typeof document === 'undefined') return null;
  for (const button of document.querySelectorAll<HTMLButtonElement>(ABOUT_SIMULATION)) {
    if (!visibleOnly || onScreen(button)) return button;
  }
  return null;
}

/** Input types that take no typed text: a key pressed on them is not "typing". */
const NOT_TEXT = new Set(['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit']);

/** Is this where the visitor types text (a field, a list to choose from, an editable piece of the page)? */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return !NOT_TEXT.has(target.type);
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target.isContentEditable) return true;
  return target.closest('[role="textbox"], [role="searchbox"], [role="combobox"], [role="listbox"]') !== null;
}

/** Is a window open over the page (this one, "About this simulation", or any other dialog)? */
export function dialogIsOpen(): boolean {
  return typeof document !== 'undefined' && document.querySelector('dialog[open]') !== null;
}

/** Apple computers, phones and tablets use Cmd where the others use Ctrl. */
export function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}
