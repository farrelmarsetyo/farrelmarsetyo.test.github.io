/**
 * The rules of "Fold it yourself" on their own: made-up snapshots go in, and
 * the only thing that comes out is contact strengths and guide lines.
 */
import { describe, expect, it } from 'vitest';
import { loadBundledModel } from '../../simulation/data';
import { recommendedStepsPerSecond } from '../../simulation/worker';
import type { GuideList, LoadedModel, Snapshot } from '../contracts';
import { MAX_GUIDES } from '../contracts';
import { CHALLENGE, ChallengeGame } from './challengeRules';

async function loaded(id: string): Promise<LoadedModel> {
  const m = await loadBundledModel(id);
  return {
    id: m.id,
    name: m.name,
    n: m.n,
    sequence: m.sequence,
    resSeq: m.resSeq,
    ss: m.ss,
    native: Float32Array.from(m.native),
    contacts: Uint16Array.from(m.contacts),
    nContacts: m.contacts.length / 2,
    calibration: m.calibration,
    source: m.source,
    recommendedStepsPerSecond: recommendedStepsPerSecond(m),
  };
}

interface Bench {
  model: LoadedModel;
  game: ChallengeGame;
  guides: GuideList;
  /** Every strength the game set: [contact, strength]. */
  sent: [number, number][];
  /** Feed snapshots of the native structure scaled by `scale` (1 = every contact formed, 3 = none) for `ms`, reporting `q`. */
  feed(scale: number, ms: number, q?: number): void;
  residuesOf(contact: number): [number, number];
}

async function bench(id = '1L2Y'): Promise<Bench> {
  const model = await loaded(id);
  const guides: GuideList = { contacts: new Uint16Array(MAX_GUIDES), count: 0 };
  const sent: [number, number][] = [];
  const game = new ChallengeGame(model, CHALLENGE, { setContactStrength: (c, s) => sent.push([c, s]) }, guides);
  let steps = 0;
  const perTick = Math.round(game.stepsPerSecond / 60);
  return {
    model,
    game,
    guides,
    sent,
    feed(scale, ms, q = 0.3) {
      const positions = model.native.map((v) => v * scale);
      const bits = new Uint8Array((model.nContacts + 7) >> 3);
      // Scaling the native structure scales every contact distance alike: formed below 1.2 times native.
      if (scale < 1.2) bits.fill(255);
      for (let t = 0; t < ms; t += 1000 / 60) {
        steps += perTick;
        game.update({ positions, contactBits: bits, nContacts: model.nContacts, n: model.n, q, steps } as Snapshot, 1000 / 60);
      }
    },
    residuesOf: (c) => [model.contacts[2 * c], model.contacts[2 * c + 1]],
  };
}

describe('challenge rules: start', () => {
  it('is warm (0.8 of melting), weak everywhere, and runs at a hand-paced speed', async () => {
    const speeds: number[] = [];
    for (const id of ['1L2Y', '1YRF', '1PGB', '1UBQ']) {
      const b = await bench(id);
      expect(b.game.temperature).toBeCloseTo(0.8 * b.model.calibration.tMelt, 12);
      expect(b.game.temperature).toBeLessThan(b.model.calibration.tMelt);
      expect(b.game.initialStrengths()).toEqual(new Array(b.model.nContacts).fill(CHALLENGE.weak));
      expect(b.game.stepsPerSecond).toBeLessThanOrEqual(b.model.recommendedStepsPerSecond);
      speeds.push(b.game.stepsPerSecond);
    }
    expect(speeds).toEqual([1200, 2100, 3360, 4560]);
  });

  it('one drag can latch a twentieth of the contacts: 1, 3, 6 and 8', async () => {
    const per: number[] = [];
    for (const id of ['1L2Y', '1YRF', '1PGB', '1UBQ']) per.push((await bench(id)).game.latchesPerDrag);
    expect(per).toEqual([1, 3, 6, 8]);
  });
});

