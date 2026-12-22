/**
 * The Milestone 1 checks, shared by the four folding.<ID>.test.ts files (one
 * file per protein so that they run in parallel).
 * Farrel: you do not need to open this folder.
 *
 * Every run uses the numbers baked into the bundled model (data/<ID>.json,
 * from tools/structures/calibration.json), the fold run is the same code the
 * worker runs (worker/schedule.ts), and the seeds are simply 1 to 10.
 *
 * What "folded" means in (c): the schedule cooled the chain and confirmed it
 * within the budget, AND afterwards, with the schedule finished and nothing
 * but the thermostat at tNative acting, the chain has mean Q > 0.96 and mean
 * Cα RMSD < 3 Å over the last 10,000 of 50,000 further steps
 * (calibration/nativeCheck.ts). Reaching Q > 0.9 once is not enough: that
 * alone used to pass a misfolded ubiquitin.
 *
 * Honest history of these seeds (details in calibration/README.md): the fold
 * temperatures were chosen on seeds 1001 and up, but the 1UBQ fold temperature
 * was raised after a trap was noticed in seed 21 of the old seeds 1-40 table,
 * and the check that the schedule now makes (10,000 steps, mean Q 0.96) was
 * designed with runs of seeds 1 to 160 in view. Seeds that nothing was ever
 * looked at before are in calibration/results/foldtable-fresh.json.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadBundledModel } from './data';
import type { BundledModelId } from './data';
import { GoEngine } from './engine';
import type { GoModel } from './types';
import { AFTER_STEPS, NATIVE_Q, NATIVE_RMSD, TAIL_STEPS, measureNativeTail } from './calibration/nativeCheck';
import { CHECK_STEPS, CONFIRM_Q, FOLDED_Q, runFoldSchedule } from './worker/schedule';

/** Seeds of the ten fold runs. */
export const FOLD_SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
/** A fold run may take this many times the measured median (to its confirmed cooling) before it counts as failed. */
export const FOLD_BUDGET_FACTOR = 20;
/** The milestone bar: at least this many of the ten runs must fold. */
export const REQUIRED_FOLDS = 8;

