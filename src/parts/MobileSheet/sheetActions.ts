/**
 * sheetActions: bringing the phone sheet up and putting it away the way a
 * visitor does it: "Get started", the Close buttons, Escape, a tap on the
 * protein above the sheet, pulling the sheet down, and the browser's Back
 * button.
 * Farrel: you do not need to open this file.
 *
 * The Back button: when the visitor brings the sheet up, one step is added to
 * the browser's history at the same address. Back then puts the sheet away
 * instead of leaving the page, and Forward brings it up again. Closing the
 * sheet any other way takes that step back, so no dead step is left behind.
 * The address never changes because of the sheet.
 */
import { router } from '../../routing';
import { currentBreakpoint } from '../../state/breakpoint';
import { layoutStore } from '../../state/layoutStore';
import type { SheetTab } from '../../state/layoutStore';
import { afterPop, isMarked, withMark, whatIsShown } from './sheetLogic';

/** A step back that this file asked for is under way (the browser does it a moment later). */
let goingBack = false;
let goingBackTimer: ReturnType<typeof setTimeout> | undefined;
/** The address before the last Back or Forward, to tell "the sheet's own step" from a real change of page. */
let lastAddress = '';

function address(): string {
  const { pathname, search, hash } = window.location;
  return `${pathname}${search}${hash}`;
}

function onPhone(): boolean {
  return typeof window !== 'undefined' && currentBreakpoint() === 'phone';
}

/** What the sheet shows right now, for code outside React. */
export function sheetNow(): { open: boolean; tab: SheetTab } {
  const { sheetOpen, sheetTab } = layoutStore.getState();
  return whatIsShown(router.getLocation().route.kind === 'home', sheetOpen, sheetTab);
}

function settle(): void {
  goingBack = false;
  if (goingBackTimer !== undefined) clearTimeout(goingBackTimer);
  goingBackTimer = undefined;
}

function onPop(): void {
  const now = address();
  const sameAddress = now === lastAddress;
  lastAddress = now;
  const marked = isMarked(window.history.state);
  if (goingBack) {
    settle();
    // The visitor brought the sheet up again while the step back was under way: give it its step again.
    if (!marked && onPhone() && layoutStore.getState().sheetOpen === true) window.history.pushState(withMark(window.history.state), '');
    return;
  }
  if (!onPhone()) return;
  const what = afterPop(marked, sameAddress);
  if (what === 'open') layoutStore.setState({ sheetOpen: true, sheetTab: sheetNow().tab });
  else if (what === 'close') layoutStore.setState({ sheetOpen: false, sheetTab: sheetNow().tab });
}

export const sheetActions = {
  /** Bring the sheet up (on the half it was on, or on the one named). */
  open(tab?: SheetTab): void {
    layoutStore.setState({ sheetOpen: true, sheetTab: tab ?? sheetNow().tab });
    if (!onPhone() || goingBack) return;
    if (!isMarked(window.history.state)) window.history.pushState(withMark(window.history.state), '');
  },

  /** Put the sheet away. The page that is open stays open. */
  close(): void {
    layoutStore.setState({ sheetOpen: false, sheetTab: sheetNow().tab });
    if (typeof window === 'undefined' || goingBack || !isMarked(window.history.state)) return;
    // Still on the step that was added when the sheet came up: take it back.
    goingBack = true;
    // Should the browser never answer (it always does), do not wait for ever.
    goingBackTimer = setTimeout(settle, 1000);
    window.history.back();
  },

  toggle(): void {
    if (sheetNow().open) sheetActions.close();
    else sheetActions.open();
  },

  /** Show the other half without closing. */
  show(tab: SheetTab): void {
    layoutStore.setState({ sheetTab: tab });
  },

  /**
   * Start listening to the browser's Back and Forward buttons. Called once by
   * the sheet when it is on the page; returns the function that stops it.
   */
  followHistory(): () => void {
    if (typeof window === 'undefined') return () => undefined;
    lastAddress = address();
    const stopRouter = router.subscribe(() => {
      // Back and Forward are handled by onPop, which needs the address from before.
      if (router.getNavigation().kind !== 'pop') lastAddress = address();
    });
    window.addEventListener('popstate', onPop);
    // The page was reloaded on the step where the sheet was up: it is up again.
    if (onPhone() && isMarked(window.history.state)) layoutStore.setState({ sheetOpen: true, sheetTab: sheetNow().tab });
    return () => {
      stopRouter();
      window.removeEventListener('popstate', onPop);
      settle();
    };
  },
};
