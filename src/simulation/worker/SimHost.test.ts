/**
 * SimHost in plain Node: commands change the state they should, snapshots are
 * well-formed, the time budget is respected, and nothing ever goes non-finite.
 */
import { describe, expect, it } from 'vitest';
import { loadBundledModel } from '../data';
import { GoEngine } from '../engine';
import type { GoModel } from '../types';
import { contactFormed } from './protocol';
import type { Snapshot } from './protocol';
import { CHECK_STEPS, LOOK_EVERY, runFoldSchedule } from './schedule';
import { DEFAULT_TICK_BUDGET_MS } from './SimHost';
import type { SimHost } from './SimHost';
import { createHost, loadInto } from './testEnv';
import type { FakeEnv } from './testEnv';

/** The state right now. (While paused, changes are reported at most once per snapshot interval; an explicit request is immediate.) */
function look(env: FakeEnv, host: SimHost): Snapshot {
  host.handle({ type: 'requestSnapshot' });
  return env.lastSnapshot();
}

function expectWellFormed(s: Snapshot, model: GoModel): void {
  const nc = model.contacts.length / 2;
  expect(s.n).toBe(model.n);
  expect(s.nContacts).toBe(nc);
  expect(s.modelId).toBe(model.id);
  expect(s.positions).toBeInstanceOf(Float32Array);
  expect(s.positions.length).toBe(3 * model.n);
  expect(s.nativeness).toBeInstanceOf(Float32Array);
  expect(s.nativeness.length).toBe(model.n);
  expect(s.contactBits).toBeInstanceOf(Uint8Array);
  expect(s.contactBits.length).toBe(Math.ceil(nc / 8));
  expect(s.rotation.length).toBe(9);
  expect(s.translation.length).toBe(3);
  for (const v of s.positions) expect(Number.isFinite(v)).toBe(true);
  for (const v of s.nativeness) {
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThanOrEqual(1);
  }
  for (const v of [s.q, s.rmsd, s.rg, s.potentialEnergy, s.time, s.steps, s.temperature, s.friction, s.dt, s.stepsPerSecond, s.contactScale]) {
    expect(Number.isFinite(v)).toBe(true);
  }
  for (const v of [s.recoveries, s.hardResets, s.foldReheats, s.foldSettleSteps, s.stepsSinceReset]) {
    expect(Number.isInteger(v) && v >= 0).toBe(true);
  }
  expect(typeof s.foldConfirmed).toBe('boolean');
  // Far inside what a Float32 can hold (the largest possible contact well is 20 ε deep).
  expect(Math.abs(s.potentialEnergy)).toBeLessThan(1e30);
  expect(s.q).toBeGreaterThanOrEqual(0);
  expect(s.q).toBeLessThanOrEqual(1);
  // The packed contact flags say the same thing as Q, and no bit beyond the last contact is set.
  let formed = 0;
  for (let k = 0; k < nc; k++) if (contactFormed(s.contactBits, k)) formed++;
  expect(formed / nc).toBeCloseTo(s.q, 12);
  for (let k = nc; k < 8 * s.contactBits.length; k++) expect(contactFormed(s.contactBits, k)).toBe(false);
  // Rotation is a proper rotation: orthonormal rows, determinant +1.
  const r = s.rotation;
  for (let a = 0; a < 3; a++) {
    for (let b = 0; b < 3; b++) {
      const dot = r[3 * a] * r[3 * b] + r[3 * a + 1] * r[3 * b + 1] + r[3 * a + 2] * r[3 * b + 2];
      expect(dot).toBeCloseTo(a === b ? 1 : 0, 4);
    }
  }
  const det =
    r[0] * (r[4] * r[8] - r[5] * r[7]) - r[1] * (r[3] * r[8] - r[5] * r[6]) + r[2] * (r[3] * r[7] - r[4] * r[6]);
  expect(det).toBeCloseTo(1, 4);
}

/** RMSD between the snapshot laid over the native structure by its own transform and the native structure. */
function rmsdFromTransform(s: Snapshot, model: GoModel): number {
  const r = s.rotation;
  const t = s.translation;
  let sum = 0;
  for (let i = 0; i < s.n; i++) {
    const x = s.positions[3 * i];
    const y = s.positions[3 * i + 1];
    const z = s.positions[3 * i + 2];
    for (let a = 0; a < 3; a++) {
      const v = r[3 * a] * x + r[3 * a + 1] * y + r[3 * a + 2] * z + t[a] - model.native[3 * i + a];
      sum += v * v;
    }
  }
  return Math.sqrt(sum / s.n);
}

