/**
 * testRig.ts: the director wired to the REAL simulation host, in this thread,
 * on a virtual clock. Used by the director's tests and by challengeExperiment.ts.
 * Not part of the site. Farrel: you do not need to open this folder.
 *
 * The virtual machine does 1,000,000 steps per second, so the simulation
 * always runs at the speed the director asked for, as on a fast laptop, and
 * 60 snapshots arrive per virtual second.
 *
 * Two ways to pull:
 *  - pullStart / pullMove / pullEnd: the bare calls (director + one pull
 *    command, engine frame), for tests of the director itself;
 *  - grab / drag / letGo: a drag AS THE STAGE DOES IT (FoldStage.ts and
 *    FoldInteraction.ts), for anything that measures how pulling plays. The
 *    hand is a point of the picture, whose middle is the chain's centre; the
 *    spring's free end is kept within PULL_MAX of the bead; friction is as
 *    the director says while holding; outside a game the target is sent again
 *    with every snapshot (director.pullFollows), in a game only when it moves;
 *    a chain dragged out of the simulation's range is let go.
 */
import { SimClient } from '../../simulation/worker';
import type { SimCommand, Snapshot } from '../../simulation/worker';
import { LoopbackWorker } from '../../simulation/worker/testEnv';
import { proteinStore, recordChallengeTime } from '../../state/proteinStore';
import type { ProteinState } from '../../state/proteinStore';
import type { DirectorPatch, DirectorSim, LoadedModel } from '../contracts';
import { limitLead } from '../interaction/maths';
import { PULL_FREE, PULL_MAX, pullRange } from '../pulling';
import { FoldDirector } from './FoldDirector';
import type { FoldDirectorOptions } from './FoldDirector';

export interface Rig {
  worker: LoopbackWorker;
  sim: SimClient;
  director: FoldDirector;
  state: () => ProteinState;
  /** Every model the director reported as loaded. */
  models: LoadedModel[];
  /** Every winning time the director reported. */
  wins: [string, number][];
  /** Every phase published, without repeats. */
  phases: string[];
  /** The latest snapshot. Throws before the first. */
  last(): Snapshot;
  hasSnapshot(): boolean;
  /** Virtual time, ms. */
  now(): number;
  /** What FoldStage does when the visitor grabs, moves and lets go of a residue (engine frame, Å). */
  pullStart(index: number, x: number, y: number, z: number): void;
  pullMove(x: number, y: number, z: number): void;
  pullEnd(): void;
  /**
   * The chain as the stage shows it while pulling: the latest snapshot with its centre moved to the
   * origin (a new array). grab() and drag() take points of this frame, Å.
   */
  view(): Float32Array;
  /** A drag as the stage does it (see the header). (x, y, z) = where the pointer is, in the frame of view(). */
  grab(index: number, x: number, y: number, z: number): void;
  drag(x: number, y: number, z: number): void;
  letGo(): void;
  /** The residue held by grab(), or -1 (also after the stage let go by itself). */
  readonly holding: number;
  /** One worker tick (one snapshot while running). Returns false if nothing was due. */
  tick(): boolean;
  /** Run worker ticks until `done` is true. Throws if it takes more than maxTicks. */
  runUntil(done: () => boolean, maxTicks?: number): Promise<number>;
  /** Run for this much virtual time. */
  runFor(ms: number): Promise<void>;
  sentSince(mark: number): SimCommand[];
  dispose(): void;
}

