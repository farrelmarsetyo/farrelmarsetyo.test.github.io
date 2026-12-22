/**
 * The fold run the site shows, in one place, so that the page, the tests and
 * the calibration experiments all use exactly the same thing.
 * Farrel: you do not need to open this folder.
 *
 * The schedule only ever sets the thermostat, to one of three calibrated
 * temperatures, and decides from the fraction of native contacts Q alone:
 *
 *   1. FOLD. Put the chain in an extended conformation (engine.setExtended)
 *      and run at calibration.tFold, a temperature below melting where the
 *      chain collapses and searches quickly.
 *   2. COOL. The first time Q is seen above FOLDED_Q (0.9), lower the
 *      thermostat to calibration.tNative, where a folded protein only breathes.
 *   3. CHECK. Q > 0.9 for a moment is not proof of the native structure: some
 *      runs are almost right but wrong (ubiquitin with its last strand
 *      misplaced, 4 % of runs, sits at Q = 0.94; protein G with its last two
 *      residues flipped, 14 %, at 0.93), while a native chain at tNative
 *      averages 0.987 and never fell below 0.966 over any 10,000 steps in 12
 *      million. So Q is averaged over the next CHECK_STEPS (10,000) steps. If
 *      the average is at least CONFIRM_Q (0.96) the fold is confirmed and the
 *      schedule is finished: it never touches the thermostat again.
 *   4. If the check fails, the chain is not native:
 *        - the first time, WARM it: back to tFold for at least half a typical
 *          fold run (calibration.foldSteps / 2, kept between 2,000 and 30,000
 *          steps), then COOL and CHECK again as soon as Q > 0.9. This is
 *          enough for small defects (protein G's flipped end, a villin helix
 *          not quite docked).
 *        - if the check fails again, MELT it: calibration.tUnfold until
 *          Q < MELTED_Q (0.3) and then MELT_HOLD_STEPS (10,000) steps more,
 *          and start again from step 1 with the unfolded chain. Deep traps
 *          (ubiquitin's misplaced strand) only come out this way. Measured
 *          (calibration/checkdesign.ts): 4 of 5 such chains were still trapped
 *          after 300,000 steps at tFold; taken back to tFold as soon as
 *          Q < 0.3 they went straight back into the trap 24 times in 30; after
 *          the extra 10,000 steps, 1 time in 30, which is what a fresh chain
 *          does.
 *      After a melt the next failure warms again, and so on.
 *
 * No force is added, changed or removed at any point: it is the same Gō force
 * field throughout. A visitor can do exactly the same by hand with the
 * temperature slider.
 *
 * Q is looked at on a fixed grid, every LOOK_EVERY (250) steps counted from
 * the start of the run, whatever the size of the pieces the caller steps in.
 * Together with the engine's own split-independence this makes a seeded fold
 * run reproducible on one JavaScript engine: the worker loop (SimHost) and
 * runFoldSchedule() give the same trajectory for the same seed, at any speed.
 *
 * It is NOT reproducible from one JavaScript engine to another. Measured: Node
 * 22 and Chromium 159 return Math.acos, Math.exp and Math.log values that
 * differ in the last bit for some inputs (Math.sqrt agrees), and the dynamics
 * is chaotic, so the same seed gives the same fold in both for runs of up to
 * about 5,000 steps and a different, equally valid one for longer runs. The
 * fold statistics are the same; a particular seed's fold time is not.
 */
import type { GoEngine } from '../engine';
import type { Calibration, GoModel } from '../types';
import type { FoldPhase } from './protocol';

/** The chain is cooled when more than this fraction of its native contacts is formed. */
export const FOLDED_Q = 0.9;
/** A cooled chain is accepted as native when its mean Q over the check is at least this. */
export const CONFIRM_Q = 0.96;
/** Length of the check, in steps. */
export const CHECK_STEPS = 10_000;
/** Shortest stay at tFold when a chain that failed its check is warmed up again: this fraction of foldSteps, within these limits. */
export const WARM_FRACTION = 0.5;
export const WARM_STEPS_MIN = 2_000;
export const WARM_STEPS_MAX = 30_000;
/** A chain being melted counts as unfolded below this Q ... */
export const MELTED_Q = 0.3;
/** ... and is kept at tUnfold this many steps longer, so that it forgets the shape it was trapped in. */
export const MELT_HOLD_STEPS = 10_000;
/** Q is looked at every this many steps, counted from the start of the run. */
export const LOOK_EVERY = 250;

/** The page aims for the median fold to take about this long. */
export const TARGET_FOLD_SECONDS = 5;

/** What the schedule is doing: finer than FoldPhase ('fold', 'warm' and 'melt' are all phase 'folding'). */
export type FoldStage = 'idle' | 'fold' | 'warm' | 'melt' | 'check' | 'done';

