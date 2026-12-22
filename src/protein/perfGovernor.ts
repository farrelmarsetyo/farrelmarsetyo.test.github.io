/**
 * perfGovernor.ts: keeps the picture smooth on slow devices.
 * Farrel: you do not need to open this folder.
 *
 * It watches the time between frames. If frames come slower than THIS DISPLAY
 * delivers them it first gives the simulation less time per tick (fewer steps:
 * the fold just takes longer), then halves the snapshot rate, and only then
 * lowers the canvas resolution. It steps back up when frames have been on time
 * for a while. It never touches the physics.
 *
 * "Slower than this display" is the point. A phone in low-power mode, or a
 * laptop on battery, delivers 30 frames a second however little there is to
 * draw; that is not a slow device and nothing must be taken away for it. So:
 *   1. The display's own period is learned from the first frames after the loop
 *      starts (their median), and corrected downwards whenever frames come
 *      faster than that.
 *   2. Frames are judged a second at a time, by their average, against that
 *      period. One dropped frame in a second changes nothing.
 *   3. A step down that does not help is taken back: if the lowest level is
 *      reached and frames are still as slow as when the descent began, nothing
 *      the governor can take away is the cause. Full quality is restored and the
 *      period seen is accepted as the display's.
 *   4. Even the lowest level leaves the simulation half of its stepping time
 *      (see PERF_LEVELS), so the largest protein still folds in about the usual time
 *      on a laptop.
 *
 * Pure arithmetic, tested in Node. Nothing is allocated after construction.
 */

export interface PerfLevel {
  /** Milliseconds of stepping the worker may use per tick (SimClient.setTickBudget). */
  tickBudgetMs: number;
  /** Snapshots per second (SimClient.setSnapshotRate). */
  snapshotHz: number;
  /** Upper limit for devicePixelRatio. */
  maxPixelRatio: number;
}

/**
 * Best first. The simulation gives way before the picture does.
 * Stepping time per second (budget × ticks): 480, 300, 300, 300, 240 ms. The budget is larger where
 * the ticks are rarer, so halving the snapshot rate does not halve the simulation's speed as well.
 */
export const PERF_LEVELS: readonly PerfLevel[] = [
  { tickBudgetMs: 8, snapshotHz: 60, maxPixelRatio: 2 },
  { tickBudgetMs: 5, snapshotHz: 60, maxPixelRatio: 2 },
  { tickBudgetMs: 10, snapshotHz: 30, maxPixelRatio: 2 },
  { tickBudgetMs: 10, snapshotHz: 30, maxPixelRatio: 1.5 },
  { tickBudgetMs: 8, snapshotHz: 30, maxPixelRatio: 1 },
];

/** The display's period is the median of this many frames after the loop starts. */
const LEARN_FRAMES = 12;
/** A display period outside these limits is not believed (240 Hz .. 20 Hz), ms. */
const MIN_PERIOD_MS = 1000 / 240;
const MAX_PERIOD_MS = 50;
/** Frames are judged in windows of about this long, ms. */
const WINDOW_MS = 600;
/** A window whose average is above this multiple of the display's period is slow (48 fps on a 60 Hz display) ... */
const SLOW = 1.25;
/** ... and one below this multiple is on time. */
const ON_TIME = 1.12;
/** This many slow windows in a row: one level down. */
const DOWN_AFTER_WINDOWS = 2;
/** On time for this long: one level up. After a step up that had to be taken back the wait doubles, up to the maximum. */
const UP_AFTER_MS = 8000;
const MAX_UP_AFTER_MS = 60_000;
/** After a step up, this many windows on time and the step is kept (the wait goes back to UP_AFTER_MS). */
const UP_KEPT_WINDOWS = 3;
/** A descent that ends with frames still slower than this share of what they were when it began did not help. */
const HELPED = 0.9;
/** A gap this long is a pause (hidden tab, debugger), not a slow frame. */
const IGNORE_ABOVE_MS = 250;

export class PerfGovernor {
  level = 0;
  /** The display's own time between frames as far as it is known, ms. */
  periodMs = 1000 / 60;
  /** Average time between frames in the last full window, ms. */
  averageMs = 1000 / 60;

