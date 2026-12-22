import { describe, expect, it } from 'vitest';
import {
  NativenessMap,
  applySuperposition,
  createSuperposition,
  fractionNativeContacts,
  radiusOfGyration,
  rmsdAfterSuperposition,
  superpose,
} from './observables';
import { Rng } from './rng';
import { makeHelixHairpin, makeRandomCompact } from './synthetic';

/** Rotation matrix (row-major) from a random unit quaternion: uniformly random proper rotation. */
function randomRotation(rng: Rng): number[] {
  let q0 = rng.gaussian();
  let q1 = rng.gaussian();
  let q2 = rng.gaussian();
  let q3 = rng.gaussian();
  const nrm = Math.hypot(q0, q1, q2, q3);
  q0 /= nrm;
  q1 /= nrm;
  q2 /= nrm;
  q3 /= nrm;
  return [
    1 - 2 * (q2 * q2 + q3 * q3),
    2 * (q1 * q2 - q0 * q3),
    2 * (q1 * q3 + q0 * q2),
    2 * (q1 * q2 + q0 * q3),
    1 - 2 * (q1 * q1 + q3 * q3),
    2 * (q2 * q3 - q0 * q1),
    2 * (q1 * q3 - q0 * q2),
    2 * (q2 * q3 + q0 * q1),
    1 - 2 * (q1 * q1 + q2 * q2),
  ];
}

function transform(x: ArrayLike<number>, R: ArrayLike<number>, t: number[]): Float64Array {
  const out = new Float64Array(x.length);
  for (let a = 0; a < x.length; a += 3) {
    out[a] = R[0] * x[a] + R[1] * x[a + 1] + R[2] * x[a + 2] + t[0];
    out[a + 1] = R[3] * x[a] + R[4] * x[a + 1] + R[5] * x[a + 2] + t[1];
    out[a + 2] = R[6] * x[a] + R[7] * x[a + 1] + R[8] * x[a + 2] + t[2];
  }
  return out;
}

function det3(R: ArrayLike<number>): number {
  return (
    R[0] * (R[4] * R[8] - R[5] * R[7]) - R[1] * (R[3] * R[8] - R[5] * R[6]) + R[2] * (R[3] * R[7] - R[4] * R[6])
  );
}

function expectProperRotation(R: ArrayLike<number>): void {
  expect(det3(R)).toBeCloseTo(1, 10);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const dot = R[3 * i] * R[3 * j] + R[3 * i + 1] * R[3 * j + 1] + R[3 * i + 2] * R[3 * j + 2];
      expect(dot).toBeCloseTo(i === j ? 1 : 0, 10);
    }
  }
}

function plainRmsd(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let s = 0;
  for (let k = 0; k < a.length; k++) s += (a[k] - b[k]) ** 2;
  return Math.sqrt(s / (a.length / 3));
}

function mirrorX(x: ArrayLike<number>): Float64Array {
  const out = Float64Array.from(x);
  for (let a = 0; a < out.length; a += 3) out[a] = -out[a];
  return out;
}

