/**
 * pulling.ts: the numbers of a pull that the stage, the interaction code and
 * the test rig must agree on. No three, no DOM.
 * Farrel: you do not need to open this file.
 *
 * A pull is one spring in the simulation, from one bead to a point the visitor
 * holds. Nothing else is moved. Four things shape how it feels:
 *   - the free end never runs far ahead of the bead (PULL_FREE, PULL_MAX), so
 *     the force rises smoothly to a limit instead of yanking;
 *   - the free end is a point of the picture, whose middle is the chain's
 *     centre: the stage sends it to the simulation again with every snapshot.
 *     (In a game on a long chain it is an anchor instead, sent only when it
 *     moves, and the friction is not raised: challengeRules.ts,
 *     anchorFromResidues.)
 *   - while a bead is held the simulation's friction is raised to
 *     PULL_FRICTION. At the calibrated friction (0.1/τ, chosen so folding is
 *     quick to watch) the whole folded molecule would simply be towed after
 *     the pointer, 150 to 300 Å in a few seconds, without changing shape. In
 *     thicker "water" the rest of the chain lags behind and the pull stretches
 *     it. Friction changes how fast things move, not which shape is favoured:
 *     no force is added.
 *   - the spring's stiffness outside the game is DIRECTOR.pullStiffness
 *     (FoldDirector.ts; why it is 3 ε/Å² is written there). With PULL_MAX that
 *     would be up to 27 ε/Å; the engine never lets the spring pull harder than
 *     20 ε/Å.
 *
 * MEASURED in Chromium with a real mouse on the production build (1440 px
 * wide; each of the four folded proteins; a residue in the middle of the chain
 * and one at its end, dragged away from the middle of the picture; RMSD after
 * superposition, sampled every frame; two runs; before a pull it was 0.5 to 1.8 Å):
 *   drag 80 px (3 to 5 Å), held 1 s:      RMSD up to 1.2 to 2.3 Å, 75 to 96 % folded;
 *                                         folded again 0.1 to 0.2 s after release
 *   drag 160 px (6 to 10 Å), held 1.5 s:  2.0 to 6.5 Å, 55 to 77 % folded; 0.1 to 2 s
 *   drag 300 px (11 to 18 Å), held 2.5 s: 3.9 to 10.4 Å, 25 to 51 % folded; 0.2 to 6 s
 *                                         (Trp-cage once took 18 s)
 * With a stiffness of 1 the same drags gave 1.0 to 2.1, 1.5 to 3.3 and 3.1 to
 * 8.8 Å. The shortest drag still mostly shows as the held residue following
 * the pointer; from about 150 px the helix or strand next to it visibly comes
 * apart. Every pull folded back.
 *
 * KNOWN WEAKNESS: this is done from outside the simulation (friction command +
 * re-sent target). A spring defined in the chain's own centre-of-mass frame
 * inside the engine would be cleaner and would not need the friction change.
 */

/** The spring's free end follows the pointer freely up to this far from the bead (Å) ... */
export const PULL_FREE = 4;
/** ... and never gets further ahead of it than this (Å). */
export const PULL_MAX = 9;
/** Langevin friction while a bead is held, 1/τ. */
export const PULL_FRICTION = 3;
/** Cα–Cα distance along the chain, Å. */
const BOND = 3.8;
/**
 * The simulation stops following a pull target further than (contour length + 50 Å) from its origin.
 * A chain whose centre has been pulled this share of that distance away is let go; the simulation then
 * brings it back to its origin, which does not show (the picture follows the chain).
 */
const PULL_RANGE_SHARE = 0.5;

/** How far (Å) the centre of a chain of n residues may be pulled from the simulation's origin before it is let go. */
export function pullRange(n: number): number {
  return PULL_RANGE_SHARE * ((n > 1 ? n - 1 : 1) * BOND + 50);
}
