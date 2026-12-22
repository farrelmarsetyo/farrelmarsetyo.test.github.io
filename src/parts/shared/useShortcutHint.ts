/**
 * useShortcutHint: the keys that open the search-and-commands window, as the
 * visitor's keyboard names them: "⌘K" on Apple computers, "Ctrl K" elsewhere.
 * Both come from my-site/wording.yml (toolbar: shortcut-mac, shortcut-other).
 * On the server and in the first render it answers the "other" form; the
 * right one follows as soon as the browser is known.
 */
import { useSyncExternalStore } from 'react';
import { isApplePlatform } from '../../commands/page';
import { wording } from '../../content';

const never = (): (() => void) => () => undefined;

export function useShortcutHint(): string {
  const apple = useSyncExternalStore(never, isApplePlatform, () => false);
  return apple ? wording.toolbar.shortcutMac : wording.toolbar.shortcutOther;
}
