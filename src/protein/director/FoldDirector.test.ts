/**
 * The director against the real simulation host (in this thread, on a virtual
 * clock): what it sends, and what the chain then really does.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProteinState } from '../../state/proteinStore';
import { foldWording } from '../../content/foldWording';
import { DIRECTOR } from './FoldDirector';
import type { FoldDirectorOptions } from './FoldDirector';
import { createRig } from './testRig';
import type { Rig } from './testRig';

const rigs: Rig[] = [];
function make(initial: Partial<ProteinState> = {}, options: FoldDirectorOptions = {}): Rig {
  const r = createRig(initial, options);
  rigs.push(r);
  return r;
}
afterEach(() => {
  for (const r of rigs.splice(0)) r.dispose();
});

/** Loaded, folded and the fold confirmed: the director is resting. */
async function folded(id = '1L2Y', initial: Partial<ProteinState> = {}): Promise<Rig> {
  const r = make({ proteinId: id, ...initial });
  r.director.start();
  await r.runUntil(() => r.models.length === 1 && r.director.currentActivity === 'rest', 60_000);
  return r;
}

/** Everything the director is allowed to send. Nothing in this list places a bead or pulls. */
const ALLOWED = new Set(['load', 'fold', 'setTemperature', 'pause', 'resume', 'resetExtended', 'setContactStrength', 'setContactStrengths', 'resetContacts', 'setSpeed', 'requestSnapshot']);

