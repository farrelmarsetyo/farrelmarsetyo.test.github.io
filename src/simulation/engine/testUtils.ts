/**
 * Helpers shared by the engine's test files (not used by the site itself).
 * Farrel: you do not need to open this folder.
 */
import type { GoModel } from '../types';
import type { ForceField } from './forces';
import { Rng } from './rng';
import { makeRandomCompact } from './synthetic';

/** Native coordinates plus independent Gaussian noise of the given width (Å). */
export function perturbedNative(model: GoModel, sigma: number, seed: number): Float64Array {
  const rng = new Rng(seed);
  const x = Float64Array.from(model.native);
  for (let k = 0; k < x.length; k++) x[k] += sigma * rng.gaussian();
  return x;
}

/**
 * A conformation that has nothing to do with the model's native structure:
 * a different random compact chain of the same length, slightly jittered.
 */
export function unrelatedConformation(model: GoModel, seed: number): Float64Array {
  const other = makeRandomCompact(model.n, 1000 + seed);
  const rng = new Rng(seed);
  const x = Float64Array.from(other.native);
  for (let k = 0; k < x.length; k++) x[k] += 0.3 * rng.gaussian();
  return x;
}

/**
 * Numerical force -dE/dx by 4th-order central differences,
 *   dE/dx ≈ [-E(x+2h) + 8E(x+h) - 8E(x-h) + E(x-2h)] / 12h.
 * `terms` selects which energy terms are differentiated.
 */
export function numericalForces(ff: ForceField, x: Float64Array, terms: number, h = 1e-4): Float64Array {
  const out = new Float64Array(x.length);
  const scratch = new Float64Array(x.length);
  const xx = Float64Array.from(x);
  for (let k = 0; k < x.length; k++) {
    const x0 = xx[k];
    xx[k] = x0 + 2 * h;
    const ep2 = ff.compute(xx, scratch, terms);
    xx[k] = x0 + h;
    const ep1 = ff.compute(xx, scratch, terms);
    xx[k] = x0 - h;
    const em1 = ff.compute(xx, scratch, terms);
    xx[k] = x0 - 2 * h;
    const em2 = ff.compute(xx, scratch, terms);
    xx[k] = x0;
    out[k] = -(-ep2 + 8 * ep1 - 8 * em1 + em2) / (12 * h);
  }
  return out;
}

export interface GradientComparison {
  /** Largest |analytic - numerical| / |numerical| over components with |numerical| > floor. */
  maxRelative: number;
  /** Largest |analytic - numerical| over all components. */
  maxAbsolute: number;
  /** Largest |numerical| component, for context. */
  maxForce: number;
  /** How many components were above the floor and so entered maxRelative. */
  compared: number;
}

export function compareForces(analytic: Float64Array, numerical: Float64Array, floor = 1e-3): GradientComparison {
  let maxRelative = 0;
  let maxAbsolute = 0;
  let maxForce = 0;
  let compared = 0;
  for (let k = 0; k < analytic.length; k++) {
    const d = Math.abs(analytic[k] - numerical[k]);
    const m = Math.abs(numerical[k]);
    if (d > maxAbsolute) maxAbsolute = d;
    if (m > maxForce) maxForce = m;
    if (m > floor) {
      compared++;
      if (d / m > maxRelative) maxRelative = d / m;
    }
  }
  return { maxRelative, maxAbsolute, maxForce, compared };
}

/** Net force (3 numbers) and net torque about the origin (3 numbers). */
export function netForceAndTorque(x: Float64Array, f: Float64Array): { force: number; torque: number } {
  let fx = 0;
  let fy = 0;
  let fz = 0;
  let tx = 0;
  let ty = 0;
  let tz = 0;
  for (let a = 0; a < x.length; a += 3) {
    fx += f[a];
    fy += f[a + 1];
    fz += f[a + 2];
    tx += x[a + 1] * f[a + 2] - x[a + 2] * f[a + 1];
    ty += x[a + 2] * f[a] - x[a] * f[a + 2];
    tz += x[a] * f[a + 1] - x[a + 1] * f[a];
  }
  return { force: Math.hypot(fx, fy, fz), torque: Math.hypot(tx, ty, tz) };
}

export function maxAbs(a: ArrayLike<number>): number {
  let m = 0;
  for (let k = 0; k < a.length; k++) {
    const v = Math.abs(a[k]);
    if (v > m) m = v;
  }
  return m;
}

/** Largest per-bead force magnitude. */
export function maxBeadForce(f: Float64Array): number {
  let m = 0;
  for (let a = 0; a < f.length; a += 3) {
    const v = Math.hypot(f[a], f[a + 1], f[a + 2]);
    if (v > m) m = v;
  }
  return m;
}

export function mean(a: ArrayLike<number>): number {
  let s = 0;
  for (let k = 0; k < a.length; k++) s += a[k];
  return s / a.length;
}

export function allFinite(a: ArrayLike<number>): boolean {
  for (let k = 0; k < a.length; k++) if (!Number.isFinite(a[k])) return false;
  return true;
}
