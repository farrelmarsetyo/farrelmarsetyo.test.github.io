/**
 * resize: the sums behind the edge of the content column that can be dragged
 * (ResizeHandle.tsx). How narrow and how wide the column may get, and what a
 * key press does to its width.
 * Farrel: the starting width is "content-width" in my-site/settings.yml. You
 * do not need to open this file.
 */
import { CONTENT_WIDTH_MAX, CONTENT_WIDTH_MIN } from '../../state/storage';

/** The protein always keeps at least this many pixels (the same number as in Shell.css). */
export const PROTEIN_MIN_WIDTH = 320;
/** The content column never takes more than this share of the window. */
export const CONTENT_MAX_SHARE = 0.45;
/** One press of an arrow key, in pixels, and with Shift held down. */
export const KEY_STEP = 16;
export const KEY_STEP_BIG = 64;

export interface WidthLimits {
  min: number;
  max: number;
}

/**
 * The narrowest and widest the content column can be in a window this wide.
 * `viewportWidth` is null while the window's size is not known (on the server
 * and in the first render): then the general limits apply.
 */
export function widthLimits(viewportWidth: number | null, menuWidth: number): WidthLimits {
  if (viewportWidth === null) return { min: CONTENT_WIDTH_MIN, max: CONTENT_WIDTH_MAX };
  const share = Math.floor(viewportWidth * CONTENT_MAX_SHARE);
  const room = Math.floor(viewportWidth - menuWidth - PROTEIN_MIN_WIDTH);
  return { min: CONTENT_WIDTH_MIN, max: Math.max(CONTENT_WIDTH_MIN, Math.min(CONTENT_WIDTH_MAX, share, room)) };
}

/**
 * How wide the column really is on screen for a chosen width. The page (Shell.css)
 * only holds a width back when the protein would get less than its 320px, so a
 * width chosen in a bigger window can be a little over today's `max`.
 */
export function shownWidth(chosen: number, viewportWidth: number | null, menuWidth: number): number {
  const room = viewportWidth === null ? CONTENT_WIDTH_MAX : Math.floor(viewportWidth - menuWidth - PROTEIN_MIN_WIDTH);
  return clampWidth(chosen, { min: CONTENT_WIDTH_MIN, max: Math.max(CONTENT_WIDTH_MIN, Math.min(CONTENT_WIDTH_MAX, room)) });
}

export function clampWidth(px: number, limits: WidthLimits): number {
  return Math.round(Math.min(limits.max, Math.max(limits.min, px)));
}

/**
 * The width after dragging the edge by `dx` pixels to the right.
 * `side` is the side of the column the edge is on: with the edge on the left
 * (content column on the right of the page), dragging left makes it wider.
 */
export function draggedWidth(startWidth: number, dx: number, side: 'left' | 'right', limits: WidthLimits): number {
  return clampWidth(startWidth + (side === 'left' ? -dx : dx), limits);
}

export type KeyResult = { kind: 'width'; width: number } | { kind: 'reset' } | null;

/**
 * What a key does while the edge has the keyboard focus:
 * Left / Right move the edge that way (Shift: a bigger step), Home makes the
 * column as narrow as it goes, End as wide as it goes, Enter goes back to the
 * width from settings.yml. Any other key: null.
 */
export function widthForKey(key: string, shift: boolean, current: number, side: 'left' | 'right', limits: WidthLimits): KeyResult {
  const step = shift ? KEY_STEP_BIG : KEY_STEP;
  // Moving the edge away from the column makes the column wider.
  const outward = side === 'left' ? 'ArrowLeft' : 'ArrowRight';
  const inward = side === 'left' ? 'ArrowRight' : 'ArrowLeft';
  if (key === outward) return { kind: 'width', width: clampWidth(current + step, limits) };
  if (key === inward) return { kind: 'width', width: clampWidth(current - step, limits) };
  if (key === 'Home') return { kind: 'width', width: limits.min };
  if (key === 'End') return { kind: 'width', width: limits.max };
  if (key === 'Enter') return { kind: 'reset' };
  return null;
}
