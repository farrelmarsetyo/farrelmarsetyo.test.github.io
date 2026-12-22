/**
 * FoldDirector: decides what the simulation should be doing.
 * Farrel: you do not need to open this folder.
 *
 * It only ever sends the simulation's own commands (load, fold, temperature,
 * pause, contact strengths, a new extended chain). It never places a bead and
 * never pulls: the only spring is the visitor's own.
 *
 * The heat slider (store.heat) is the VISITOR'S setting and the director leaves
 * it where they put it. The fold run and the Unfold button change the
 * thermostat for a while and then come back to the slider's temperature.
 *
 * What it is doing at any moment (`activity`):
 *
 *   schedule   the fold run of simulation/worker/schedule.ts is in charge:
 *              tFold until 90 % folded, cooled, checked, repeated if the check
 *              fails. Started on load, after an Unfold, by "Fold again", and
 *              when a chain the visitor pulled apart does not come back by
 *              itself. Only when the slider is below melting.
 *   rest       no schedule: the thermostat is at the slider's temperature and
 *              the physics does what it does. This is "folded and breathing"
 *              after a confirmed fold, and it is what moving the slider gives.
 *              A chain that is not folded while the slider is below melting
 *              (pulled apart and let go, or cooled down again with the slider)
 *              gets releaseGraceMs to come back by itself and then a fold run,
 *              whether or not the visitor is busy with the view. After
 *              DIRECTOR.idleMs without input a folded chain is unfolded and
 *              folded again. A folded chain that is left alone is played at
 *              a calmer speed (breathingStepsPerSecond): the same simulation,
 *              fewer steps per second, less battery.
 *   melt       tUnfold until less than 15 % is folded, held a moment, then
 *              back to the slider's temperature (with a fold run if that is
 *              below melting). The Unfold button and the idle cycle.
 *   challenge  "Fold it yourself": see challengeRules.ts. The clock starts with
 *              the first pull. A won game that is left alone for idleMs ends
 *              as if "Done" had been pressed.
 *   still      reduced motion: folded and not moving until the visitor asks
 *              for motion: "Play folding", or a pull, the slider, Unfold.
 *
 * Driven only by snapshots and commands: no timers, no DOM. Time is the
 * host's clock, so tests run it on a virtual one.
 */
import type { ProteinPhase, ProteinSource } from '../../state/proteinStore';
import { DEFAULT_HEAT } from '../../state/proteinStore';
import { MAX_GUIDES } from '../contracts';
import { foldWording } from '../../content/foldWording';
import { PULL_FRICTION } from '../pulling';
import type { Director, DirectorHost, GuideList, LoadedModel, Snapshot } from '../contracts';
import { CHALLENGE, ChallengeGame } from './challengeRules';
import type { ChallengeTuning } from './challengeRules';
import { heatIsCold, heatToTemperature } from './heat';

