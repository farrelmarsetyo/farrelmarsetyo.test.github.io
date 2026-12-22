/**
 * SimHost: everything the simulation worker does, with no dependency on a real
 * Worker, a real clock or a real timer (they are passed in), so it runs and is
 * tested in plain Node.
 * Farrel: you do not need to open this folder.
 *
 * The loop: once per snapshot interval (default 60 per second) the host
 *   1. works out how many steps the target speed asks for since the last tick,
 *   2. runs them in small batches until they are done OR the per-tick time
 *      budget is spent, whichever comes first (steps that did not fit are
 *      dropped, never queued: the simulation slows down rather than fall
 *      behind and stall the snapshots),
 *   3. posts one snapshot.
 *
 * The host never changes the physics. The only things it does to the engine
 * are the calls a visitor asks for (temperature, pull, contact strengths,
 * resets) and the temperature changes of the fold schedule in schedule.ts.
 *
 * Clocks. Some browsers round performance.now() coarsely (Firefox with
 * "resist fingerprinting": 16.7 ms or 100 ms). A deadline cannot be seen on
 * such a clock, so the host measures its own speed between two changes of the
 * clock (once, in a tick that may take up to two clock grains) and from then
 * on bounds each tick by a number of steps instead of by the deadline.
 */
import { GoEngine } from '../engine';
import type { GoModel } from '../types';
import type { FoldPhase, LoadedModel, SimCommand, SimEvent, Snapshot } from './protocol';
import { FoldController, recommendedStepsPerSecond } from './schedule';

type Calibrated = GoModel['calibration'];

/** What the host needs from its surroundings. */
export interface SimHostEnv {
  /** Send an event to the page. `transfer` lists buffers to hand over instead of copying. */
  post(event: SimEvent, transfer?: ArrayBuffer[]): void;
  /** Monotonic clock in milliseconds. */
  now(): number;
  setTimer(callback: () => void, delayMs: number): unknown;
  clearTimer(handle: unknown): void;
  /** Turn a bundled model id into a model. */
  resolveModel(id: string): Promise<GoModel>;
}

export const DEFAULT_SNAPSHOT_HZ = 60;
/** Default time spent stepping per tick: about half of a 60 Hz frame. */
export const DEFAULT_TICK_BUDGET_MS = 8;
/** Default spring constant of the pull, ε/Å² (the engine caps the force at 20 ε/Å). */
export const DEFAULT_PULL_STIFFNESS = 1;
const MIN_CHUNK = 10;
const MAX_CHUNK = 4000;
/** Each batch of steps aims to take about this long, so the budget is overshot by at most about this much. */
const CHUNK_MS = 0.5;
const RATE_WINDOW_MS = 400;
/**
 * Browsers will not fire a repeating timer sooner than 4 ms after it is set.
 * The stepping budget is kept this far (plus a little for the snapshot) short
 * of the snapshot interval, otherwise the snapshot rate would drop.
 */
const TIMER_SLACK_MS = 5;
const MIN_BUDGET_MS = 0.25;
/** A clock whose smallest visible change is larger than this cannot show the deadline. */
const FINE_CLOCK_MS = 2;
/** With a fine clock the deadline rules; the step bound is only a guard against a clock that stalls. */
const FINE_CAP_SLACK = 3;
/** While the speed is still unknown on a clock that is not fine, a tick gives up waiting for the clock to move after this many steps. */
const CALIBRATION_MAX_STEPS = 100_000;

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Everything load() and the engine will read from a model, checked before anything is replaced. */
function isModelLike(m: unknown): m is GoModel {
  if (typeof m !== 'object' || m === null) return false;
  const g = m as Partial<GoModel>;
  if (!(typeof g.n === 'number' && Number.isInteger(g.n) && g.n >= 4)) return false;
  const n = g.n;
  if (typeof g.id !== 'string' || typeof g.name !== 'string') return false;
  if (!(Array.isArray(g.native) && g.native.length === 3 * n && g.native.every(isFiniteNumber))) return false;
  if (!(Array.isArray(g.contacts) && g.contacts.length % 2 === 0 && g.contacts.every((v) => Number.isInteger(v) && v >= 0 && v < n))) return false;
  if (!(Array.isArray(g.sequence) && g.sequence.length === n && g.sequence.every((v) => typeof v === 'string'))) return false;
  if (!(Array.isArray(g.resSeq) && g.resSeq.length === n && g.resSeq.every(isFiniteNumber))) return false;
  if (!(typeof g.ss === 'string' && g.ss.length === n)) return false;
  const c = g.calibration as Partial<Calibrated> | null | undefined;
  if (typeof c !== 'object' || c === null) return false;
  // The fold schedule sets these three temperatures; the engine has fallbacks for dt and friction.
  return [c.tNative, c.tFold, c.tUnfold].every((v) => isFiniteNumber(v) && v > 0);
}