describe('SimHost: loading', () => {
  it('announces itself, loads a bundled protein by id and starts running in the native state', async () => {
    const { env, host } = createHost();
    expect(env.events[0]).toEqual({ type: 'ready' });
    const model = await loadBundledModel('1YRF');
    const answer = await loadInto(env, host, '1yrf');
    expect(answer.type).toBe('loaded');
    if (answer.type !== 'loaded') return;
    expect(answer.generation).toBe(1);
    expect(answer.model.id).toBe('1YRF');
    expect(answer.model.n).toBe(35);
    expect(answer.model.nContacts).toBe(model.contacts.length / 2);
    expect(Array.from(answer.model.contacts)).toEqual(model.contacts);
    expect(answer.model.native.length).toBe(105);
    expect(answer.model.calibration).toEqual(model.calibration);
    expect(answer.model.recommendedStepsPerSecond).toBeGreaterThan(0);
    expect(host.isRunning).toBe(true);
    const first = env.lastSnapshot();
    expectWellFormed(first, model);
    expect(first.q).toBe(1);
    expect(first.rmsd).toBeLessThan(1e-3);
    expect(first.temperature).toBe(model.calibration.tNative);
    expect(first.dt).toBe(model.calibration.dt);
    expect(first.friction).toBe(model.calibration.friction);
    expect(first.running).toBe(true);
    expect(env.pendingTimers).toBe(1);
  });

  it('accepts a complete model object, and a second load replaces the first with a new generation', async () => {
    const { env, host } = createHost();
    await loadInto(env, host, '1L2Y', 1);
    const ubq = await loadBundledModel('1UBQ');
    const answer = await loadInto(env, host, ubq, 2);
    expect(answer.type === 'loaded' && answer.generation).toBe(2);
    env.runTimers(3);
    const s = env.lastSnapshot();
    expect(s.generation).toBe(2);
    expectWellFormed(s, ubq);
    expect(env.pendingTimers).toBe(1);
  });

  it('reports an unknown id or a broken model as an error and keeps the current protein', async () => {
    const { env, host } = createHost();
    await loadInto(env, host, '1L2Y', 1);
    const unknown = await loadInto(env, host, '9XYZ', 2);
    expect(unknown.type).toBe('error');
    expect(unknown.type === 'error' && unknown.message).toMatch(/not one of the bundled proteins/);
    const good = await loadBundledModel('1L2Y');
    const broken = { ...good, native: good.native.slice(3) };
    const bad = await loadInto(env, host, broken, 3);
    expect(bad.type).toBe('error');
    const withNaN = { ...good, native: good.native.map((v, k) => (k === 7 ? NaN : v)) };
    expect((await loadInto(env, host, withNaN, 4)).type).toBe('error');
    expect(host.currentEngine?.model.id).toBe('1L2Y');
    env.runTimers(2);
    expect(env.lastSnapshot().modelId).toBe('1L2Y');
  });

  it('a model that would fail late (no sequence, short resSeq, wrong ss, no temperatures) is refused whole: nothing is half-loaded', async () => {
    const { env, host } = createHost();
    await loadInto(env, host, '1YRF', 1);
    env.runTimers(3);
    const engineBefore = host.currentEngine;
    const ubq = await loadBundledModel('1UBQ');
    const broken: unknown[] = [
      { ...ubq, sequence: undefined },
      { ...ubq, resSeq: ubq.resSeq.slice(1) },
      { ...ubq, ss: 'HHH' },
      { ...ubq, id: 7 },
      { ...ubq, calibration: { ...ubq.calibration, tFold: undefined } },
      { ...ubq, calibration: { ...ubq.calibration, tUnfold: NaN } },
      { ...ubq, contacts: [0, 2] }, // the engine itself refuses this one (a contact needs j - i >= 4)
    ];
    let requestId = 2;
    for (const model of broken) {
      const answer = await loadInto(env, host, model as GoModel, requestId++);
      expect(answer.type).toBe('error');
      // Still the same villin engine, same generation, still running and still delivering snapshots.
      expect(host.currentEngine).toBe(engineBefore);
      expect(host.isRunning).toBe(true);
      const before = env.snapshots().length;
      env.runTimers(3);
      expect(env.snapshots().length).toBe(before + 3);
      expect(env.lastSnapshot().generation).toBe(1);
      expect(env.lastSnapshot().modelId).toBe('1YRF');
      expect(env.lastSnapshot().n).toBe(35);
    }
  });

  it('a pause sent while a load is in flight is kept: the protein arrives paused', async () => {
    const { env, host } = createHost();
    host.handle({ type: 'load', requestId: 1, model: '1UBQ' });
    host.handle({ type: 'pause' });
    for (let k = 0; k < 200 && !env.events.some((e) => e.type === 'loaded'); k++) await new Promise<void>((resolve) => setTimeout(resolve, 1));
    expect(host.currentEngine?.model.id).toBe('1UBQ');
    expect(host.isRunning).toBe(false);
    expect(env.pendingTimers).toBe(0);
    // The page still gets one snapshot of the new protein, marked as not running.
    expect(env.lastSnapshot().running).toBe(false);
    expect(env.lastSnapshot().steps).toBe(0);
    expect(host.tick()).toBe(0);

    // A second protein loaded while paused also waits.
    await loadInto(env, host, '1YRF', 2);
    expect(host.isRunning).toBe(false);
    expect(env.lastSnapshot().modelId).toBe('1YRF');
    expect(env.lastSnapshot().running).toBe(false);

    host.handle({ type: 'resume' });
    expect(host.isRunning).toBe(true);
    env.runTimers(3);
    expect(env.lastSnapshot().steps).toBeGreaterThan(0);

    // And once resumed, the next load starts running as usual.
    await loadInto(env, host, '1L2Y', 3);
    expect(host.isRunning).toBe(true);
    expect(env.pendingTimers).toBe(1);
  });

  it('ignores every command before a model is loaded', () => {
    const { env, host } = createHost();
    host.handle({ type: 'setTemperature', temperature: 1 });
    host.handle({ type: 'resume' });
    host.handle({ type: 'fold' });
    host.handle({ type: 'pull', index: 0, x: 0, y: 0, z: 0 });
    host.handle({ type: 'requestSnapshot' });
    expect(host.tick()).toBe(0);
    expect(env.events).toEqual([{ type: 'ready' }]);
    expect(env.pendingTimers).toBe(0);
  });
});