describe('FoldDirector: folding on load', () => {
  it('loads the protein named in the store, folds it from an extended chain and reports each phase', async () => {
    const r = make({ proteinId: '1YRF' });
    r.director.start();
    expect(r.state().phase).toBe('loading');
    await r.runUntil(() => r.models.length === 1);
    expect(r.models[0].id).toBe('1YRF');
    expect(r.state().source?.pdbId).toBe('1YRF');
    // The entry's own reference, with its capitals put right (tools/structures/bundled.ts).
    expect(r.state().source?.citation).toContain('villin headpiece subdomain');

    await r.runUntil(() => r.state().phase === 'folding' && r.last().q < 0.2);
    expect(r.last().foldPhase).toBe('folding');
    expect(r.last().temperature).toBeCloseTo(0.7, 6);
    expect(r.last().stepsSinceReset).toBeLessThan(3000);

    await r.runUntil(() => r.last().foldConfirmed, 60_000);
    expect(r.state().phase).toBe('folded');
    expect(r.director.currentActivity).toBe('rest');
    expect(r.last().q).toBeGreaterThan(0.9);
    expect(r.last().rmsd).toBeLessThan(3);
    expect(r.last().temperature).toBeCloseTo(0.4, 6);
    // "Folded" is said once, at the end: before it only loading, folding and the check of the cooled chain.
    const untilFolded = r.phases.slice(0, r.phases.indexOf('folded') + 1);
    expect(untilFolded.slice(0, 2)).toEqual(['loading', 'folding']);
    expect(untilFolded.slice(-2)).toEqual(['checking', 'folded']);
    expect(new Set(untilFolded)).toEqual(new Set(['loading', 'folding', 'checking', 'folded']));
    // The slider is the visitor's: the fold run did not move it.
    expect(r.state().heat).toBe(15);

    for (const c of r.worker.sent) expect(ALLOWED.has(c.type), c.type).toBe(true);
    // The protein's normal speed; a slow opening so the loose string is seen; the fold run; normal speed again.
    expect(r.worker.sent.map((c) => c.type)).toEqual(['load', 'setSpeed', 'setSpeed', 'fold', 'setSpeed']);
    expect(r.worker.sent[1]).toEqual({ type: 'setSpeed', stepsPerSecond: 2400 });
    expect(r.worker.sent[2]).toEqual({ type: 'setSpeed', stepsPerSecond: 480 });
    expect(r.worker.sent[4]).toEqual({ type: 'setSpeed', stepsPerSecond: 2400 });
  });

  it('never says "folded" before the fold run has confirmed it: the cooled chain is "checking" until then', async () => {
    // Ubiquitin: the protein whose check fails most often among the bundled four (a misplaced last strand).
    for (const id of ['1L2Y', '1UBQ']) {
      const r = make({ proteinId: id });
      r.director.start();
      let checking = 0;
      const early: string[] = [];
      await r.runUntil(() => {
        if (!r.hasSnapshot()) return false;
        const { phase } = r.state();
        const s = r.last();
        if (phase === 'folded' && !s.foldConfirmed) early.push(`"folded" at step ${s.steps} with Q ${s.q.toFixed(2)}, check not passed`);
        if (phase === 'checking') {
          checking++;
          // Exactly the stretch between cooling and the verdict.
          expect(s.foldPhase).toBe('settled');
          expect(s.foldConfirmed).toBe(false);
        }
        return s.foldConfirmed && phase === 'folded';
      }, 400_000);
      expect(early, id).toEqual([]);
      expect(checking, id).toBeGreaterThan(0);
      expect(r.phases.filter((p) => p === 'folded'), id).toEqual(['folded']);
    }
  });

  it('after the fold is confirmed the chain breathes at the temperature of the heat slider', async () => {
    const r = await folded('1L2Y', { heat: 5 });
    const cold = 0.3 * (0.6 + (0.4 * 5) / 15);
    expect(r.worker.sent[r.worker.sent.length - 1]).toEqual({ type: 'setTemperature', temperature: cold });
    await r.runUntil(() => Math.abs(r.last().temperature - cold) < 1e-9);
    await r.runFor(3000);
    expect(r.state().phase).toBe('folded');
    expect(r.state().heat).toBe(5);
  });

  it('with the slider already above melting there is no fold run: an extended chain at that temperature', async () => {
    const r = make({ proteinId: '1L2Y', heat: 80 });
    r.director.start();
    await r.runUntil(() => r.models.length === 1 && r.director.currentActivity === 'rest');
    expect(r.worker.sent.some((c) => c.type === 'fold')).toBe(false);
    const hot = 0.84 + (30 / 50) * (1.4 - 0.84);
    expect(r.worker.sent.slice(2)).toEqual([{ type: 'setTemperature', temperature: hot }, { type: 'resetExtended', seed: undefined }]);
    await r.runFor(DIRECTOR.idleMs + 5000);
    // It is the visitor's choice: no idle cycle takes it away.
    expect(r.worker.sent.length).toBe(4);
    expect(r.last().q).toBeLessThan(0.6);
    expect(['unfolded', 'unfolding']).toContain(r.state().phase);
  });

  it('says the 3D view could not be loaded when the simulation\'s own file never arrives, instead of "Loading" for ever', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const r = make({ proteinId: '1YRF' });
    r.director.start();
    expect(r.state().phase).toBe('loading');
    // What a browser does when sim.worker-*.js is blocked or missing: an 'error' event and no answer.
    r.worker.terminated = true;
    r.worker.fail();
    await vi.waitFor(() => expect(r.state().phase).toBe('error'));
    expect(r.state().error).toBe(foldWording.stage.failed);
    expect(r.models.length).toBe(0);
    warn.mockRestore();
  });

  it('reports a protein that cannot be loaded in one plain sentence; the technical reason goes to the console', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const r = make({ proteinId: 'NOPE' });
    r.director.start();
    await r.runUntil(() => r.state().phase === 'error', 500);
    expect(r.state().error).toBe(foldWording.stage.proteinFailed);
    expect(r.state().error).not.toContain('NOPE');
    expect(String(warn.mock.calls[0]?.[0])).toContain('NOPE');
    expect(r.models.length).toBe(0);
    warn.mockRestore();
  });
});