  private readonly firstFrames = new Float64Array(LEARN_FRAMES);
  private learned = 0;
  private windowSum = 0;
  private windowFrames = 0;
  /** Windows to skip after a change of level (the change itself disturbs the frames). */
  private settle = 0;
  private slowWindows = 0;
  private onTimeMs = 0;
  private upAfterMs = UP_AFTER_MS;
  /** Window average when the current descent began (NaN = no descent in progress). */
  private descentFrom = NaN;
  /** Windows since the last step up that have been on time (-1 = no step up on trial). */
  private upTrial = -1;

  /** Call once per frame with the time since the previous frame. Returns true if the level changed. */
  frame(intervalMs: number): boolean {
    if (!(intervalMs > 0) || intervalMs > IGNORE_ABOVE_MS) return false;
    if (this.learned < LEARN_FRAMES) {
      this.firstFrames[this.learned++] = intervalMs;
      if (this.learned === LEARN_FRAMES) {
        this.firstFrames.sort();
        const median = 0.5 * (this.firstFrames[LEARN_FRAMES / 2 - 1] + this.firstFrames[LEARN_FRAMES / 2]);
        this.periodMs = median < MIN_PERIOD_MS ? MIN_PERIOD_MS : median > MAX_PERIOD_MS ? MAX_PERIOD_MS : median;
      }
      return false;
    }
    this.windowSum += intervalMs;
    this.windowFrames++;
    if (this.windowSum < WINDOW_MS) return false;
    const span = this.windowSum;
    const average = span / this.windowFrames;
    this.windowSum = 0;
    this.windowFrames = 0;
    this.averageMs = average;
    if (this.settle > 0) {
      this.settle--;
      return false;
    }
    // Frames faster than the period: the display is faster than was thought.
    if (average < this.periodMs) this.periodMs = average < MIN_PERIOD_MS ? MIN_PERIOD_MS : average;

    if (average > SLOW * this.periodMs) {
      this.onTimeMs = 0;
      if (++this.slowWindows < DOWN_AFTER_WINDOWS) return false;
      this.slowWindows = 0;
      if (this.upTrial >= 0) {
        // The step up was too much: back down, and wait longer before the next try.
        this.upTrial = -1;
        this.upAfterMs = Math.min(2 * this.upAfterMs, MAX_UP_AFTER_MS);
        return this.setLevel(this.level + 1);
      }
      if (Number.isNaN(this.descentFrom)) this.descentFrom = average;
      if (this.level < PERF_LEVELS.length - 1) return this.setLevel(this.level + 1);
      // Lowest level and still slow.
      if (average > HELPED * this.descentFrom) {
        // Nothing that was taken away made a difference: the display (or the device) simply delivers
        // frames this slowly. Give everything back and accept that pace.
        this.periodMs = average > MAX_PERIOD_MS ? MAX_PERIOD_MS : average;
        this.descentFrom = NaN;
        return this.setLevel(0);
      }
      return false;
    }

    this.slowWindows = 0;
    this.descentFrom = NaN;
    if (this.upTrial >= 0 && ++this.upTrial >= UP_KEPT_WINDOWS) {
      this.upTrial = -1;
      this.upAfterMs = UP_AFTER_MS;
    }
    if (average > ON_TIME * this.periodMs) {
      this.onTimeMs = 0;
      return false;
    }
    this.onTimeMs += span;
    if (this.level > 0 && this.onTimeMs >= this.upAfterMs) {
      this.upTrial = 0;
      return this.setLevel(this.level - 1);
    }
    return false;
  }

  private setLevel(level: number): boolean {
    const next = level < 0 ? 0 : level > PERF_LEVELS.length - 1 ? PERF_LEVELS.length - 1 : level;
    this.settle = 1;
    this.onTimeMs = 0;
    this.slowWindows = 0;
    if (next === this.level) return false;
    this.level = next;
    return true;
  }

  get current(): PerfLevel {
    return PERF_LEVELS[this.level];
  }

  /** The frame loop starts again (the tab was hidden, the stage was off the page): learn the display's period afresh. */
  reset(): void {
    this.learned = 0;
    this.windowSum = 0;
    this.windowFrames = 0;
    this.settle = 0;
    this.slowWindows = 0;
    this.onTimeMs = 0;
    this.descentFrom = NaN;
    this.upTrial = -1;
    this.averageMs = this.periodMs;
  }
}