/** `seed`: the simulation's random seed for every protein the director loads (default: the worker's own, 1). */
export function createRig(initial: Partial<ProteinState> = {}, options: FoldDirectorOptions = {}, seed?: number): Rig {
  proteinStore.reset();
  proteinStore.setState(initial);
  const worker = new LoopbackWorker();
  worker.env.msPerStep = 0.001;
  const sim = new SimClient(worker, { pauseWhenHidden: false, visibility: null });
  const models: LoadedModel[] = [];
  const wins: [string, number][] = [];
  const phases: string[] = [];
  let latest: Snapshot | null = null;
  let pulled = -1;
  // The stage's hand: the residue held and the pointer, in the picture's frame.
  let held = -1;
  const pointer = [0, 0, 0];
  const centre = [0, 0, 0];
  const target = [0, 0, 0];
  const sentView = [NaN, NaN, NaN];
  const findCentre = (s: Snapshot): void => {
    centre[0] = centre[1] = centre[2] = 0;
    for (let i = 0; i < 3 * s.n; i += 3) {
      centre[0] += s.positions[i];
      centre[1] += s.positions[i + 1];
      centre[2] += s.positions[i + 2];
    }
    centre[0] /= s.n;
    centre[1] /= s.n;
    centre[2] /= s.n;
  };
  /** FoldInteraction.updatePull + FoldStage.sendPull for the latest snapshot. Returns false if the chain is out of range. */
  const sendHand = (): boolean => {
    const s = latest;
    if (!s || held < 0) return true;
    findCentre(s);
    if (Math.hypot(centre[0], centre[1], centre[2]) > pullRange(s.n)) return false;
    target[0] = pointer[0];
    target[1] = pointer[1];
    target[2] = pointer[2];
    limitLead(target, s.positions[3 * held] - centre[0], s.positions[3 * held + 1] - centre[1], s.positions[3 * held + 2] - centre[2], PULL_FREE, PULL_MAX);
    if (!director.pullFollows) {
      // An anchor: sent again only when the point itself moves (the pointer, or the limit of the spring's reach).
      if (Math.abs(target[0] - sentView[0]) < 0.05 && Math.abs(target[1] - sentView[1]) < 0.05 && Math.abs(target[2] - sentView[2]) < 0.05) return true;
      sentView[0] = target[0];
      sentView[1] = target[1];
      sentView[2] = target[2];
    }
    sim.pull(held, target[0] + centre[0], target[1] + centre[1], target[2] + centre[2], director.pullStiffness);
    return true;
  };
  // The director loads without a seed; an experiment that wants many different runs puts one in here.
  const seeded: DirectorSim =
    seed === undefined
      ? sim
      : {
          load: (model) => sim.load(model, { seed }),
          fold: (s, o) => sim.fold(s, o),
          setTemperature: (t) => sim.setTemperature(t),
          pause: () => sim.pause(),
          resume: () => sim.resume(),
          resetExtended: (s) => sim.resetExtended(s),
          resetNative: () => sim.resetNative(),
          setContactScale: (v) => sim.setContactScale(v),
          setContactStrength: (c, v) => sim.setContactStrength(c, v),
          setContactStrengths: (v) => sim.setContactStrengths(v),
          resetContacts: () => sim.resetContacts(),
          setSpeed: (v) => sim.setSpeed(v),
          requestSnapshot: () => sim.requestSnapshot(),
        };
  const director = new FoldDirector(
    {
      sim: seeded,
      now: () => worker.env.exactNow(),
      getState: proteinStore.getState,
      publish: (patch: DirectorPatch) => {
        if (patch.phase && patch.phase !== phases[phases.length - 1]) phases.push(patch.phase);
        proteinStore.setState(patch);
      },
      modelLoaded: (m) => models.push(m),
      recordChallengeTime: (id, ms) => {
        wins.push([id, ms]);
        recordChallengeTime(id, ms, null);
      },
    },
    options,
  );
  sim.onSnapshot((s) => {
    latest = s;
    director.onSnapshot(s);
    if (held >= 0 && !sendHand()) rig.letGo();
  });
  const rig: Rig = {
    worker,
    sim,
    director,
    state: proteinStore.getState,
    models,
    wins,
    phases,
    last: () => {
      if (!latest) throw new Error('no snapshot yet');
      return latest;
    },
    hasSnapshot: () => latest !== null,
    now: () => worker.env.exactNow(),
    pullStart(index, x, y, z) {
      pulled = index;
      director.onPullStart(index);
      sim.pull(index, x, y, z, director.pullStiffness);
    },
    pullMove(x, y, z) {
      if (pulled >= 0) sim.pull(pulled, x, y, z, director.pullStiffness);
    },
    pullEnd() {
      if (pulled < 0) return;
      pulled = -1;
      sim.release();
      director.onPullEnd();
    },
    view() {
      if (!latest) throw new Error('no snapshot yet');
      findCentre(latest);
      return Float32Array.from(latest.positions, (v, k) => v - centre[k % 3]);
    },
    grab(index, x, y, z) {
      if (held >= 0) rig.letGo();
      held = index;
      sentView[0] = NaN;
      pointer[0] = x;
      pointer[1] = y;
      pointer[2] = z;
      director.onPullStart(index);
      sim.setFriction(director.pullFriction);
      sendHand();
    },
    drag(x, y, z) {
      if (held < 0) return;
      pointer[0] = x;
      pointer[1] = y;
      pointer[2] = z;
    },
    letGo() {
      if (held < 0) return;
      held = -1;
      sim.release();
      const model = models[models.length - 1];
      if (model) sim.setFriction(model.calibration.friction);
      director.onPullEnd();
    },
    get holding() {
      return held;
    },
    tick: () => worker.env.runNextTimer(),
    async runUntil(done, maxTicks = 20_000) {
      for (let k = 0; k < maxTicks; k++) {
        if (done()) return k;
        // Model files load asynchronously: give the event loop a turn when nothing is due, and now and then anyway.
        if (!worker.env.runNextTimer()) await new Promise<void>((resolve) => setTimeout(resolve, 1));
        else if (k % 16 === 15) await new Promise<void>((resolve) => setImmediate(resolve));
      }
      throw new Error(`not reached within ${maxTicks} ticks (phase ${proteinStore.getState().phase}, Q ${latest?.q})`);
    },
    async runFor(ms) {
      const until = worker.env.exactNow() + ms;
      await rig.runUntil(() => worker.env.exactNow() >= until, Math.ceil(ms / 10) + 1000);
    },
    sentSince: (mark) => worker.sent.slice(mark),
    dispose() {
      director.dispose();
      sim.dispose();
    },
  };
  return rig;
}