describe('FoldDirector: idle cycle', () => {
  it('45 s after the last input a folded chain is unfolded (tUnfold until under 15 %) and folded again, and again', async () => {
    expect(DIRECTOR.idleMs).toBe(45_000);
    const r = await folded();
    const confirmedAt = r.now();
    const mark = r.worker.sent.length;

    // Input keeps it folded: with activity every second nothing happens for longer than the idle period.
    let next = confirmedAt + 1000;
    await r.runUntil(() => {
      if (r.now() >= next) {
        r.director.onActivity();
        next += 1000;
      }
      return r.now() - confirmedAt > DIRECTOR.idleMs + 5000;
    });
    expect(r.sentSince(mark)).toEqual([]);
    expect(r.state().phase).toBe('folded');

    const quietFrom = r.now();
    await r.runUntil(() => r.director.currentActivity === 'melt');
    expect(r.now() - quietFrom).toBeGreaterThan(DIRECTOR.idleMs - 1100);
    expect(r.now() - quietFrom).toBeLessThan(DIRECTOR.idleMs + 200);
    expect(r.sentSince(mark)).toEqual([{ type: 'setTemperature', temperature: 1.4 }]);
    expect(r.state().phase).toBe('unfolding');
    expect(r.state().heat).toBe(15);

    let lowest = 1;
    await r.runUntil(() => {
      lowest = Math.min(lowest, r.last().q);
      return r.director.currentActivity === 'schedule';
    });
    expect(lowest).toBeLessThan(DIRECTOR.unfoldedQ);
    expect(r.phases).toContain('unfolded');
    // The fold run starts from the chain as it is: no new extended chain is put in.
    expect(r.sentSince(mark)).toEqual([{ type: 'setTemperature', temperature: 1.4 }, { type: 'fold', fromCurrent: true }]);

    await r.runUntil(() => r.director.currentActivity === 'rest', 60_000);
    expect(r.state().phase).toBe('folded');
    expect(r.last().q).toBeGreaterThan(0.9);

    // And again, for ever.
    const second = r.worker.sent.length;
    await r.runUntil(() => r.director.currentActivity === 'melt');
    await r.runUntil(() => r.director.currentActivity === 'rest' && r.state().phase === 'folded', 60_000);
    expect(r.sentSince(second).map((c) => c.type)).toEqual(['setTemperature', 'fold']);
  });

  it('does not cycle for a visitor who asked for reduced motion: folded and still until "Play folding"', async () => {
    const r = make({ proteinId: '1L2Y', reducedMotion: true });
    r.director.start();
    await r.runUntil(() => r.state().phase === 'still', 500);
    expect(r.last().running).toBe(false);
    expect(r.last().q).toBe(1);
    expect(r.worker.sent.some((c) => c.type === 'fold')).toBe(false);
    r.director.togglePause();
    expect(r.state().paused).toBe(false);
    expect(r.worker.host.isRunning).toBe(false);

    r.director.playFolding();
    expect(r.state().phase).toBe('folding');
    await r.runUntil(() => r.director.currentActivity === 'rest', 60_000);
    const mark = r.worker.sent.length;
    await r.runFor(DIRECTOR.idleMs + 3000);
    expect(r.sentSince(mark)).toEqual([]);
    expect(r.state().phase).toBe('folded');

    // Another protein is again shown still until its folding is asked for.
    r.director.chooseProtein('1YRF');
    await r.runUntil(() => r.models.length === 2 && r.state().phase === 'still', 2000);
    expect(r.worker.host.isRunning).toBe(false);
    expect(r.last().modelId).toBe('1YRF');
    expect(r.last().q).toBe(1);
    // Unfold is also a request for motion.
    r.director.unfold();
    expect(r.worker.host.isRunning).toBe(true);
    await r.runUntil(() => r.director.currentActivity === 'schedule');
    await r.runUntil(() => r.director.currentActivity === 'rest', 60_000);
    expect(r.state().phase).toBe('folded');
  });
});

