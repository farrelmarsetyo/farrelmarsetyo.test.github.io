/**
 * pinch.ts: how far the camera moves when two fingers pinch the molecule viewer.
 * Farrel: you do not need to open this folder.
 *
 * The rule is the one phones have taught everyone: the picture grows as much as
 * the fingers move apart. Fingers twice as far apart, the structure twice as
 * large; fingers back where they started, the structure back where it was.
 *
 * Mol*'s own pinch does not do that. It tells us, for every movement of the
 * fingers, `fraction` (the fingers' distance at the start of the pinch divided
 * by their distance now) and `fractionDelta` (how much `fraction` changed since
 * the last movement), and then multiplies the camera's distance by
 * 1 + fractionDelta each time. Those steps do not add up to `fraction`:
 * measured, opening the fingers to twice their distance brought the camera to
 * 0.6 of its distance (not 0.5), and closing them again took it to 2.6 times
 * that (not 2), so a pinch out and back left the structure 56 % further away.
 *
 * So the viewer switches Mol*'s pinch zoom off and applies this instead. No
 * Mol* import here: the engine (engine/MoleculeViewer.ts) calls it.
 */

/** One movement of the fingers never changes the distance by more than this factor either way (a guard against a wild reading). */
const LARGEST_STEP = 4;

/**
 * By what the camera's distance to the structure is multiplied for one
 * movement of the fingers. Below 1 = closer (the fingers moved apart).
 * 1 for anything that is not a usable reading.
 */
export function pinchDistanceFactor(fraction: number, fractionDelta: number): number {
  const before = fraction - fractionDelta;
  if (!Number.isFinite(fraction) || !Number.isFinite(before) || fraction <= 0 || before <= 0) return 1;
  const factor = fraction / before;
  return Math.min(LARGEST_STEP, Math.max(1 / LARGEST_STEP, factor));
}
