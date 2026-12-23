/**
 * SimClient: what the page uses to talk to the simulation worker.
 * Farrel: you do not need to open this folder.
 *
 *   const sim = new SimClient();
 *   const stop = sim.onSnapshot((s) => draw(s.positions, s.nativeness));
 *   const model = await sim.load('1YRF');
 *   sim.setSpeed(model.recommendedStepsPerSecond);
 *   sim.fold();            // extended chain, folds, is cooled and checked
 *   ...
 *   stop(); sim.dispose();
 *
 * Commands are fire-and-forget; their effect shows up in the following
 * snapshots. Only load() answers, with the model description.
 *
 * Four things to know:
 *
 * 1. Wait for load() before sending anything about the protein. Commands sent
 *    between load() and its answer act on the protein that was loaded before
 *    (or on nothing) and are lost when the new one arrives. The exceptions are
 *    setSpeed, setTickBudget, setSnapshotRate and pause / resume, which belong
 *    to the worker and carry over.
 *
 * 2. Only the latest load() counts. Calling load() again rejects every load
 *    still pending with "Replaced by a newer load."
 *
 * 3. The worker stops stepping while the page is hidden (another tab, a
 *    minimised window) and carries on when it is shown again, unless the page
 *    itself had paused. Nothing is simulated in the background. Turn this off
 *    with { pauseWhenHidden: false }.
 *
 * 4. Until setSpeed() is called the worker runs as fast as its time budget
 *    allows (about half of one CPU core), so call it right after load(). It
 *    also keeps stepping at that speed after a fold has finished; a page that
 *    wants to save power can lower the speed or pause once
 *    snapshot.foldConfirmed is true.
 *
 * The same seed gives the same run in the same browser: fold(seed) and
 * resetExtended(seed) reproduce the same trajectory step for step, whatever
 * the speed and however the ticks fall, until a command changes something.
 * Not across browsers or browser versions: they round Math.acos, Math.exp and
 * Math.log differently in the last bit, and a chaotic system amplifies that
 * (measured between Node 22 and Chromium 159: identical for about the first
 * 5,000 steps, then different). So a "best time" for a seed is only comparable
 * on the same browser.
 */
import type { GoModel } from '../types';
import type { LoadedModel, SimCommand, SimEvent, Snapshot } from './protocol';

/** The part of a Worker that SimClient uses (so tests can pass a stand-in). */
export interface WorkerLike {
  postMessage(message: SimCommand): void;
  addEventListener(type: 'message', listener: (event: { data: SimEvent }) => void): void;
  removeEventListener(type: 'message', listener: (event: { data: SimEvent }) => void): void;
  /**
   * 'error': the worker's file could not be fetched or started, or something
   * in it threw. 'messageerror': a message could not be read. A stand-in for
   * tests may ignore both.
   */
  addEventListener(type: 'error' | 'messageerror', listener: (event: WorkerTrouble) => void): void;
  removeEventListener(type: 'error' | 'messageerror', listener: (event: WorkerTrouble) => void): void;
  terminate(): void;
}

/** The part of a worker's error event that SimClient reads. */
export interface WorkerTrouble {
  readonly message?: string;
  preventDefault?(): void;
}

/** What load() is rejected with, and what error listeners are told, when the worker never started. */
export const WORKER_FAILED = 'The simulation could not be started: its file did not load.';

/** The part of `document` that SimClient uses to notice a hidden page. */
export interface VisibilitySource {
  readonly hidden: boolean;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

export interface SimClientOptions {
  /** Pause the worker while the page is hidden (default true). */
  pauseWhenHidden?: boolean;
  /** Where to read page visibility from (default: the global `document`, if there is one). */
  visibility?: VisibilitySource | null;
}

export type SnapshotListener = (snapshot: Snapshot) => void;
export type ErrorListener = (message: string) => void;

interface PendingLoad {
  resolve: (model: LoadedModel) => void;
  reject: (error: Error) => void;
}

function defaultVisibility(): VisibilitySource | null {
  const d = (globalThis as { document?: Partial<VisibilitySource> }).document;
  return d && typeof d.addEventListener === 'function' && typeof d.removeEventListener === 'function' ? (d as VisibilitySource) : null;
}

function createWorker(): WorkerLike {
  return new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module', name: 'folding-simulation' }) as unknown as WorkerLike;
}

export class SimClient {
  private readonly worker: WorkerLike;
  private readonly snapshotListeners = new Set<SnapshotListener>();
  private readonly errorListeners = new Set<ErrorListener>();
  private readonly pending = new Map<number, PendingLoad>();
  private nextRequestId = 1;
  private generation = 0;
  private disposed = false;
  private loadedModel: LoadedModel | null = null;
  private latestSnapshot: Snapshot | null = null;
  /** The page asked for a pause (as opposed to the page merely being hidden). */
  private pausedByPage = false;
  private pageHidden = false;
  private readonly visibility: VisibilitySource | null;
  /** The worker has answered at least once, so its file did load. */
  private heard = false;
  /** The worker's file never loaded or never started: nothing sent to it will ever be answered. */
  private dead = false;