describe('challenge rules: latching', () => {
  it('nothing latches by itself, however long the contacts stay formed', async () => {
    const b = await bench();
    b.feed(1, 60_000);
    expect(b.sent).toEqual([]);
    expect(b.game.latchedCount).toBe(0);
  });

  it('a contact of the residue being dragged latches once it has been held formed for a moment; one per drag on Trp-cage', async () => {
    const b = await bench();
    b.feed(3, 500);
    b.game.onPullStart(5);
    // Formed, but only just: not yet.
    b.feed(1, 100);
    expect(b.sent).toEqual([]);
    b.feed(1, 600);
    expect(b.sent.length).toBe(1);
    const [contact, strength] = b.sent[0];
    expect(strength).toBe(CHALLENGE.latched);
    expect(b.residuesOf(contact)).toContain(5);
    expect(b.game.isLatched(contact)).toBe(true);
    // Residue 5 has seven contacts and all are formed, but this drag has had its one.
    b.feed(1, 3000);
    expect(b.sent.length).toBe(1);
    b.game.onPullEnd();
    b.feed(1, 3000);
    expect(b.sent.length).toBe(1);

    // The next drag latches the next one, and never a contact of some other residue.
    b.game.onPullStart(5);
    b.feed(1, 700);
    expect(b.sent.length).toBe(2);
    expect(b.sent[1][0]).not.toBe(contact);
    expect(b.residuesOf(b.sent[1][0])).toContain(5);
    expect(b.game.latchedCount).toBe(2);
  });

  it('still latches just after letting go, but not later', async () => {
    const b = await bench();
    b.game.onPullStart(13);
    b.feed(1, 200);
    expect(b.sent).toEqual([]);
    b.game.onPullEnd();
    // Let go a little early: it still clicks (within graceMs).
    b.feed(1, 200);
    expect(b.sent.length).toBe(1);

    const c = await bench();
    c.game.onPullStart(13);
    c.feed(3, 500);
    c.game.onPullEnd();
    c.feed(3, CHALLENGE.graceMs + 100);
    c.feed(1, 5000);
    expect(c.sent).toEqual([]);
  });

  it('a contact that only flickers (formed half the time) does not latch', async () => {
    const b = await bench();
    b.game.onPullStart(5);
    for (let k = 0; k < 300; k++) {
      b.feed(1, 16);
      b.feed(3, 16);
    }
    expect(b.sent).toEqual([]);
  });

  it('a latched contact that is pulled apart goes back to weak; a brief stretch is forgiven', async () => {
    const b = await bench();
    b.game.onPullStart(5);
    b.feed(1, 1000);
    b.game.onPullEnd();
    const contact = b.sent[0][0];
    b.feed(1.7, CHALLENGE.unlatchMs - 100);
    b.feed(1, 500);
    expect(b.sent.length).toBe(1);
    // Stretched, but within what a held contact does when it breathes.
    b.feed(1.5, 5000);
    expect(b.sent.length).toBe(1);
    b.feed(1.7, CHALLENGE.unlatchMs + 100);
    expect(b.sent).toEqual([
      [contact, CHALLENGE.latched],
      [contact, CHALLENGE.weak],
    ]);
    expect(b.game.isLatched(contact)).toBe(false);
    expect(b.game.latchedCount).toBe(0);
  });
});

describe('challenge rules: guide lines', () => {
  function shown(b: Bench): number[] {
    return Array.from(b.guides.contacts.slice(0, b.guides.count));
  }

  it('suggests three different unmade contacts and keeps them while nothing changes', async () => {
    const b = await bench('1PGB');
    b.feed(3, 100);
    const first = shown(b);
    expect(first.length).toBe(CHALLENGE.guides);
    expect(new Set(first).size).toBe(3);
    // Not three versions of the same suggestion.
    for (let x = 0; x < 3; x++) {
      for (let y = x + 1; y < 3; y++) {
        const [i, j] = b.residuesOf(first[x]);
        const [k, l] = b.residuesOf(first[y]);
        expect(Math.abs(i - k) <= 2 && Math.abs(j - l) <= 2).toBe(false);
      }
    }
    // For most of guideMaxMs (10 s) nothing changes ...
    for (let k = 0; k < 30; k++) {
      b.feed(3, 250);
      expect(shown(b)).toEqual(first);
    }
    // ... then they make room for others, and are not shown again straight away.
    b.feed(3, 3000);
    const second = shown(b);
    expect(second.length).toBe(3);
    for (const c of second) expect(first).not.toContain(c);
  });

  it('a guide goes when its contact is latched, and the others stay', async () => {
    const b = await bench();
    b.feed(3, 200);
    const first = shown(b);
    const [i] = b.residuesOf(first[0]);
    b.game.onPullStart(i);
    b.feed(1, 100);
    b.feed(3, 100);
    // Nothing held long enough yet: unchanged.
    expect(shown(b)).toEqual(first);
    b.feed(1, 600);
    b.game.onPullEnd();
    const latched = b.sent[0][0];
    b.feed(3, 100);
    const after = shown(b);
    expect(after.length).toBe(3);
    expect(after).not.toContain(latched);
  });

  it('prefers the contacts that are closest to forming', async () => {
    const b = await bench('1UBQ');
    // A chain stretched evenly: contacts of residues that are near along the chain are nearest to forming.
    const n = b.model.n;
    const positions = new Float32Array(3 * n);
    for (let r = 0; r < n; r++) positions[3 * r] = 3.8 * r;
    b.game.update({ positions, contactBits: new Uint8Array(20), nContacts: b.model.nContacts, n, q: 0, steps: 100 } as Snapshot, 16);
    for (const c of shown(b)) {
      const [i, j] = b.residuesOf(c);
      expect(j - i).toBeLessThanOrEqual(8);
    }
  });

  it('shows none once the game is won', async () => {
    const b = await bench();
    b.feed(3, 200);
    expect(b.guides.count).toBe(3);
    b.feed(1, 3000, 0.95);
    expect(b.game.won).toBe(true);
    expect(b.guides.count).toBe(0);
  });
});

describe('challenge rules: winning', () => {
  it('needs 90 % for a moment, not in one lucky snapshot', async () => {
    const b = await bench();
    b.feed(3, 1000, 0.5);
    b.feed(3, 17, 1);
    b.feed(3, 34, 1);
    expect(b.game.won).toBe(false);
    b.feed(3, 2000, 0.5);
    expect(b.game.score).toBeCloseTo(0.5, 1);
    b.feed(3, 2000, 0.89);
    expect(b.game.won).toBe(false);
    b.feed(3, 2000, 0.92);
    expect(b.game.won).toBe(true);
  });
});
