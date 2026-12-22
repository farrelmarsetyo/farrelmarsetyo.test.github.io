/**
 * The calibration ESTIMATE on two proteins it was not fitted to, as an
 * automated check: crambin (1CRN, 46 residues, helices and a small sheet) and
 * the spectrin SH3 domain (1SHG, 57 residues, all sheet). Neither is bundled;
 * their PDB files are in calibration/heldout/ exactly as downloaded from the
 * RCSB. Everything about them comes from estimateCalibration(): nothing was
 * measured or adjusted for these two.
 *
 * Same criteria as the bundled proteins (foldingSuite.ts), on fewer runs: the
 * fold budget is 20 x the estimated median, and "folded" means confirmed by
 * the schedule and native by the independent check. The full experiment on 15
 * such proteins is heldout.ts.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GoEngine } from '../engine';
import { estimateCalibration } from '../model/buildGoModel';
import { pdbToGoModel } from '../model/pdbToGoModel';
import type { GoModel } from '../types';
import { expectedFoldSteps, runFoldSchedule } from '../worker/schedule';
import { HELD_OUT } from './fetch-heldout';
import { measureNativeTail } from './nativeCheck';

const SEEDS = [1, 2, 3, 4, 5] as const;
const REQUIRED = 4;
const BUDGET_FACTOR = 20;

function load(id: string): GoModel {
  const bytes = readFileSync(new URL(`./heldout/${id}.pdb`, import.meta.url));
  // The file in the repository is the one the checksum list describes.
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(HELD_OUT[id]);
  return pdbToGoModel(bytes.toString('utf8')).model;
}

describe('held-out proteins with estimated numbers', () => {
  for (const [id, n] of [
    ['1CRN', 46],
    ['1SHG', 57],
  ] as const) {
    it(`${id}: stays folded, unfolds when hot, and folds from an extended chain in at least ${REQUIRED} of ${SEEDS.length} runs`, () => {
      const model = load(id);
      const c = model.calibration;
      expect(model.n).toBe(n);
      expect(c).toEqual(estimateCalibration(model));

      // Native state at the estimated tNative.
      const nat = new GoEngine(model, { seed: 101 });
      let sumQ = 0;
      let sumRmsd = 0;
      let minQ = 1;
      for (let k = 0; k < 400; k++) {
        nat.step(500);
        const q = nat.getQ();
        sumQ += q;
        sumRmsd += nat.getRmsd();
        if (q < minQ) minQ = q;
      }
      expect(sumQ / 400).toBeGreaterThan(0.95);
      expect(minQ).toBeGreaterThan(0.5);
      expect(sumRmsd / 400).toBeLessThan(2);
      expect(nat.recoveries).toBe(0);

      // Unfolding at the estimated tUnfold.
      const hot = new GoEngine(model, { seed: 201, temperature: c.tUnfold });
      let hotSteps = 0;
      while (hotSteps < 100_000 && hot.getQ() >= 0.3) {
        hot.step(100);
        hotSteps += 100;
      }
      expect(hot.getQ()).toBeLessThan(0.3);

      // Folding with the schedule.
      const budget = BUDGET_FACTOR * expectedFoldSteps(model);
      const rows: string[] = [];
      let native = 0;
      let confirmed = 0;
      for (const seed of SEEDS) {
        const e = new GoEngine(model, { seed });
        const r = runFoldSchedule(e, seed, budget);
        let line = `FAILED (Q = ${r.q.toFixed(2)} after ${r.totalSteps} steps)`;
        if (r.success) {
          confirmed++;
          const tail = measureNativeTail(e);
          if (tail.native) native++;
          line = `${String(r.steps).padStart(7)} steps, failed checks ${r.controller.reheats}, then mean Q ${tail.meanQ.toFixed(3)}, RMSD ${tail.meanRmsd.toFixed(2)} Å${tail.native ? '' : '  NOT NATIVE'}`;
        }
        expect(e.recoveries).toBe(0);
        rows.push(`  seed ${seed}: ${line}`);
      }
      console.log(
        `[held-out ${id}] ${model.n} residues, ${model.contacts.length / 2} contacts; estimated T native/fold/melt/unfold ${c.tNative}/${c.tFold}/${c.tMelt}/${c.tUnfold}, ` +
          `median fold ${c.foldSteps} steps, budget ${budget}\n  native state: mean Q ${(sumQ / 400).toFixed(3)}, lowest ${minQ.toFixed(2)}, mean RMSD ${(sumRmsd / 400).toFixed(2)} Å; ` +
          `unfolded after ${hotSteps} steps\n` +
          rows.join('\n') +
          `\n  native ${native}/${SEEDS.length}`,
      );
      expect(native).toBeGreaterThanOrEqual(REQUIRED);
      expect(native).toBe(confirmed);
    });
  }
});
