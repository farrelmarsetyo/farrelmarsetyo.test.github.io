/**
 * pulling.ts: the numbers of a pull that the stage, the interaction code and
 * the test rig must agree on. No three, no DOM.
 * Farrel: you do not need to open this file.
 *
 * A pull is one spring in the simulation, from one bead to a point the visitor
 * holds. Nothing else is moved. Three things shape how it feels:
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
 *     it. Measured in Chromium with a real mouse (1440 px wide, drag of 400 px,
 *     about 27 Å, held 3 s): villin from 0.8 to 4.4 Å RMSD (50 % of contacts),
 *     folded again 0.4 s after release; its end residue to 6.1 Å, 1.8 s;
 *     protein G 6.0 Å, 0.1 s; ubiquitin 8.4 Å, 0.4 s; Trp-cage 4.1 Å, 4 s. The
 *     middle of the molecule stayed within 5 px of where it was.
 *     Friction changes how fast things move, not which shape is favoured: no
 *     force is added.
 *
 * KNOWN WEAKNESS: this is done from outside the simulation (friction command +
 * re-sent target). A spring defined in the chain's own centre-of-mass frame
 * inside the engine would be cleaner and would not need the friction change.
 */

/** The spring's free end follows the pointer freely up to this far from the bead (Å) ... */
export const PULL_FREE = 4;
/** ... and never gets further ahead of it than this (Å). With a stiffness of 1 ε/Å² that is at most 9 ε/Å of pull. */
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