/** A number that is safe to hand to the page: non-finite values become 0. */
function finite(v: number): number {
  return Number.isFinite(v) ? v : 0;
}

export class SimHost {
  private engine: GoEngine | null = null;
  private model: GoModel | null = null;
  private foldController: FoldController | null = null;
  private generation = 0;
  private sequence = 0;
  private latestLoadRequest = -1;
  private disposed = false;

  /** What the page last asked for (pause / resume / fold). A load does not change it. */
  private wantRunning = true;
  /** The loop is going: wantRunning and a protein is loaded. */
  private running = false;
  private targetSps = Infinity;
  private tickBudgetMs = DEFAULT_TICK_BUDGET_MS;
  private intervalMs = 1000 / DEFAULT_SNAPSHOT_HZ;

  private timer: unknown = null;
  /** While paused, state changes are reported at most once per snapshot interval. */
  private pausedTimer: unknown = null;
  private lastPausedPost = -Infinity;
  private lastTickStart = NaN;
  /** When the next tick is due, on a timeline that does not drift with timer lateness. */
  private nextDue = NaN;
  /** Smallest change of the clock ever seen between two readings (Infinity until one is seen). */
  private clockGrain = Infinity;
  /** How often a tick, booked at least 2 ms ahead, found the clock exactly where the previous tick left it. */
  private timerStalls = 0;
  private lastDelayMs = 0;
  /** Fraction of a step owed from earlier ticks (matters at very low speeds). */
  private carry = 0;
  /** Running estimate of how many steps fit in a millisecond. */
  private stepsPerMs = 0;
  private achievedSps = 0;
  private windowStart = NaN;
  private windowSteps = 0;
  private windowTicks = 0;
  private windowCalibrated = false;
  private stepsAtReset = 0;
  private seenHardResets = 0;

  constructor(private readonly env: SimHostEnv) {
    env.post({ type: 'ready' });
  }

  // ---- read-only state, for tests and for an in-page host ---------------------

  get isRunning(): boolean {
    return this.running;
  }
  get fold(): FoldController | null {
    return this.foldController;
  }
  /** Smallest clock change seen so far, ms (Infinity before any). */
  get clockGrainMs(): number {
    return this.clockGrain;
  }
  get currentEngine(): GoEngine | null {
    return this.engine;
  }
  get foldPhase(): FoldPhase {
    return this.foldController?.phase ?? 'idle';
  }
  get targetStepsPerSecond(): number {
    return this.targetSps;
  }
  /** The budget as asked for. */
  get tickBudget(): number {
    return this.tickBudgetMs;
  }
  /** The budget actually used: never so long that the snapshot rate would suffer. */
  get effectiveTickBudget(): number {
    return Math.max(MIN_BUDGET_MS, Math.min(this.tickBudgetMs, this.intervalMs - TIMER_SLACK_MS));
  }
  get snapshotIntervalMs(): number {
    return this.intervalMs;
  }

  // ---- commands ---------------------------------------------------------------