/** THE DIRECTOR'S NUMBERS, in one place. */
export const DIRECTOR = Object.freeze({
  /** This long without any input (after the fold was confirmed, or after the last input): unfold and fold again. */
  idleMs: 45_000,
  /** Shown as "folded" from this fraction of native contacts up ... */
  foldedQ: 0.9,
  /** ... and until it drops below this (a folded chain breathes: Q dips briefly). */
  leaveFoldedQ: 0.75,
  /** Unfold (button and idle cycle): the thermostat stays at tUnfold until Q is below this ... */
  unfoldedQ: 0.15,
  /** ... and this long after that (at most 10,000 steps), so the open chain is seen. */
  unfoldHoldMs: 600,
  /** If Q has not got below unfoldedQ after this many steps at tUnfold, below showUnfoldedQ will do. */
  unfoldPatienceSteps: 20_000,
  /** Shown as "unfolded" below this fraction (a hot helix still makes and loses a fifth of its contacts) ... */
  showUnfoldedQ: 0.3,
  /** ... and until it rises above this. */
  leaveUnfoldedQ: 0.4,
  /** A chain pulled apart gets this long to come back by itself before a fold run is started. */
  releaseGraceMs: 1_500,
  /** Q is smoothed over about this long before it decides the word shown ("Folded", "Folding" ...). */
  phaseSmoothMs: 250,
  /** The challenge clock is written to the store this often, ms. */
  clockEveryMs: 250,
  /** Spring constant of the visitor's pull outside the challenge, ε/Å². */
  pullStiffness: 1,
  /**
   * A fold run from a new extended chain plays this much slower (a share of the protein's normal speed)
   * for its first openingMs, so the visitor sees the loose string before it collapses. Only the playback
   * speed changes: the simulation takes exactly the steps it would have taken.
   */
  openingSpeed: 0.2,
  openingMs: 900,
  /**
   * A folded chain that has been left alone for breathingAfterMs is played at no more than this many
   * steps per second (the two larger proteins fold at 14,000 to 18,000). Only the playback speed
   * changes. Any input, and anything the director starts, brings the normal speed back.
   */
  breathingStepsPerSecond: 3_000,
  breathingAfterMs: 3_000,
  /** Friction of the simulation while the visitor holds a residue, 1/τ (see pulling.ts). */
  pullFriction: PULL_FRICTION,
});

/** Longest hold at tUnfold after an unfold, in steps (the schedule's own melt uses the same number). */
const UNFOLD_HOLD_STEPS_MAX = 10_000;
/** A gap between snapshots longer than this is a pause, not playing or idle time. */
const MAX_SNAPSHOT_GAP_MS = 250;
/** A snapshot this long after a command cannot be from before it. */
const STALE_MS = 500;

type Activity = 'none' | 'still' | 'schedule' | 'rest' | 'melt' | 'challenge';

export interface FoldDirectorOptions {
  /** Other challenge numbers than the tuned ones (experiments only). */
  challenge?: Partial<ChallengeTuning>;
  /** Another idle period, ms (tests). */
  idleMs?: number;
}

export class FoldDirector implements Director {
  readonly guides: GuideList = { contacts: new Uint16Array(MAX_GUIDES), count: 0 };

  private readonly tuning: Readonly<ChallengeTuning>;
  private readonly idleLimitMs: number;

  private activity: Activity = 'none';
  private model: LoadedModel | null = null;
  private last: Snapshot | null = null;
  private loadToken = 0;
  private disposed = false;
  private paused = false;
  private suspended = false;
  private pulling = false;
  /** Reduced motion: the visitor has asked to see the folding. */
  private playRequested = false;
  /** Reduced motion: the director itself has stopped the worker (not the visitor's pause). */
  private stillHeld = false;
  /**
   * A protein is loaded in its native structure; the visitor is to see it start as an extended chain.
   * True from the load until the first snapshot of that extended chain (see shows()).
   */
  private awaitingFirstChain = false;
  private phase: ProteinPhase | null = null;

  /** Milliseconds of running snapshots without input. */
  private idleMs = 0;
  private lastSnapshotAt = NaN;
  /** Q smoothed for the phase word, and the two sticky readings made from it. */
  private qSmooth = 0;
  private qSmoothValid = false;
  private looksFolded = false;
  private looksUnfolded = false;

  /** After a command that restarts the chain: snapshots from before it are not believed. */
  private fresh = true;
  private freshMark = 0;
  private freshAt = 0;

  /** melt: step count at which the chain first counted as unfolded (-1 = not yet), and when the melt began. */
  private meltedAtSteps = -1;
  private meltStartSteps = -1;
  private meltCommandAt = 0;
  /** rest: ms since the visitor let go of a chain that is not folded (-1 = not watching). */
  private releaseWatchMs = -1;
  /** A fold run is in its slow opening until this time on the host's clock (0 = it is not). */
  private openingUntil = 0;
  /** The folded chain is being played at the calmer speed. */
  private breathing = false;
  /** The playback speed the simulation was last given (-1 = none yet for this protein). */
  private sentSpeed = -1;

