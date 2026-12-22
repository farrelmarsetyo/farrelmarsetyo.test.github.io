/**
 * snapshotBuffer.ts: smooth motion between the simulation's snapshots.
 * Farrel: you do not need to open this folder.
 *
 * The worker sends about 60 snapshots a second; the screen may refresh at 60,
 * 90 or 120 Hz and never exactly in step. This keeps the two latest states
 * ("from" and "to") and, every frame, blends between them by how much of one
 * snapshot interval has gone by since "to" arrived. When a snapshot arrives,
 * "from" becomes what is on screen at that moment, so the motion never jumps.
 * Only ever a straight blend between two real simulation states: nothing is
 * extrapolated or invented.
 *
 * Positions are stored with their snapshot's origin already subtracted and
 * turned by their snapshot's own rotation B (see viewFrame.ts), which takes the
 * chain's tumbling out before the blend. A snapshot with a missing, wrong
 * sized or non-finite array is refused and the last good state stays.
 *
 * Pure arithmetic, tested in Node. Nothing is allocated after resize().
 */

/** The parts of a snapshot the buffer reads. */
export interface SnapshotLike {
  n: number;
  positions: ArrayLike<number>;
  nativeness: ArrayLike<number>;
}

/** Positions further than this from the origin (Å) are treated as broken data. */
const MAX_COORDINATE = 1e5;
/** Blend time limits, ms: a hidden tab or a paused worker must not turn one step into a slow glide. */
const MIN_INTERVAL_MS = 4;
const MAX_INTERVAL_MS = 100;
const DEFAULT_INTERVAL_MS = 1000 / 60;

export class SnapshotBuffer {
  /** Blended positions, origin subtracted, buffer frame (engine axes turned by B), Å, length 3n. */
  positions = new Float32Array(0);
  /** Blended per-residue nativeness, 0..1, length n. */
  nativeness = new Float32Array(0);
  /** Counts accepted snapshots. */
  version = 0;
  /** Counts refused snapshots (should stay 0). */
  refused = 0;

  private n = 0;
  private fromPositions = new Float32Array(0);
  private toPositions = new Float32Array(0);
  private fromNativeness = new Float32Array(0);
  private toNativeness = new Float32Array(0);
  private arrivedAt = 0;
  private interval = DEFAULT_INTERVAL_MS;
  private filled = false;
  private alpha = 1;

  /** Make room for a protein of n residues and forget everything. */
  resize(n: number): void {
    this.n = n;
    this.positions = new Float32Array(3 * n);
    this.nativeness = new Float32Array(n);
    this.fromPositions = new Float32Array(3 * n);
    this.toPositions = new Float32Array(3 * n);
    this.fromNativeness = new Float32Array(n);
    this.toNativeness = new Float32Array(n);
    this.filled = false;
    this.alpha = 1;
    this.interval = DEFAULT_INTERVAL_MS;
  }

  /** True once at least one good snapshot has arrived since resize(). */
  get hasData(): boolean {
    return this.filled;
  }

  /** True when the last sample() had reached the newest snapshot (nothing left to blend). */
  get settled(): boolean {
    return this.alpha >= 1;
  }