  handle(command: SimCommand): void {
    if (this.disposed) return;
    const e = this.engine;
    switch (command.type) {
      case 'load':
        void this.load(command.requestId, command.model, command.seed);
        return;
      case 'dispose':
        this.dispose();
        return;
      case 'setSpeed': {
        const s = command.stepsPerSecond;
        if (typeof s === 'number' && !Number.isNaN(s)) this.targetSps = s > 0 ? s : Infinity;
        this.carry = 0;
        return;
      }
      case 'setTickBudget':
        if (Number.isFinite(command.milliseconds)) this.tickBudgetMs = Math.min(Math.max(command.milliseconds, MIN_BUDGET_MS), 1000);
        return;
      case 'setSnapshotRate':
        if (Number.isFinite(command.hz)) this.intervalMs = 1000 / Math.min(Math.max(command.hz, 1), 120);
        return;
      case 'pause':
        // Remembered even if nothing is loaded yet: a protein that finishes loading later stays paused.
        this.wantRunning = false;
        if (!this.running) return;
        this.running = false;
        this.stopTimer();
        this.achievedSps = 0;
        this.postSnapshot();
        return;
      case 'resume':
        this.wantRunning = true;
        if (e) this.start(0);
        return;
      case 'requestSnapshot':
        if (e) this.postSnapshot();
        return;
      default:
        break;
    }
    if (!e) return; // everything below needs a loaded model
    switch (command.type) {
      case 'setTemperature':
        if (Number.isFinite(command.temperature) && command.temperature >= 0) {
          e.setTemperature(command.temperature);
          this.foldController?.cancel();
        }
        break;
      case 'setFriction':
        e.setFriction(command.friction);
        break;
      case 'resetExtended':
        this.foldController?.cancel();
        e.clearPull();
        e.setExtended(command.seed);
        this.stepsAtReset = e.stepCount;
        break;
      case 'resetNative':
        this.foldController?.cancel();
        e.clearPull();
        e.setNative();
        this.stepsAtReset = e.stepCount;
        break;
      case 'fold':
        e.clearPull();
        if (command.fromCurrent === true) this.foldController?.startFromCurrent(e);
        else this.foldController?.start(e, command.seed);
        this.stepsAtReset = e.stepCount;
        this.wantRunning = true;
        this.start(0);
        break;
      case 'pull':
        e.setPull(command.index, command.x, command.y, command.z, command.stiffness ?? DEFAULT_PULL_STIFFNESS);
        break;
      case 'release':
        e.clearPull();
        break;
      case 'setContactScale':
        e.setContactScale(command.scale);
        break;
      case 'setContactStrength':
        e.setContactStrength(command.contact, command.strength);
        break;
      case 'setContactStrengths': {
        const s = command.strengths;
        if (s && s.length === e.nContacts) for (let k = 0; k < s.length; k++) e.setContactStrength(k, s[k]);
        break;
      }
      case 'resetContacts':
        e.resetContactStrengths();
        break;
      default:
        break;
    }
    // While paused nothing else would tell the page that the state changed.
    if (!this.running) this.postPausedSnapshot();
  }

  /** Start the loop if it is not going. */
  private start(delayMs: number): void {
    if (this.running || !this.engine || this.disposed) return;
    this.running = true;
    this.stopPausedTimer();
    this.resetClock();
    this.schedule(delayMs);
  }

  /**
   * While paused: tell the page about a change, but at most once per snapshot
   * interval, so that a burst of commands (a drag sends hundreds of pulls) is
   * one snapshot and not hundreds.
   */
  private postPausedSnapshot(): void {
    if (this.pausedTimer !== null) return;
    const now = this.env.now();
    const wait = this.lastPausedPost + this.intervalMs - now;
    if (wait <= 0) {
      this.lastPausedPost = now;
      this.postSnapshot();
      return;
    }
    this.pausedTimer = this.env.setTimer(() => {
      this.pausedTimer = null;
      if (this.disposed || this.running) return;
      this.lastPausedPost = this.env.now();
      this.postSnapshot();
    }, wait);
  }

  private stopPausedTimer(): void {
    if (this.pausedTimer !== null) {
      this.env.clearTimer(this.pausedTimer);
      this.pausedTimer = null;
    }
  }