  private game: ChallengeGame | null = null;
  private challengeMs = 0;
  private lastClockPublish = 0;
  /** The player has pulled at least once: the clock runs. */
  private challengeStarted = false;
  /** What the store was last told about the game. */
  private publishedLocked = -1;

  constructor(
    private readonly host: DirectorHost,
    options: FoldDirectorOptions = {},
  ) {
    this.tuning = options.challenge ? Object.freeze({ ...CHALLENGE, ...options.challenge }) : CHALLENGE;
    this.idleLimitMs = options.idleMs ?? DIRECTOR.idleMs;
  }

  get pullStiffness(): number {
    return this.activity === 'challenge' ? this.tuning.pullStiffness : DIRECTOR.pullStiffness;
  }

  get pullFriction(): number {
    if (this.activity !== 'challenge') return DIRECTOR.pullFriction;
    return this.anchored ? this.tuning.anchorFriction : this.tuning.pullFriction;
  }

  get pullFollows(): boolean {
    return !this.anchored;
  }

  /** In a game on a long chain the spring's free end is an anchor (challengeRules.ts, anchorFromResidues). */
  private get anchored(): boolean {
    return this.activity === 'challenge' && this.model !== null && this.model.n >= this.tuning.anchorFromResidues;
  }

  /** What the director is doing (for tests and the experiment). */
  get currentActivity(): Activity {
    return this.activity;
  }

  /** The running challenge, or null (for tests and the experiment). */
  get challengeGame(): ChallengeGame | null {
    return this.game;
  }

  // ---- small helpers ----------------------------------------------------------------

  private heat(): number {
    const h = this.host.getState().heat;
    return Number.isFinite(h) ? h : DEFAULT_HEAT;
  }

  private sliderTemperature(model: LoadedModel): number {
    return heatToTemperature(this.heat(), model.calibration);
  }

  private sliderIsCold(model: LoadedModel): boolean {
    return heatIsCold(this.heat(), model.calibration);
  }

  private setPhase(phase: ProteinPhase): void {
    if (phase === this.phase) return;
    this.phase = phase;
    this.host.publish({ phase });
  }

  /** Call right after a command that restarts the chain: the next snapshots may still be old ones. */
  private expectFresh(): void {
    this.fresh = false;
    this.freshMark = this.last ? this.last.stepsSinceReset : 0;
    this.freshAt = this.host.now();
  }

  private isFresh(s: Snapshot, now: number, sureSign: boolean): boolean {
    if (!this.fresh && (sureSign || s.stepsSinceReset < this.freshMark || now - this.freshAt > STALE_MS)) this.fresh = true;
    return this.fresh;
  }

  /** A new stretch of activity: the idle clock and the watch on a released chain start again. */
  private resetReadings(): void {
    this.releaseWatchMs = -1;
    this.idleMs = 0;
  }

  /** The playback speed that goes with what is happening now. */
  private applySpeed(): void {
    const model = this.model;
    if (!model) return;
    const normal = model.recommendedStepsPerSecond;
    let speed = normal;
    if (this.activity === 'challenge' && this.game) speed = this.game.stepsPerSecond;
    else if (this.openingUntil > 0) speed = Math.max(1, Math.round(DIRECTOR.openingSpeed * normal));
    else if (this.breathing) speed = Math.min(normal, DIRECTOR.breathingStepsPerSecond);
    if (speed === this.sentSpeed) return;
    this.sentSpeed = speed;
    this.host.sim.setSpeed(speed);
  }

  /** Something is happening to the chain again: the normal speed. */
  private stopBreathing(): void {
    if (!this.breathing) return;
    this.breathing = false;
    this.applySpeed();
  }

