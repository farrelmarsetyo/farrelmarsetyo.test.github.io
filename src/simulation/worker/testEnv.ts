/**
 * A stand-in for the worker's surroundings, for tests: a virtual clock, a
 * timer queue that the test advances by hand, and a list of everything posted.
 * Farrel: you do not need to open this folder.
 *
 * The virtual clock charges `msPerStep` for every integration step the engine
 * takes, so "a machine that manages 100,000 steps per second" is simply
 * msPerStep = 0.01, and the tests of the time budget are exact and repeatable.
 */
import { loadBundledModel } from '../data';
import type { GoEngine } from '../engine';
import type { GoModel } from '../types';
import type { SimCommand, SimEvent, Snapshot } from './protocol';
import type { WorkerLike, WorkerTrouble } from './SimClient';
import { SimHost } from './SimHost';
import type { SimHostEnv } from './SimHost';

interface Timer {
  id: number;
  at: number;
  callback: () => void;
}

export class FakeEnv implements SimHostEnv {
  readonly events: SimEvent[] = [];
  readonly transfers: ArrayBuffer[][] = [];
  /** Virtual cost of one integration step. */
  msPerStep = 0.01;
  /** If > 0, now() is rounded down to a multiple of this (a browser with a coarse clock). Timers still run on exact time. */
  clockGrainMs = 0;
  host: SimHost | null = null;
  /** Extra listener, used by the loop-back worker. */
  onPost: ((event: SimEvent) => void) | null = null;
  private idleMs = 0;
  private timers: Timer[] = [];
  private nextTimer = 1;
  private lastEngine: GoEngine | null = null;
  private lastCount = 0;

  post(event: SimEvent, transfer?: ArrayBuffer[]): void {
    this.events.push(event);
    this.transfers.push(transfer ?? []);
    this.onPost?.(event);
  }

  /** Exact virtual time. */
  exactNow(): number {
    const engine = this.host?.currentEngine ?? null;
    if (engine !== this.lastEngine) {
      // A new protein starts counting steps from zero; keep the clock monotonic.
      this.lastEngine = engine;
      this.lastCount = engine?.stepCount ?? 0;
    }
    const count = engine?.stepCount ?? 0;
    // Charge for the steps taken since the last look (a rollback takes steps off again; time does not run backwards).
    if (count > this.lastCount) this.idleMs += (count - this.lastCount) * this.msPerStep;
    this.lastCount = count;
    return this.idleMs;
  }

  /** The clock the host sees. */
  now(): number {
    const t = this.exactNow();
    return this.clockGrainMs > 0 ? Math.floor(t / this.clockGrainMs) * this.clockGrainMs : t;
  }

  setTimer(callback: () => void, delayMs: number): unknown {
    const id = this.nextTimer++;
    this.timers.push({ id, at: this.exactNow() + Math.max(0, delayMs), callback });
    return id;
  }

  clearTimer(handle: unknown): void {
    this.timers = this.timers.filter((t) => t.id !== handle);
  }

  resolveModel(id: string): Promise<GoModel> {
    return loadBundledModel(id);
  }

  get pendingTimers(): number {
    return this.timers.length;
  }

  /** Let virtual time pass without any work being done. */
  idle(ms: number): void {
    this.idleMs += ms;
  }

  /** Jump to the earliest pending timer and run it. Returns false if there is none. */
  runNextTimer(): boolean {
    if (this.timers.length === 0) return false;
    let best = this.timers[0];
    for (const t of this.timers) if (t.at < best.at) best = t;
    this.timers = this.timers.filter((t) => t !== best);
    const wait = best.at - this.exactNow();
    if (wait > 0) this.idleMs += wait;
    best.callback();
    return true;
  }

  runTimers(count: number): void {
    for (let k = 0; k < count; k++) if (!this.runNextTimer()) return;
  }

  snapshots(): Snapshot[] {
    return this.events.filter((e): e is Snapshot => e.type === 'snapshot');
  }

  lastSnapshot(): Snapshot {
    const all = this.snapshots();
    if (all.length === 0) throw new Error('no snapshot was posted');
    return all[all.length - 1];
  }
}

export function createHost(): { env: FakeEnv; host: SimHost } {
  const env = new FakeEnv();
  const host = new SimHost(env);
  env.host = host;
  return { env, host };
}

/** Sends `load` and waits until the host has answered (model files are loaded asynchronously). */
export async function loadInto(env: FakeEnv, host: SimHost, model: string | GoModel, requestId = 1, seed?: number): Promise<SimEvent> {
  host.handle({ type: 'load', requestId, model, seed });
  for (let k = 0; k < 200; k++) {
    const answer = env.events.find((e) => (e.type === 'loaded' || e.type === 'error') && e.requestId === requestId);
    if (answer) return answer;
    await new Promise<void>((resolve) => setTimeout(resolve, 1));
  }
  throw new Error('the host never answered the load');
}

/**
 * Something with the shape of a Worker that runs a SimHost in the same thread:
 * what SimClient sends goes straight to the host, and what the host posts
 * comes back as message events.
 */
export class LoopbackWorker implements WorkerLike {
  readonly env = new FakeEnv();
  readonly host: SimHost;
  readonly sent: SimCommand[] = [];
  terminated = false;
  private listeners = new Set<(event: { data: SimEvent }) => void>();

  constructor() {
    this.env.onPost = (event) => {
      if (this.terminated) return;
      for (const listener of [...this.listeners]) listener({ data: event });
    };
    this.host = new SimHost(this.env);
    this.env.host = this.host;
  }

  postMessage(message: SimCommand): void {
    this.sent.push(message);
    if (!this.terminated) this.host.handle(message);
  }
  /** Listeners for 'error' and 'messageerror': see fail(). */
  private troubleListeners = new Set<(event: WorkerTrouble) => void>();

  addEventListener(type: 'message', listener: (event: { data: SimEvent }) => void): void;
  addEventListener(type: 'error' | 'messageerror', listener: (event: WorkerTrouble) => void): void;
  addEventListener(type: string, listener: ((event: { data: SimEvent }) => void) | ((event: WorkerTrouble) => void)): void {
    if (type === 'message') this.listeners.add(listener as (event: { data: SimEvent }) => void);
    else this.troubleListeners.add(listener as (event: WorkerTrouble) => void);
  }
  removeEventListener(type: 'message', listener: (event: { data: SimEvent }) => void): void;
  removeEventListener(type: 'error' | 'messageerror', listener: (event: WorkerTrouble) => void): void;
  removeEventListener(type: string, listener: ((event: { data: SimEvent }) => void) | ((event: WorkerTrouble) => void)): void {
    if (type === 'message') this.listeners.delete(listener as (event: { data: SimEvent }) => void);
    else this.troubleListeners.delete(listener as (event: WorkerTrouble) => void);
  }
  /** What a browser does when the worker's file cannot be fetched, or something in the worker throws. */
  fail(message?: string): void {
    for (const listener of [...this.troubleListeners]) listener({ message });
  }
  terminate(): void {
    this.terminated = true;
    this.host.dispose();
  }
}