  private async load(requestId: number, source: string | GoModel, seed?: number): Promise<void> {
    this.latestLoadRequest = requestId;
    try {
      const model = typeof source === 'string' ? await this.env.resolveModel(source) : source;
      // A newer load was asked for while this one was being fetched: drop this one.
      // (SimClient has already rejected its promise.)
      if (this.disposed || this.latestLoadRequest !== requestId) return;
      if (!isModelLike(model)) throw new Error('That is not a usable protein model (wrong shape, missing fields or non-finite numbers).');
      // Build everything that can fail before touching the current protein, so
      // that a failed load leaves the old one exactly as it was.
      const engine = new GoEngine(model, { seed: seed ?? 1 });
      const fold = new FoldController(model);
      const info: LoadedModel = {
        id: model.id,
        name: model.name,
        n: model.n,
        sequence: [...model.sequence],
        resSeq: [...model.resSeq],
        ss: model.ss,
        native: Float32Array.from(model.native),
        contacts: Uint16Array.from(model.contacts),
        nContacts: engine.nContacts,
        calibration: { ...model.calibration },
        source: { ...model.source, notes: [...(model.source?.notes ?? [])] },
        recommendedStepsPerSecond: recommendedStepsPerSecond(model),
      };

      this.running = false;
      this.stopTimer();
      this.stopPausedTimer();
      this.engine = engine;
      this.model = model;
      this.foldController = fold;
      this.generation++;
      this.stepsAtReset = 0;
      this.seenHardResets = 0;
      this.carry = 0;
      this.stepsPerMs = 0;
      this.achievedSps = 0;
      this.env.post({ type: 'loaded', requestId, generation: this.generation, model: info }, [
        info.native.buffer as ArrayBuffer,
        info.contacts.buffer as ArrayBuffer,
      ]);
      // A load does not undo a pause: if the page paused (before or during the
      // load), the new protein waits, paused, in its native structure.
      if (this.wantRunning) {
        this.running = true;
        this.resetClock();
      }
      this.postSnapshot();
      if (this.running) this.schedule(this.intervalMs);
    } catch (err) {
      if (this.disposed) return;
      this.env.post({ type: 'error', requestId, message: err instanceof Error ? err.message : String(err) });
    }
  }

  dispose(): void {
    this.disposed = true;
    this.running = false;
    this.stopTimer();
    this.stopPausedTimer();
    this.engine = null;
    this.model = null;
    this.foldController = null;
  }

  // ---- the loop -----------------------------------------------------------------

  private stopTimer(): void {
    if (this.timer !== null) {
      this.env.clearTimer(this.timer);
      this.timer = null;
    }
  }

  private schedule(delayMs: number): void {
    this.stopTimer();
    this.timer = this.env.setTimer(() => {
      this.timer = null;
      this.tick();
    }, delayMs);
  }

  private resetClock(): void {
    this.lastTickStart = NaN;
    this.nextDue = NaN;
    this.windowStart = NaN;
    this.windowSteps = 0;
    this.windowTicks = 0;
    this.windowCalibrated = false;
    this.carry = 0;
  }