  /**
   * Reduced motion, chain shown still: the visitor has asked for something that moves it
   * (a pull, the slider). The simulation runs from here, at the slider's temperature.
   */
  private leaveStill(model: LoadedModel): void {
    this.playRequested = true;
    this.activity = 'rest';
    this.resetReadings();
    this.fresh = true;
    this.host.sim.setTemperature(this.sliderTemperature(model));
    this.wake();
  }

  /** A new chain: what was read from the old one's Q no longer applies. */
  private forgetChain(): void {
    this.qSmoothValid = false;
    this.looksFolded = false;
    this.looksUnfolded = false;
  }

  /** Let the worker run again if the visitor's pause or the reduced-motion hold had stopped it (not while the stage is hidden). */
  private wake(): void {
    const held = this.paused || this.stillHeld;
    this.stillHeld = false;
    if (this.paused) {
      this.paused = false;
      this.host.publish({ paused: false });
    }
    if (held && !this.suspended) this.host.sim.resume();
  }

  // ---- loading ----------------------------------------------------------------------

  start(): void {
    this.load(this.host.getState().proteinId);
  }

  private load(id: string): void {
    const token = ++this.loadToken;
    this.model = null;
    this.last = null;
    this.game = null;
    this.activity = 'none';
    this.pulling = false;
    this.guides.count = 0;
    this.awaitingFirstChain = false;
    this.openingUntil = 0;
    this.breathing = false;
    this.resetReadings();
    this.forgetChain();
    const s = this.host.getState();
    this.phase = 'loading';
    this.host.publish({
      proteinId: id,
      phase: 'loading',
      error: null,
      challenge: { ...s.challenge, active: false, won: false, elapsedMs: 0, score: 0, locked: 0 },
    });
    this.host.sim.load(id).then(
      (model) => {
        if (this.disposed || token !== this.loadToken) return;
        this.onLoaded(model);
      },
      (error: unknown) => {
        // A newer load took over: its own answer will follow.
        if (this.disposed || token !== this.loadToken) return;
        // The reason is for whoever opens the console; the visitor gets one plain sentence.
        console.warn(error);
        this.phase = 'error';
        this.host.publish({ phase: 'error', error: foldWording.stage.proteinFailed });
      },
    );
  }

  private onLoaded(model: LoadedModel): void {
    this.model = model;
    this.host.modelLoaded(model);
    const src = model.source;
    const source: ProteinSource | null = src?.pdbId
      ? { pdbId: src.pdbId, method: src.method, title: src.title, citation: src.citation, doi: src.doi }
      : null;
    this.host.publish({ proteinId: model.id, source, error: null });
    this.sentSpeed = -1;
    this.applySpeed();
    if (this.host.getState().reducedMotion && !this.playRequested) {
      // Folded and not moving. The worker holds; one snapshot is enough to draw it.
      this.activity = 'still';
      this.stillHeld = true;
      this.host.sim.pause();
      this.host.sim.requestSnapshot();
      this.setPhase('still');
      return;
    }
    this.awaitingFirstChain = true;
    this.beginFromExtended();
  }

  /**
   * Should this snapshot be drawn? Not the ones of the native structure a protein is loaded in, when an
   * extended chain has already been asked for: the visitor would see the answer flash by before the fold.
   * The new chain is known by the fold run having started, or by the thermostat having left tNative
   * (a slider above melting), or simply by enough time having passed.
   */
  shows(snapshot: Snapshot): boolean {
    if (!this.awaitingFirstChain) return true;
    const model = this.model;
    if (!model || snapshot.modelId !== model.id) return false;
    if (
      snapshot.foldPhase !== 'idle' ||
      Math.abs(snapshot.temperature - model.calibration.tNative) > 1e-9 ||
      this.host.now() - this.freshAt > STALE_MS
    ) {
      this.awaitingFirstChain = false;
      return true;
    }
    return false;
  }