  /** Without a worker argument a real Web Worker is started. */
  constructor(worker: WorkerLike = createWorker(), options: SimClientOptions = {}) {
    this.worker = worker;
    worker.addEventListener('message', this.onMessage);
    worker.addEventListener('error', this.onTrouble);
    worker.addEventListener('messageerror', this.onTrouble);
    const source = options.pauseWhenHidden === false ? null : options.visibility === undefined ? defaultVisibility() : options.visibility;
    this.visibility = source;
    if (source) {
      source.addEventListener('visibilitychange', this.onVisibility);
      if (source.hidden) this.onVisibility();
    }
  }

  private readonly onVisibility = (): void => {
    const hidden = this.visibility?.hidden === true;
    if (hidden === this.pageHidden) return;
    this.pageHidden = hidden;
    if (hidden) this.send({ type: 'pause' });
    else if (!this.pausedByPage) this.send({ type: 'resume' });
  };

  /** True while the worker is held because the page is hidden. */
  get hidden(): boolean {
    return this.pageHidden;
  }

  /** The protein currently loaded, or null. */
  get model(): LoadedModel | null {
    return this.loadedModel;
  }

  /** The most recent snapshot of the current protein, or null. */
  get latest(): Snapshot | null {
    return this.latestSnapshot;
  }

  /**
   * True when the worker never started (its file was blocked, missing or cut
   * off on the way). Loading another protein cannot help then; only loading
   * the page again can.
   */
  get failed(): boolean {
    return this.dead;
  }

  /**
   * The browser reports trouble with the worker itself. Without this a page
   * whose worker file did not arrive would wait for an answer for ever.
   */
  private readonly onTrouble = (event: WorkerTrouble): void => {
    if (this.disposed) return;
    // Before the first answer this can only mean the file did not load or start.
    if (!this.heard) this.dead = true;
    const message = this.dead ? WORKER_FAILED : (event.message ?? 'The simulation stopped with an error.');
    // Whatever was being loaded will not be answered.
    for (const [id, p] of this.pending) {
      this.pending.delete(id);
      p.reject(new Error(message));
    }
    for (const listener of this.errorListeners) listener(message);
  };

  private readonly onMessage = (event: { data: SimEvent }): void => {
    if (this.disposed) return;
    this.heard = true;
    const msg = event.data;
    switch (msg.type) {
      case 'snapshot':
        // Snapshots of a protein that has since been replaced are dropped.
        if (msg.generation !== this.generation) return;
        this.latestSnapshot = msg;
        for (const listener of this.snapshotListeners) listener(msg);
        return;
      case 'loaded': {
        const p = this.pending.get(msg.requestId);
        this.pending.delete(msg.requestId);
        this.generation = msg.generation;
        this.loadedModel = msg.model;
        this.latestSnapshot = null;
        p?.resolve(msg.model);
        return;
      }
      case 'error': {
        if (msg.requestId !== undefined) {
          const p = this.pending.get(msg.requestId);
          this.pending.delete(msg.requestId);
          p?.reject(new Error(msg.message));
        }
        for (const listener of this.errorListeners) listener(msg.message);
        return;
      }
      default:
        return;
    }
  };

  private send(command: SimCommand): void {
    if (!this.disposed) this.worker.postMessage(command);
  }

  /**
   * Load a protein: a bundled PDB id such as "1YRF", or a complete Gō model.
   * It starts in its native structure at its tNative, running unless paused.
   * A load that is still pending when this is called is rejected with
   * "Replaced by a newer load."
   */
  load(model: string | GoModel, options: { seed?: number } = {}): Promise<LoadedModel> {
    if (this.disposed) return Promise.reject(new Error('This simulation has been closed.'));
    if (this.dead) return Promise.reject(new Error(WORKER_FAILED));
    const requestId = this.nextRequestId++;
    // The worker only finishes the newest load, so the older ones would never be answered.
    for (const [id, other] of this.pending) {
      this.pending.delete(id);
      other.reject(new Error('Replaced by a newer load.'));
    }
    return new Promise<LoadedModel>((resolve, reject) => {
      this.pending.set(requestId, { resolve, reject });
      this.send({ type: 'load', requestId, model, seed: options.seed });
    });
  }