describe('SimHost: commands', () => {
  it('temperature, friction, pause and resume', async () => {
    const { env, host } = createHost();
    await loadInto(env, host, '1YRF');
    host.handle({ type: 'setTemperature', temperature: 0.77 });
    host.handle({ type: 'setFriction', friction: 0.33 });
    env.runTimers(1);
    expect(env.lastSnapshot().temperature).toBe(0.77);
    expect(env.lastSnapshot().friction).toBe(0.33);
    expect(host.currentEngine?.temperature).toBe(0.77);

    host.handle({ type: 'pause' });
    expect(host.isRunning).toBe(false);
    expect(env.pendingTimers).toBe(0);
    const paused = env.lastSnapshot();
    expect(paused.running).toBe(false);
    const before = env.snapshots().length;
    expect(host.tick()).toBe(0);
    // A command while paused still produces one snapshot, with no steps taken.
    host.handle({ type: 'setTemperature', temperature: 0.5 });
    expect(env.snapshots().length).toBe(before + 1);
    expect(env.lastSnapshot().steps).toBe(paused.steps);
    expect(env.lastSnapshot().temperature).toBe(0.5);
    host.handle({ type: 'requestSnapshot' });
    expect(env.snapshots().length).toBe(before + 2);

    host.handle({ type: 'resume' });
    expect(host.isRunning).toBe(true);
    env.runTimers(3);
    expect(env.lastSnapshot().running).toBe(true);
    expect(env.lastSnapshot().steps).toBeGreaterThan(paused.steps);
    // resume twice does not start a second loop
    host.handle({ type: 'resume' });
    expect(env.pendingTimers).toBe(1);
  });

  it('reset to extended (reproducible from its seed) and reset to native', async () => {
    const { env, host } = createHost();
    const model = await loadBundledModel('1YRF');
    await loadInto(env, host, '1YRF');
    host.handle({ type: 'pause' });
    host.handle({ type: 'resetExtended', seed: 42 });
    const a = look(env, host);
    expectWellFormed(a, model);
    expect(a.q).toBe(0);
    expect(a.rg).toBeGreaterThan(20);
    expect(a.stepsSinceReset).toBe(0);
    expect(a.temperature).toBe(model.calibration.tNative); // resets leave the temperature alone
    host.handle({ type: 'resetExtended', seed: 43 });
    const b = look(env, host);
    host.handle({ type: 'resetExtended', seed: 42 });
    const c = look(env, host);
    expect(Array.from(c.positions)).toEqual(Array.from(a.positions));
    expect(Array.from(b.positions)).not.toEqual(Array.from(a.positions));
    // The superposition in the snapshot really is the one that gives the reported RMSD.
    expect(rmsdFromTransform(a, model)).toBeCloseTo(a.rmsd, 3);

    host.handle({ type: 'resetNative' });
    const n = look(env, host);
    expect(n.q).toBe(1);
    expect(n.rmsd).toBeLessThan(1e-3);
    for (let k = 0; k < 3 * model.n; k++) expect(n.positions[k]).toBeCloseTo(model.native[k], 3);
  });

  it('the same seed gives the same trajectory, however the ticks fall', async () => {
    const model = await loadBundledModel('1L2Y');
    // Different machine speeds and target speeds mean different batch sizes and tick boundaries.
    // Each run is compared, bit for bit, with a bare engine stepped once to the same step count.
    const sizes = new Set<number>();
    for (const [msPerStep, stepsPerSecond] of [
      [0.01, 6000],
      [0.02, 6000],
      [0.013, 4217],
      [0.05, 9000],
      [0.3, 30000], // far too slow for its target: ticks are cut by the budget
      [0.004, Infinity],
    ] as const) {
      const { env, host } = createHost();
      env.msPerStep = msPerStep;
      await loadInto(env, host, '1L2Y');
      host.handle({ type: 'setSpeed', stepsPerSecond });
      host.handle({ type: 'resetExtended', seed: 5 });
      const e = host.currentEngine;
      if (!e) throw new Error('no engine');
      for (let k = 0; k < 5000 && e.stepCount < 3000; k++) {
        const before = e.stepCount;
        env.runTimers(1);
        sizes.add(e.stepCount - before);
      }
      expect(e.stepCount).toBeGreaterThanOrEqual(3000);
      const bare = new GoEngine(model, { seed: 1 });
      bare.setExtended(5);
      bare.step(e.stepCount);
      expect(Array.from(e.positions)).toEqual(Array.from(bare.positions));
      expect(Array.from(e.velocities)).toEqual(Array.from(bare.velocities));
    }
    // The runs really were cut up differently.
    expect(sizes.size).toBeGreaterThan(4);
  });

  it('pull and release', async () => {
    const { env, host } = createHost();
    const model = await loadBundledModel('1YRF');
    await loadInto(env, host, '1YRF');
    host.handle({ type: 'setSpeed', stepsPerSecond: 20000 });
    env.runTimers(5);
    const start = env.lastSnapshot();
    expect(start.pullIndex).toBe(-1);
    const target = [start.positions[0] + 30, start.positions[1], start.positions[2]];
    host.handle({ type: 'pull', index: 0, x: target[0], y: target[1], z: target[2] });
    env.runTimers(60);
    const pulled = env.lastSnapshot();
    expectWellFormed(pulled, model);
    expect(pulled.pullIndex).toBe(0);
    const dist = (s: Snapshot): number => Math.hypot(s.positions[0] - target[0], s.positions[1] - target[1], s.positions[2] - target[2]);
    expect(dist(pulled)).toBeLessThan(dist(start) - 10);
    host.handle({ type: 'release' });
    env.runTimers(1);
    expect(env.lastSnapshot().pullIndex).toBe(-1);
    // An absurd pull is survivable and reported honestly.
    host.handle({ type: 'pull', index: 3, x: 1e9, y: -1e9, z: 1e9, stiffness: 1e12 });
    env.runTimers(120);
    expectWellFormed(env.lastSnapshot(), model);
    // A nonsense bead index is not a pull at all.
    host.handle({ type: 'pull', index: 999, x: 0, y: 0, z: 0 });
    env.runTimers(1);
    expect(env.lastSnapshot().pullIndex).toBe(-1);
  });

  it('contact strength: global scale, one contact, all contacts, reset', async () => {
    const { env, host } = createHost();
    await loadInto(env, host, '1YRF');
    const engine = host.currentEngine;
    if (!engine) throw new Error('no engine');
    host.handle({ type: 'setContactScale', scale: 0.25 });
    env.runTimers(1);
    expect(engine.getContactScale()).toBe(0.25);
    expect(env.lastSnapshot().contactScale).toBe(0.25);
    host.handle({ type: 'setContactStrength', contact: 3, strength: 0 });
    expect(engine.getContactStrength(3)).toBe(0);
    expect(engine.getContactStrength(4)).toBe(1);
    host.handle({ type: 'setContactStrength', contact: 9999, strength: 0 }); // ignored
    const strengths = new Float32Array(engine.nContacts).fill(0.5);
    host.handle({ type: 'setContactStrengths', strengths });
    expect(Array.from(engine.contactStrengths)).toEqual(Array.from(strengths));
    host.handle({ type: 'setContactStrengths', strengths: [1, 2, 3] }); // wrong length: ignored
    expect(engine.getContactStrength(0)).toBe(0.5);
    host.handle({ type: 'resetContacts' });
    expect(engine.getContactScale()).toBe(1);
    expect(engine.getContactStrength(3)).toBe(1);
  });

  it('with the contacts switched off the native state falls apart; switched back on it refolds', async () => {
    const { env, host } = createHost();
    await loadInto(env, host, '1YRF');
    host.handle({ type: 'setContactScale', scale: 0 });
    let minQ = 1;
    for (let k = 0; k < 400 && minQ > 0.4; k++) {
      env.runTimers(1);
      minQ = Math.min(minQ, env.lastSnapshot().q);
    }
    expect(minQ).toBeLessThanOrEqual(0.4);
    host.handle({ type: 'resetContacts' });
    let maxQ = 0;
    for (let k = 0; k < 4000 && maxQ <= 0.9; k++) {
      env.runTimers(1);
      maxQ = Math.max(maxQ, env.lastSnapshot().q);
    }
    expect(maxQ).toBeGreaterThan(0.9);
  });

  it('fold: extended chain at tFold, cooled when Q > 0.9, then checked; the run is the one a test gets for that seed', async () => {
    const model = await loadBundledModel('1YRF');
    const cal = model.calibration;
    // The same seed through the schedule alone, as the folding tests run it.
    const reference = runFoldSchedule(new GoEngine(model, { seed: 1 }), 3, 2_000_000);
    expect(reference.success).toBe(true);

    for (const msPerStep of [0.01, 0.037]) {
      const { env, host } = createHost();
      env.msPerStep = msPerStep;
      await loadInto(env, host, '1YRF');
      host.handle({ type: 'pause' });
      host.handle({ type: 'fold', seed: 3 });
      expect(host.isRunning).toBe(true); // fold also resumes
      expect(host.foldPhase).toBe('folding');
      expect(host.currentEngine?.temperature).toBe(cal.tFold);
      expect(host.currentEngine?.getQ()).toBe(0);
      let cooledAt: Snapshot | null = null;
      let confirmedAt: Snapshot | null = null;
      for (let k = 0; k < 20000 && !confirmedAt; k++) {
        env.runTimers(1);
        const s = env.lastSnapshot();
        if (s.foldPhase === 'settled' && !cooledAt) cooledAt = s;
        if (s.foldConfirmed) confirmedAt = s;
        if (s.foldPhase === 'folding' && s.foldReheats === 0) expect(s.temperature).toBe(cal.tFold);
      }
      expect(cooledAt).not.toBeNull();
      expect(confirmedAt).not.toBeNull();
      if (!cooledAt || !confirmedAt) return;
      expect(cooledAt.temperature).toBe(cal.tNative);
      expect(cooledAt.foldSettleSteps % LOOK_EVERY).toBe(0);
      expect(cooledAt.foldSettleSteps).toBe(reference.firstSettleSteps);
      // Confirmed: one whole check after the cooling that counted, cold, and folded.
      expect(confirmedAt.foldPhase).toBe('settled');
      expect(confirmedAt.temperature).toBe(cal.tNative);
      expect(host.fold?.lastCheckQ).toBe(reference.controller.lastCheckQ);
      expect(host.fold?.lastCheckQ).toBeGreaterThanOrEqual(0.96);
      expect(confirmedAt.foldSettleSteps).toBe(reference.steps);
      expect(confirmedAt.foldReheats).toBe(reference.controller.reheats);
      expect(confirmedAt.stepsSinceReset).toBeGreaterThanOrEqual(reference.steps + CHECK_STEPS);
      if (msPerStep === 0.01) {
        console.log(
          `[SimHost] villin fold(3): cooled at ${cooledAt.foldSettleSteps} steps, confirmed cooling at ${confirmedAt.foldSettleSteps}, ` +
            `${confirmedAt.foldReheats} failed checks; identical to runFoldSchedule in Node`,
        );
      }
      // The schedule is finished: it leaves the thermostat alone from now on, whatever happens.
      // (Switch the contacts off: the chain falls apart, far below anything a check would pass.)
      host.handle({ type: 'setContactScale', scale: 0 });
      for (let k = 0; k < 20000 && env.lastSnapshot().q >= 0.7; k++) env.runTimers(1);
      expect(env.lastSnapshot().q).toBeLessThan(0.7);
      const apartAt = env.lastSnapshot().steps;
      while (env.lastSnapshot().steps < apartAt + 2 * CHECK_STEPS) env.runTimers(1);
      expect(env.lastSnapshot().temperature).toBe(cal.tNative);
      expect(env.lastSnapshot().foldPhase).toBe('settled');
      expect(env.lastSnapshot().foldConfirmed).toBe(true);
      expect(env.lastSnapshot().foldReheats).toBe(reference.controller.reheats);
      host.handle({ type: 'resetContacts' });

      host.handle({ type: 'fold', seed: 4 });
      expect(host.foldPhase).toBe('folding');
      expect(look(env, host).foldConfirmed).toBe(false);
      host.handle({ type: 'setTemperature', temperature: 1.5 });
      expect(host.foldPhase).toBe('idle');
      env.runTimers(50);
      expect(env.lastSnapshot().temperature).toBe(1.5);
    }
  });

  it('dispose stops everything', async () => {
    const { env, host } = createHost();
    await loadInto(env, host, '1L2Y');
    env.runTimers(2);
    host.handle({ type: 'dispose' });
    const count = env.events.length;
    expect(env.pendingTimers).toBe(0);
    host.handle({ type: 'resume' });
    host.handle({ type: 'requestSnapshot' });
    expect(host.tick()).toBe(0);
    expect(env.events.length).toBe(count);
    expect(host.currentEngine).toBeNull();
  });
});