  /** A new extended chain: a fold run if the slider is below melting, otherwise simply at the slider's temperature. */
  private beginFromExtended(): void {
    const model = this.model;
    if (!model) return;
    if (this.sliderIsCold(model)) {
      this.beginSchedule(false);
      return;
    }
    this.activity = 'rest';
    this.resetReadings();
    this.forgetChain();
    this.guides.count = 0;
    // Temperature first: the new chain's velocities are drawn at the current temperature.
    this.host.sim.setTemperature(this.sliderTemperature(model));
    this.host.sim.resetExtended();
    this.expectFresh();
    this.wake();
    this.setPhase('unfolded');
  }

  /** Start the fold run: from a new extended chain, or from the chain as it is. */
  private beginSchedule(fromCurrent: boolean): void {
    if (!this.model) return;
    this.activity = 'schedule';
    this.resetReadings();
    if (!fromCurrent) this.forgetChain();
    this.guides.count = 0;
    this.breathing = false;
    this.openingUntil = !fromCurrent && !this.host.getState().reducedMotion ? this.host.now() + DIRECTOR.openingMs : 0;
    this.applySpeed();
    this.host.sim.fold(undefined, { fromCurrent });
    this.expectFresh();
    // fold() starts the worker by itself.
    this.stillHeld = false;
    if (this.paused) {
      this.paused = false;
      this.host.publish({ paused: false });
    }
    // A stage that is not being shown must stay held.
    if (this.suspended) this.host.sim.pause();
    this.setPhase('folding');
  }

  /** Back to the protein's normal playback speed (the challenge sets its own). */
  private endOpening(): void {
    this.openingUntil = 0;
    this.applySpeed();
  }

  /** Heat the chain apart; finishMelt() decides what follows. */
  private beginMelt(): void {
    const model = this.model;
    if (!model) return;
    this.activity = 'melt';
    this.resetReadings();
    this.stopBreathing();
    this.meltedAtSteps = -1;
    this.meltStartSteps = -1;
    this.meltCommandAt = this.host.now();
    this.fresh = true;
    this.host.sim.setTemperature(model.calibration.tUnfold);
    this.wake();
    this.setPhase('unfolding');
  }

  private finishMelt(model: LoadedModel): void {
    if (this.sliderIsCold(model)) {
      this.beginSchedule(true);
      return;
    }
    this.activity = 'rest';
    this.resetReadings();
    this.host.sim.setTemperature(this.sliderTemperature(model));
  }

  // ---- snapshots --------------------------------------------------------------------

  onSnapshot(snapshot: Snapshot): void {
    const model = this.model;
    if (this.disposed || !model || snapshot.modelId !== model.id) return;
    this.last = snapshot;
    const now = this.host.now();
    const gap = now - this.lastSnapshotAt;
    this.lastSnapshotAt = now;
    const elapsed = snapshot.running && gap > 0 && gap < MAX_SNAPSHOT_GAP_MS ? gap : 0;

    const q = Number.isFinite(snapshot.q) ? snapshot.q : 0;
    if (this.qSmoothValid) this.qSmooth += (q - this.qSmooth) * (1 - Math.exp(-elapsed / DIRECTOR.phaseSmoothMs));
    else {
      this.qSmooth = q;
      this.qSmoothValid = true;
    }
    if (this.qSmooth >= DIRECTOR.foldedQ) this.looksFolded = true;
    else if (this.qSmooth < DIRECTOR.leaveFoldedQ) this.looksFolded = false;
    if (this.qSmooth < DIRECTOR.showUnfoldedQ) this.looksUnfolded = true;
    else if (this.qSmooth > DIRECTOR.leaveUnfoldedQ) this.looksUnfolded = false;

    // The slow opening of a fold run is over (or something else has taken over): normal speed again.
    if (this.openingUntil > 0 && (now >= this.openingUntil || this.activity !== 'schedule')) this.endOpening();

    switch (this.activity) {
      case 'schedule':
        this.scheduleSnapshot(snapshot, model, now);
        break;
      case 'rest':
        this.restSnapshot(snapshot, model, elapsed, now);
        break;
      case 'melt':
        this.meltSnapshot(snapshot, model, now);
        break;
      case 'challenge':
        this.challengeSnapshot(snapshot, model, elapsed, now);
        break;
      default:
        break;
    }
  }

