/**
 * "Fold it yourself" on the real simulation host: starting, a real drag,
 * winning and the best time, stopping, and that nobody wins by doing nothing.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { contactFormed } from '../../simulation/worker';
import type { Snapshot } from '../../simulation/worker';
import type { ProteinState } from '../../state/proteinStore';
import { PULL_FRICTION } from '../pulling';
import { CHALLENGE } from './challengeRules';
import { DIRECTOR } from './FoldDirector';
import { playGame } from './newcomerBot';
import { createRig } from './testRig';
import type { Rig } from './testRig';

const rigs: Rig[] = [];
function make(initial: Partial<ProteinState> = {}): Rig {
  const r = createRig(initial);
  rigs.push(r);
  return r;
}
afterEach(() => {
  for (const r of rigs.splice(0)) r.dispose();
});

/** The clock of a game starts with the first pull: a touch that starts it (nothing is sent to the simulation). */
function touch(r: Rig): void {
  r.director.onPullStart(0);
  r.director.onPullEnd();
}

/** Trp-cage loaded and folded, then the challenge started and its clock set going. */
async function started(id = '1L2Y'): Promise<Rig> {
  const r = make({ proteinId: id });
  r.director.start();
  await r.runUntil(() => r.models.length === 1 && r.director.currentActivity === 'rest', 60_000);
  r.director.startChallenge();
  touch(r);
  return r;
}

function strengths(r: Rig): number[] {
  return Array.from(r.worker.host.currentEngine?.contactStrengths ?? []);
}

/** A snapshot that looks folded, for the tests that need a win without playing one. */
function foldedLike(r: Rig): Snapshot {
  const base = r.last();
  return { ...base, q: 0.95, running: true, positions: Float32Array.from(r.models[0].native), contactBits: new Uint8Array(base.contactBits.length).fill(255) };
}

function feedUntilWon(r: Rig): number {
  const s = foldedLike(r);
  let fed = 0;
  while (!r.state().challenge.won && fed < 400) {
    r.worker.env.idle(16);
    r.director.onSnapshot(s);
    fed++;
  }
  return fed;
}

describe('challenge: starting', () => {
  it('a new extended chain, warm, every contact weakened, at the hand-paced speed; three guide lines appear', async () => {
    const r = make({ proteinId: '1YRF' });
    r.director.start();
    await r.runUntil(() => r.models.length === 1 && r.director.currentActivity === 'rest', 60_000);
    const mark = r.worker.sent.length;
    r.director.startChallenge();
    const sent = r.sentSince(mark);
    expect(sent.map((c) => c.type)).toEqual(['setSpeed', 'setTemperature', 'resetContacts', 'setContactStrengths', 'resetExtended']);
    expect(sent[0]).toEqual({ type: 'setSpeed', stepsPerSecond: 2100 });
    expect(sent[1]).toEqual({ type: 'setTemperature', temperature: 0.8 * 0.93 });
    expect(sent[3]).toEqual({ type: 'setContactStrengths', strengths: new Array(52).fill(CHALLENGE.weak) });
    expect(r.state().challenge).toMatchObject({ active: true, won: false, elapsedMs: 0, score: 0, locked: 0 });
    expect(r.state().phase).toBe('challenge');
    expect(r.director.pullStiffness).toBe(CHALLENGE.pullStiffness);
    // A short chain is held as outside the game: thicker surroundings, the spring's end a point of the picture.
    expect(r.director.pullFriction).toBe(CHALLENGE.pullFriction);
    expect(r.director.pullFollows).toBe(true);

    await r.runUntil(() => r.last().stepsSinceReset > 0 && r.last().stepsSinceReset < 2000);
    expect(r.last().q).toBeLessThan(0.3);
    expect(r.last().foldPhase).toBe('idle');
    expect(strengths(r)).toEqual(new Array(52).fill(CHALLENGE.weak));

    // The clock waits for the first pull: reading the instruction is not playing time.
    await r.runFor(3000);
    expect(r.state().challenge.elapsedMs).toBe(0);
    expect(r.director.guides.count).toBe(CHALLENGE.guides);
    touch(r);

    await r.runUntil(() => r.state().challenge.elapsedMs > 2000);
    const g = r.director.guides;
    expect(g.count).toBe(CHALLENGE.guides);
    const shown = Array.from(g.contacts.slice(0, g.count));
    expect(new Set(shown).size).toBe(g.count);
    for (const c of shown) {
      expect(c).toBeLessThan(52);
      expect(r.director.challengeGame?.isLatched(c)).toBe(false);
    }
    expect(r.state().challenge.won).toBe(false);
    // The clock runs on playing time.
    expect(r.state().challenge.elapsedMs).toBeLessThan(2400);
  });

  it('the heat slider, Unfold and "Fold again" do not interfere with a game; a pause stops its clock', async () => {
    const r = await started();
    await r.runUntil(() => r.state().challenge.elapsedMs > 1000);
    const mark = r.worker.sent.length;
    r.director.setHeat(80);
    r.director.unfold();
    r.director.refold();
    expect(r.sentSince(mark)).toEqual([]);
    expect(r.state().heat).toBe(80);
    expect(r.director.currentActivity).toBe('challenge');

    r.director.togglePause();
    const at = r.state().challenge.elapsedMs;
    r.worker.env.idle(30_000);
    r.director.togglePause();
    await r.runFor(1000);
    expect(r.state().challenge.elapsedMs - at).toBeLessThan(1500);
  });
});