export class FoldController {
  stage: FoldStage = 'idle';
  /** How many checks failed (each one sent the chain back to be warmed or melted). */
  reheats = 0;
  /** How many of those were melts. */
  melts = 0;
  /** Steps from the start of the run to the most recent cooling (0 before the first). */
  settleSteps = 0;
  /** Steps from the start of the run to the first cooling (0 before it). */
  firstSettleSteps = 0;
  /** Mean Q of the most recent finished check (NaN before the first). */
  lastCheckQ = NaN;

  /** Shortest stay at tFold when warming, in steps (see WARM_FRACTION). */
  readonly warmSteps: number;
  private readonly calibration: Calibration;
  private startSteps = 0;
  private nextLook = LOOK_EVERY;
  /** While warming: no cooling before this step. While melting: back to tFold at this step (Infinity until Q < MELTED_Q). */
  private notBefore = 0;
  private failuresSinceMelt = 0;
  private checkSum = 0;
  private checkCount = 0;

  constructor(model: Pick<GoModel, 'n' | 'calibration'>) {
    this.calibration = model.calibration;
    const warm = Math.round((WARM_FRACTION * expectedFoldSteps(model)) / LOOK_EVERY) * LOOK_EVERY;
    this.warmSteps = Math.min(Math.max(warm, WARM_STEPS_MIN), WARM_STEPS_MAX);
  }

  /** 'folding' until the chain is cooled, 'settled' from then on (being checked, or confirmed). */
  get phase(): FoldPhase {
    switch (this.stage) {
      case 'idle':
        return 'idle';
      case 'check':
      case 'done':
        return 'settled';
      default:
        return 'folding';
    }
  }

  /** True once a cooled chain has passed its check. The schedule is then finished. */
  get confirmed(): boolean {
    return this.stage === 'done';
  }

  /** Steps taken since the run started. */
  stepsSinceStart(engine: GoEngine): number {
    return engine.stepCount - this.startSteps;
  }

  /** Begin a fold run: extended chain (re-seeded if a seed is given) at tFold. */
  start(engine: GoEngine, seed?: number): void {
    // Temperature first: setExtended draws the starting velocities at the current temperature.
    engine.setTemperature(this.calibration.tFold);
    engine.setExtended(seed);
    this.begin(engine);
  }

  /**
   * Begin a fold run from the chain as it is (no new extended chain): tFold,
   * then cool and check exactly as in start(). This is what the schedule
   * itself does after a melt. Nothing but the thermostat is touched.
   */
  startFromCurrent(engine: GoEngine): void {
    engine.setTemperature(this.calibration.tFold);
    this.begin(engine);
  }

  /**
   * The engine had to replace a broken chain by a new extended one (see
   * GoEngine.hardResets) during a run, or after one had finished: carry on as a
   * fresh run from that chain. (Nothing happens if no run was ever started or
   * the visitor cancelled it.)
   */
  restart(engine: GoEngine): void {
    if (this.stage === 'idle') return;
    engine.setTemperature(this.calibration.tFold);
    this.begin(engine);
  }

  private begin(engine: GoEngine): void {
    this.stage = 'fold';
    this.reheats = 0;
    this.melts = 0;
    this.settleSteps = 0;
    this.firstSettleSteps = 0;
    this.lastCheckQ = NaN;
    this.startSteps = engine.stepCount;
    this.nextLook = LOOK_EVERY;
    this.notBefore = 0;
    this.failuresSinceMelt = 0;
  }

  /**
   * Advance the engine by nSteps, following the schedule. Use this instead of
   * engine.step() while a run is in progress (it is plain engine.step() when
   * the schedule is idle or finished).
   */
  advance(engine: GoEngine, nSteps: number): void {
    let left = Number.isFinite(nSteps) ? Math.floor(nSteps) : 0;
    if (this.stage === 'idle' || this.stage === 'done') {
      engine.step(left);
      return;
    }
    while (left > 0) {
      const toLook = this.nextLook - (engine.stepCount - this.startSteps);
      const m = toLook < 1 ? 1 : toLook < left ? toLook : left;
      engine.step(m);
      left -= m;
      const s = engine.stepCount - this.startSteps;
      if (s >= this.nextLook) {
        this.nextLook += LOOK_EVERY;
        this.look(engine, s);
        if (this.isFinished()) {
          engine.step(left);
          return;
        }
      }
    }
  }

  private isFinished(): boolean {
    return this.stage === 'idle' || this.stage === 'done';
  }