describe('SimHost: speed and the time budget', () => {
  it('posts one snapshot per tick at the snapshot rate, with transferable buffers', async () => {
    const { env, host } = createHost();
    await loadInto(env, host, '1YRF');
    host.handle({ type: 'setSpeed', stepsPerSecond: 3000 });
    const n0 = env.snapshots().length;
    const t0 = env.now();
    env.runTimers(120);
    const elapsed = env.now() - t0;
    expect(env.snapshots().length - n0).toBe(120);
    expect(elapsed).toBeGreaterThan(1990);
    expect(elapsed).toBeLessThan(2010); // 120 ticks at 60 per second = 2 s
    // Timer delays are whole milliseconds, rounded up, on a timeline that does not drift:
    // over ten seconds exactly 600 ticks, not the 604 to 620 that rounding down gave.
    const n1 = env.snapshots().length;
    const t1a = env.now();
    while (env.now() - t1a < 10_000) env.runTimers(1);
    expect(Math.abs(env.snapshots().length - n1 - 600)).toBeLessThanOrEqual(1);
    const k = env.events.length - 1;
    const s = env.lastSnapshot();
    expect(env.transfers[k]).toEqual([s.positions.buffer, s.nativeness.buffer, s.contactBits.buffer, s.rotation.buffer, s.translation.buffer]);
    host.handle({ type: 'setSnapshotRate', hz: 30 });
    env.runTimers(2);
    const t1 = env.now();
    env.runTimers(30);
    expect(env.now() - t1).toBeGreaterThan(990);
    expect(env.now() - t1).toBeLessThan(1010);
  });

  it('holds a target speed the machine can sustain, including less than one step per tick', async () => {
    const { env, host } = createHost();
    await loadInto(env, host, '1YRF');
    env.msPerStep = 0.01; // a machine good for 100,000 steps/s
    for (const target of [6000, 1000, 30, 45000]) {
      host.handle({ type: 'setSpeed', stepsPerSecond: target });
      env.runTimers(5);
      const steps0 = env.lastSnapshot().steps;
      const t0 = env.now();
      env.runTimers(180);
      const rate = ((env.lastSnapshot().steps - steps0) * 1000) / (env.now() - t0);
      expect(rate).toBeGreaterThan(target * 0.98);
      expect(rate).toBeLessThan(target * 1.02);
      expect(env.lastSnapshot().stepsPerSecond).toBeGreaterThan(target * 0.9);
      expect(env.lastSnapshot().stepsPerSecond).toBeLessThan(target * 1.1);
      expect(env.lastSnapshot().targetStepsPerSecond).toBe(target);
    }
  });

  it('when the target is out of reach it does fewer steps, keeps the snapshot rate, and carries no debt', async () => {
    const { env, host } = createHost();
    await loadInto(env, host, '1UBQ');
    env.msPerStep = 0.05; // a slow machine: 20,000 steps/s flat out
    host.handle({ type: 'setSpeed', stepsPerSecond: 500000 });
    env.runTimers(10); // let the speed estimate settle
    const n0 = env.snapshots().length;
    const steps0 = env.lastSnapshot().steps;
    const t0 = env.now();
    let longest = 0;
    for (let k = 0; k < 120; k++) {
      const before = env.now();
      const stepsBefore = host.currentEngine?.stepCount ?? 0;
      env.runNextTimer();
      const work = ((host.currentEngine?.stepCount ?? 0) - stepsBefore) * env.msPerStep;
      longest = Math.max(longest, work);
      expect(env.now() - before).toBeLessThan(1000 / 60 + 1e-6 + work);
    }
    const elapsed = env.now() - t0;
    // Stepping never ran more than one small batch (0.5 ms, or 10 steps if that is longer) past the budget.
    expect(longest).toBeLessThanOrEqual(DEFAULT_TICK_BUDGET_MS + 0.5 + 1e-9);
    // Snapshots kept coming at 60 per second.
    expect(env.snapshots().length - n0).toBe(120);
    expect(elapsed).toBeLessThan(2010);
    // About budget/interval of the machine's flat-out speed: 8 ms of every 16.7 ms.
    const rate = ((env.lastSnapshot().steps - steps0) * 1000) / elapsed;
    expect(rate).toBeGreaterThan(20000 * 0.45);
    expect(rate).toBeLessThan(20000 * 0.55);
    expect(env.lastSnapshot().stepsPerSecond).toBeGreaterThan(20000 * 0.4);
    expect(env.lastSnapshot().targetStepsPerSecond).toBe(500000);

    // Lower the target to something easy: the very next ticks do just that, with no backlog to work off.
    host.handle({ type: 'setSpeed', stepsPerSecond: 600 });
    env.runTimers(1);
    const a = env.lastSnapshot().steps;
    env.runTimers(60);
    expect(env.lastSnapshot().steps - a).toBeGreaterThanOrEqual(590);
    expect(env.lastSnapshot().steps - a).toBeLessThanOrEqual(610);

    // A smaller budget means proportionally fewer steps; unlimited speed uses the whole budget.
    host.handle({ type: 'setSpeed', stepsPerSecond: Infinity });
    host.handle({ type: 'setTickBudget', milliseconds: 2 });
    env.runTimers(5);
    const b = env.lastSnapshot().steps;
    const t1 = env.now();
    env.runTimers(60);
    const small = ((env.lastSnapshot().steps - b) * 1000) / (env.now() - t1);
    expect(small).toBeGreaterThan(20000 * 0.1);
    expect(small).toBeLessThan(20000 * 0.16);
  });

  it('does not try to catch up after a long gap (a background tab)', async () => {
    const { env, host } = createHost();
    await loadInto(env, host, '1YRF');
    host.handle({ type: 'setSpeed', stepsPerSecond: 6000 });
    env.runTimers(10);
    const a = env.lastSnapshot().steps;
    env.idle(60_000); // a minute passes before the next timer fires
    env.runTimers(1);
    expect(env.lastSnapshot().steps - a).toBeLessThanOrEqual(400); // four ticks' worth at most, not 360,000
  });
});

