/**
 * The fold schedule's mechanics: what it does to the thermostat and when.
 * (That it actually folds the four proteins is in ../folding.<ID>.test.ts.)
 */
import { describe, expect, it } from 'vitest';
import { measureNativeTail } from '../calibration/nativeCheck';
import { loadBundledModel } from '../data';
import { GoEngine } from '../engine';
import type { GoModel } from '../types';
import {
  CHECK_STEPS,
  CONFIRM_Q,
  FOLDED_Q,
  FoldController,
  LOOK_EVERY,
  MELTED_Q,
  MELT_HOLD_STEPS,
  WARM_STEPS_MAX,
  WARM_STEPS_MIN,
  expectedFoldSteps,
  recommendedStepsPerSecond,
  runFoldSchedule,
} from './schedule';
import type { FoldStage } from './schedule';

interface Transition {
  /** Steps since the start of the run at which the new stage was first seen. */
  at: number;
  stage: FoldStage;
  temperature: number;
  q: number;
}

/** Follows a run in pieces of LOOK_EVERY steps and notes every change of stage. */
function trace(engine: GoEngine, controller: FoldController, maxSteps: number, stop: (t: Transition[]) => boolean): Transition[] {
  const out: Transition[] = [{ at: 0, stage: controller.stage, temperature: engine.temperature, q: engine.getQ() }];
  for (let s = LOOK_EVERY; s <= maxSteps; s += LOOK_EVERY) {
    controller.advance(engine, LOOK_EVERY);
    if (controller.stage !== out[out.length - 1].stage) {
      out.push({ at: controller.stepsSinceStart(engine), stage: controller.stage, temperature: engine.temperature, q: engine.getQ() });
      if (stop(out)) break;
    }
  }
  return out;
}