  private look(engine: GoEngine, s: number): void {
    const c = this.calibration;
    const q = engine.getQ();
    switch (this.stage) {
      case 'fold':
      case 'warm':
        if (s >= this.notBefore && q > FOLDED_Q) {
          engine.setTemperature(c.tNative);
          this.stage = 'check';
          this.settleSteps = s;
          if (this.firstSettleSteps === 0) this.firstSettleSteps = s;
          this.checkSum = 0;
          this.checkCount = 0;
        }
        return;
      case 'melt':
        if (this.notBefore === Infinity) {
          if (q < MELTED_Q) this.notBefore = s + MELT_HOLD_STEPS;
        } else if (s >= this.notBefore) {
          engine.setTemperature(c.tFold);
          this.stage = 'fold';
          this.notBefore = 0;
        }
        return;
      case 'check': {
        if (engine.pullIndex >= 0) {
          // The visitor is pulling on the chain: start the check again when they let go.
          this.checkSum = 0;
          this.checkCount = 0;
          return;
        }
        this.checkSum += q;
        this.checkCount++;
        if (this.checkCount * LOOK_EVERY < CHECK_STEPS) return;
        const mean = this.checkSum / this.checkCount;
        this.lastCheckQ = mean;
        if (mean >= CONFIRM_Q) {
          this.stage = 'done';
          return;
        }
        this.reheats++;
        this.failuresSinceMelt++;
        if (this.failuresSinceMelt >= 2) {
          this.failuresSinceMelt = 0;
          this.melts++;
          engine.setTemperature(c.tUnfold);
          this.stage = 'melt';
          this.notBefore = Infinity;
        } else {
          engine.setTemperature(c.tFold);
          this.stage = 'warm';
          this.notBefore = s + this.warmSteps;
        }
        return;
      }
      default:
        return;
    }
  }

  /** The visitor took over (moved the slider, reset the chain): stop following the schedule. */
  cancel(): void {
    this.stage = 'idle';
  }
}

export interface FoldRunResult {
  /** The chain was cooled within the budget and that cooling passed its check. */
  success: boolean;
  /**
   * Steps from the extended chain to the cooling that was confirmed. This is
   * the fold time: it includes every failed attempt before it, but not the
   * check itself. For a failed run: all the steps that were run.
   */
  steps: number;
  /** Steps to the first time Q > FOLDED_Q was seen (0 if never). */
  firstSettleSteps: number;
  /** All steps run, including the final check. */
  totalSteps: number;
  /** Q at the last look. */
  q: number;
  /** The controller, with reheats, melts and lastCheckQ. */
  controller: FoldController;
}

/**
 * Runs the schedule on an engine until a cooling is confirmed, or until
 * `budgetSteps` have gone by without a cooling that later passed (a check
 * already running at that point is allowed to finish). Steps are taken in
 * pieces of `pieceSteps`; the result does not depend on that size.
 */
export function runFoldSchedule(engine: GoEngine, seed: number, budgetSteps: number, pieceSteps = LOOK_EVERY): FoldRunResult {
  const controller = new FoldController(engine.model);
  controller.start(engine, seed);
  const piece = Math.max(1, Math.floor(pieceSteps));
  for (;;) {
    controller.advance(engine, piece);
    const s = controller.stepsSinceStart(engine);
    if (controller.confirmed) {
      return {
        success: controller.settleSteps <= budgetSteps,
        steps: controller.settleSteps,
        firstSettleSteps: controller.firstSettleSteps,
        totalSteps: s,
        q: engine.getQ(),
        controller,
      };
    }
    const checking = controller.stage === 'check' && controller.settleSteps <= budgetSteps;
    if (s >= budgetSteps && !checking) {
      return { success: false, steps: s, firstSettleSteps: controller.firstSettleSteps, totalSteps: s, q: engine.getQ(), controller };
    }
  }
}

/**
 * Median number of steps the fold schedule takes from the extended chain to
 * the confirmed cooling, for speed control. Measured for the bundled proteins
 * (calibration.foldSteps); for anything else the estimate in
 * estimateCalibration() is used, and failing that a guess from the chain length.
 */
export function expectedFoldSteps(model: Pick<GoModel, 'n' | 'calibration'>): number {
  const measured = model.calibration.foldSteps;
  if (typeof measured === 'number' && Number.isFinite(measured) && measured > 0) return measured;
  return Math.max(15 * model.n * model.n, 5000);
}

/**
 * Simulation speed at which the median fold takes about TARGET_FOLD_SECONDS.
 *
 * For the two larger bundled proteins this is 15,000 to 16,000 steps per
 * second, which needs a reasonably fast device: measured in Chromium on the
 * development machine the worker manages 47,000 (ubiquitin) to 65,000
 * (protein G) steps per second flat out, and on a device four times slower it
 * reached 9,100 of 16,200 and 12,000 of 15,000, so folds there take up to twice
 * as long. The worker never drops frames for it: it does fewer steps instead,
 * and Snapshot.stepsPerSecond shows what was achieved.
 */
export function recommendedStepsPerSecond(model: Pick<GoModel, 'n' | 'calibration'>): number {
  return Math.max(200, Math.round(expectedFoldSteps(model) / TARGET_FOLD_SECONDS / 100) * 100);
}
