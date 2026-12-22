/**
 * shortcuts: the keys that work anywhere on the site.
 *
 *   Ctrl+K (Cmd+K on an Apple computer)   open or close the search-and-commands window
 *   /                                      put the cursor in the search box of the content column
 *                                          (when there is none on screen: open the window instead)
 *   Escape                                 while the side columns are hidden: bring them back
 *
 * Farrel: you do not need to open this file. How the keys are written on
 * screen is in my-site/wording.yml (palette: key-search, key-close; toolbar:
 * shortcut-mac, shortcut-other).
 *
 * Rules that keep the keys out of the visitor's way:
 *  - A key typed into a text field is left alone. Ctrl/Cmd+K is the only one
 *    that also works there (on an Apple computer only Cmd+K: Ctrl+K deletes
 *    to the end of the line in a text field).
 *  - Keys held together with another modifier belong to the browser or to a
 *    screen reader and are never taken.
 *  - A key the focused part has already used (the protein uses Escape to let
 *    go of a residue) is not used a second time.
 *  - "/" is the only shortcut that is a single character. Speech-input users
 *    can trigger those by accident, so it can be turned off from the
 *    search-and-commands window (until the page is closed).
 *
 * shortcutFor() decides and touches nothing, so it can be tested without a browser.
 */
import { useEffect } from 'react';
import { createStore } from '../state/createStore';
import { layoutCommands, layoutStore } from '../state/layoutStore';
import { dialogIsOpen, focusContentSearch, isApplePlatform, isTypingTarget } from './page';

export type ShortcutAction = 'toggle-palette' | 'search-content' | 'show-sidebars';

/** Whether "/" works. Not remembered between visits. */
export const shortcutSettings = createStore<{ singleKeys: boolean }>(() => ({ singleKeys: true }));

/** The parts of a keyboard event the decision needs. */
export interface KeyPress {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  /** The key is being held down. */
  repeat?: boolean;
  /** The key is part of composing a character (Japanese, Chinese, Korean input, dead keys). */
  isComposing?: boolean;
  /** Something on the page has already used this key. */
  defaultPrevented?: boolean;
}

/** What is going on when the key is pressed. */
export interface ShortcutSituation {
  /** An Apple computer: Cmd is the modifier, not Ctrl. */
  apple: boolean;
  /** Focus is in a text field or a list. */
  typing: boolean;
  /** A window lies over the page (the search-and-commands window or another dialog). */
  dialogOpen: boolean;
  /** The side columns are hidden. */
  sidebarsHidden: boolean;
  /** "/" has not been turned off. */
  singleKeys: boolean;
}

/** Which shortcut this key press is, or null when it is not one of ours. */
export function shortcutFor(press: KeyPress, situation: ShortcutSituation): ShortcutAction | null {
  if (press.defaultPrevented || press.isComposing || press.repeat) return null;
  const { ctrlKey, metaKey, altKey, shiftKey } = press;

  if (press.key.toLowerCase() === 'k') {
    const wanted = situation.apple ? metaKey && !ctrlKey : ctrlKey && !metaKey;
    return wanted && !altKey && !shiftKey ? 'toggle-palette' : null;
  }

  // The rest are plain keys: never while typing, never with a modifier, never under an open window.
  if (ctrlKey || metaKey || altKey || situation.typing || situation.dialogOpen) return null;
  // "/" needs Shift on some keyboards, so Shift is not looked at here.
  if (press.key === '/') return situation.singleKeys ? 'search-content' : null;
  if (press.key === 'Escape' && !shiftKey && situation.sidebarsHidden) return 'show-sidebars';
  return null;
}

/** Listens for the keys above. Used once, by the CommandPalette part. */
export function useGlobalShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const layout = layoutStore.getState();
      const action = shortcutFor(event, {
        apple: isApplePlatform(),
        typing: isTypingTarget(event.target),
        dialogOpen: layout.paletteOpen || dialogIsOpen(),
        sidebarsHidden: layout.sidebarsHidden,
        singleKeys: shortcutSettings.getState().singleKeys,
      });
      if (action === null) return;
      event.preventDefault();
      if (action === 'toggle-palette') layoutCommands.togglePalette();
      else if (action === 'show-sidebars') layoutCommands.setSidebarsHidden(false);
      else if (!focusContentSearch()) layoutCommands.openPalette();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