describe('fold schedule', () => {
  it('a seeded run does not depend on the size of the pieces it is stepped in', async () => {
    const model = await loadBundledModel('1L2Y');
    const runs = [LOOK_EVERY, 37, 1000, 1, 6001].map((piece) => {
      const e = new GoEngine(model, { seed: 1 });
      return { piece, e, r: runFoldSchedule(e, 4, 500_000, piece) };
    });
    const ref = runs[0];
    expect(ref.r.success).toBe(true);
    expect(ref.r.steps % LOOK_EVERY).toBe(0);
    expect(ref.r.totalSteps).toBe(ref.r.steps + CHECK_STEPS);
    // Bigger pieces run on past the end of the check; bring every engine to one step count to compare the chains.
    const target = ref.r.steps + CHECK_STEPS + 7000;
    for (const run of runs) {
      expect(run.r.steps).toBe(ref.r.steps);
      expect(run.r.firstSettleSteps).toBe(ref.r.firstSettleSteps);
      expect(run.r.controller.lastCheckQ).toBe(ref.r.controller.lastCheckQ);
      expect(run.r.controller.reheats).toBe(ref.r.controller.reheats);
      expect(run.e.stepCount).toBeLessThanOrEqual(target);
      run.e.step(target - run.e.stepCount);
      expect(Array.from(run.e.positions)).toEqual(Array.from(ref.e.positions));
    }
  });

  it('fold -> cool -> check; a passed check ends the schedule for good', async () => {
    const model = await loadBundledModel('1L2Y');
    const c = model.calibration;
    const e = new GoEngine(model, { seed: 1 });
    const controller = new FoldController(model);
    expect(controller.stage).toBe('idle');
    expect(controller.phase).toBe('idle');
    controller.start(e, 2);
    expect(controller.stage).toBe('fold');
    expect(controller.phase).toBe('folding');
    expect(e.temperature).toBe(c.tFold);
    expect(e.getQ()).toBe(0);
    const t = trace(e, controller, 500_000, (all) => all[all.length - 1].stage === 'done');
    const stages = t.map((x) => x.stage);
    // No failed check for this seed: straight through.
    expect(stages).toEqual(['fold', 'check', 'done']);
    expect(t[1].temperature).toBe(c.tNative);
    expect(t[1].at).toBe(controller.settleSteps);
    expect(t[1].at).toBe(controller.firstSettleSteps);
    // The check is exactly CHECK_STEPS long and its verdict is the mean Q over it.
    expect(t[2].at - t[1].at).toBe(CHECK_STEPS);
    expect(controller.lastCheckQ).toBeGreaterThanOrEqual(CONFIRM_Q);
    expect(controller.confirmed).toBe(true);
    expect(controller.phase).toBe('settled');
    expect(controller.reheats).toBe(0);

    // Finished means finished: whatever happens next, the schedule leaves the thermostat alone.
    e.setTemperature(c.tUnfold);
    controller.advance(e, 30_000);
    expect(e.getQ()).toBeLessThan(0.5);
    expect(e.temperature).toBe(c.tUnfold);
    expect(controller.stage).toBe('done');
    expect(controller.stepsSinceStart(e)).toBe(t[2].at + 30_000);
  });

  it('a failed check warms the chain; a second failure melts it; then it folds again from unfolded', async () => {
    // Villin with a "native" temperature that is far too hot to pass the check
    // (mean Q about 0.85 at 0.8), so that every check fails and the whole cycle can be seen.
    const real = await loadBundledModel('1YRF');
    const model: GoModel = { ...real, calibration: { ...real.calibration, tNative: 0.8 } };
    const c = model.calibration;
    const e = new GoEngine(model, { seed: 1 });
    const controller = new FoldController(model);
    controller.start(e, 5);
    const t = trace(e, controller, 2_000_000, (all) => all.filter((x) => x.stage === 'check').length === 3);
    expect(t.map((x) => x.stage)).toEqual(['fold', 'check', 'warm', 'check', 'melt', 'fold', 'check']);
    const [, check1, warm, check2, melt, fold2, check3] = t;
    // First cooling, then a failed check, exactly CHECK_STEPS later.
    expect(check1.temperature).toBe(c.tNative);
    expect(warm.at - check1.at).toBe(CHECK_STEPS);
    expect(warm.temperature).toBe(c.tFold);
    // Warm: at tFold for at least warmSteps, then cooled again at the first look with Q > 0.9.
    expect(controller.warmSteps).toBe(6000); // half of villin's 12,000-step median fold
    expect(check2.at - warm.at).toBeGreaterThanOrEqual(controller.warmSteps);
    expect(check2.temperature).toBe(c.tNative);
    // Second failure: melt at tUnfold.
    expect(melt.at - check2.at).toBe(CHECK_STEPS);
    expect(melt.temperature).toBe(c.tUnfold);
    // Melt: until Q < MELTED_Q and then MELT_HOLD_STEPS more; back at tFold, really unfolded.
    expect(fold2.at - melt.at).toBeGreaterThanOrEqual(MELT_HOLD_STEPS + LOOK_EVERY);
    expect(fold2.at - melt.at).toBeLessThan(MELT_HOLD_STEPS + 20_000);
    expect(fold2.temperature).toBe(c.tFold);
    expect(fold2.q).toBeLessThan(MELTED_Q + 0.1);
    // And it folds again from there (at tFold) and is cooled for a third check.
    expect(check3.at - fold2.at).toBeGreaterThan(1000);
    expect(check3.temperature).toBe(c.tNative);
    expect(controller.reheats).toBe(2);
    expect(controller.melts).toBe(1);
    expect(controller.lastCheckQ).toBeLessThan(CONFIRM_Q);
    expect(controller.firstSettleSteps).toBe(check1.at);
    expect(controller.settleSteps).toBe(check3.at);
    expect(controller.confirmed).toBe(false);
    // runFoldSchedule reports such a run as a failure when the budget runs out; it never calls it folded.
    const r = runFoldSchedule(new GoEngine(model, { seed: 1 }), 5, 150_000);
    expect(r.success).toBe(false);
    expect(r.totalSteps).toBeGreaterThanOrEqual(150_000);
    expect(r.controller.reheats).toBeGreaterThan(0);
  });

  it('a pull during the check puts the check off until the chain is let go', async () => {
    const model = await loadBundledModel('1L2Y');
    const e = new GoEngine(model, { seed: 1 });
    const controller = new FoldController(model);
    controller.start(e, 2);
    trace(e, controller, 500_000, (all) => all[all.length - 1].stage === 'check');
    expect(controller.stage).toBe('check');
    controller.advance(e, CHECK_STEPS - 2 * LOOK_EVERY);
    // A feeble pull that does not disturb the fold: the check may still not finish while it lasts.
    const x = e.positions;
    e.setPull(0, x[0], x[1], x[2], 0.01);
    controller.advance(e, 3 * CHECK_STEPS);
    expect(controller.stage).toBe('check');
    expect(Number.isNaN(controller.lastCheckQ)).toBe(true);
    e.clearPull();
    controller.advance(e, CHECK_STEPS - LOOK_EVERY);
    expect(controller.stage).toBe('check');
    controller.advance(e, LOOK_EVERY);
    expect(controller.stage).toBe('done');
  });

  it('cancel stops it; an idle controller just steps the engine', async () => {
    const model = await loadBundledModel('1L2Y');
    const c = model.calibration;
    const e = new GoEngine(model, { seed: 1 });
    const controller = new FoldController(model);
    controller.advance(e, 500);
    expect(e.stepCount).toBe(500);
    expect(e.temperature).toBe(c.tNative);
    controller.start(e, 9);
    controller.advance(e, 1000);
    controller.cancel();
    expect(controller.phase).toBe('idle');
    e.setTemperature(c.tUnfold);
    controller.advance(e, 20_000);
    expect(e.temperature).toBe(c.tUnfold);
    expect(e.stepCount).toBe(21_500);
    // restart() is for a run in progress only.
    controller.restart(e);
    expect(controller.phase).toBe('idle');
    expect(e.temperature).toBe(c.tUnfold);
  });

  it('warm-up length and playback speed follow the median fold length', async () => {
    const cal = (await loadBundledModel('1YRF')).calibration;
    const withSteps = (foldSteps: number | undefined, n = 35): Pick<GoModel, 'n' | 'calibration'> => ({ n, calibration: { ...cal, foldSteps } });
    expect(new FoldController(withSteps(12_000)).warmSteps).toBe(6000);
    expect(new FoldController(withSteps(1000)).warmSteps).toBe(WARM_STEPS_MIN);
    expect(new FoldController(withSteps(500_000)).warmSteps).toBe(WARM_STEPS_MAX);
    expect(new FoldController(withSteps(5800)).warmSteps % LOOK_EVERY).toBe(0);
    expect(expectedFoldSteps(withSteps(12_000))).toBe(12_000);
    expect(expectedFoldSteps(withSteps(undefined, 50))).toBe(15 * 50 * 50);
    expect(expectedFoldSteps(withSteps(NaN, 10))).toBe(5000);
    expect(recommendedStepsPerSecond(withSteps(12_000))).toBe(2400);
    expect(recommendedStepsPerSecond(withSteps(100))).toBe(200);
    for (const id of ['1L2Y', '1YRF', '1PGB', '1UBQ'] as const) {
      const model = await loadBundledModel(id);
      expect(recommendedStepsPerSecond(model) * 5).toBeCloseTo(model.calibration.foldSteps ?? NaN, -3);
    }
  });
});

