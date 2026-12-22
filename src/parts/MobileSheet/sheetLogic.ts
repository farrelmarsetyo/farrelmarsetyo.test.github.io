/**
 * sheetLogic: the decisions of the phone sheet, kept apart from the page so
 * they can be tested without a browser.
 *  - is the sheet up, and on which half? (whatIsShown)
 *  - does letting go of a dragged sheet put it away? (dragOutcome)
 *  - which step of the browser's Back button belongs to the open sheet? (isMarked, withMark)
 *  - does a press on a link in the menu show the content? (opensContent)
 * Farrel: you do not need to open this file.
 */
import type { SheetTab } from '../../state/layoutStore';

/**
 * Until the visitor opens or closes the sheet (chosen === null) the address
 * decides: a direct link to an item or a page shows it at once, on the
 * content; the start page shows the protein.
 */
export function whatIsShown(onStartPage: boolean, chosen: boolean | null, tab: SheetTab): { open: boolean; tab: SheetTab } {
  if (chosen !== null) return { open: chosen, tab };
  return onStartPage ? { open: false, tab } : { open: true, tab: 'content' };
}

/** Pulling up does almost nothing; pulling down moves the sheet with the finger. */
export function dragOffset(pulled: number): number {
  return pulled >= 0 ? pulled : Math.max(-12, pulled / 6);
}

export interface DragEnd {
  /** How far down the sheet was pulled when the finger let go, in pixels. */
  distance: number;
  /** How fast it was moving at that moment, in pixels per millisecond (down is positive). */
  velocity: number;
  /** The sheet's height in pixels. */
  height: number;
}

/** A quick flick down counts; so does this share of the sheet's height. */
export const FLICK_VELOCITY = 0.5;
export const CLOSE_SHARE = 0.3;
/** A finger must travel this far before it counts as pulling (less is a tap on a button). */
export const DRAG_START = 8;

/** Letting go: put the sheet away after a flick down or a long pull, otherwise it goes back up. */
export function dragOutcome({ distance, velocity, height }: DragEnd): 'close' | 'stay' {
  if (distance <= 0) return 'stay';
  // Moving back up when let go: the visitor changed their mind.
  if (velocity < -0.1) return 'stay';
  if (velocity >= FLICK_VELOCITY && distance >= DRAG_START) return 'close';
  return distance >= Math.max(64, height * CLOSE_SHARE) ? 'close' : 'stay';
}

/** The name under which the browser's history remembers "the sheet was up at this step". */
const MARK = 'sheet';

export function isMarked(state: unknown): boolean {
  return typeof state === 'object' && state !== null && (state as Record<string, unknown>)[MARK] === true;
}

/** The same history state (the router keeps its step counter there) with the mark added. */
export function withMark(state: unknown): Record<string, unknown> {
  const kept = typeof state === 'object' && state !== null ? (state as Record<string, unknown>) : {};
  return { ...kept, [MARK]: true };
}

/** What a popped history step means for the sheet. */
export function afterPop(marked: boolean, sameAddress: boolean): 'open' | 'close' | 'leave' {
  if (marked) return 'open';
  // Back from the step that was added when the sheet came up: the sheet goes away, the page stays.
  return sameAddress ? 'close' : 'leave';
}

export interface PressedLink {
  /** The link opens in another tab or window, or downloads a file. */
  leavesThePage: boolean;
  /** The link's address belongs to this website. */
  sameSite: boolean;
  /** The address is a page of the site (not a file such as the CV). */
  knownPage: boolean;
  /** Ctrl, Cmd, Shift or Alt was held, or it was not the main button. */
  modified: boolean;
}

/** A plain press on a link in the menu half that leads to a page of this site: show the content half. */
export function opensContent(link: PressedLink): boolean {
  return !link.modified && !link.leavesThePage && link.sameSite && link.knownPage;
}