describe('SimHost: never non-finite', () => {
  it('survives nonsense commands and extreme settings with every snapshot well-formed', async () => {
    const { env, host } = createHost();
    const model = await loadBundledModel('1PGB');
    await loadInto(env, host, '1PGB');
    const nc = model.contacts.length / 2;
    const nonsense: (() => void)[] = [
      () => host.handle({ type: 'setTemperature', temperature: NaN }),
      () => host.handle({ type: 'setTemperature', temperature: -5 }),
      () => host.handle({ type: 'setTemperature', temperature: Infinity }),
      () => host.handle({ type: 'setTemperature', temperature: 1000 }),
      () => host.handle({ type: 'setFriction', friction: NaN }),
      () => host.handle({ type: 'setFriction', friction: -1 }),
      () => host.handle({ type: 'setSpeed', stepsPerSecond: NaN }),
      () => host.handle({ type: 'setSpeed', stepsPerSecond: -10 }),
      () => host.handle({ type: 'setTickBudget', milliseconds: NaN }),
      () => host.handle({ type: 'setTickBudget', milliseconds: -3 }),
      () => host.handle({ type: 'setSnapshotRate', hz: 0 }),
      () => host.handle({ type: 'setSnapshotRate', hz: 60 }),
      () => host.handle({ type: 'setContactScale', scale: -3 }),
      () => host.handle({ type: 'setContactScale', scale: 1e6 }),
      () => host.handle({ type: 'setContactScale', scale: 1e300 }),
      () => host.handle({ type: 'setContactScale', scale: 1.7e308 }),
      () => {
        // A product that overflows although each factor is finite.
        host.handle({ type: 'setContactScale', scale: 1e200 });
        host.handle({ type: 'setContactStrength', contact: 0, strength: 1e200 });
        host.handle({ type: 'setContactStrengths', strengths: new Array<number>(nc).fill(1e308) });
      },
      () => host.handle({ type: 'setContactScale', scale: NaN }),
      () => host.handle({ type: 'setTemperature', temperature: 1e6 }),
      () => host.handle({ type: 'setTemperature', temperature: 1.7e308 }),
      () => host.handle({ type: 'pull', index: 3, x: 1e200, y: -1e155, z: 1.7e308, stiffness: 1e300 }),
      () => host.handle({ type: 'setContactStrength', contact: 2, strength: Infinity }),
      () => host.handle({ type: 'setContactStrengths', strengths: new Array<number>(nc).fill(NaN) }),
      () => host.handle({ type: 'pull', index: 10, x: NaN, y: 0, z: 0 }),
      () => host.handle({ type: 'pull', index: 10, x: 1e12, y: 1e12, z: -1e12, stiffness: Infinity }),
      () => host.handle({ type: 'pull', index: -1, x: 0, y: 0, z: 0 }),
      () => host.handle({ type: 'resetExtended', seed: NaN }),
      () => host.handle({ type: 'fold', seed: -1 }),
      () => host.handle({ type: 'setTemperature', temperature: 0 }),
      () => host.handle({ type: 'resetContacts' }),
      () => host.handle({ type: 'setTemperature', temperature: 3 }),
      () => host.handle({ type: 'resetNative' }),
    ];
    host.handle({ type: 'setSpeed', stepsPerSecond: 30000 });
    let checked = 0;
    for (const act of nonsense) {
      act();
      env.runTimers(20);
      const all = env.snapshots();
      for (let k = Math.max(0, all.length - 21); k < all.length; k++) {
        expectWellFormed(all[k], model);
        checked++;
      }
      expect(Number.isFinite(host.targetStepsPerSecond) || host.targetStepsPerSecond === Infinity).toBe(true);
      expect(host.tickBudget).toBeGreaterThan(0);
      expect(host.snapshotIntervalMs).toBeGreaterThan(0);
    }
    expect(checked).toBeGreaterThan(400);
    // With the inputs limited on the way in, none of this needed the engine's emergency exit.
    expect(env.lastSnapshot().hardResets).toBe(0);
    // And it still works afterwards.
    host.handle({ type: 'setTemperature', temperature: model.calibration.tNative });
    host.handle({ type: 'setFriction', friction: model.calibration.friction });
    host.handle({ type: 'resetNative' });
    env.runTimers(60);
    expect(env.lastSnapshot().q).toBeGreaterThan(0.9);
    console.log(`[SimHost] abuse run on 1PGB: ${checked} snapshots checked, ${env.lastSnapshot().recoveries} engine rollbacks, all finite`);
  });
});