function quantile(values: readonly number[], q: number): number {
  const s = [...values].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export interface SuiteOptions {
  /** Length of the native-state run, in steps. */
  nativeSteps: number;
}

export function describeFolding(id: BundledModelId, options: SuiteOptions): void {
  describe(`${id}: the simulation folds it`, () => {
    let model: GoModel;
    beforeAll(async () => {
      model = await loadBundledModel(id);
    });

    it('(a) the native state stays folded at tNative', () => {
      const c = model.calibration;
      const e = new GoEngine(model, { seed: 101 });
      expect(e.temperature).toBe(c.tNative);
      expect(e.dt).toBe(c.dt);
      expect(e.friction).toBe(c.friction);
      const SAMPLE = 500;
      const samples = Math.floor(options.nativeSteps / SAMPLE);
      let sumQ = 0;
      let minQ = 1;
      let sumRmsd = 0;
      let maxRmsd = 0;
      let tailQ = 0;
      const tailStart = Math.floor(samples * 0.9);
      for (let s = 0; s < samples; s++) {
        e.step(SAMPLE);
        const q = e.getQ();
        const r = e.getRmsd();
        sumQ += q;
        sumRmsd += r;
        if (q < minQ) minQ = q;
        if (r > maxRmsd) maxRmsd = r;
        if (s >= tailStart) tailQ += q;
      }
      const meanQ = sumQ / samples;
      const meanRmsd = sumRmsd / samples;
      tailQ /= samples - tailStart;
      console.log(
        `[fold ${id}] (a) native at T = ${c.tNative}: ${samples * SAMPLE} steps (${e.time.toFixed(0)} τ), mean Q ${meanQ.toFixed(3)}, ` +
          `lowest Q ${minQ.toFixed(2)}, mean RMSD ${meanRmsd.toFixed(2)} Å, highest RMSD ${maxRmsd.toFixed(2)} Å, rollbacks ${e.recoveries}`,
      );
      expect(meanQ).toBeGreaterThan(0.95);
      expect(tailQ).toBeGreaterThan(0.95); // still there at the end, not drifting away
      expect(minQ).toBeGreaterThan(0.5); // never anywhere near unfolded
      expect(meanRmsd).toBeLessThan(2);
      expect(e.recoveries).toBe(0);
      expect(e.capEvents).toBe(0);
    });

    it('(b) the native state unfolds at tUnfold', () => {
      const c = model.calibration;
      const BUDGET = 100_000;
      const lines: string[] = [];
      for (const seed of [201, 202, 203]) {
        const e = new GoEngine(model, { seed, temperature: c.tUnfold });
        expect(e.getQ()).toBe(1);
        let steps = 0;
        while (steps < BUDGET && e.getQ() >= 0.3) {
          e.step(100);
          steps += 100;
        }
        const reached = e.getQ() < 0.3;
        let after = 0;
        for (let k = 0; k < 40; k++) {
          e.step(500);
          after += e.getQ();
        }
        after /= 40;
        lines.push(`seed ${seed}: Q < 0.3 after ${steps} steps, mean Q over the next 20,000 steps ${after.toFixed(2)}, RMSD ${e.getRmsd().toFixed(1)} Å`);
        expect(reached).toBe(true);
        expect(after).toBeLessThan(0.4); // and it stays unfolded
        expect(e.recoveries).toBe(0);
      }
      console.log(`[fold ${id}] (b) unfolding from native at T = ${c.tUnfold}:\n  ` + lines.join('\n  '));
    });

    it(`(c) an extended chain folds to the native structure in at least ${REQUIRED_FOLDS} of ${FOLD_SEEDS.length} seeded runs`, () => {
      const c = model.calibration;
      expect(c.foldSteps).toBeGreaterThan(0);
      const budget = FOLD_BUDGET_FACTOR * (c.foldSteps ?? 0);
      const rows: string[] = [];
      const steps: number[] = [];
      const seconds: number[] = [];
      let confirmed = 0;
      let native = 0;
      let failedChecks = 0;
      let melts = 0;
      for (const seed of FOLD_SEEDS) {
        const e = new GoEngine(model, { seed });
        const t0 = performance.now();
        const r = runFoldSchedule(e, seed, budget);
        const s = (performance.now() - t0) / 1000;
        seconds.push(s);
        failedChecks += r.controller.reheats;
        melts += r.controller.melts;
        let line = `(Q = ${r.q.toFixed(2)} at the end, ${r.controller.reheats} failed checks)`;
        let isNative = false;
        if (r.success) {
          confirmed++;
          // The schedule is finished: it has cooled the chain and will not touch it again.
          expect(r.controller.confirmed).toBe(true);
          expect(e.temperature).toBe(c.tNative);
          expect(r.controller.lastCheckQ).toBeGreaterThanOrEqual(CONFIRM_Q);
          // Now judge the structure independently of the schedule, with RMSD as well as Q.
          const tail = measureNativeTail(e);
          expect(e.temperature).toBe(c.tNative);
          isNative = tail.native;
          if (isNative) native++;
          line =
            `first Q > ${FOLDED_Q} at ${String(r.firstSettleSteps).padStart(7)}, failed checks ${r.controller.reheats} (melted ${r.controller.melts}x); ` +
            `${AFTER_STEPS} steps later: mean Q ${tail.meanQ.toFixed(3)}, mean RMSD ${tail.meanRmsd.toFixed(2)} Å${isNative ? '' : '  NOT NATIVE'}`;
        }
        steps.push(isNative ? r.steps : budget);
        expect(e.recoveries).toBe(0);
        expect(e.hardResets).toBe(0);
        rows.push(`  seed ${String(seed).padStart(2)}: ${r.success ? 'folded' : 'FAILED'} ${String(r.steps).padStart(8)} steps ${s.toFixed(2).padStart(6)} s  ${line}`);
      }
      console.log(
        `[fold ${id}] (c) extended chain at T = ${c.tFold}; cooled to ${c.tNative} when Q > ${FOLDED_Q}; check = mean Q >= ${CONFIRM_Q} over ${CHECK_STEPS} steps; ` +
          `dt ${c.dt}, friction ${c.friction}, budget ${budget} steps\n` +
          rows.join('\n') +
          `\n  native ${native}/${FOLD_SEEDS.length} (mean Q > ${NATIVE_Q} and RMSD < ${NATIVE_RMSD} Å over the last ${TAIL_STEPS} steps); confirmed by the schedule ${confirmed}/${FOLD_SEEDS.length}; ` +
          `steps to the confirmed cooling: median ${Math.round(quantile(steps, 0.5))}, 90th percentile ${Math.round(quantile(steps, 0.9))}, longest ${Math.max(...steps)}; ` +
          `median ${quantile(seconds, 0.5).toFixed(2)} s in Node; ${failedChecks} failed checks and ${melts} melts in all`,
      );
      expect(native).toBeGreaterThanOrEqual(REQUIRED_FOLDS);
      // The schedule must not call something folded that is not: every run it confirmed is native.
      expect(native).toBe(confirmed);
    });
  });
}