describe('FoldDirector: reduced motion, asking for motion', () => {
  it('moving the heat slider starts the simulation at that temperature', async () => {
    const r = make({ proteinId: '1L2Y', reducedMotion: true });
    r.director.start();
    await r.runUntil(() => r.state().phase === 'still', 500);
    const mark = r.worker.sent.length;
    r.director.setHeat(100);
    expect(r.state().heat).toBe(100);
    expect(r.director.currentActivity).toBe('rest');
    expect(r.worker.host.isRunning).toBe(true);
    expect(r.sentSince(mark).filter((c) => c.type === 'setTemperature').pop()).toEqual({ type: 'setTemperature', temperature: 1.4 });
    await r.runUntil(() => r.state().phase === 'unfolded', 20_000);
    expect(r.last().q).toBeLessThan(0.3);
  });

  it('taking hold of the chain starts the simulation; it does not start an idle cycle afterwards', async () => {
    const r = make({ proteinId: '1L2Y', reducedMotion: true }, { idleMs: 2000 });
    r.director.start();
    await r.runUntil(() => r.state().phase === 'still', 500);
    const p = r.last().positions;
    r.pullStart(0, p[0] + 12, p[1], p[2]);
    expect(r.state().phase).toBe('pulling');
    expect(r.worker.host.isRunning).toBe(true);
    await r.runUntil(() => r.last().pullIndex === 0 && r.last().stepsSinceReset > 200);
    r.pullEnd();
    const mark = r.worker.sent.length;
    await r.runFor(6000);
    expect(r.sentSince(mark).some((c) => c.type === 'setTemperature' && c.temperature > 1)).toBe(false);
    expect(['folded', 'checking', 'folding']).toContain(r.state().phase);
  });
});