describe('challenge: playing', () => {
  it('dragging one end of a guide line onto the other makes that contact stick; left alone nothing sticks', async () => {
    const r = await started();
    await r.runFor(3000);
    expect(r.director.challengeGame?.latchedCount).toBe(0);
    expect(strengths(r)).toEqual(new Array(20).fill(CHALLENGE.weak));

    const model = r.models[0];
    const contact = r.director.guides.contacts[0];
    const i = model.contacts[2 * contact];
    const j = model.contacts[2 * contact + 1];
    const mark = r.worker.sent.length;
    const p = r.last().positions;
    r.pullStart(i, p[3 * i], p[3 * i + 1], p[3 * i + 2]);
    // A steady hand: the spring's free end goes to where the partner is and follows it.
    await r.runUntil(() => {
      const q = r.last().positions;
      r.pullMove(q[3 * j], q[3 * j + 1], q[3 * j + 2]);
      return r.director.challengeGame?.isLatched(contact) === true;
    }, 600);
    r.pullEnd();
    const types = new Set(r.sentSince(mark).map((c) => c.type));
    expect([...types].sort()).toEqual(['pull', 'release', 'setContactStrength']);
    const set = r.sentSince(mark).filter((c) => c.type === 'setContactStrength');
    // One contact per drag on Trp-cage, and it is one of residue i's.
    expect(set.length).toBe(1);
    expect(set[0]).toEqual({ type: 'setContactStrength', contact, strength: CHALLENGE.latched });
    expect(strengths(r)[contact]).toBe(CHALLENGE.latched);

    // It holds after the hand is gone.
    let formed = 0;
    let seen = 0;
    const until = r.now() + 5000;
    await r.runUntil(() => {
      seen++;
      if (contactFormed(r.last().contactBits, contact)) formed++;
      return r.now() >= until;
    });
    expect(formed / seen).toBeGreaterThan(0.8);
    expect(r.director.challengeGame?.isLatched(contact)).toBe(true);
    expect(r.director.guides.count).toBe(3);
    expect(Array.from(r.director.guides.contacts.slice(0, 3))).not.toContain(contact);
  });

  it('nobody playing: no win in 90 s, the score stays far from 90 %', async () => {
    const r = await started();
    let top = 0;
    await r.runUntil(() => {
      top = Math.max(top, r.director.challengeGame?.score ?? 0);
      return r.state().challenge.won || r.state().challenge.elapsedMs > 90_000;
    }, 10_000);
    expect(r.state().challenge.won).toBe(false);
    expect(r.state().phase).toBe('challenge');
    expect(top).toBeLessThan(0.75);
    expect(r.wins).toEqual([]);
    expect(r.director.challengeGame?.latchedCount).toBe(0);
  });

  it('nobody playing, the three other proteins: no win in 30 s each', async () => {
    for (const id of ['1YRF', '1PGB', '1UBQ']) {
      const result = await playGame(id, 'noinput', 1, 30, {});
      expect(result.won, id).toBe(false);
      expect(result.maxScore, id).toBeLessThan(0.6);
    }
  });

  it('a newcomer (the bot of challengeExperiment.ts) wins Trp-cage within four minutes', async () => {
    for (const seed of [1, 2, 3]) {
      const result = await playGame('1L2Y', 'bot', seed, 240, {});
      expect(result.won, `seed ${seed}`).toBe(true);
      expect(result.seconds).toBeGreaterThan(20);
      expect(result.maxLatched).toBeGreaterThan(8);
    }
  });
});