  /**
   * Take a new snapshot. `origin` (length 3, engine frame) is subtracted from
   * its positions, which are then turned by `rotation` (row-major 3×3; left out
   * = not turned). `fresh` = this is a new chain (protein change, reset): show
   * it at once instead of blending from the old one.
   * Returns false, changing nothing, if the snapshot cannot be used.
   */
  push(snapshot: SnapshotLike, origin: ArrayLike<number>, nowMs: number, fresh: boolean, rotation?: ArrayLike<number>): boolean {
    const n = this.n;
    const p = snapshot.positions;
    const nat = snapshot.nativeness;
    if (n === 0 || snapshot.n !== n || !p || !nat || p.length !== 3 * n || nat.length !== n) {
      this.refused++;
      return false;
    }
    const ox = origin[0];
    const oy = origin[1];
    const oz = origin[2];
    if (!Number.isFinite(ox) || !Number.isFinite(oy) || !Number.isFinite(oz)) {
      this.refused++;
      return false;
    }
    for (let i = 0; i < 3 * n; i++) {
      const v = p[i];
      // Also false for NaN.
      if (!(v > -MAX_COORDINATE && v < MAX_COORDINATE)) {
        this.refused++;
        return false;
      }
    }
    for (let i = 0; i < n; i++) {
      if (!Number.isFinite(nat[i])) {
        this.refused++;
        return false;
      }
    }
    if (rotation !== undefined) {
      for (let k = 0; k < 9; k++) {
        if (!Number.isFinite(rotation[k])) {
          this.refused++;
          return false;
        }
      }
    }

    const first = !this.filled || fresh;
    if (!first) {
      // What is on screen now becomes the start of the next blend.
      this.sample(nowMs);
      this.fromPositions.set(this.positions);
      this.fromNativeness.set(this.nativeness);
      const gap = nowMs - this.arrivedAt;
      if (gap > 0) {
        const clamped = gap < MIN_INTERVAL_MS ? MIN_INTERVAL_MS : gap > MAX_INTERVAL_MS ? MAX_INTERVAL_MS : gap;
        this.interval += 0.2 * (clamped - this.interval);
      }
    }
    const to = this.toPositions;
    if (rotation === undefined) {
      for (let i = 0; i < 3 * n; i += 3) {
        to[i] = p[i] - ox;
        to[i + 1] = p[i + 1] - oy;
        to[i + 2] = p[i + 2] - oz;
      }
    } else {
      const r0 = rotation[0];
      const r1 = rotation[1];
      const r2 = rotation[2];
      const r3 = rotation[3];
      const r4 = rotation[4];
      const r5 = rotation[5];
      const r6 = rotation[6];
      const r7 = rotation[7];
      const r8 = rotation[8];
      for (let i = 0; i < 3 * n; i += 3) {
        const x = p[i] - ox;
        const y = p[i + 1] - oy;
        const z = p[i + 2] - oz;
        to[i] = r0 * x + r1 * y + r2 * z;
        to[i + 1] = r3 * x + r4 * y + r5 * z;
        to[i + 2] = r6 * x + r7 * y + r8 * z;
      }
    }
    const toNat = this.toNativeness;
    for (let i = 0; i < n; i++) {
      const v = nat[i];
      toNat[i] = v < 0 ? 0 : v > 1 ? 1 : v;
    }
    if (first) {
      this.fromPositions.set(to);
      this.fromNativeness.set(toNat);
      this.positions.set(to);
      this.nativeness.set(toNat);
      this.alpha = 1;
    } else {
      this.alpha = 0;
    }
    this.arrivedAt = nowMs;
    this.filled = true;
    this.version++;
    return true;
  }

  /**
   * Blend for the frame drawn at nowMs; the result is in `positions` and
   * `nativeness`. Returns the blend factor 0..1 (1 = the newest snapshot).
   */
  sample(nowMs: number): number {
    // Already showing the newest snapshot: it stays, whatever the clock says.
    if (!this.filled || this.alpha >= 1) return 1;
    let a = (nowMs - this.arrivedAt) / this.interval;
    if (!(a > 0)) a = 0;
    else if (a > 1) a = 1;
    this.alpha = a;
    const b = 1 - a;
    const from = this.fromPositions;
    const to = this.toPositions;
    const out = this.positions;
    for (let i = 0; i < out.length; i++) out[i] = b * from[i] + a * to[i];
    const fromNat = this.fromNativeness;
    const toNat = this.toNativeness;
    const outNat = this.nativeness;
    for (let i = 0; i < outNat.length; i++) outNat[i] = b * fromNat[i] + a * toNat[i];
    return a;
  }
}