describe('FoldDirector: heat slider', () => {
  it('moving the slider takes the fold run off and just sets the thermostat', async () => {
    const r = make({ proteinId: '1YRF' });
    r.director.start();
    await r.runUntil(() => r.state().phase === 'folding' && r.hasSnapshot() && r.last().foldPhase === 'folding');
    const mark = r.worker.sent.length;
    r.director.setHeat(50);
    expect(r.sentSince(mark)).toEqual([{ type: 'setTemperature', temperature: 0.93 }]);
    expect(r.state().heat).toBe(50);
    expect(r.director.currentActivity).toBe('rest');
    await r.runUntil(() => r.last().temperature === 0.93);
    expect(r.last().foldPhase).toBe('idle');
    await r.runFor(2000);
    expect(r.state().heat).toBe(50);
    // Nothing else was sent, except that a fold run still in its slow opening goes back to normal speed.
    expect(r.sentSince(mark).filter((c) => c.type !== 'setSpeed').length).toBe(1);
    expect(r.worker.sent.filter((c) => c.type === 'setSpeed').pop()).toEqual({ type: 'setSpeed', stepsPerSecond: 2400 });
  });

  it('hot unfolds the chain; back at a cold value it gets a moment and then a fold run from the chain as it is, with no reset', async () => {
    const r = await folded();
    const mark = r.worker.sent.length;
    r.director.setHeat(100);
    await r.runUntil(() => r.state().phase === 'unfolded');
    expect(r.phases[r.phases.length - 2]).toBe('unfolding');
    expect(r.last().q).toBeLessThan(0.3);
    r.director.setHeat(15);
    const cooled = r.now();
    await r.runUntil(() => r.director.currentActivity === 'schedule');
    expect(r.now() - cooled).toBeGreaterThanOrEqual(DIRECTOR.releaseGraceMs - 20);
    expect(r.now() - cooled).toBeLessThan(DIRECTOR.releaseGraceMs + 100);
    expect(r.sentSince(mark)).toEqual([
      { type: 'setTemperature', temperature: 1.4 },
      { type: 'setTemperature', temperature: 0.3 },
      { type: 'fold', fromCurrent: true },
    ]);
    await r.runUntil(() => r.director.currentActivity === 'rest' && r.state().phase === 'folded', 40_000);
    expect(r.last().q).toBeGreaterThan(0.85);
    expect(r.sentSince(mark).some((c) => c.type === 'resetExtended')).toBe(false);
  });

  it('protein G heated and cooled again folds within seconds even while the visitor keeps turning the view', async () => {
    // The reviewer's case: after 100 -> 15 the chain sat at 70 to 80 % folded for two minutes, because every turn
    // of the view restarted the idle clock and nothing else would start a fold run.
    const r = await folded('1PGB');
    r.director.setHeat(100);
    await r.runFor(4000);
    expect(r.last().q).toBeLessThan(0.6);
    r.director.setHeat(15);
    const cooled = r.now();
    // Input every half second, for as long as it takes.
    let next = r.now() + 500;
    await r.runUntil(() => {
      if (r.now() >= next) {
        r.director.onActivity();
        next += 500;
      }
      return r.director.currentActivity === 'schedule';
    }, 2000);
    expect(r.now() - cooled).toBeLessThan(DIRECTOR.releaseGraceMs + 200);
    await r.runUntil(() => {
      if (r.now() >= next) {
        r.director.onActivity();
        next += 500;
      }
      return r.director.currentActivity === 'rest' && r.state().phase === 'folded';
    }, 60_000);
    expect(r.last().q).toBeGreaterThan(0.9);
    expect(r.last().rmsd).toBeLessThan(3);
  });

  it('a slider that is being moved does not start anything: the moment begins again with every move', async () => {
    const r = await folded();
    r.director.setHeat(100);
    await r.runUntil(() => r.state().phase === 'unfolded');
    const mark = r.worker.sent.length;
    for (const heat of [40, 30, 25, 20, 15]) {
      r.director.setHeat(heat);
      await r.runFor(DIRECTOR.releaseGraceMs - 400);
    }
    expect(r.sentSince(mark).map((c) => c.type)).toEqual(new Array(5).fill('setTemperature'));
    await r.runUntil(() => r.director.currentActivity === 'schedule', 100);
  });

  it('a folded chain is left alone when the slider moves between cold values', async () => {
    const r = await folded();
    const mark = r.worker.sent.length;
    r.director.setHeat(5);
    await r.runFor(DIRECTOR.releaseGraceMs + 2000);
    expect(r.sentSince(mark).map((c) => c.type)).toEqual(['setTemperature']);
    expect(r.state().phase).toBe('folded');
  });

  it('a chain the visitor left cold and unfolded gets a fold run after the idle period', async () => {
    const r = make({ proteinId: '1L2Y' }, { idleMs: 1500 });
    r.director.start();
    await r.runUntil(() => r.models.length === 1 && r.director.currentActivity === 'rest', 60_000);
    r.director.setHeat(100);
    await r.runUntil(() => r.state().phase === 'unfolded');
    r.director.setHeat(15);
    const mark = r.worker.sent.length;
    const from = r.now();
    await r.runUntil(() => r.worker.sent.length > mark);
    expect(r.now() - from).toBeGreaterThan(1400);
    expect(r.now() - from).toBeLessThan(1600);
    // Not folded yet, so there is nothing to unfold first: the fold run starts from the chain as it is.
    expect(r.sentSince(mark)).toEqual([{ type: 'fold', fromCurrent: true }]);
    expect(r.director.currentActivity).toBe('schedule');
  });
});