describe('SimHost: a broken run never looks like a folded one', () => {
  it('absurd temperature or contact strength during a fold run does not produce a folded chain', async () => {
    // Before: three failed batches made the engine copy the native structure in, and the fold
    // schedule reported "settled" with Q = 1 a few hundred steps after starting from extended.
    for (const id of ['1YRF', '1UBQ'] as const) {
      const { env, host } = createHost();
      const model = await loadBundledModel(id);
      await loadInto(env, host, id);
      host.handle({ type: 'setSpeed', stepsPerSecond: 6000 }); // 100 steps per tick
      host.handle({ type: 'fold', seed: 7 });
      env.runTimers(3);
      expect(env.lastSnapshot().q).toBeLessThan(0.2);
      host.handle({ type: 'setContactScale', scale: 1.7e308 });
      env.runTimers(3);
      host.handle({ type: 'resetContacts' });
      env.runTimers(1);
      let s = env.lastSnapshot();
      expectWellFormed(s, model);
      expect(s.hardResets).toBe(0);
      expect(s.recoveries).toBe(0);
      expect(s.foldPhase).toBe('folding');
      expect(s.q).toBeLessThan(0.5);
      expect(s.rmsd).toBeGreaterThan(5);

      // Second route: an extended chain, hot, then a temperature of a million.
      host.handle({ type: 'setTemperature', temperature: 1.5 });
      host.handle({ type: 'resetExtended', seed: 8 });
      env.runTimers(5);
      host.handle({ type: 'setTemperature', temperature: 1e6 });
      for (let k = 0; k < 30; k++) {
        env.runTimers(1);
        s = env.lastSnapshot();
        expectWellFormed(s, model);
        expect(s.temperature).toBe(10);
        expect(s.q).toBeLessThan(0.5);
        expect(s.rmsd).toBeGreaterThan(5);
      }
      expect(s.hardResets).toBe(0);
      // 35 ticks of about 100 steps: it kept stepping, nothing was frozen or rolled back.
      expect(s.stepsSinceReset).toBeGreaterThan(3400);
      expect(s.stepsSinceReset).toBeLessThan(3600);
      expect(s.recoveries).toBe(0);
    }
  });

  it('if the engine does give up on a chain, the page is told, the chain is extended and a fold run starts over', async () => {
    const { env, host } = createHost();
    const model = await loadBundledModel('1YRF');
    await loadInto(env, host, '1YRF');
    host.handle({ type: 'setSpeed', stepsPerSecond: 6000 });
    host.handle({ type: 'fold', seed: 3 });
    for (let k = 0; k < 20000 && !env.lastSnapshot().foldConfirmed; k++) env.runTimers(1);
    const folded = env.lastSnapshot();
    expect(folded.foldConfirmed).toBe(true);
    expect(folded.hardResets).toBe(0);
    const e = host.currentEngine;
    if (!e) throw new Error('no engine');
    // Corrupt the state three times in a row, as a real numerical blow-up would.
    for (let k = 0; k < 3; k++) {
      e.positions[4] = NaN;
      e.getQ();
    }
    expect(e.hardResets).toBe(1);
    env.runTimers(1);
    const s = env.lastSnapshot();
    expectWellFormed(s, model);
    expect(s.hardResets).toBe(1);
    expect(s.recoveries).toBe(3);
    expect(s.q).toBeLessThan(0.2); // an extended chain, not the native structure
    expect(s.rmsd).toBeGreaterThan(10);
    expect(s.foldPhase).toBe('folding');
    expect(s.foldConfirmed).toBe(false);
    expect(s.temperature).toBe(model.calibration.tFold);
    expect(s.stepsSinceReset).toBeLessThanOrEqual(200);
    // ... and from there it folds again by itself.
    for (let k = 0; k < 40000 && !env.lastSnapshot().foldConfirmed; k++) env.runTimers(1);
    expect(env.lastSnapshot().foldConfirmed).toBe(true);
    expect(env.lastSnapshot().hardResets).toBe(1);
  });

  it('stepsPerSecond reports the steps that counted, not the ones that were rolled back', async () => {
    const { env, host } = createHost();
    await loadInto(env, host, '1YRF');
    host.handle({ type: 'setSpeed', stepsPerSecond: 30000 });
    env.runTimers(60);
    expect(env.lastSnapshot().stepsPerSecond).toBeGreaterThan(29000);
    expect(env.lastSnapshot().stepsPerSecond).toBeLessThan(31000);
    const e = host.currentEngine;
    if (!e) throw new Error('no engine');
    // Poison the state before every tick: each tick starts with a rollback to the last
    // checkpoint (every 100 steps), so up to 99 of the previous tick's 500 steps are lost.
    const steps0 = e.stepCount;
    const t0 = env.now();
    for (let k = 0; k < 120; k++) {
      e.positions[0] = NaN;
      env.runTimers(1);
    }
    const real = ((e.stepCount - steps0) * 1000) / (env.now() - t0);
    const reported = env.lastSnapshot().stepsPerSecond;
    expect(env.lastSnapshot().recoveries).toBeGreaterThanOrEqual(119);
    expect(real).toBeLessThan(29500);
    expect(Math.abs(reported - real)).toBeLessThan(0.03 * real);
  });
});