  /**
   * One iteration of the loop: step within the budget, post a snapshot, book
   * the next tick. Public so that tests (and a host without timers) can drive it.
   * Returns the number of steps the engine accepted.
   */
  tick(): number {
    const e = this.engine;
    if (this.disposed || !e || !this.running) return 0;
    const env = this.env;
    const fold = this.foldController;
    const t0 = env.now();
    if (t0 === this.lastTickStart && this.lastDelayMs >= 2) this.timerStalls++;
    const coarseAtStart = this.clockIsCoarse();
    // On a coarse clock the time between ticks cannot be read; ticks are timer-driven, so assume one interval.
    // After a long gap (tab in the background, debugger) do not try to catch up.
    const elapsed =
      Number.isNaN(this.lastTickStart) || coarseAtStart ? this.intervalMs : Math.min(Math.max(t0 - this.lastTickStart, 0), 4 * this.intervalMs);
    this.lastTickStart = t0;
    if (Number.isNaN(this.windowStart)) this.windowStart = t0 - elapsed;

    const unlimited = !Number.isFinite(this.targetSps);
    const want = unlimited ? Infinity : (this.targetSps * elapsed) / 1000 + this.carry;
    const wantWhole = unlimited ? Infinity : Math.floor(want);
    const budget = this.effectiveTickBudget;
    const deadline = t0 + budget;
    const rateAtStart = this.stepsPerMs;
    // Most steps this tick may take, from the measured speed. On a fine clock the deadline acts first.
    const cap = rateAtStart > 0 ? Math.max(MIN_CHUNK, Math.ceil(rateAtStart * budget * (coarseAtStart ? 1 : FINE_CAP_SLACK))) : Infinity;
    const stepsBefore = e.stepCount;
    let asked = 0;
    let t = t0;
    let cut = false;
    // Speed is measured between two changes of the clock with nothing but stepping in between.
    // The start of the tick counts as such a change only when the clock is known to be fine.
    let edge = this.clockGrain <= FINE_CLOCK_MS ? t0 : NaN;
    let sinceEdge = 0;
    while (asked < wantWhole) {
      if (asked >= cap) {
        cut = true;
        break;
      }
      let chunk = this.stepsPerMs > 0 ? Math.round(this.stepsPerMs * CHUNK_MS) : MIN_CHUNK;
      if (chunk < MIN_CHUNK) chunk = MIN_CHUNK;
      else if (chunk > MAX_CHUNK) chunk = MAX_CHUNK;
      if (chunk > wantWhole - asked) chunk = wantWhole - asked;
      if (chunk > cap - asked) chunk = cap - asked;
      if (fold) fold.advance(e, chunk);
      else e.step(chunk);
      asked += chunk;
      sinceEdge += chunk;
      if (e.hardResets !== this.seenHardResets) {
        // The engine had to replace a broken chain by a new extended one. That is a reset:
        // count steps from here, and a fold run in progress starts over from that chain.
        this.seenHardResets = e.hardResets;
        this.stepsAtReset = e.stepCount;
        fold?.restart(e);
      }
      const t1 = env.now();
      if (t1 > t) {
        if (t1 - t < this.clockGrain) this.clockGrain = t1 - t;
        if (!Number.isNaN(edge) && sinceEdge >= MIN_CHUNK) {
          const rate = sinceEdge / (t1 - edge);
          this.stepsPerMs = this.stepsPerMs > 0 ? 0.8 * this.stepsPerMs + 0.2 * rate : rate;
        }
        edge = t1;
        sinceEdge = 0;
        t = t1;
      }
      if (this.clockGrain <= FINE_CLOCK_MS) {
        if (t >= deadline) {
          cut = asked < wantWhole;
          break;
        }
      } else if (rateAtStart === 0 && this.stepsPerMs > 0) {
        // Coarse clock, and the speed has just been measured for the first time: this long tick ends here.
        this.windowCalibrated = true;
        cut = asked < wantWhole;
        break;
      } else if (asked >= CALIBRATION_MAX_STEPS) {
        // Coarse clock, speed still unknown, and the clock has not moved in all this time: do not wait for ever.
        cut = true;
        break;
      }
      // Otherwise (coarse clock): keep going until the step bound or, with no speed known yet, until it is.
    }
    // Steps that did not fit in the budget are forgotten; only a fraction of a step is carried.
    this.carry = unlimited || cut ? 0 : want - wantWhole;

    const done = Math.max(0, e.stepCount - stepsBefore);
    const coarse = this.clockIsCoarse();
    this.windowSteps += done;
    this.windowTicks++;
    const span = t - this.windowStart;
    if (span >= Math.max(RATE_WINDOW_MS, coarse && Number.isFinite(this.clockGrain) ? 10 * this.clockGrain : 0)) {
      this.achievedSps = (this.windowSteps * 1000) / span;
      // On a coarse clock nothing shows directly that a tick overran. If the ticks have become
      // much rarer than they should be, the device got slower: measure the speed again.
      if (coarse && !this.windowCalibrated && (this.windowTicks * 1000) / span < 0.7 * (1000 / this.intervalMs)) this.stepsPerMs = 0;
      this.windowStart = t;
      this.windowSteps = 0;
      this.windowTicks = 0;
      this.windowCalibrated = false;
    }

    this.postSnapshot();
    if (this.running && !this.disposed) {
      let delay: number;
      if (coarse) {
        // The clock cannot say how long the stepping took; estimate it from the measured speed.
        const busy = this.stepsPerMs > 0 ? asked / this.stepsPerMs : 0;
        delay = this.intervalMs - busy;
        this.nextDue = NaN;
      } else {
        // An absolute timeline, so that timer lateness does not add up, and rounded up because
        // browsers cut a fractional delay short (which made the rate 60.4 to 62 per second).
        const now = env.now();
        this.nextDue = (Number.isNaN(this.nextDue) ? t0 : this.nextDue) + this.intervalMs;
        if (this.nextDue < now) this.nextDue = now;
        delay = Math.ceil(this.nextDue - now - 1e-9);
      }
      this.lastDelayMs = Math.max(0, delay);
      this.schedule(this.lastDelayMs);
    }
    return done;
  }