describe('FoldDirector: buttons', () => {
  it('Unfold melts quickly (tUnfold until under 15 %), then returns to the slider and folds again', async () => {
    const r = await folded('1YRF');
    const mark = r.worker.sent.length;
    r.director.unfold();
    expect(r.state().phase).toBe('unfolding');
    expect(r.state().heat).toBe(15);
    expect(r.sentSince(mark)).toEqual([{ type: 'setTemperature', temperature: 1.5 }]);
    const from = r.now();
    let lowest = 1;
    await r.runUntil(() => {
      lowest = Math.min(lowest, r.last().q);
      return r.director.currentActivity === 'schedule';
    });
    expect(lowest).toBeLessThan(0.15);
    // Quick: a few seconds, not the idle period.
    expect(r.now() - from).toBeLessThan(8000);
    expect(r.sentSince(mark)).toEqual([{ type: 'setTemperature', temperature: 1.5 }, { type: 'fold', fromCurrent: true }]);
    expect(r.state().phase).toBe('folding');
    await r.runUntil(() => r.director.currentActivity === 'rest', 60_000);
    expect(r.state().phase).toBe('folded');
    expect(r.last().temperature).toBeCloseTo(0.4, 6);
  });

  it('Unfold with the slider above melting goes back to the slider temperature and does not fold', async () => {
    const r = await folded();
    r.director.setHeat(60);
    const mark = r.worker.sent.length;
    r.director.unfold();
    await r.runUntil(() => r.director.currentActivity === 'rest');
    const hot = 0.84 + (10 / 50) * (1.4 - 0.84);
    expect(r.sentSince(mark)).toEqual([{ type: 'setTemperature', temperature: 1.4 }, { type: 'setTemperature', temperature: hot }]);
    await r.runFor(2000);
    expect(r.worker.sent.some((c, k) => k >= mark && c.type === 'fold')).toBe(false);
  });

  it('"Fold again" on a folded chain shows the whole fold from an extended chain; on an open one it carries on from there', async () => {
    const r = await folded();
    let mark = r.worker.sent.length;
    r.director.refold();
    // Trp-cage: a fifth of its normal 1200 steps per second for the opening.
    expect(r.sentSince(mark)).toEqual([
      { type: 'setSpeed', stepsPerSecond: 240 },
      { type: 'fold', seed: undefined },
    ]);
    await r.runUntil(() => r.last().q < 0.2);
    expect(r.state().phase).toBe('folding');

    r.director.setHeat(90);
    await r.runFor(1500);
    mark = r.worker.sent.length;
    r.director.refold();
    // The slider was at a melting temperature: it goes back to where it starts.
    expect(r.state().heat).toBe(15);
    expect(r.sentSince(mark)).toEqual([{ type: 'fold', fromCurrent: true }]);
    await r.runUntil(() => r.director.currentActivity === 'rest', 60_000);
    expect(r.state().phase).toBe('folded');
  });

  it('pause stops the stepping and the idle clock; resume carries on', async () => {
    const r = await folded();
    const steps = r.last().steps;
    r.director.togglePause();
    expect(r.state().paused).toBe(true);
    expect(r.worker.host.isRunning).toBe(false);
    r.worker.env.idle(2 * DIRECTOR.idleMs);
    r.director.togglePause();
    expect(r.state().paused).toBe(false);
    expect(r.worker.host.isRunning).toBe(true);
    await r.runFor(1000);
    expect(r.director.currentActivity).toBe('rest');
    expect(r.last().steps - steps).toBeLessThan(2 * 1200);
    // A command that asks for motion ends the pause.
    r.director.togglePause();
    r.director.unfold();
    expect(r.state().paused).toBe(false);
    expect(r.worker.host.isRunning).toBe(true);
  });

  it('a stage that is not shown holds the simulation, also across a new fold run, without showing as paused', async () => {
    const r = await folded();
    r.director.setSuspended(true);
    expect(r.worker.host.isRunning).toBe(false);
    expect(r.state().paused).toBe(false);
    r.director.refold();
    expect(r.worker.host.isRunning).toBe(false);
    r.director.setSuspended(false);
    expect(r.worker.host.isRunning).toBe(true);
    // A visitor's own pause survives being hidden and shown again.
    r.director.togglePause();
    r.director.setSuspended(true);
    r.director.setSuspended(false);
    expect(r.worker.host.isRunning).toBe(false);
  });
});