describe('superposition and RMSD', () => {
  const models = [makeHelixHairpin(36), makeRandomCompact(60, 5)];

  it('RMSD is 0 for a rotated and translated copy, and the returned motion undoes the transform', () => {
    const rng = new Rng(4);
    const sup = createSuperposition();
    for (const model of models) {
      for (let trial = 0; trial < 50; trial++) {
        const R = randomRotation(rng);
        const t = [rng.uniform(-50, 50), rng.uniform(-50, 50), rng.uniform(-50, 50)];
        const moved = transform(model.native, R, t);
        const rmsd = superpose(moved, model.native, model.n, sup);
        expect(rmsd).toBeLessThan(1e-6);
        expectProperRotation(sup.rotation);
        // The recovered rotation is the inverse (= transpose) of the one applied.
        for (let i = 0; i < 3; i++) {
          for (let j = 0; j < 3; j++) expect(sup.rotation[3 * i + j]).toBeCloseTo(R[3 * j + i], 8);
        }
        const back = new Float64Array(moved.length);
        applySuperposition(moved, model.n, sup, back);
        expect(plainRmsd(back, model.native)).toBeLessThan(1e-6);
      }
    }
  });

  it('RMSD is clearly > 0 for the mirror image: reflections are never used', () => {
    const rng = new Rng(6);
    const sup = createSuperposition();
    for (const model of models) {
      const mirrored = mirrorX(model.native);
      const rmsd = superpose(mirrored, model.native, model.n, sup);
      expectProperRotation(sup.rotation);
      expect(rmsd).toBeGreaterThan(2);
      // Also after an arbitrary rotation of the mirror image.
      const moved = transform(mirrored, randomRotation(rng), [3, -4, 5]);
      expect(superpose(moved, model.native, model.n, sup)).toBeCloseTo(rmsd, 6);
      expectProperRotation(sup.rotation);
      // Sanity: an improper superposition WOULD give zero, so the test has teeth.
      expect(rmsdAfterSuperposition(mirrorX(mirrored), model.native, model.n)).toBeLessThan(1e-6);
    }
  });

  it('finds the optimum for noisy structures: stationary, and no nearby rotation does better', () => {
    const rng = new Rng(9);
    const sup = createSuperposition();
    const model = models[1];
    const n = model.n;
    for (let trial = 0; trial < 20; trial++) {
      const noisy = transform(model.native, randomRotation(rng), [10, 20, -30]);
      for (let k = 0; k < noisy.length; k++) noisy[k] += 1.5 * rng.gaussian();
      const best = superpose(noisy, model.native, n, sup);
      expect(best).toBeGreaterThan(1);
      expect(best).toBeLessThan(4);
      const aligned = new Float64Array(noisy.length);
      applySuperposition(noisy, n, sup, aligned);
      // The RMSD it reports is the RMSD you actually get by applying the motion.
      expect(plainRmsd(aligned, model.native)).toBeCloseTo(best, 8);
      // Stationarity: Σ aligned_i × native_i (the net "torque") vanishes, and
      // the centroids coincide.
      let tx = 0;
      let ty = 0;
      let tz = 0;
      let cx = 0;
      for (let a = 0; a < aligned.length; a += 3) {
        tx += aligned[a + 1] * model.native[a + 2] - aligned[a + 2] * model.native[a + 1];
        ty += aligned[a + 2] * model.native[a] - aligned[a] * model.native[a + 2];
        tz += aligned[a] * model.native[a + 1] - aligned[a + 1] * model.native[a];
        cx += aligned[a] - model.native[a];
      }
      expect(Math.hypot(tx, ty, tz) / n).toBeLessThan(1e-8);
      expect(Math.abs(cx / n)).toBeLessThan(1e-9);
      // No other rotation, near or far, beats it.
      for (let k = 0; k < 200; k++) {
        const extra = randomRotation(rng);
        if (k % 2 === 0) {
          // Small rotation: blend towards the identity.
          for (let m = 0; m < 9; m++) extra[m] = 0.05 * extra[m] + (m % 4 === 0 ? 0.95 : 0);
          // Re-orthonormalise by Gram-Schmidt on the rows.
          const r0 = [extra[0], extra[1], extra[2]];
          const r1 = [extra[3], extra[4], extra[5]];
          const n0 = Math.hypot(...r0);
          for (let m = 0; m < 3; m++) r0[m] /= n0;
          const d = r0[0] * r1[0] + r0[1] * r1[1] + r0[2] * r1[2];
          for (let m = 0; m < 3; m++) r1[m] -= d * r0[m];
          const n1 = Math.hypot(...r1);
          for (let m = 0; m < 3; m++) r1[m] /= n1;
          const r2 = [r0[1] * r1[2] - r0[2] * r1[1], r0[2] * r1[0] - r0[0] * r1[2], r0[0] * r1[1] - r0[1] * r1[0]];
          extra.splice(0, 9, ...r0, ...r1, ...r2);
        }
        // Rotate the aligned structure about the common centroid (the origin, as native is centred).
        const other = transform(aligned, extra, [0, 0, 0]);
        expect(plainRmsd(other, model.native)).toBeGreaterThanOrEqual(best - 1e-9);
      }
    }
  });

  it('handles degenerate inputs without producing NaN', () => {
    const sup = createSuperposition();
    const cases: Array<[number[], number[]]> = [
      [[1, 2, 3], [4, 5, 6]], // one point
      [[0, 0, 0, 1, 0, 0], [0, 0, 0, 0, 2, 0]], // two points
      [[0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0], [0, 0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0]], // collinear
      [[5, 5, 5, 5, 5, 5, 5, 5, 5], [1, 0, 0, 0, 1, 0, 0, 0, 1]], // all points identical
      [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]], // everything zero
    ];
    for (const [a, b] of cases) {
      const rmsd = superpose(a, b, a.length / 3, sup);
      expect(Number.isFinite(rmsd)).toBe(true);
      expectProperRotation(sup.rotation);
      for (const v of sup.translation) expect(Number.isFinite(v)).toBe(true);
    }
    // Collinear points related by a rotation superpose exactly.
    expect(superpose(cases[2][0], cases[2][1], 4, sup)).toBeLessThan(1e-7);
    // NaN input gives a finite (zero) RMSD rather than propagating.
    expect(Number.isFinite(superpose([NaN, 0, 0, 1, 0, 0], [0, 0, 0, 1, 0, 0], 2, sup))).toBe(true);
  });
});

