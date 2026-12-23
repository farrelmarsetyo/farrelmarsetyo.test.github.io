/**
 * SimClient against a SimHost running in the same thread (no real Worker).
 */
import { describe, expect, it } from 'vitest';
import { loadBundledModel } from '../data';
import type { Snapshot } from './protocol';
import { SimClient, WORKER_FAILED } from './SimClient';
import type { VisibilitySource } from './SimClient';
import { LoopbackWorker } from './testEnv';

/** A stand-in for `document`: a hidden flag and visibilitychange listeners. */
class FakePage implements VisibilitySource {
  hidden = false;
  readonly listeners = new Set<() => void>();
  addEventListener(_type: 'visibilitychange', listener: () => void): void {
    this.listeners.add(listener);
  }
  removeEventListener(_type: 'visibilitychange', listener: () => void): void {
    this.listeners.delete(listener);
  }
  set(hidden: boolean): void {
    this.hidden = hidden;
    for (const listener of [...this.listeners]) listener();
  }
}

describe('SimClient', () => {
  it('loads a protein, delivers snapshots to subscribers and stops when unsubscribed', async () => {
    const worker = new LoopbackWorker();
    const sim = new SimClient(worker);
    expect(sim.model).toBeNull();
    expect(sim.latest).toBeNull();
    const seen: Snapshot[] = [];
    const stop = sim.onSnapshot((s) => seen.push(s));
    const model = await sim.load('1YRF');
    expect(model.id).toBe('1YRF');
    expect(sim.model).toBe(model);
    worker.env.runTimers(5);
    expect(seen.length).toBeGreaterThanOrEqual(5);
    expect(sim.latest).toBe(seen[seen.length - 1]);
    expect(seen[seen.length - 1].modelId).toBe('1YRF');
    const count = seen.length;
    stop();
    worker.env.runTimers(5);
    expect(seen.length).toBe(count);
    expect(sim.latest?.sequence).toBeGreaterThan(seen[count - 1].sequence);
  });

  it('every command reaches the host and has its effect', async () => {
    const worker = new LoopbackWorker();
    const sim = new SimClient(worker);
    const full = await loadBundledModel('1L2Y');
    const model = await sim.load(full, { seed: 9 });
    const engine = worker.host.currentEngine;
    if (!engine) throw new Error('no engine');
    sim.setTemperature(0.8);
    expect(engine.temperature).toBe(0.8);
    sim.setFriction(0.4);
    expect(engine.friction).toBe(0.4);
    sim.pause();
    expect(worker.host.isRunning).toBe(false);
    expect(sim.latest?.running).toBe(false);
    sim.resume();
    expect(worker.host.isRunning).toBe(true);
    sim.resetExtended(7);
    worker.env.runTimers(1);
    expect(sim.latest?.q).toBeLessThan(0.3);
    sim.resetNative();
    sim.pause();
    expect(sim.latest?.q).toBe(1);
    sim.fold(2);
    expect(worker.host.foldPhase).toBe('folding');
    expect(engine.temperature).toBe(model.calibration.tFold);
    sim.pull(4, 1, 2, 3, 0.5);
    expect(engine.pullIndex).toBe(4);
    sim.release();
    expect(engine.pullIndex).toBe(-1);
    sim.setContactScale(0.5);
    expect(engine.getContactScale()).toBe(0.5);
    sim.setContactStrength(1, 0.25);
    expect(engine.getContactStrength(1)).toBe(0.25);
    sim.setContactStrengths(new Float32Array(model.nContacts).fill(2));
    expect(engine.getContactStrength(0)).toBe(2);
    sim.resetContacts();
    expect(engine.getContactStrength(0)).toBe(1);
    expect(engine.getContactScale()).toBe(1);
    sim.setSpeed(1234);
    expect(worker.host.targetStepsPerSecond).toBe(1234);
    sim.setSpeed(Infinity);
    expect(worker.host.targetStepsPerSecond).toBe(Infinity);
    sim.setTickBudget(5);
    expect(worker.host.tickBudget).toBe(5);
    sim.setSnapshotRate(30);
    expect(worker.host.snapshotIntervalMs).toBeCloseTo(1000 / 30, 9);
    sim.pause();
    const before = sim.latest?.sequence ?? -1;
    sim.requestSnapshot();
    expect(sim.latest?.sequence).toBe(before + 1);
  });

  it('rejects a load that fails and tells error listeners', async () => {
    const worker = new LoopbackWorker();
    const sim = new SimClient(worker);
    const errors: string[] = [];
    sim.onError((m) => errors.push(m));
    await expect(sim.load('NOPE')).rejects.toThrow(/not one of the bundled proteins/);
    expect(errors.length).toBe(1);
    expect(sim.model).toBeNull();
  });

  it('after loading another protein, snapshots of the old one are not delivered', async () => {
    const worker = new LoopbackWorker();
    const sim = new SimClient(worker);
    await sim.load('1L2Y');
    const seen: string[] = [];
    sim.onSnapshot((s) => seen.push(s.modelId));
    const second = sim.load('1YRF');
    // The old protein keeps running until the new one is ready; from then on only the new one is seen.
    await second;
    const switched = seen.indexOf('1YRF');
    worker.env.runTimers(5);
    expect(switched).toBeGreaterThanOrEqual(0);
    expect(seen.slice(switched).every((id) => id === '1YRF')).toBe(true);
    expect(sim.model?.id).toBe('1YRF');
    expect(sim.latest?.modelId).toBe('1YRF');
  });

  it('dispose terminates the worker, silences listeners and rejects loads', async () => {
    const worker = new LoopbackWorker();
    const sim = new SimClient(worker);
    await sim.load('1L2Y');
    let calls = 0;
    sim.onSnapshot(() => calls++);
    worker.env.runTimers(2);
    expect(calls).toBe(2);
    sim.dispose();
    expect(worker.terminated).toBe(true);
    expect(worker.sent[worker.sent.length - 1]).toEqual({ type: 'dispose' });
    expect(worker.env.pendingTimers).toBe(0);
    const sent = worker.sent.length;
    sim.setTemperature(1);
    sim.resume();
    expect(worker.sent.length).toBe(sent);
    expect(calls).toBe(2);
    expect(sim.latest).toBeNull();
    await expect(sim.load('1YRF')).rejects.toThrow(/closed/);
    sim.dispose(); // twice is harmless
  });

  it('only the latest load counts: an older pending load is rejected at once and never left hanging', async () => {
    const worker = new LoopbackWorker();
    const sim = new SimClient(worker);
    const outcome = (p: Promise<unknown>): Promise<string> => p.then(() => 'resolved', (e: Error) => `rejected: ${e.message}`);

    // Nothing loaded yet; a good load followed by a bad one. (This used to leave the first promise pending for ever.)
    const a = outcome(sim.load('1PGB'));
    const b = outcome(sim.load('XXXX'));
    expect(await a).toBe('rejected: Replaced by a newer load.');
    expect(await b).toMatch(/rejected: .*not one of the bundled proteins/);
    expect(sim.model).toBeNull();
    expect(worker.host.currentEngine).toBeNull();

    // With a protein loaded: the same pair leaves it in place and running.
    await sim.load('1UBQ');
    const c = outcome(sim.load('1PGB'));
    const d = outcome(sim.load('XXXX'));
    expect(await c).toBe('rejected: Replaced by a newer load.');
    expect(await d).toMatch(/^rejected/);
    expect(sim.model?.id).toBe('1UBQ');
    expect(worker.host.currentEngine?.model.id).toBe('1UBQ');
    const seen: string[] = [];
    sim.onSnapshot((s) => seen.push(s.modelId));
    worker.env.runTimers(3);
    expect(seen).toEqual(['1UBQ', '1UBQ', '1UBQ']);

    // A rapid burst: every promise settles, the last one wins, and client and worker agree.
    const ids = ['1L2Y', '1YRF', '1PGB', '1UBQ'] as const;
    const burst = Array.from({ length: 40 }, (_, k) => outcome(sim.load(ids[k % 4])));
    const results = await Promise.all(burst);
    expect(results.filter((r) => r === 'resolved').length).toBe(1);
    expect(results[39]).toBe('resolved');
    expect(results.slice(0, 39).every((r) => r === 'rejected: Replaced by a newer load.')).toBe(true);
    expect(sim.model?.id).toBe('1UBQ');
    expect(worker.host.currentEngine?.model.id).toBe('1UBQ');
    worker.env.runTimers(2);
    expect(sim.latest?.modelId).toBe('1UBQ');
  });

  it('a pause sent while a load is in flight is kept; commands about the protein sent before load() answers are lost, as documented', async () => {
    const worker = new LoopbackWorker();
    const sim = new SimClient(worker);
    await sim.load('1YRF');
    const p = sim.load('1UBQ');
    sim.pause();
    sim.setSpeed(1234); // belongs to the worker: carries over
    sim.setTemperature(0.9); // belongs to the protein: acts on villin, which is about to be replaced
    const model = await p;
    expect(worker.host.isRunning).toBe(false);
    expect(sim.latest?.running).toBe(false);
    expect(sim.latest?.modelId).toBe('1UBQ');
    expect(sim.latest?.temperature).toBe(model.calibration.tNative);
    expect(sim.latest?.targetStepsPerSecond).toBe(1234);
    expect(worker.env.pendingTimers).toBe(0);
    sim.resume();
    worker.env.runTimers(3);
    expect(sim.latest?.running).toBe(true);
    expect(sim.latest?.steps).toBeGreaterThan(0);
  });

  it('holds the worker while the page is hidden and lets go when it is shown, unless the page itself paused', async () => {
    const worker = new LoopbackWorker();
    const page = new FakePage();
    const sim = new SimClient(worker, { visibility: page });
    expect(page.listeners.size).toBe(1);
    await sim.load('1YRF');
    worker.env.runTimers(3);
    expect(worker.host.isRunning).toBe(true);

    page.set(true);
    expect(sim.hidden).toBe(true);
    expect(worker.host.isRunning).toBe(false);
    expect(worker.env.pendingTimers).toBe(0); // nothing is simulated in the background
    const steps = worker.host.currentEngine?.stepCount;
    page.set(false);
    expect(worker.host.isRunning).toBe(true);
    worker.env.runTimers(2);
    expect(worker.host.currentEngine?.stepCount).toBeGreaterThan(steps ?? 0);

    // The page paused: showing the tab again must not un-pause it.
    sim.pause();
    page.set(true);
    page.set(false);
    expect(worker.host.isRunning).toBe(false);
    sim.resume();
    expect(worker.host.isRunning).toBe(true);

    // Hidden, then asked to resume, load and fold: all wait until the page is shown.
    page.set(true);
    sim.resume();
    expect(worker.host.isRunning).toBe(false);
    const model = await sim.load('1L2Y');
    expect(worker.host.isRunning).toBe(false);
    sim.fold(3);
    expect(worker.host.isRunning).toBe(false);
    expect(worker.host.foldPhase).toBe('folding');
    expect(worker.host.currentEngine?.stepCount).toBe(0);
    page.set(false);
    expect(worker.host.isRunning).toBe(true);
    worker.env.runTimers(3);
    expect(sim.latest?.foldPhase).toBe('folding');
    expect(sim.latest?.temperature).toBe(model.calibration.tFold);
    expect(sim.latest?.steps).toBeGreaterThan(0);

    sim.dispose();
    expect(page.listeners.size).toBe(0);
  });

  it('a page that starts hidden starts held; pauseWhenHidden: false leaves the worker alone; no document is fine', async () => {
    const hiddenPage = new FakePage();
    hiddenPage.hidden = true;
    const worker = new LoopbackWorker();
    const sim = new SimClient(worker, { visibility: hiddenPage });
    await sim.load('1L2Y');
    expect(worker.host.isRunning).toBe(false);
    hiddenPage.set(false);
    expect(worker.host.isRunning).toBe(true);

    const page = new FakePage();
    const worker2 = new LoopbackWorker();
    const sim2 = new SimClient(worker2, { visibility: page, pauseWhenHidden: false });
    expect(page.listeners.size).toBe(0);
    await sim2.load('1L2Y');
    page.set(true);
    expect(worker2.host.isRunning).toBe(true);

    // In Node there is no document: the default simply does nothing.
    const worker3 = new LoopbackWorker();
    const sim3 = new SimClient(worker3);
    await sim3.load('1L2Y');
    expect(sim3.hidden).toBe(false);
    expect(worker3.host.isRunning).toBe(true);
  });

  it('a worker whose file never loads: the pending load is rejected instead of waiting for ever', async () => {
    const worker = new LoopbackWorker();
    const sim = new SimClient(worker);
    const errors: string[] = [];
    sim.onError((message) => errors.push(message));
    expect(sim.failed).toBe(false);
    const load = sim.load('1YRF');
    // The browser's answer to a blocked or missing worker file: an 'error' event, and never a message.
    worker.terminated = true;
    worker.fail();
    await expect(load).rejects.toThrow(WORKER_FAILED);
    expect(sim.failed).toBe(true);
    expect(errors).toEqual([WORKER_FAILED]);
    // Nothing sent now would ever be answered: a new load says so at once.
    await expect(sim.load('1L2Y')).rejects.toThrow(WORKER_FAILED);
    sim.dispose();
  });

  it('an error inside a worker that did start is passed on, and does not close the simulation', async () => {
    const worker = new LoopbackWorker();
    const sim = new SimClient(worker);
    await sim.load('1L2Y');
    const errors: string[] = [];
    sim.onError((message) => errors.push(message));
    worker.fail('Something threw.');
    expect(errors).toEqual(['Something threw.']);
    expect(sim.failed).toBe(false);
    const model = await sim.load('1YRF');
    expect(model.id).toBe('1YRF');
    // After dispose() the client no longer listens.
    sim.dispose();
    worker.fail('late');
    expect(errors).toEqual(['Something threw.']);
  });
});