describe('SimHost: while paused', () => {
  it('a burst of commands is a couple of snapshots, not one per command', async () => {
    const { env, host } = createHost();
    await loadInto(env, host, '1UBQ');
    env.runTimers(3);
    host.handle({ type: 'pause' });
    const before = env.snapshots().length;
    for (let k = 0; k < 5000; k++) host.handle({ type: 'pull', index: 10, x: k * 0.01, y: 0, z: 0 });
    // One at once (so a single change shows without delay) ...
    expect(env.snapshots().length - before).toBeLessThanOrEqual(1);
    expect(env.pendingTimers).toBe(1);
    // ... and one more, a snapshot interval later, with the final state.
    env.runTimers(1);
    expect(env.snapshots().length - before).toBe(2);
    expect(env.pendingTimers).toBe(0);
    expect(env.lastSnapshot().pullIndex).toBe(10);
    expect(host.currentEngine?.forceField.pullX).toBeCloseTo(49.99, 6);
    expect(env.lastSnapshot().running).toBe(false);
    // An explicit request is always answered immediately.
    host.handle({ type: 'requestSnapshot' });
    host.handle({ type: 'requestSnapshot' });
    expect(env.snapshots().length - before).toBe(4);
    // Resuming cancels a pending paused report; the loop takes over.
    host.handle({ type: 'release' });
    host.handle({ type: 'release' });
    host.handle({ type: 'resume' });
    expect(env.pendingTimers).toBe(1);
    env.runTimers(2);
    expect(env.lastSnapshot().running).toBe(true);
    expect(env.lastSnapshot().pullIndex).toBe(-1);
  });
});