describe('FoldDirector: choosing a protein', () => {
  it('switching in the middle of a fold loads the other protein and folds it', async () => {
    const r = make({ proteinId: '1PGB' });
    r.director.start();
    await r.runUntil(() => r.models.length === 1 && r.state().phase === 'folding' && r.hasSnapshot() && r.last().stepsSinceReset > 3000);
    expect(r.last().foldConfirmed).toBe(false);
    r.director.chooseProtein('1L2Y');
    expect(r.state().phase).toBe('loading');
    expect(r.state().proteinId).toBe('1L2Y');
    await r.runUntil(() => r.models.length === 2);
    expect(r.models[1].id).toBe('1L2Y');
    await r.runUntil(() => r.state().phase === 'folding' && r.last().modelId === '1L2Y');
    expect(r.last().n).toBe(20);
    expect(r.worker.sent.filter((c) => c.type === 'setSpeed').map((c) => (c as { stepsPerSecond: number }).stepsPerSecond)).toEqual([15600, 3120, 15600, 1200, 240]);
    await r.runUntil(() => r.director.currentActivity === 'rest', 60_000);
    expect(r.state().phase).toBe('folded');
    expect(r.last().modelId).toBe('1L2Y');
  });

  it('un-pauses, keeps the slider, and choosing twice quickly ends on the last choice without an error', async () => {
    const r = await folded('1L2Y', { heat: 10 });
    r.director.togglePause();
    r.director.chooseProtein('1PGB');
    r.director.chooseProtein('1YRF');
    expect(r.state().paused).toBe(false);
    await r.runUntil(() => r.models.length >= 2 && r.state().phase === 'folding');
    expect(r.models[r.models.length - 1].id).toBe('1YRF');
    expect(r.state().proteinId).toBe('1YRF');
    expect(r.state().error).toBeNull();
    expect(r.state().heat).toBe(10);
    expect(r.worker.host.isRunning).toBe(true);
  });
});

describe('FoldDirector: pulling', () => {
  it('shows as pulling; a small tug heals by itself, a chain pulled apart gets a fold run after a moment', async () => {
    const r = await folded();
    const p = r.last().positions;

    // A short tug: let go while it is still folded. Nothing is sent.
    let mark = r.worker.sent.length;
    r.pullStart(3, p[9], p[10], p[11]);
    await r.runUntil(() => r.last().pullIndex === 3);
    expect(r.state().phase).toBe('pulling');
    r.pullEnd();
    await r.runFor(DIRECTOR.releaseGraceMs + 1000);
    expect(r.sentSince(mark).map((c) => c.type)).toEqual(['pull', 'release']);
    expect(r.state().phase).toBe('folded');

    // A real pull: the end of the chain is dragged far away until the fold is gone.
    mark = r.worker.sent.length;
    r.pullStart(0, p[0], p[1], p[2]);
    r.pullMove(p[0] + 60, p[1], p[2]);
    await r.runUntil(() => r.last().q < 0.4, 60_000);
    await r.runFor(1000);
    expect(r.state().phase).toBe('pulling');
    r.pullEnd();
    const released = r.now();
    await r.runUntil(() => r.director.currentActivity === 'schedule' || r.state().phase === 'folded');
    if (r.director.currentActivity === 'schedule') {
      expect(r.now() - released).toBeGreaterThanOrEqual(DIRECTOR.releaseGraceMs - 20);
      expect(r.sentSince(mark).map((c) => c.type)).toEqual(['pull', 'pull', 'release', 'fold']);
      expect(r.worker.sent[r.worker.sent.length - 1]).toEqual({ type: 'fold', fromCurrent: true });
    }
    await r.runUntil(() => r.director.currentActivity === 'rest' && r.state().phase === 'folded' && r.last().q > 0.9, 60_000);
  });

  it('pulling counts as input: the idle cycle waits', async () => {
    const r = await folded();
    await r.runFor(DIRECTOR.idleMs - 3000);
    const p = r.last().positions;
    r.pullStart(10, p[30], p[31], p[32]);
    await r.runFor(500);
    r.pullEnd();
    const mark = r.worker.sent.length;
    await r.runFor(DIRECTOR.idleMs - 3000);
    expect(r.sentSince(mark)).toEqual([]);
    await r.runUntil(() => r.director.currentActivity === 'melt');
  });
});