describe('fraction of native contacts and nativeness', () => {
  it('uses the cutoff r < factor × native distance, per contact', () => {
    // Three beads on a line; "contacts" (0,1) with σ = 5 and (0,2) with σ = 10.
    const ci = [0, 0];
    const cj = [1, 2];
    const sigma = [5, 10];
    const formed = new Uint8Array(2);
    const at = (r1: number, r2: number) => fractionNativeContacts([0, 0, 0, r1, 0, 0, r2, 0, 0], ci, cj, sigma, 1.2, formed);
    expect(at(5, 10)).toBe(1);
    expect(Array.from(formed)).toEqual([1, 1]);
    expect(at(5.99, 11.99)).toBe(1);
    expect(at(6.01, 11.99)).toBe(0.5);
    expect(Array.from(formed)).toEqual([0, 1]);
    expect(at(6.01, 12.01)).toBe(0);
    expect(at(1, 1)).toBe(1); // closer than native still counts as formed
    expect(at(NaN, 10)).toBe(0.5); // a non-finite distance is "not formed", never NaN
    expect(fractionNativeContacts([0, 0, 0], [], [], [], 1.2)).toBe(0);
  });

  it('Q = 1 at the native structure and decreases monotonically as the chain is swollen', () => {
    for (const model of [makeHelixHairpin(36), makeRandomCompact(60, 5)]) {
      const nc = model.contacts.length / 2;
      const ci = new Int32Array(nc);
      const cj = new Int32Array(nc);
      const sigma = new Float64Array(nc);
      for (let k = 0; k < nc; k++) {
        ci[k] = model.contacts[2 * k];
        cj[k] = model.contacts[2 * k + 1];
        sigma[k] = Math.hypot(
          model.native[3 * ci[k]] - model.native[3 * cj[k]],
          model.native[3 * ci[k] + 1] - model.native[3 * cj[k] + 1],
          model.native[3 * ci[k] + 2] - model.native[3 * cj[k] + 2],
        );
      }
      expect(fractionNativeContacts(model.native, ci, cj, sigma, 1.2)).toBe(1);
      const scaled = (f: number) => fractionNativeContacts(model.native.map((v) => v * f), ci, cj, sigma, 1.2);
      expect(scaled(1.19)).toBe(1);
      expect(scaled(1.21)).toBe(0);
      expect(scaled(0.9)).toBe(1);
    }
  });

  it('per-residue nativeness is the fraction of that residue\'s contacts formed, with neighbours filling gaps', () => {
    // 8 residues; contacts (0,4), (0,5), (1,5). Residues 2, 3, 6, 7 have none.
    const ci = [0, 0, 1];
    const cj = [4, 5, 5];
    const map = new NativenessMap(8, ci, cj);
    expect(Array.from(map.degree)).toEqual([2, 1, 0, 0, 1, 2, 0, 0]);
    const out = new Float32Array(8);
    map.compute([1, 1, 1], out);
    expect(Array.from(out)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    map.compute([0, 0, 0], out);
    expect(Array.from(out)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    map.compute([1, 0, 0], out);
    // residue 0: 1 of 2; residue 1: 0 of 1; residue 4: 1 of 1; residue 5: 0 of 2.
    // residues 2, 3 sit between 1 (0) and 4 (1) -> 0.5; residues 6, 7 only have 5 (0) to their left.
    expect(Array.from(out)).toEqual([0.5, 0, 0.5, 0.5, 1, 0, 0, 0]);
    for (const v of out) expect(v >= 0 && v <= 1).toBe(true);
    // A model with no contacts at all reports 0 everywhere.
    const empty = new NativenessMap(5, [], []);
    empty.compute([], out);
    expect(Array.from(out.subarray(0, 5))).toEqual([0, 0, 0, 0, 0]);
  });
});

describe('radius of gyration', () => {
  it('matches hand-computed values and is translation invariant', () => {
    expect(radiusOfGyration([0, 0, 0, 4, 0, 0], 2)).toBeCloseTo(2, 12);
    // Corners of a cube of side 2: every corner is sqrt(3) from the centre.
    const cube: number[] = [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) cube.push(x + 7, y - 3, z + 100);
    expect(radiusOfGyration(cube, 8)).toBeCloseTo(Math.sqrt(3), 12);
    expect(radiusOfGyration([1, 2, 3], 1)).toBe(0);
    const model = makeRandomCompact(60, 5);
    const rg = radiusOfGyration(model.native, 60);
    expect(rg).toBeGreaterThan(7);
    expect(rg).toBeLessThan(14);
  });
});