describe('challenge: the hand on a long chain', () => {
  it('protein G and ubiquitin are played with an anchor at the simulation\'s own friction; outside the game they are not', async () => {
    const r = make({ proteinId: '1PGB' });
    r.director.start();
    await r.runUntil(() => r.models.length === 1 && r.hasSnapshot(), 5000);
    expect(r.director.pullFollows).toBe(true);
    expect(r.director.pullFriction).toBe(PULL_FRICTION);
    r.director.startChallenge();
    expect(r.models[0].n).toBeGreaterThanOrEqual(CHALLENGE.anchorFromResidues);
    expect(r.director.pullFollows).toBe(false);
    expect(r.director.pullFriction).toBe(CHALLENGE.anchorFriction);
    expect(r.director.pullFriction).toBe(r.models[0].calibration.friction);

    // The anchor stays put: with the pointer still, the target is not sent again although the chain moves.
    await r.runFor(500);
    const v = r.view();
    r.grab(10, v[30] + 3, v[31], v[32]);
    await r.runFor(300);
    const mark = r.worker.sent.length;
    await r.runFor(1500);
    // (With a spring end that follows the picture it would be sent with each of the 90 snapshots. Here only when the
    // warm chain moves the bead so far that the limit of the spring's reach moves the end.)
    expect(r.sentSince(mark).filter((c) => c.type === 'pull').length).toBeLessThan(30);
    r.letGo();
    r.director.stopChallenge();
    expect(r.director.pullFollows).toBe(true);
  });
});