describe('SimHost: a browser with a coarse clock', () => {
  // Firefox with "resist fingerprinting" rounds performance.now() to 16.7 ms or 100 ms.
  // Before: at 100 ms the loop could not see its 8 ms deadline, ran 99 ms per tick and
  // delivered 10 snapshots per second; a 15,000 steps/s target reached 10,050.
  for (const grain of [100, 1000 / 60, 4]) {
    it(`clock rounded to ${grain.toFixed(1)} ms: ticks stay near the budget, snapshots near 60 per second, target speeds are met`, async () => {
      const { env, host } = createHost();
      env.clockGrainMs = grain;
      env.msPerStep = 0.02; // 50,000 steps/s flat out
      await loadInto(env, host, '1PGB');
      const e = host.currentEngine;
      if (!e) throw new Error('no engine');
      // Flat out. The first second includes the one long tick in which the speed is measured.
      const measure = (ticks: number): { longest: number; perSecond: number; stepsPerSecond: number } => {
        const n0 = env.snapshots().length;
        const s0 = e.stepCount;
        const t0 = env.exactNow();
        let longest = 0;
        for (let k = 0; k < ticks; k++) {
          const before = e.stepCount;
          env.runTimers(1);
          longest = Math.max(longest, (e.stepCount - before) * env.msPerStep);
        }
        const seconds = (env.exactNow() - t0) / 1000;
        return { longest, perSecond: (env.snapshots().length - n0) / seconds, stepsPerSecond: (e.stepCount - s0) / seconds };
      };
      const warmUp = measure(60);
      expect(warmUp.longest).toBeLessThanOrEqual(2 * grain + 1);
      expect(host.clockGrainMs).toBeCloseTo(grain, 6);
      const flat = measure(300);
      expect(flat.longest).toBeLessThanOrEqual(DEFAULT_TICK_BUDGET_MS * 1.1 + 0.5);
      expect(flat.perSecond).toBeGreaterThan(57);
      expect(flat.perSecond).toBeLessThan(61);
      // About budget/interval of the machine's speed, as with a fine clock.
      expect(flat.stepsPerSecond).toBeGreaterThan(50000 * 0.42);
      expect(flat.stepsPerSecond).toBeLessThan(50000 * 0.53);

      host.handle({ type: 'setSpeed', stepsPerSecond: 15000 });
      measure(30);
      const paced = measure(300);
      expect(paced.stepsPerSecond).toBeGreaterThan(15000 * 0.95);
      expect(paced.stepsPerSecond).toBeLessThan(15000 * 1.05);
      expect(paced.perSecond).toBeGreaterThan(57);
      expect(paced.longest).toBeLessThanOrEqual(DEFAULT_TICK_BUDGET_MS * 1.1 + 0.5);

      // The machine becomes four times slower (thermal throttling): the ticks get rare, the host
      // notices, measures again, and is back inside the budget.
      host.handle({ type: 'setSpeed', stepsPerSecond: Infinity });
      measure(60);
      env.msPerStep = 0.08;
      measure(240);
      const slow = measure(300);
      expect(slow.longest).toBeLessThanOrEqual(DEFAULT_TICK_BUDGET_MS * 1.1 + 0.5);
      expect(slow.perSecond).toBeGreaterThan(55);
      expect(slow.stepsPerSecond).toBeGreaterThan(12500 * 0.4);
      console.log(
        `[SimHost] clock grain ${grain.toFixed(1)} ms: flat out ${Math.round(flat.stepsPerSecond)} steps/s, ${flat.perSecond.toFixed(1)} snapshots/s, longest tick ${flat.longest.toFixed(1)} ms; ` +
          `15,000 target -> ${Math.round(paced.stepsPerSecond)}; 4x slower machine -> ${Math.round(slow.stepsPerSecond)} steps/s, ${slow.perSecond.toFixed(1)} snapshots/s, longest ${slow.longest.toFixed(1)} ms`,
      );
    });
  }

  it('a clock that does not move at all cannot hang the worker', async () => {
    const { env, host } = createHost();
    await loadInto(env, host, '1L2Y');
    env.clockGrainMs = 1e12; // now() returns 0 for ever
    const e = host.currentEngine;
    if (!e) throw new Error('no engine');
    for (let k = 0; k < 3; k++) {
      const before = e.stepCount;
      env.runTimers(1);
      // Flat out with no clock: each tick stops after a fixed number of steps and still posts its snapshot.
      expect(e.stepCount - before).toBe(100_000);
    }
    expect(env.lastSnapshot().steps).toBe(e.stepCount);
    host.handle({ type: 'setSpeed', stepsPerSecond: 1200 });
    const before = e.stepCount;
    env.runTimers(60);
    // A target speed needs no clock: 20 steps per tick.
    expect(Math.abs(e.stepCount - before - 1200)).toBeLessThanOrEqual(1);
  });

  it('a budget longer than the snapshot interval allows is shortened, so the snapshot rate holds', async () => {
    const { env, host } = createHost();
    await loadInto(env, host, '1YRF');
    host.handle({ type: 'setTickBudget', milliseconds: 13 });
    expect(host.tickBudget).toBe(13);
    expect(host.effectiveTickBudget).toBeCloseTo(1000 / 60 - 5, 9);
    host.handle({ type: 'setSnapshotRate', hz: 120 });
    expect(host.effectiveTickBudget).toBeCloseTo(1000 / 120 - 5, 9);
    host.handle({ type: 'setSnapshotRate', hz: 30 });
    expect(host.effectiveTickBudget).toBe(13);
  });
});
