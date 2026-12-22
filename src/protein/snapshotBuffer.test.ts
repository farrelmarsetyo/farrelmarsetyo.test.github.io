import { describe, expect, it } from 'vitest';
import { SnapshotBuffer } from './snapshotBuffer';

function snap(n: number, value: number, nat = 0.5): { n: number; positions: Float32Array; nativeness: Float32Array } {
  return { n, positions: new Float32Array(3 * n).fill(value), nativeness: new Float32Array(n).fill(nat) };
}
const ZERO = [0, 0, 0];

describe('SnapshotBuffer', () => {
  it('shows the first snapshot at once', () => {
    const b = new SnapshotBuffer();
    b.resize(4);
    expect(b.hasData).toBe(false);
    expect(b.push(snap(4, 2), ZERO, 1000, false)).toBe(true);
    expect(b.hasData).toBe(true);
    expect(b.sample(1000)).toBe(1);
    expect(Array.from(b.positions)).toEqual(new Array(12).fill(2));
    expect(b.settled).toBe(true);
  });

  it('blends linearly from the previous to the new snapshot over one interval, then holds', () => {
    const b = new SnapshotBuffer();
    b.resize(2);
    b.push(snap(2, 0, 0), ZERO, 0, false);
    b.push(snap(2, 10, 1), ZERO, 1000 / 60, false);
    const t = 1000 / 60;
    expect(b.sample(t)).toBe(0);
    expect(b.positions[0]).toBeCloseTo(0, 5);
    expect(b.settled).toBe(false);
    const a = b.sample(t + 1000 / 120);
    expect(a).toBeCloseTo(0.5, 5);
    expect(b.positions[3]).toBeCloseTo(5, 4);
    expect(b.nativeness[1]).toBeCloseTo(0.5, 5);
    expect(b.sample(t + 500)).toBe(1);
    expect(b.positions[5]).toBe(10);
    expect(b.settled).toBe(true);
    // Never beyond the newest snapshot: no extrapolation.
    expect(b.sample(t + 5000)).toBe(1);
    expect(b.positions[5]).toBe(10);
  });

  it('starts the next blend from what is on screen, so a snapshot that arrives early causes no jump', () => {
    const b = new SnapshotBuffer();
    b.resize(1);
    b.push(snap(1, 0), ZERO, 0, false);
    b.push(snap(1, 10), ZERO, 16, false);
    b.sample(24); // half way: 5 on screen (interval ~16)
    const shown = b.positions[0];
    expect(shown).toBeGreaterThan(3);
    expect(shown).toBeLessThan(7);
    b.push(snap(1, 20), ZERO, 24, false);
    b.sample(24);
    expect(b.positions[0]).toBeCloseTo(shown, 5);
    b.sample(24 + 100);
    expect(b.positions[0]).toBe(20);
  });

  it('subtracts the origin given with each snapshot', () => {
    const b = new SnapshotBuffer();
    b.resize(1);
    b.push({ n: 1, positions: new Float32Array([5, 6, 7]), nativeness: new Float32Array([1]) }, [1, 2, 3], 0, false);
    expect(Array.from(b.positions)).toEqual([4, 4, 4]);
    // The engine recentred: positions and origin jump together, the picture does not.
    b.push({ n: 1, positions: new Float32Array([105, 106, 107]), nativeness: new Float32Array([1]) }, [101, 102, 103], 16, false);
    b.sample(20);
    expect(Array.from(b.positions)).toEqual([4, 4, 4]);
  });

  it('a fresh chain is shown at once, not blended from the old one', () => {
    const b = new SnapshotBuffer();
    b.resize(1);
    b.push(snap(1, 0), ZERO, 0, false);
    b.push(snap(1, 50), ZERO, 16, true);
    expect(b.sample(16)).toBe(1);
    expect(b.positions[0]).toBe(50);
  });

  it('refuses broken snapshots and keeps the last good state', () => {
    const b = new SnapshotBuffer();
    b.resize(2);
    b.push(snap(2, 1), ZERO, 0, false);
    const version = b.version;
    const bad = snap(2, 1);
    bad.positions[4] = NaN;
    expect(b.push(bad, ZERO, 16, false)).toBe(false);
    const inf = snap(2, 1);
    inf.positions[0] = Infinity;
    expect(b.push(inf, ZERO, 16, false)).toBe(false);
    const huge = snap(2, 1e9);
    expect(b.push(huge, ZERO, 16, false)).toBe(false);
    const badNat = snap(2, 1);
    badNat.nativeness[1] = NaN;
    expect(b.push(badNat, ZERO, 16, false)).toBe(false);
    expect(b.push(snap(3, 1), ZERO, 16, false)).toBe(false);
    expect(b.push(snap(2, 1), [NaN, 0, 0], 16, false)).toBe(false);
    expect(b.push({ n: 2, positions: new Float32Array(5), nativeness: new Float32Array(2) }, ZERO, 16, false)).toBe(false);
    expect(b.refused).toBe(7);
    expect(b.version).toBe(version);
    b.sample(100);
    for (const v of b.positions) expect(v).toBe(1);
  });

  it('clamps nativeness to 0..1 and never outputs a non-finite number', () => {
    const b = new SnapshotBuffer();
    b.resize(2);
    b.push({ n: 2, positions: new Float32Array(6), nativeness: new Float32Array([-2, 9]) }, ZERO, 0, false);
    expect(Array.from(b.nativeness)).toEqual([0, 1]);
    b.push(snap(2, 3), ZERO, 0, false); // same timestamp: zero gap
    for (const t of [0, 0, -5, NaN, 1e12]) {
      b.sample(t);
      for (const v of b.positions) expect(Number.isFinite(v)).toBe(true);
    }
  });

  it('does not turn a long gap into a slow glide', () => {
    const b = new SnapshotBuffer();
    b.resize(1);
    b.push(snap(1, 0), ZERO, 0, false);
    b.push(snap(1, 1), ZERO, 60_000, false); // tab was hidden for a minute
    b.push(snap(1, 2), ZERO, 60_016, false);
    expect(b.sample(60_016 + 101)).toBe(1);
  });
});
