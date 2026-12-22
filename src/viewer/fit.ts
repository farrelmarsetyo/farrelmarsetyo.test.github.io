/**
 * fit.ts: how large a structure is first drawn in the molecule viewer.
 * Farrel: you do not need to open this folder.
 *
 * Mol* fits a structure to the whole 3D area: the ball that holds the
 * structure touches the nearer pair of edges. But the top left corner of that
 * area carries text (the entry's id, its title and three numbers), and on a
 * low area (a phone on its side) the structure then lies under that text.
 *
 * The two functions here say how much further away the camera must be so that
 * the structure stays clear of the text. The structure stays in the middle of
 * the area, because that is the point it turns around.
 *   pullBackForPoints()  looks at where the atoms really are on screen. A
 *                        structure that lies flat (most do, the way they are
 *                        first shown) needs no room it does not use, so on
 *                        most screens the answer is 1: nothing to do.
 *   pullBackFor()        the same for the ball alone, when there are no atoms
 *                        to look at. More cautious.
 * No Mol* import here: the engine (engine/MoleculeViewer.ts) calls them.
 */

/** A structure is never drawn smaller than this share of what would fit the whole area, whatever the text covers. */
export const SMALLEST_FIT = 0.6;

export interface Size {
  width: number;
  height: number;
}

/**
 * By what the camera's fitted distance is multiplied (1 or more).
 * `area`: the 3D area. `covered`: the part of its top left corner that text
 * lies over, measured from that corner. Any unit, the same for both.
 */
export function pullBackFor(area: Size, covered: Size): number {
  const { width, height } = area;
  if (!(width > 0) || !(height > 0)) return 1;
  if (!(covered.width > 0) || !(covered.height > 0)) return 1;
  // The ball, as drawn: in the middle, touching the nearer pair of edges.
  const radius = Math.min(width, height) / 2;
  // From the middle to the nearest point of the covered corner.
  const across = Math.max(0, width / 2 - covered.width);
  const down = Math.max(0, height / 2 - covered.height);
  const free = Math.hypot(across, down);
  if (free >= radius) return 1;
  return Math.min(radius / Math.max(free, 1e-6), 1 / SMALLEST_FIT);
}

/** How the camera looks at the structure when the whole ball is fitted to the area. */
export interface FitView extends Size {
  /** From the camera to the point it looks at, in the unit of the points (ångström). */
  distance: number;
  /** The tangent of half the camera's opening angle, top to bottom. */
  tanHalfFov: number;
}

/**
 * By what the camera's fitted distance is multiplied (1 or more) so that no
 * atom is drawn under the text in the top left corner.
 * `points`: x, y, z of each atom (or of a sample of them) as the camera sees
 * them, from the point it looks at: x to the right, y up, z towards the
 * camera. `covered`: the text, as for pullBackFor(), in the unit of the area
 * (px). `margin`: how far the drawing reaches beyond an atom's centre, in the
 * unit of the points.
 */
export function pullBackForPoints(points: ArrayLike<number>, view: FitView, covered: Size, margin = 0): number {
  const { width, height, distance, tanHalfFov } = view;
  if (!(width > 0) || !(height > 0) || !(distance > 0) || !(tanHalfFov > 0)) return 1;
  if (!(covered.width > 0) || !(covered.height > 0)) return 1;
  // On screen, an atom is  scale * offset / (how far it is in front of the camera)  px from the middle.
  const scale = height / 2 / tanHalfFov;
  // The text's lower edge, px above the middle; its right edge, px to the right of the middle.
  const lower = height / 2 - covered.height;
  const right = covered.width - width / 2;
  let need = 1;
  for (let i = 0; i + 2 < points.length; i += 3) {
    const up = points[i + 1] + margin;
    // Below the middle: never under text at the top.
    if (up <= 0) continue;
    const depth = points[i + 2];
    // Clear because it is drawn below the text ...
    const under = lower > 0 ? ((scale * up) / lower + depth) / distance : Infinity;
    // ... or because it is drawn to the right of it (only where the text stops short of the middle: moving
    // the camera back draws everything nearer the middle, which then takes atoms away from the text).
    let beside = Infinity;
    if (right < 0) {
      const across = points[i] - margin;
      beside = across >= 0 ? 0 : ((scale * across) / right + depth) / distance;
    }
    const least = Math.min(under, beside);
    if (least > need) need = least;
  }
  return Math.min(need, 1 / SMALLEST_FIT);
}

/** Two numbers within this share of each other count as the same camera distance (the visitor has not zoomed). */
const SAME_DISTANCE = 0.005;

/**
 * Has the visitor zoomed or moved the structure since it was last fitted?
 * `moved`: how far the point the camera looks at is from where the fit put
 * it; the distances are from the camera to that point. All in the same unit.
 * Turning the structure changes neither, so a turned structure is still "as fitted".
 */
export function stillAsFitted(fittedDistance: number, distanceNow: number, moved: number): boolean {
  if (!(fittedDistance > 0) || !Number.isFinite(distanceNow) || !Number.isFinite(moved)) return false;
  return Math.abs(distanceNow - fittedDistance) <= SAME_DISTANCE * fittedDistance && moved <= SAME_DISTANCE * fittedDistance;
}

/** Three numbers: a point or a direction. */
export type Triple = ArrayLike<number>;

/** Where a fit put the camera. */
export interface FittedView {
  /** The point the camera looks at. */
  target: Triple;
  /** From the camera to that point. */
  distance: number;
  /** Where the camera stood, and which way was up. */
  position: Triple;
  up: Triple;
  /** True when that was the starting direction; false when it was the direction the visitor had turned the structure to. */
  home: boolean;
}

function apart(a: Triple, b: Triple): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/**
 * The 3D area changed size: what to do with the camera?
 *   'leave'  the visitor has zoomed or moved the structure: it stays exactly as they put it
 *   'home'   nobody has touched it: fit it again from the starting direction (which depends on
 *            the shape of the area, so a phone turned on its side lays the structure down)
 *   'keep'   the visitor has turned it (or it is spinning): fit it again, seen from where it is
 *            seen now
 * `now`: the camera as it is. A view that was fitted from a turned direction is never taken
 * back to the starting direction, however often the area changes size.
 */
export function refitChoice(fitted: FittedView | null, now: { target: Triple; position: Triple; up: Triple }, spinning = false): 'leave' | 'home' | 'keep' {
  if (fitted === null) return 'leave';
  if (!stillAsFitted(fitted.distance, apart(now.position, now.target), apart(now.target, fitted.target))) return 'leave';
  const unturned = fitted.home && !spinning && apart(now.position, fitted.position) <= SAME_DISTANCE * fitted.distance && apart(now.up, fitted.up) <= SAME_DISTANCE;
  return unturned ? 'home' : 'keep';
}