  private scheduleSnapshot(s: Snapshot, model: LoadedModel, now: number): void {
    if (!this.isFresh(s, now, s.foldPhase === 'folding')) return;
    if (s.foldConfirmed) {
      // The fold run is over. From here the slider's temperature holds and the idle clock runs.
      this.activity = 'rest';
      this.resetReadings();
      this.looksFolded = true;
      const t = this.sliderTemperature(model);
      if (Math.abs(t - s.temperature) > 1e-9) this.host.sim.setTemperature(t);
      this.setPhase(this.pulling ? 'pulling' : 'folded');
      return;
    }
    if (this.pulling) this.setPhase('pulling');
    else if (s.foldPhase === 'settled') this.setPhase('folded');
    // The schedule's own melt of a chain that failed its check twice.
    else if (s.foldReheats > 0 && s.temperature >= model.calibration.tUnfold - 1e-9) this.setPhase(this.looksUnfolded ? 'unfolded' : 'unfolding');
    else this.setPhase('folding');
  }

  private restSnapshot(s: Snapshot, model: LoadedModel, elapsed: number, now: number): void {
    if (!this.isFresh(s, now, false)) return;
    if (this.pulling) {
      this.idleMs = 0;
      this.setPhase('pulling');
      return;
    }
    const hot = s.temperature >= model.calibration.tMelt;
    this.setPhase(this.looksFolded ? 'folded' : this.looksUnfolded ? 'unfolded' : hot ? 'unfolding' : 'folding');
    if (!this.sliderIsCold(model)) {
      // The visitor chose a temperature at which the chain does not stay folded: it is theirs to watch.
      this.idleMs = 0;
      this.releaseWatchMs = -1;
      return;
    }
    if (this.releaseWatchMs >= 0) {
      if (this.looksFolded && this.qSmooth >= DIRECTOR.foldedQ) this.releaseWatchMs = -1;
      else {
        this.releaseWatchMs += elapsed;
        if (this.releaseWatchMs >= DIRECTOR.releaseGraceMs) {
          this.beginSchedule(true);
          return;
        }
      }
    }
    this.idleMs += elapsed;
    // Folded and left alone: a calmer playback speed until something happens.
    if (!this.breathing && this.looksFolded && this.idleMs >= DIRECTOR.breathingAfterMs) {
      this.breathing = true;
      this.applySpeed();
    }
    if (this.host.getState().reducedMotion) return;
    if (this.idleMs >= this.idleLimitMs) {
      if (this.looksFolded) this.beginMelt();
      else this.beginSchedule(true);
    }
  }

  private meltSnapshot(s: Snapshot, model: LoadedModel, now: number): void {
    // Snapshots from before the thermostat was turned up do not count.
    if (s.temperature < model.calibration.tUnfold - 1e-9 && now - this.meltCommandAt <= STALE_MS) return;
    if (this.meltStartSteps < 0) this.meltStartSteps = s.steps;
    this.setPhase(this.pulling ? 'pulling' : this.meltedAtSteps >= 0 ? 'unfolded' : 'unfolding');
    if (this.meltedAtSteps < 0) {
      const patient = s.steps - this.meltStartSteps < DIRECTOR.unfoldPatienceSteps;
      if (s.q < DIRECTOR.unfoldedQ || (!patient && s.q < DIRECTOR.showUnfoldedQ)) this.meltedAtSteps = s.steps;
      return;
    }
    const hold = Math.min(UNFOLD_HOLD_STEPS_MAX, Math.round((DIRECTOR.unfoldHoldMs / 1000) * model.recommendedStepsPerSecond));
    if (s.steps - this.meltedAtSteps >= hold && !this.pulling) this.finishMelt(model);
  }