  /**
   * Coarse: no small change of the clock has ever been seen, and either a large one has, or the
   * clock twice failed to move at all across a timer delay.
   */
  private clockIsCoarse(): boolean {
    if (this.clockGrain <= FINE_CLOCK_MS) return false;
    return this.clockGrain < Infinity || this.timerStalls >= 2;
  }

  // ---- snapshots ----------------------------------------------------------------

  /** Builds a snapshot of the current state. The typed arrays are fresh copies. */
  snapshot(): Snapshot | null {
    const e = this.engine;
    const model = this.model;
    if (!e || !model) return null;
    const fold = this.foldController;
    const n = e.n;
    const nc = e.nContacts;
    const positions = Float32Array.from(e.positions);
    // getNativeness() also refreshes the per-contact flags and Q.
    const nativeness = Float32Array.from(e.getNativeness());
    const formed = e.getContactsFormed();
    const contactBits = new Uint8Array((nc + 7) >> 3);
    let count = 0;
    for (let k = 0; k < nc; k++) {
      if (formed[k] !== 0) {
        contactBits[k >> 3] |= 1 << (k & 7);
        count++;
      }
    }
    const sup = e.getSuperposition();
    return {
      type: 'snapshot',
      generation: this.generation,
      sequence: this.sequence++,
      modelId: model.id,
      n,
      nContacts: nc,
      positions,
      nativeness,
      contactBits,
      rotation: Float32Array.from(sup.rotation),
      translation: Float32Array.from(sup.translation),
      q: nc > 0 ? count / nc : 0,
      rmsd: finite(sup.rmsd),
      rg: finite(e.getRg()),
      potentialEnergy: finite(e.energies().potential),
      time: finite(e.time),
      steps: e.stepCount,
      temperature: e.temperature,
      friction: e.friction,
      dt: e.dt,
      stepsPerSecond: this.achievedSps,
      targetStepsPerSecond: this.targetSps,
      running: this.running,
      pullIndex: e.pullIndex,
      contactScale: e.getContactScale(),
      recoveries: e.recoveries,
      hardResets: e.hardResets,
      foldPhase: this.foldPhase,
      foldConfirmed: fold?.confirmed ?? false,
      foldReheats: fold?.reheats ?? 0,
      foldSettleSteps: fold?.settleSteps ?? 0,
      stepsSinceReset: Math.max(0, e.stepCount - this.stepsAtReset),
    };
  }

  private postSnapshot(): void {
    const s = this.snapshot();
    if (!s) return;
    this.env.post(s, [
      s.positions.buffer as ArrayBuffer,
      s.nativeness.buffer as ArrayBuffer,
      s.contactBits.buffer as ArrayBuffer,
      s.rotation.buffer as ArrayBuffer,
      s.translation.buffer as ArrayBuffer,
    ]);
  }
}
