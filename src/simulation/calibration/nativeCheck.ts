/**
 * "Is this chain in its native structure?", judged the same way by the fold
 * tests (foldingSuite.ts) and the fold tables (foldtable.ts, heldout.ts).
 * Farrel: you do not need to open this folder.
 *
 * It is deliberately separate from the fold schedule's own check
 * (worker/schedule.ts): the schedule decides from Q alone, as a visitor could,
 * while this also looks at the Cα RMSD after superposition, and runs after the
 * schedule has finished.
 *
 * The two limits come from measurement (checkdesign.ts; calibration/README.md,
 * "Telling native from almost native"):
 *   - mean Q over 10,000 steps at tNative: for a native chain never below
 *     0.966 for any of the four proteins (1,200 blocks each); the wrong
 *     structures found so far sit at 0.92 to 0.95.
 *   - mean RMSD over the same 10,000 steps: native up to 1.25 Å for 1L2Y, 1YRF
 *     and 1PGB and up to 2.5 Å for 1UBQ (its last four residues have at most
 *     one native contact each and swing about); ubiquitin's misplaced strand
 *     is 3.9 to 4.1 Å.
 *
 * Two known limits of this verdict, both seen once measured more widely:
 *   - it looks at one 10,000-step window, and a native chain can be caught in
 *     a rare excursion (1 villin run in 200 on fresh seeds: Q 0.950 and RMSD
 *     2.2 Å in that window, 0.98 to 0.99 and 0.8 Å in the windows before and
 *     after);
 *   - the fixed 3 Å suits compact proteins. A protein whose native state is
 *     itself floppier than that (2PTL, whose first 15 residues have no
 *     native contact: 4.6 Å at tNative) fails it even when folded. heldout.ts therefore also reports a
 *     limit relative to each protein's own native state.
 */
import type { GoEngine } from '../engine';

/** Mean Q over the tail must exceed this. */
export const NATIVE_Q = 0.96;
/** Mean Cα RMSD over the tail must stay below this, Å. */
export const NATIVE_RMSD = 3;
/** Steps run before the verdict, and the part at the end that is averaged. */
export const AFTER_STEPS = 50_000;
export const TAIL_STEPS = 10_000;
const SAMPLE_EVERY = 250;

export interface NativeTail {
  meanQ: number;
  meanRmsd: number;
  native: boolean;
}

/**
 * Runs the engine `afterSteps` further steps at whatever temperature it is at
 * and averages Q and RMSD over the last `tailSteps` of them.
 */
export function measureNativeTail(engine: GoEngine, afterSteps = AFTER_STEPS, tailSteps = TAIL_STEPS): NativeTail {
  let done = 0;
  let sumQ = 0;
  let sumRmsd = 0;
  let count = 0;
  while (done < afterSteps) {
    engine.step(SAMPLE_EVERY);
    done += SAMPLE_EVERY;
    if (done > afterSteps - tailSteps) {
      sumQ += engine.getQ();
      sumRmsd += engine.getRmsd();
      count++;
    }
  }
  const meanQ = count > 0 ? sumQ / count : engine.getQ();
  const meanRmsd = count > 0 ? sumRmsd / count : engine.getRmsd();
  return { meanQ, meanRmsd, native: meanQ > NATIVE_Q && meanRmsd < NATIVE_RMSD };
}