  // ---- commands ---------------------------------------------------------------------

  setHeat(heat: number): void {
    const model = this.model;
    this.host.publish({ heat });
    // Not yet loaded, or in the challenge (which has its own temperature): the wish is kept for later.
    if (!model || this.activity === 'none' || this.activity === 'challenge') return;
    // Reduced motion: moving the slider is asking to see what heat does.
    if (this.activity === 'still') this.leaveStill(model);
    this.activity = 'rest';
    this.idleMs = 0;
    this.stopBreathing();
    // Cooled down (or left cool) with the chain not folded: it gets a moment at this temperature and then a
    // fold run, as after a pull. Without this a chain that was heated and cooled again could sit half folded
    // for as long as the visitor kept turning the view. Every move of the slider starts the moment again.
    const folded = this.looksFolded && this.qSmooth >= DIRECTOR.foldedQ;
    this.releaseWatchMs = heatIsCold(heat, model.calibration) && !folded ? 0 : -1;
    this.fresh = true;
    this.host.sim.setTemperature(heatToTemperature(heat, model.calibration));
  }

  unfold(): void {
    if (!this.model || this.activity === 'none' || this.activity === 'challenge') return;
    // Asking to unfold is asking for motion.
    this.playRequested = true;
    this.beginMelt();
  }

  refold(): void {
    const model = this.model;
    if (!model || this.activity === 'none' || this.activity === 'challenge') return;
    this.playRequested = true;
    // "Fold again" with the slider at a temperature that melts the chain: the slider goes back to its starting place.
    if (!this.sliderIsCold(model)) this.host.publish({ heat: DEFAULT_HEAT });
    // Already folded: show the whole fold again from an extended chain. Otherwise carry on from the chain as it is.
    const folded = this.activity === 'still' || (this.last !== null && this.last.q >= DIRECTOR.foldedQ);
    this.beginSchedule(!folded);
  }

  togglePause(): void {
    if (!this.model || this.activity === 'none' || this.activity === 'still') return;
    this.paused = !this.paused;
    if (this.paused) this.host.sim.pause();
    else if (!this.suspended) this.host.sim.resume();
    this.idleMs = 0;
    this.host.publish({ paused: this.paused });
  }

  chooseProtein(id: string): void {
    if (this.activity === 'challenge') this.endChallenge();
    // A pause stays in force across a load; choosing a protein is asking to see it.
    this.wake();
    // Reduced motion: the new protein is shown still until its folding is asked for.
    this.playRequested = false;
    this.load(id);
  }

  playFolding(): void {
    this.playRequested = true;
    if (this.model && this.activity === 'still') this.beginFromExtended();
  }

  setSuspended(suspended: boolean): void {
    if (suspended === this.suspended) return;
    this.suspended = suspended;
    if (suspended) this.host.sim.pause();
    else if (!this.paused && !this.stillHeld) this.host.sim.resume();
  }

  // ---- pulling ----------------------------------------------------------------------

  onPullStart(index: number): void {
    this.pulling = true;
    this.idleMs = 0;
    this.releaseWatchMs = -1;
    this.stopBreathing();
    // Reduced motion: taking hold of the chain is asking for it to move.
    if (this.activity === 'still' && this.model) this.leaveStill(this.model);
    if (this.activity === 'challenge') {
      this.challengeStarted = true;
      this.game?.onPullStart(index);
    } else if (this.activity !== 'none') this.setPhase('pulling');
  }

  onPullEnd(): void {
    if (!this.pulling) return;
    this.pulling = false;
    this.idleMs = 0;
    if (this.activity === 'challenge') {
      this.game?.onPullEnd();
      return;
    }
    // Pulled apart while resting: see whether it comes back by itself (restSnapshot).
    if (this.activity === 'rest' && this.last !== null && this.last.q < DIRECTOR.foldedQ) this.releaseWatchMs = 0;
  }

  onActivity(): void {
    this.idleMs = 0;
    this.stopBreathing();
  }