describe('challenge: winning and stopping', () => {
  it('is won at 90 % held for a moment; the time is recorded, the contacts become normal again and the chain is cooled', async () => {
    const r = await started();
    await r.runUntil(() => r.state().challenge.elapsedMs > 2000);
    const before = r.worker.sent.length;
    const fed = feedUntilWon(r);
    expect(r.state().challenge.won).toBe(true);
    expect(fed).toBeGreaterThan(20);
    expect(r.state().phase).toBe('won');
    expect(r.wins).toHaveLength(1);
    expect(r.wins[0][0]).toBe('1L2Y');
    expect(r.wins[0][1]).toBeGreaterThan(2000);
    expect(r.state().challenge.elapsedMs).toBe(r.wins[0][1]);
    expect(r.state().challenge.best['1L2Y']).toBe(r.wins[0][1]);
    // The bar shows the score that won, and stays there.
    expect(r.state().challenge.score).toBeGreaterThanOrEqual(CHALLENGE.winQ);
    const wonScore = r.state().challenge.score;
    expect(r.sentSince(before)).toEqual([{ type: 'resetContacts' }, { type: 'setTemperature', temperature: 0.3 }]);
    expect(r.director.guides.count).toBe(0);
    // The clock has stopped.
    const frozen = r.state().challenge.elapsedMs;
    r.worker.env.idle(500);
    r.director.onSnapshot(foldedLike(r));
    await r.runFor(1000);
    expect(r.state().challenge.elapsedMs).toBe(frozen);
    expect(r.state().challenge.score).toBe(wonScore);
    expect(r.state().phase).toBe('won');
  });

  it('a won game that is left alone ends by itself after the idle period, as if "Done" had been pressed', async () => {
    const r = createRig({ proteinId: '1L2Y' }, { idleMs: 4000 });
    rigs.push(r);
    r.director.start();
    await r.runUntil(() => r.models.length === 1 && r.director.currentActivity === 'rest', 60_000);
    r.director.startChallenge();
    touch(r);
    await r.runUntil(() => r.state().challenge.elapsedMs > 500);
    feedUntilWon(r);
    expect(r.state().phase).toBe('won');
    // Looking at the result counts as being there.
    await r.runFor(3000);
    r.director.onActivity();
    await r.runFor(3000);
    expect(r.state().challenge.active).toBe(true);
    await r.runUntil(() => !r.state().challenge.active, 2000);
    expect(r.director.challengeGame).toBeNull();
    expect(r.director.currentActivity).not.toBe('challenge');
    expect(r.state().challenge.best['1L2Y']).toBe(r.wins[0][1]);
  });

  it('keeps the best time per protein: a slower win does not replace it, a faster one does', async () => {
    const r = await started();
    await r.runUntil(() => r.state().challenge.elapsedMs > 3000);
    feedUntilWon(r);
    const first = r.wins[0][1];
    r.director.stopChallenge();

    r.director.startChallenge();
    touch(r);
    await r.runUntil(() => r.state().challenge.elapsedMs > 6000);
    feedUntilWon(r);
    expect(r.wins[1][1]).toBeGreaterThan(first);
    expect(r.state().challenge.best['1L2Y']).toBe(first);
    r.director.stopChallenge();

    r.director.startChallenge();
    touch(r);
    await r.runUntil(() => r.state().challenge.elapsedMs > 500);
    feedUntilWon(r);
    expect(r.wins[2][1]).toBeLessThan(first);
    expect(r.state().challenge.best['1L2Y']).toBe(r.wins[2][1]);
  });

  it('stopping gives the chain its normal contacts, speed and fold run back', async () => {
    const r = await started('1YRF');
    await r.runUntil(() => r.state().challenge.elapsedMs > 1500);
    r.director.onPullStart(4);
    const mark = r.worker.sent.length;
    r.director.stopChallenge();
    expect(r.sentSince(mark)).toEqual([{ type: 'resetContacts' }, { type: 'setSpeed', stepsPerSecond: 2400 }, { type: 'fold', fromCurrent: true }]);
    expect(r.state().challenge.active).toBe(false);
    expect(r.state().phase).toBe('folding');
    expect(r.director.guides.count).toBe(0);
    expect(r.director.challengeGame).toBeNull();
    expect(r.director.pullStiffness).toBe(DIRECTOR.pullStiffness);
    // Outside the game a held bead is in thicker surroundings and the spring's end follows the picture.
    expect(r.director.pullFriction).toBe(PULL_FRICTION);
    expect(r.director.pullFollows).toBe(true);
    expect(strengths(r)).toEqual(new Array(52).fill(1));
    r.director.onPullEnd();
    await r.runUntil(() => r.director.currentActivity === 'rest' && r.state().phase === 'folded', 60_000);
    expect(r.last().q).toBeGreaterThan(0.9);
    expect(r.last().temperature).toBeCloseTo(0.4, 6);
    // Stopping twice, or when no game is on, does nothing.
    const again = r.worker.sent.length;
    r.director.stopChallenge();
    expect(r.worker.sent.length).toBe(again);
  });

  it('choosing another protein ends the game', async () => {
    const r = await started();
    await r.runUntil(() => r.state().challenge.elapsedMs > 500);
    r.director.chooseProtein('1YRF');
    expect(r.state().challenge.active).toBe(false);
    expect(r.director.guides.count).toBe(0);
    await r.runUntil(() => r.models.length === 2 && r.state().phase === 'folding');
    // Villin's normal speed again (not the game's), then the slow opening of its fold run.
    expect(r.worker.sent.filter((c) => c.type === 'setSpeed').slice(-2)).toEqual([
      { type: 'setSpeed', stepsPerSecond: 2400 },
      { type: 'setSpeed', stepsPerSecond: 480 },
    ]);
    await r.runUntil(() => r.director.currentActivity === 'rest', 60_000);
    expect(strengths(r)).toEqual(new Array(52).fill(1));
  });
});