describe('fold schedule: the wrong structures it exists for', () => {
  // Found by running the schedule on seeds 1 to 160 (calibration/README.md, "Telling native from
  // almost native"). These seeds are regression tests for two particular traps, chosen BECAUSE
  // they go wrong; they say nothing about how often that happens (the fold tables do).

  /** Runs the fold run only as far as its first cooling, then leaves the chain cold with no schedule at all. */
  function coolAndLeave(model: GoModel, seed: number): { coolingAt: number; meanQ: number; meanRmsd: number; native: boolean } {
    const e = new GoEngine(model, { seed });
    const controller = new FoldController(model);
    controller.start(e, seed);
    while (controller.stage !== 'check') controller.advance(e, LOOK_EVERY);
    const coolingAt = controller.settleSteps;
    controller.cancel();
    return { coolingAt, ...measureNativeTail(e) };
  }

  it('ubiquitin, seed 12: Q > 0.9 with the last strand misplaced. The check fails, warming does not help, melting does', async () => {
    const model = await loadBundledModel('1UBQ');
    // What used to be counted as folded: cooled at the first Q > 0.9 and left alone.
    const left = coolAndLeave(model, 12);
    expect(left.meanQ).toBeGreaterThan(FOLDED_Q); // "folded" by the old criterion ...
    expect(left.meanQ).toBeLessThan(CONFIRM_Q);
    expect(left.meanRmsd).toBeGreaterThan(3); // ... but about 4 Å from the native structure
    expect(left.native).toBe(false);

    const e = new GoEngine(model, { seed: 12 });
    const r = runFoldSchedule(e, 12, 20 * (model.calibration.foldSteps ?? 0));
    expect(r.firstSettleSteps).toBe(left.coolingAt);
    expect(r.controller.reheats).toBe(2);
    expect(r.controller.melts).toBe(1);
    expect(r.success).toBe(true);
    expect(r.steps).toBeGreaterThan(left.coolingAt + 2 * CHECK_STEPS + MELT_HOLD_STEPS);
    const tail = measureNativeTail(e);
    expect(tail.native).toBe(true);
    expect(tail.meanQ).toBeGreaterThan(0.975);
    expect(tail.meanRmsd).toBeLessThan(3);
    console.log(
      `[schedule] 1UBQ seed 12: first Q > 0.9 at ${left.coolingAt} steps; left cold: mean Q ${left.meanQ.toFixed(3)}, RMSD ${left.meanRmsd.toFixed(2)} Å (wrong). ` +
        `With the check: 2 failed checks, 1 melt, native cooling at ${r.steps} steps, then mean Q ${tail.meanQ.toFixed(3)}, RMSD ${tail.meanRmsd.toFixed(2)} Å`,
    );
  });

  it('protein G, seed 4: Q > 0.9 with the last two residues flipped. The check fails and one warm-up fixes it', async () => {
    const model = await loadBundledModel('1PGB');
    const left = coolAndLeave(model, 4);
    expect(left.meanQ).toBeGreaterThan(FOLDED_Q);
    expect(left.meanQ).toBeLessThan(CONFIRM_Q);
    expect(left.meanRmsd).toBeGreaterThan(1.4); // native is 0.8 Å
    expect(left.native).toBe(false);

    const e = new GoEngine(model, { seed: 4 });
    const r = runFoldSchedule(e, 4, 20 * (model.calibration.foldSteps ?? 0));
    expect(r.firstSettleSteps).toBe(left.coolingAt);
    expect(r.controller.reheats).toBe(1);
    expect(r.controller.melts).toBe(0);
    expect(r.success).toBe(true);
    expect(r.steps).toBeGreaterThanOrEqual(left.coolingAt + CHECK_STEPS + r.controller.warmSteps);
    const tail = measureNativeTail(e);
    expect(tail.native).toBe(true);
    expect(tail.meanRmsd).toBeLessThan(1.2);
    console.log(
      `[schedule] 1PGB seed 4: first Q > 0.9 at ${left.coolingAt} steps; left cold: mean Q ${left.meanQ.toFixed(3)}, RMSD ${left.meanRmsd.toFixed(2)} Å (not native). ` +
        `With the check: 1 failed check, native cooling at ${r.steps} steps, then mean Q ${tail.meanQ.toFixed(3)}, RMSD ${tail.meanRmsd.toFixed(2)} Å`,
    );
  });
});
