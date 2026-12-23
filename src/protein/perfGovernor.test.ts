import { describe, expect, it } from 'vitest';
import { loadBundledModel } from '../simulation/data';
import { GoEngine } from '../simulation/engine';
import { createHost, loadInto } from '../simulation/worker/testEnv';
import { PERF_LEVELS, PerfGovernor } from './perfGovernor';

/** Feed frames for `seconds`; `interval` may depend on the governor's level. Returns the number of level changes. */
function run(g: PerfGovernor, interval: number | ((level: number, t: number) => number), seconds: number): number {
  let changes = 0;
  for (let t = 0; t < seconds * 1000; ) {
    const ms = typeof interval === 'number' ? interval : interval(g.level, t);
    if (g.frame(ms)) changes++;
    t += ms;
  }
  return changes;
}

/** A 60 Hz display that has shown its true rate first (as on a real page, whose first frames draw nothing heavy). */
function warmedUp(): PerfGovernor {
  const g = new PerfGovernor();
  run(g, 1000 / 60, 1);
  return g;
}

describe('PerfGovernor', () => {
  it('stays at the best level at a steady 60 fps', () => {
    const g = new PerfGovernor();
    expect(run(g, 1000 / 60, 60)).toBe(0);
    expect(g.level).toBe(0);
    expect(g.current).toBe(PERF_LEVELS[0]);
  });

  it('a display that delivers a steady 30 or 45 frames a second is not a slow device', () => {
    for (const hz of [30, 45, 90, 120]) {
      const g = new PerfGovernor();
      expect(run(g, 1000 / hz, 120)).toBe(0);
      expect(g.level).toBe(0);
      expect(g.periodMs).toBeCloseTo(1000 / hz, 3);
    }
  });

  it('a display that drops to 30 frames a second later (low-power mode) costs a few seconds, not the session', () => {
    const g = warmedUp();
    // Nothing the governor takes away changes the 33 ms: it tries, sees that, and gives everything back.
    run(g, 1000 / 30, 20);
    expect(g.level).toBe(0);
    expect(g.periodMs).toBeCloseTo(1000 / 30, 3);
    expect(run(g, 1000 / 30, 600)).toBe(0);
    // And when the display is fast again, that is noticed too.
    run(g, 1000 / 60, 5);
    expect(g.periodMs).toBeCloseTo(1000 / 60, 3);
    expect(g.level).toBe(0);
  });

  it('takes time from the simulation first and resolution last when frames are slow', () => {
    expect(PERF_LEVELS[1].tickBudgetMs).toBeLessThan(PERF_LEVELS[0].tickBudgetMs);
    expect(PERF_LEVELS[1].maxPixelRatio).toBe(PERF_LEVELS[0].maxPixelRatio);
    expect(PERF_LEVELS[2].maxPixelRatio).toBe(PERF_LEVELS[0].maxPixelRatio);
    const g = warmedUp();
    run(g, 33, 2.5);
    expect(g.level).toBe(1);
    // A device on which only a lower resolution helps: it ends up there and stays.
    const slowUntilLevel3 = (level: number): number => (level >= 3 ? 1000 / 60 : 33);
    run(g, slowUntilLevel3, 10);
    expect(g.level).toBe(3);
  });

  it('even the lowest level leaves the simulation at least half of its stepping time', () => {
    const perSecond = PERF_LEVELS.map((l) => l.tickBudgetMs * l.snapshotHz);
    for (const ms of perSecond) expect(ms).toBeGreaterThanOrEqual(0.5 * perSecond[0]);
    // The worker never uses more than the snapshot interval minus 5 ms.
    for (const l of PERF_LEVELS) expect(l.tickBudgetMs).toBeLessThanOrEqual(1000 / l.snapshotHz - 5);
  });

  it('steps back up within about ten seconds per level once frames are on time, dropped frames or not', () => {
    const g = warmedUp();
    // Eight slow seconds (something else was busy), which the lower levels did help with.
    const helped = (level: number): number => 40 - 5 * level;
    run(g, helped, 8);
    const low = g.level;
    expect(low).toBeGreaterThanOrEqual(3);
    // Then a perfect 60 Hz with one dropped frame every second.
    let frames = 0;
    const withDrops = (): number => (++frames % 60 === 0 ? 2000 / 60 : 1000 / 60);
    run(g, withDrops, 10 * low + 5);
    expect(g.level).toBe(0);
  });

  it('a step up that brings the slowness back is taken back, and tried again later', () => {
    const g = warmedUp();
    const needsLevel1 = (level: number): number => (level >= 1 ? 1000 / 60 : 30);
    run(g, needsLevel1, 5);
    expect(g.level).toBe(1);
    // Tried again after 8 s and after another 16 s, each time taken back within two seconds; the third try waits 32 s.
    const changes = run(g, needsLevel1, 40);
    expect(g.level).toBe(1);
    expect(changes).toBe(4);
  });

  it('ignores pauses, zero and nonsense intervals', () => {
    const g = new PerfGovernor();
    for (const v of [0, -5, NaN, 5000, Infinity]) expect(g.frame(v)).toBe(false);
    expect(g.averageMs).toBeCloseTo(1000 / 60, 6);
    expect(g.periodMs).toBeCloseTo(1000 / 60, 6);
    run(g, 40, 1);
    g.reset();
    expect(g.level).toBe(0);
  });
});

describe('the governor and the physics', () => {
  // What a level may change is listed in PerfLevel: time per tick, snapshots per second, canvas resolution.
  // Here the two that reach the simulation are applied to a real simulation host, level by level, and the
  // chain is compared with one stepped by a bare engine: same seed, same number of steps, nothing else.
  it('every level gives the same chain, step for step, as the engine alone: only how fast it gets there differs', async () => {
    const model = await loadBundledModel('1YRF');
    const stepsPerSecond: number[] = [];
    for (const level of PERF_LEVELS) {
      const { env, host } = createHost();
      await loadInto(env, host, '1YRF', 1, 7);
      const loaded = env.lastSnapshot();
      host.handle({ type: 'setTickBudget', milliseconds: level.tickBudgetMs });
      host.handle({ type: 'setSnapshotRate', hz: level.snapshotHz });
      const t0 = env.now();
      env.runTimers(90);
      const s = env.lastSnapshot();
      expect(s.steps).toBeGreaterThan(200);
      stepsPerSecond.push((s.steps * 1000) / (env.now() - t0));

      // The settings of the physics are the ones the model was loaded with.
      expect(s.dt).toBe(loaded.dt);
      expect(s.temperature).toBe(loaded.temperature);
      expect(s.friction).toBe(loaded.friction);
      expect(s.contactScale).toBe(loaded.contactScale);

      const alone = new GoEngine(model, { seed: 7 });
      alone.setTemperature(loaded.temperature);
      alone.setFriction(loaded.friction);
      alone.setTimestep(loaded.dt);
      alone.step(s.steps);
      // Snapshots carry 32-bit positions; the engine works in 64 bits.
      for (let k = 0; k < s.positions.length; k++) expect(s.positions[k]).toBe(Math.fround(alone.positions[k]));
    }
    // The levels do differ in how many steps a second the simulation gets: that is all they take away.
    expect(new Set(stepsPerSecond.map((v) => Math.round(v / 100))).size).toBeGreaterThan(1);
  });
});