  // ---- challenge --------------------------------------------------------------------

  startChallenge(): void {
    const model = this.model;
    if (!model || this.activity === 'none') return;
    const sim = this.host.sim;
    this.activity = 'challenge';
    this.playRequested = true;
    this.resetReadings();
    this.forgetChain();
    this.challengeMs = 0;
    this.lastClockPublish = 0;
    this.publishedLocked = 0;
    const game = new ChallengeGame(model, this.tuning, sim, this.guides);
    this.game = game;
    this.openingUntil = 0;
    this.breathing = false;
    this.challengeStarted = this.pulling;
    if (this.pulling) game.onPullStart(this.last ? this.last.pullIndex : -1);
    this.applySpeed();
    // Temperature first: the new chain's velocities are drawn at the current temperature.
    sim.setTemperature(game.temperature);
    sim.resetContacts();
    sim.setContactStrengths(game.initialStrengths());
    sim.resetExtended();
    this.expectFresh();
    this.wake();
    this.phase = 'challenge';
    this.host.publish({
      phase: 'challenge',
      challenge: { ...this.host.getState().challenge, active: true, won: false, elapsedMs: 0, score: 0, locked: 0 },
    });
  }

  stopChallenge(): void {
    const model = this.model;
    if (this.activity !== 'challenge' || !model) return;
    this.endChallenge();
    if (this.sliderIsCold(model)) {
      this.beginSchedule(true);
      return;
    }
    this.activity = 'rest';
    this.resetReadings();
    this.host.sim.setTemperature(this.sliderTemperature(model));
  }

  /** Give the chain its normal contacts back and clear the challenge's state. */
  private endChallenge(): void {
    this.host.sim.resetContacts();
    this.game = null;
    this.guides.count = 0;
    this.activity = 'none';
    this.applySpeed();
    this.host.publish({ challenge: { ...this.host.getState().challenge, active: false } });
  }

  private challengeSnapshot(s: Snapshot, model: LoadedModel, elapsed: number, now: number): void {
    const game = this.game;
    if (!game) return;
    if (game.won) {
      // The result stays on screen; left alone for the idle period, the game ends as if "Done" had been pressed.
      if (this.pulling || this.host.getState().reducedMotion) return;
      this.idleMs += elapsed;
      if (this.idleMs >= this.idleLimitMs) this.stopChallenge();
      return;
    }
    if (!this.isFresh(s, now, s.foldPhase === 'idle' && Math.abs(s.temperature - game.temperature) < 1e-9)) return;
    // The clock starts with the first pull: reading the instruction is not playing time.
    if (this.challengeStarted) this.challengeMs += elapsed;
    game.update(s, elapsed);
    const locked = game.latchedCount;
    if (game.won) {
      // Won: every contact gets its normal strength back and the chain is cooled, so the fold holds.
      this.host.sim.resetContacts();
      this.host.sim.setTemperature(model.calibration.tNative);
      this.host.recordChallengeTime(model.id, this.challengeMs);
      this.idleMs = 0;
      this.phase = 'won';
      this.host.publish({
        phase: 'won',
        // The bar stays where it was when the game was won.
        challenge: { ...this.host.getState().challenge, active: true, won: true, elapsedMs: this.challengeMs, score: game.score, locked },
      });
      return;
    }
    // The clock on screen shows whole seconds: four updates a second are plenty. A pair that locks is told at once.
    if (now - this.lastClockPublish >= DIRECTOR.clockEveryMs || locked !== this.publishedLocked) {
      this.lastClockPublish = now;
      this.publishedLocked = locked;
      this.phase = 'challenge';
      this.host.publish({
        phase: 'challenge',
        challenge: { ...this.host.getState().challenge, active: true, won: false, elapsedMs: this.challengeMs, score: game.score, locked },
      });
    }
  }

  dispose(): void {
    this.disposed = true;
    this.game = null;
    this.guides.count = 0;
  }
}