  /** Thermostat temperature (ε/k_B, at most 10). Stops a fold schedule in progress. */
  setTemperature(temperature: number): void {
    this.send({ type: 'setTemperature', temperature });
  }
  /** Langevin friction (1/τ). */
  setFriction(friction: number): void {
    this.send({ type: 'setFriction', friction });
  }
  /** Stop stepping. Stays in force across load() until resume() or fold(). */
  pause(): void {
    this.pausedByPage = true;
    this.send({ type: 'pause' });
  }
  resume(): void {
    this.pausedByPage = false;
    // While the page is hidden the worker stays held; it resumes when the page is shown.
    if (!this.pageHidden) this.send({ type: 'resume' });
  }
  /** New extended chain at the current temperature. The same seed gives the same run in the same browser. */
  resetExtended(seed?: number): void {
    this.send({ type: 'resetExtended', seed });
  }
  /** Back to the native structure at the current temperature. */
  resetNative(): void {
    this.send({ type: 'resetNative' });
  }
  /**
   * The fold run (worker/schedule.ts): extended chain at tFold; cooled to
   * tNative when Q > 0.9 (snapshot.foldPhase 'settled'); then checked for
   * 10,000 steps (snapshot.foldConfirmed). A chain that fails the check is
   * warmed or melted and tried again (foldPhase goes back to 'folding',
   * foldReheats counts). Also resumes a paused simulation. The same seed gives
   * the same run in the same browser.
   *
   * fold(undefined, { fromCurrent: true }) runs the same schedule from the
   * chain as it is, without replacing it by an extended one.
   */
  fold(seed?: number, options: { fromCurrent?: boolean } = {}): void {
    this.pausedByPage = false;
    this.send(options.fromCurrent === true ? { type: 'fold', fromCurrent: true } : { type: 'fold', seed });
    // fold starts the worker; a hidden page holds it until it is shown.
    if (this.pageHidden) this.send({ type: 'pause' });
  }
  /** Pull bead `index` towards the point (x, y, z) (engine frame, Å). Call again to move the point. */
  pull(index: number, x: number, y: number, z: number, stiffness?: number): void {
    this.send({ type: 'pull', index, x, y, z, stiffness });
  }
  release(): void {
    this.send({ type: 'release' });
  }
  /** Strength multiplier for every native contact (1 = normal, at most 20). */
  setContactScale(scale: number): void {
    this.send({ type: 'setContactScale', scale });
  }
  /** Strength multiplier for native contact number `contact` (index into the model's contact pairs). */
  setContactStrength(contact: number, strength: number): void {
    this.send({ type: 'setContactStrength', contact, strength });
  }
  /** All per-contact multipliers at once (length nContacts). */
  setContactStrengths(strengths: ArrayLike<number>): void {
    this.send({ type: 'setContactStrengths', strengths: Array.from(strengths) });
  }
  resetContacts(): void {
    this.send({ type: 'resetContacts' });
  }
  /** Target steps per second; Infinity = as fast as the tick budget allows. */
  setSpeed(stepsPerSecond: number): void {
    this.send({ type: 'setSpeed', stepsPerSecond });
  }
  /** Most milliseconds of stepping per tick (default 8; at most the snapshot interval minus 5 ms is used); the worker does fewer steps rather than exceed it. */
  setTickBudget(milliseconds: number): void {
    this.send({ type: 'setTickBudget', milliseconds });
  }
  /** Snapshots per second (1..120, default 60). */
  setSnapshotRate(hz: number): void {
    this.send({ type: 'setSnapshotRate', hz });
  }
  /** Ask for one snapshot now (useful while paused). */
  requestSnapshot(): void {
    this.send({ type: 'requestSnapshot' });
  }

  /** Subscribe to snapshots. Returns the function that unsubscribes. */
  onSnapshot(listener: SnapshotListener): () => void {
    this.snapshotListeners.add(listener);
    return () => {
      this.snapshotListeners.delete(listener);
    };
  }

  /** Subscribe to error messages from the worker. Returns the function that unsubscribes. */
  onError(listener: ErrorListener): () => void {
    this.errorListeners.add(listener);
    return () => {
      this.errorListeners.delete(listener);
    };
  }

  /** Stop the worker and drop every listener. The client cannot be used afterwards. */
  dispose(): void {
    if (this.disposed) return;
    this.send({ type: 'dispose' });
    this.disposed = true;
    this.visibility?.removeEventListener('visibilitychange', this.onVisibility);
    this.worker.removeEventListener('message', this.onMessage);
    this.worker.removeEventListener('error', this.onTrouble);
    this.worker.removeEventListener('messageerror', this.onTrouble);
    this.worker.terminate();
    this.snapshotListeners.clear();
    this.errorListeners.clear();
    for (const p of this.pending.values()) p.reject(new Error('This simulation has been closed.'));
    this.pending.clear();
    this.latestSnapshot = null;
  }
}
