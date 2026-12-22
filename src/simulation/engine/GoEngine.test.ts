import { describe, expect, it } from 'vitest';
import type { GoModel } from '../types';
import { GoEngine } from './GoEngine';
import { bondAngle, dihedralAngle, distance } from './geometry';
import { RECOMMENDED_DT } from './integrator';
import { applySuperposition } from './observables';
import { DEFAULT_PARAMS, MAX_CONTACT_MULTIPLIER, MAX_TEMPERATURE } from './params';
import { makeHelixHairpin, makeRandomCompact } from './synthetic';
import { allFinite } from './testUtils';

const hairpin = makeHelixHairpin(36);
const compact = makeRandomCompact(76, 7);
const DEG = Math.PI / 180;

/** Every public number the engine exposes must be finite. */
function expectHealthy(e: GoEngine): void {
  expect(allFinite(e.positions)).toBe(true);
  expect(allFinite(e.velocities)).toBe(true);
  expect(Number.isFinite(e.getQ())).toBe(true);
  expect(Number.isFinite(e.getRmsd())).toBe(true);
  expect(Number.isFinite(e.getRg())).toBe(true);
  expect(Number.isFinite(e.kineticTemperature())).toBe(true);
  const en = e.energies();
  for (const v of Object.values(en)) expect(Number.isFinite(v)).toBe(true);
  expect(allFinite(e.getNativeness())).toBe(true);
  const sup = e.getSuperposition();
  expect(allFinite(sup.rotation)).toBe(true);
  expect(allFinite(sup.translation)).toBe(true);
  expect(Number.isFinite(e.time)).toBe(true);
}

function rotateAndShift(x: ArrayLike<number>): Float64Array {
  // Rotation by 1.1 rad about (2,-1,2)/3, then a translation.
  const [ux, uy, uz] = [2 / 3, -1 / 3, 2 / 3];
  const c = Math.cos(1.1);
  const s = Math.sin(1.1);
  const y = new Float64Array(x.length);
  for (let a = 0; a < x.length; a += 3) {
    const [px, py, pz] = [x[a], x[a + 1], x[a + 2]];
    const dot = ux * px + uy * py + uz * pz;
    y[a] = c * px + s * (uy * pz - uz * py) + (1 - c) * dot * ux + 8;
    y[a + 1] = c * py + s * (uz * px - ux * pz) + (1 - c) * dot * uy - 5;
    y[a + 2] = c * pz + s * (ux * py - uy * px) + (1 - c) * dot * uz + 3;
  }
  return y;
}

describe('GoEngine: native state and observables', () => {
  for (const model of [hairpin, compact]) {
    it(`starts in the native structure with Q = 1, RMSD = 0, nativeness 1: ${model.id}`, () => {
      const e = new GoEngine(model);
      expect(Array.from(e.positions)).toEqual(model.native);
      expect(e.getQ()).toBe(1);
      expect(e.getRmsd()).toBeLessThan(1e-6);
      expect(Array.from(e.getContactsFormed()).every((v) => v === 1)).toBe(true);
      expect(Array.from(e.getNativeness()).every((v) => v === 1)).toBe(true);
      const en = e.energies();
      expect(en.bond + en.angle + en.dihedral).toBeLessThan(1e-9);
      expect(en.contact).toBeCloseTo(-e.nContacts, 8);
      expect(en.total).toBeCloseTo(en.potential + en.kinetic, 10);
      expect(e.time).toBe(0);
      expect(e.stepCount).toBe(0);
      expect(e.dt).toBe(RECOMMENDED_DT);
    });

    it(`RMSD is 0 for a rotated + translated native and > 0 for its mirror image: ${model.id}`, () => {
      const e = new GoEngine(model);
      expect(e.setPositions(rotateAndShift(model.native))).toBe(true);
      expect(e.getRmsd()).toBeLessThan(1e-6);
      expect(e.getQ()).toBe(1);
      // The superposition brings the moved copy back onto the native coordinates.
      const aligned = new Float64Array(3 * model.n);
      applySuperposition(e.positions, model.n, e.getSuperposition(), aligned);
      for (let k = 0; k < aligned.length; k++) expect(aligned[k]).toBeCloseTo(model.native[k], 6);

      const mirror = model.native.map((v, k) => (k % 3 === 0 ? -v : v));
      expect(e.setPositions(mirror)).toBe(true);
      // Same contacts, same distances (Q = 1), but it cannot be superposed.
      expect(e.getQ()).toBe(1);
      expect(e.getRmsd()).toBeGreaterThan(2);
      expect(e.energies().dihedral).toBeGreaterThan(0.5 * (model.n - 3));
    });
  }

  it('stays close to native at low temperature and nativeness stays in [0, 1]', () => {
    const e = new GoEngine(compact, { seed: 2, temperature: 0.3 });
    e.step(20000);
    expect(e.getQ()).toBeGreaterThan(0.9);
    expect(e.getRmsd()).toBeLessThan(2);
    expect(e.getRmsd()).toBeGreaterThan(0.05);
    for (const v of e.getNativeness()) expect(v >= 0 && v <= 1).toBe(true);
    expect(e.stepCount).toBe(20000);
    expect(e.time).toBeCloseTo(20000 * RECOMMENDED_DT, 9);
  });
});

describe('GoEngine: extended start', () => {
  it('is genuinely extended: native bond lengths, wide angles, near-trans dihedrals, no contacts', () => {
    for (const model of [hairpin, compact]) {
      const e = new GoEngine(model);
      const rgNative = e.getRg();
      e.setExtended(42);
      const x = e.positions;
      const n = model.n;
      for (let i = 0; i < n - 1; i++) expect(distance(x, i, i + 1)).toBeCloseTo(distance(model.native, i, i + 1), 9);
      for (let i = 0; i < n - 2; i++) {
        const t = bondAngle(x, i, i + 1, i + 2) / DEG;
        expect(t).toBeGreaterThanOrEqual(134 - 1e-9);
        expect(t).toBeLessThanOrEqual(146 + 1e-9);
      }
      for (let i = 0; i < n - 3; i++) {
        const p = Math.abs(dihedralAngle(x, i, i + 1, i + 2, i + 3)) / DEG;
        expect(p).toBeGreaterThanOrEqual(165 - 1e-9);
      }
      expect(e.getQ()).toBe(0);
      expect(e.getRg()).toBeGreaterThan(3 * rgNative);
      // End-to-end distance is most of the contour length.
      expect(distance(x, 0, n - 1)).toBeGreaterThan(0.85 * 3.8 * (n - 1));
      expect(e.getRmsd()).toBeGreaterThan(10);
      // Centred, and velocities are thermal.
      let cx = 0;
      for (let a = 0; a < x.length; a += 3) cx += x[a];
      expect(Math.abs(cx / n)).toBeLessThan(1e-9);
      expect(e.kineticTemperature()).toBeGreaterThan(0.5 * e.temperature);
      expect(e.kineticTemperature()).toBeLessThan(1.6 * e.temperature);
    }
  });

  it('does not depend on the native angles or dihedrals of the model', () => {
    // Two completely different folds with the same length and bond lengths get
    // exactly the same extended chain from the same seed.
    const a = new GoEngine(makeHelixHairpin(36), { seed: 1 });
    const b = new GoEngine(makeRandomCompact(36, 9), { seed: 77 });
    a.setExtended(5);
    b.setExtended(5);
    for (let k = 0; k < a.positions.length; k++) expect(a.positions[k]).toBeCloseTo(b.positions[k], 9);
    // And a different seed gives a different chain.
    const before = Float64Array.from(a.positions);
    a.setExtended(6);
    let diff = 0;
    for (let k = 0; k < before.length; k++) diff = Math.max(diff, Math.abs(before[k] - a.positions[k]));
    expect(diff).toBeGreaterThan(1);
  });

  it('Maxwell-Boltzmann velocities: mean kinetic temperature over many draws equals T', () => {
    const e = new GoEngine(compact, { seed: 3, temperature: 0.7 });
    let sum = 0;
    let v4 = 0;
    let count = 0;
    for (let k = 0; k < 400; k++) {
      e.setExtended();
      sum += e.kineticTemperature();
      for (const v of e.velocities) {
        v4 += v * v * v * v;
        count++;
      }
    }
    expect(sum / 400).toBeGreaterThan(0.7 * 0.985);
    expect(sum / 400).toBeLessThan(0.7 * 1.015);
    // Gaussian: <v^4> = 3 T².
    expect(v4 / count / (3 * 0.49)).toBeGreaterThan(0.96);
    expect(v4 / count / (3 * 0.49)).toBeLessThan(1.04);
  });

  it('relaxes from the extended chain without tripping the force cap or the guard, and starts forming contacts', () => {
    for (const model of [hairpin, compact]) {
      const e = new GoEngine(model, { seed: 8, temperature: 0.5 });
      e.setExtended(8);
      const e0 = e.energies().potential;
      e.step(40000);
      expect(e.recoveries).toBe(0);
      expect(e.capEvents).toBe(0);
      expect(e.energies().potential).toBeLessThan(e0);
      expect(e.getRg()).toBeLessThan(0.8 * 0.3 * 3.8 * model.n);
      expect(e.getQ()).toBeGreaterThan(0);
    }
  });
});

describe('GoEngine: determinism', () => {
  function run(model: GoModel, seed: number, plan: number[], touch: boolean, recenter = true): Float64Array {
    const e = new GoEngine(model, { seed, temperature: 0.8, recenter });
    e.setExtended(seed);
    for (const k of plan) {
      e.step(k);
      if (touch) {
        // Reading observables must not disturb the trajectory.
        e.getQ();
        e.getRmsd();
        e.energies();
        e.getNativeness();
        e.getSuperposition();
      }
    }
    return Float64Array.from(e.positions);
  }

  it('same seed gives a bit-identical trajectory; a different seed does not', () => {
    const a = run(compact, 11, [3000, 3000], false);
    const b = run(compact, 11, [3000, 3000], false);
    expect(Array.from(a)).toEqual(Array.from(b));
    const c = run(compact, 12, [3000, 3000], false);
    let diff = 0;
    for (let k = 0; k < a.length; k++) diff = Math.max(diff, Math.abs(a[k] - c[k]));
    expect(diff).toBeGreaterThan(1);
  });

  it('reading observables between steps does not change the trajectory', () => {
    const a = run(hairpin, 5, [1000, 1000, 1000], false);
    const b = run(hairpin, 5, [1000, 1000, 1000], true);
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it('how the steps are batched does not change the trajectory, with recentring on or off', () => {
    for (const recenter of [false, true]) {
      const a = run(hairpin, 5, [3000], false, recenter);
      const b = run(hairpin, 5, [1, 99, 437, 1463, 1000], false, recenter);
      expect(Array.from(a)).toEqual(Array.from(b));
      // 3000 steps in pieces of 37 (and one of 3), reading observables in between.
      const pieces = [...new Array<number>(81).fill(37), 3];
      const c = run(hairpin, 5, pieces, true, recenter);
      expect(Array.from(a)).toEqual(Array.from(c));
    }
    // A long run on the larger chain, pieces of 100 against pieces of 37: positions,
    // velocities, time and step count all agree exactly.
    const whole = new GoEngine(compact, { seed: 3, temperature: 0.8 });
    const split = new GoEngine(compact, { seed: 3, temperature: 0.8 });
    whole.setExtended(3);
    split.setExtended(3);
    for (let k = 0; k < 200; k++) whole.step(100);
    let left = 20000;
    while (left > 0) {
      const m = Math.min(37, left);
      split.step(m);
      left -= m;
    }
    expect(split.stepCount).toBe(whole.stepCount);
    expect(split.time).toBe(whole.time);
    expect(Array.from(split.positions)).toEqual(Array.from(whole.positions));
    expect(Array.from(split.velocities)).toEqual(Array.from(whole.velocities));
  });

  it('setExtended(seed) is reproducible regardless of what the engine did before', () => {
    const a = new GoEngine(hairpin, { seed: 1 });
    const b = new GoEngine(hairpin, { seed: 999 });
    b.step(777);
    a.setExtended(31);
    b.setExtended(31);
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions));
    expect(Array.from(a.velocities)).toEqual(Array.from(b.velocities));
    a.step(2000);
    b.step(2000);
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions));
  });
});

describe('GoEngine: thermostat, friction and energy', () => {
  it('holds the target kinetic temperature and follows setTemperature', () => {
    const e = new GoEngine(compact, { seed: 4, temperature: 0.5 });
    const average = (steps: number) => {
      let s = 0;
      let c = 0;
      for (let k = 0; k < steps; k += 20) {
        e.step(20);
        s += e.kineticTemperature();
        c++;
      }
      return s / c;
    };
    e.step(3000);
    expect(Math.abs(average(60000) / 0.5 - 1)).toBeLessThan(0.02);
    e.setTemperature(1.5);
    expect(e.temperature).toBe(1.5);
    e.step(3000);
    expect(Math.abs(average(60000) / 1.5 - 1)).toBeLessThan(0.02);
  });

  it('with friction 0 the total energy is conserved', () => {
    const e = new GoEngine(hairpin, { seed: 4, temperature: 0.5, recenter: false });
    e.step(10000);
    e.setFriction(0);
    expect(e.friction).toBe(0);
    const e0 = e.energies().total;
    let worst = 0;
    for (let k = 0; k < 100; k++) {
      e.step(200);
      worst = Math.max(worst, Math.abs(e.energies().total - e0));
    }
    // 200 τ of NVE: stays within 5e-3 ε per bead (see integrator.test.ts for the dt scan).
    expect(worst / hairpin.n).toBeLessThan(5e-3);
    expect(e.recoveries).toBe(0);
  });

  it('the force cap is never reached in normal operation (T = 0.5 to 2)', () => {
    for (const model of [hairpin, compact]) {
      for (const temperature of [0.5, 1.0, 2.0]) {
        const e = new GoEngine(model, { seed: 6, temperature });
        e.forceField.trackMaxForce = true;
        let maxForce = 0;
        for (let k = 0; k < 4000; k++) {
          e.step(10);
          maxForce = Math.max(maxForce, e.forceField.maxForce);
        }
        console.log(`[cap] ${model.id} T=${temperature}: largest bead force sampled = ${maxForce.toFixed(0)} ε/Å (cap ${DEFAULT_PARAMS.forceCap}), capEvents = ${e.capEvents}`);
        expect(e.capEvents).toBe(0);
        expect(e.recoveries).toBe(0);
        expect(maxForce).toBeLessThan(0.6 * DEFAULT_PARAMS.forceCap);
      }
    }
  });

  it('invalid control values are ignored', () => {
    const e = new GoEngine(hairpin, { temperature: 0.5 });
    e.setTemperature(NaN);
    e.setTemperature(-1);
    e.setTemperature(Infinity);
    expect(e.temperature).toBe(0.5);
    // Finite but absurd: lowered to the engine's ceiling.
    e.setTemperature(1e6);
    expect(e.temperature).toBe(MAX_TEMPERATURE);
    expect(new GoEngine(hairpin, { temperature: 1e300 }).temperature).toBe(MAX_TEMPERATURE);
    e.setTemperature(0.5);
    e.setFriction(NaN);
    e.setFriction(-2);
    expect(e.friction).toBe(1);
    e.setTimestep(NaN);
    e.setTimestep(0);
    expect(e.dt).toBe(RECOMMENDED_DT);
    e.setTimestep(10);
    expect(e.dt).toBeLessThanOrEqual(0.05);
    e.step(NaN);
    e.step(-5);
    e.step(0);
    expect(e.stepCount).toBe(0);
    expect(e.setPositions([1, 2, 3])).toBe(false);
    expect(e.setPositions(hairpin.native.map(() => NaN))).toBe(false);
    expectHealthy(e);
  });
});

describe('GoEngine: recentring', () => {
  it('keeps the centroid near the origin over a long run without changing the internal dynamics', () => {
    const on = new GoEngine(hairpin, { seed: 3, temperature: 0.5, recenter: true });
    const off = new GoEngine(hairpin, { seed: 3, temperature: 0.5, recenter: false });
    // Short horizon: the two runs differ only by a rigid translation (plus rounding).
    on.step(300);
    off.step(300);
    const a = on.energies();
    const b = off.energies();
    expect(Math.abs(a.potential - b.potential)).toBeLessThan(1e-6);
    expect(Math.abs(a.kinetic - b.kinetic)).toBeLessThan(1e-6);
    for (let i = 0; i < 30; i += 7) {
      expect(distance(on.positions, i, 35)).toBeCloseTo(distance(off.positions, i, 35), 7);
    }
    const centroid = (e: GoEngine) => {
      let cx = 0;
      let cy = 0;
      let cz = 0;
      for (let k = 0; k < e.positions.length; k += 3) {
        cx += e.positions[k];
        cy += e.positions[k + 1];
        cz += e.positions[k + 2];
      }
      return Math.hypot(cx, cy, cz) / e.n;
    };
    let maxOn = 0;
    let maxOff = 0;
    for (let k = 0; k < 100; k++) {
      on.step(2000);
      off.step(2000);
      maxOn = Math.max(maxOn, centroid(on));
      maxOff = Math.max(maxOff, centroid(off));
    }
    // Free diffusion: <|Δ|²> = 6 T t / (n γ) -> about 13 Å after 2000 τ for this chain.
    expect(maxOn).toBeLessThan(1.5);
    expect(maxOff).toBeGreaterThan(3);
  });
});

describe('GoEngine: pull spring', () => {
  it('drags the chosen bead towards the target and reports the spring energy', () => {
    const e = new GoEngine(hairpin, { seed: 2, temperature: 0.3 });
    const i = 0;
    const tx = e.positions[0] + 15;
    const ty = e.positions[1];
    const tz = e.positions[2];
    const d0 = Math.hypot(e.positions[0] - tx, e.positions[1] - ty, e.positions[2] - tz);
    e.setPull(i, tx, ty, tz, 2);
    expect(e.pullIndex).toBe(0);
    expect(e.energies().pull).toBeGreaterThan(0);
    e.step(5000);
    const d1 = Math.hypot(e.positions[0] - tx, e.positions[1] - ty, e.positions[2] - tz);
    expect(d1).toBeLessThan(0.5 * d0);
    expect(e.recoveries).toBe(0);
    expect(e.pullIndex).toBe(0);
    e.clearPull();
    expect(e.pullIndex).toBe(-1);
    expect(e.energies().pull).toBe(0);
  });

  it('rejects invalid pulls and clamps an unresolvable stiffness', () => {
    const e = new GoEngine(hairpin);
    e.setPull(99, 0, 0, 0, 1);
    expect(e.pullIndex).toBe(-1);
    e.setPull(3, NaN, 0, 0, 1);
    expect(e.pullIndex).toBe(-1);
    e.setPull(3, 0, 0, 0, -1);
    expect(e.pullIndex).toBe(-1);
    e.setPull(3, Infinity, 0, 0, 1);
    expect(e.pullIndex).toBe(-1);
    // A target so far away that its squared length overflows still lands on the
    // allowed sphere in the right direction (it used to be moved to the origin).
    for (const far of [1e6, 1e155, 1e200, 1.7e308]) {
      e.setPull(3, far, -far, 0, 1);
      expect(e.pullIndex).toBe(3);
      expect(e.forceField.pullX).toBeCloseTo(e.pullTargetRadius / Math.SQRT2, 6);
      expect(e.forceField.pullY).toBeCloseTo(-e.pullTargetRadius / Math.SQRT2, 6);
      expect(e.forceField.pullZ).toBe(0);
    }
    // A nearby target is used as given.
    e.setPull(3, 1, 2, 3, 1);
    expect([e.forceField.pullX, e.forceField.pullY, e.forceField.pullZ]).toEqual([1, 2, 3]);
    e.setPull(3, 0, 0, 0, 1e6);
    expect(e.pullIndex).toBe(3);
    // ω·dt of the spring alone is limited to 0.5: k <= 0.25 / dt² = 2500 at dt = 0.01.
    expect(e.forceField.pullStiffness).toBeCloseTo(2500, 6);
    e.setTimestep(0.005);
    expect(e.forceField.pullStiffness).toBeCloseTo(10000, 6);
  });
});

describe('GoEngine: contact strengths', () => {
  it('absurd multipliers are limited and the energy stays finite', () => {
    const e = new GoEngine(compact, { seed: 2, temperature: 0.5 });
    e.setExtended(2);
    for (const scale of [1e6, 1e300, 1.7e308]) {
      e.setContactScale(scale);
      expect(e.getContactScale()).toBe(MAX_CONTACT_MULTIPLIER);
      e.setContactStrength(0, scale);
      expect(e.getContactStrength(0)).toBe(MAX_CONTACT_MULTIPLIER);
      expect(Number.isFinite(e.energies().potential)).toBe(true);
    }
    // The product of the two is limited as well: contact 0 (scale 20 x strength 20)
    // is exactly as deep as its neighbours (scale 20 x strength 1).
    e.setNative();
    expect(e.energies().contact).toBeCloseTo(-MAX_CONTACT_MULTIPLIER * e.nContacts, 6);
    // Writing straight into the public fields cannot get round it either.
    e.forceField.contactScale = Infinity;
    e.forceField.contactStrength.fill(1e308);
    expect(e.energies().contact).toBeCloseTo(-MAX_CONTACT_MULTIPLIER * e.nContacts, 6);
    for (let k = 0; k < 20; k++) {
      e.step(500);
      expectHealthy(e);
    }
    expect(e.recoveries).toBe(0);
  });

  it('accessors work and clamp to >= 0', () => {
    const e = new GoEngine(hairpin);
    expect(e.getContactScale()).toBe(1);
    expect(e.contactStrengths.length).toBe(e.nContacts);
    expect(e.getContactStrength(0)).toBe(1);
    e.setContactStrength(0, 2.5);
    e.setContactStrength(1, -3);
    e.setContactStrength(9999, 5);
    e.setContactStrength(2, NaN);
    expect(e.getContactStrength(0)).toBe(2.5);
    expect(e.getContactStrength(1)).toBe(0);
    expect(e.getContactStrength(2)).toBe(1);
    e.setContactScale(0.5);
    expect(e.getContactScale()).toBe(0.5);
    // Expected native contact energy from the documented rule: each contact
    // contributes -λ (bottom of its well, scaled) plus, when λ < 1, the fraction
    // (1 - λ) of the generic repulsion at its native distance.
    const repulsion = (r: number) => {
      const rc = 8;
      return r >= rc ? 0 : 4 ** 12 * (r ** -12 - rc ** -12 + 6 * rc ** -14 * (r * r - rc * rc));
    };
    let expected = 0;
    for (let k = 0; k < e.nContacts; k++) {
      const lambda = 0.5 * e.getContactStrength(k);
      const sigma = e.forceField.contactSigma[k];
      expected += -lambda + Math.max(0, 1 - lambda) * repulsion(sigma);
    }
    expect(e.energies().contact).toBeCloseTo(expected, 9);
    expect(expected).toBeLessThan(-(0.5 * (e.nContacts - 2) + 1.25) + 1);
    e.resetContactStrengths();
    expect(e.getContactScale()).toBe(1);
    expect(e.energies().contact).toBeCloseTo(-e.nContacts, 8);
  });

  it('switching the native contacts off melts a structure that is otherwise stable', () => {
    const stable = new GoEngine(compact, { seed: 5, temperature: 0.5 });
    const melted = new GoEngine(compact, { seed: 5, temperature: 0.5 });
    melted.setContactScale(0);
    stable.step(40000);
    melted.step(40000);
    expect(stable.getQ()).toBeGreaterThan(0.85);
    expect(melted.getQ()).toBeLessThan(stable.getQ() - 0.2);
    expect(melted.getRg()).toBeGreaterThan(stable.getRg());
    // Weakening a single contact lowers how often that contact is formed.
    const one = new GoEngine(hairpin, { seed: 5, temperature: 0.45 });
    const ref = new GoEngine(hairpin, { seed: 5, temperature: 0.45 });
    // Pick the longest-range contact (largest sequence separation): a helix-helix one.
    let k = 0;
    for (let c = 0; c < hairpin.contacts.length / 2; c++) {
      const sep = hairpin.contacts[2 * c + 1] - hairpin.contacts[2 * c];
      if (sep > hairpin.contacts[2 * k + 1] - hairpin.contacts[2 * k]) k = c;
    }
    one.setContactStrength(k, 0);
    let fOne = 0;
    let fRef = 0;
    for (let s = 0; s < 400; s++) {
      one.step(100);
      ref.step(100);
      fOne += one.getContactsFormed()[k];
      fRef += ref.getContactsFormed()[k];
    }
    expect(fOne).toBeLessThan(fRef);
  });
});

describe('GoEngine: robustness', () => {
  it('an absurd pull (target 1e4 Å away, stiffness 1e6) never produces non-finite output', () => {
    for (const model of [hairpin, compact]) {
      const e = new GoEngine(model, { seed: 1, temperature: 0.5 });
      e.setPull(4, 1e4, -1e4, 1e4, 1e6);
      // The request is tamed on the way in: target moved onto the allowed
      // sphere (same direction), stiffness limited to what dt can resolve.
      const ff = e.forceField;
      expect(Math.hypot(ff.pullX, ff.pullY, ff.pullZ)).toBeCloseTo(e.pullTargetRadius, 6);
      expect(ff.pullX).toBeCloseTo(-ff.pullY, 9);
      expect(ff.pullX).toBeCloseTo(ff.pullZ, 9);
      expect(ff.pullStiffness).toBeCloseTo(2500, 6);
      let maxR = 0;
      let minQ = 1;
      for (let k = 0; k < 200; k++) {
        e.step(500);
        expectHealthy(e);
        minQ = Math.min(minQ, e.getQ());
        const x = e.positions;
        for (let a = 0; a < x.length; a += 3) maxR = Math.max(maxR, Math.hypot(x[a], x[a + 1], x[a + 2]));
      }
      // The chain is towed (at the capped force) towards the target and unfolds
      // on the way, but never leaves the sane region and never needs a rollback.
      // (Measured over seeds 1-6: lowest Q 0.00-0.02 for both models. The hairpin's
      // two helices partly re-form behind the towed bead, so its final Q is about 0.5.)
      expect(maxR).toBeLessThan(2 * e.pullTargetRadius);
      expect(minQ).toBeLessThan(0.2);
      console.log(`[absurd pull] ${model.id}: max bead distance from origin ${maxR.toFixed(0)} Å (target sphere ${e.pullTargetRadius.toFixed(0)} Å), recoveries ${e.recoveries}, capEvents ${e.capEvents}`);
      // Let go: it keeps running normally and drifts back to the origin.
      e.clearPull();
      const before = e.stepCount;
      const recoveries = e.recoveries;
      e.step(20000);
      expect(e.stepCount).toBe(before + 20000);
      expect(e.recoveries).toBe(recoveries);
      expectHealthy(e);
      let cx = 0;
      for (let a = 0; a < e.positions.length; a += 3) cx += e.positions[a];
      expect(Math.abs(cx / e.n)).toBeLessThan(5);
      expect(Math.abs(e.kineticTemperature() / 0.5 - 1)).toBeLessThan(0.5);
    }
  });

  it('a failure while the pull is pulling at its force cap releases the pull', () => {
    const e = new GoEngine(hairpin, { seed: 1, temperature: 0.4 });
    e.setPull(0, 100, 0, 0, 50);
    e.step(1000);
    expect(e.pullIndex).toBe(0);
    expect(e.recoveries).toBe(0);
    e.positions[50] = NaN;
    e.step(1000);
    expect(e.recoveries).toBe(1);
    expect(e.pullReleases).toBe(1);
    expect(e.pullIndex).toBe(-1);
    expectHealthy(e);
  });

  it('a wildly stiff pull to a nearby point is also harmless', () => {
    const e = new GoEngine(hairpin, { seed: 1, temperature: 0.5 });
    e.setPull(10, 5, 5, 5, 1e12);
    for (let k = 0; k < 40; k++) {
      e.step(500);
      expectHealthy(e);
    }
    expect(e.recoveries).toBe(0);
    // The bead is held at the target.
    expect(Math.hypot(e.positions[30] - 5, e.positions[31] - 5, e.positions[32] - 5)).toBeLessThan(1);
  });

  it('temperature 1e3 never produces non-finite output, and the engine recovers when cooled', () => {
    for (const model of [hairpin, compact]) {
      const e = new GoEngine(model, { seed: 1, temperature: 0.5 });
      e.setTemperature(1e3);
      for (let k = 0; k < 100; k++) {
        e.step(500);
        expectHealthy(e);
      }
      expect(e.getQ()).toBeLessThan(0.3);
      e.setTemperature(0.5);
      e.step(30000);
      expectHealthy(e);
      const recoveries = e.recoveries;
      let tSum = 0;
      for (let k = 0; k < 500; k++) {
        e.step(20);
        tSum += e.kineticTemperature();
      }
      expect(Math.abs(tSum / 500 / 0.5 - 1)).toBeLessThan(0.05);
      expect(e.recoveries).toBe(recoveries);
      // Back to ordinary energies: bonds are no longer stretched by the heat.
      expect(e.energies().bond / model.n).toBeLessThan(1);
    }
  });

  it('a NaN written into the positions or velocities is rolled back and never visible', () => {
    const e = new GoEngine(compact, { seed: 1, temperature: 0.5 });
    e.step(5000);
    const qBefore = e.getQ();

    e.positions[17] = NaN;
    // Getters are safe even before the next step() ...
    expectHealthy(e);
    expect(e.recoveries).toBe(1);
    // ... and the state is the last checkpoint, not something new.
    expect(Math.abs(e.getQ() - qBefore)).toBeLessThan(0.1);

    e.positions[3] = Infinity;
    e.step(100);
    expectHealthy(e);
    expect(e.recoveries).toBe(2);

    e.velocities[40] = NaN;
    e.step(100);
    expectHealthy(e);
    expect(e.recoveries).toBe(3);

    // (Take both buffers first: each property access re-validates the state.)
    const xBuf = e.positions;
    const vBuf = e.velocities;
    xBuf.fill(NaN);
    vBuf.fill(NaN);
    e.step(1);
    expectHealthy(e);
    expect(e.recoveries).toBe(4);

    // A coordinate that is finite but absurd is treated the same way.
    e.positions[0] = 1e9;
    e.step(100);
    expectHealthy(e);
    expect(e.recoveries).toBe(5);
    expect(e.hardResets).toBe(0);

    const steps = e.stepCount;
    e.step(20000);
    expect(e.stepCount).toBe(steps + 20000);
    expect(e.recoveries).toBe(5);
    expect(e.getQ()).toBeGreaterThan(0.8);
  });

  it('an unrelated failure does not release a gentle pull', () => {
    const e = new GoEngine(hairpin, { seed: 1, temperature: 0.4 });
    e.setPull(0, e.positions[0] + 1, e.positions[1], e.positions[2], 1);
    e.step(1000);
    e.positions[50] = NaN;
    e.step(1000);
    expect(e.recoveries).toBe(1);
    expect(e.pullReleases).toBe(0);
    expect(e.pullIndex).toBe(0);
    expectHealthy(e);
  });

  it('if even the checkpoint is unusable it starts a new extended chain, never the native structure', () => {
    const e = new GoEngine(hairpin, { seed: 1, temperature: 0.5 });
    e.step(2000);
    // Reach into the private checkpoint to simulate memory corruption.
    (e as unknown as { checkpointX: Float64Array }).checkpointX.fill(NaN);
    e.positions[0] = NaN;
    expectHealthy(e);
    expect(e.hardResets).toBe(1);
    expect(e.getQ()).toBe(0);
    expect(e.getRmsd()).toBeGreaterThan(10);
    expect(e.getRg()).toBeGreaterThan(2 * 8);
    e.step(5000);
    expectHealthy(e);
  });

  it('three failures in a row also end in an extended chain, with the step count rolled back', () => {
    const e = new GoEngine(compact, { seed: 4, temperature: 0.5 });
    e.step(1050);
    expect(e.getQ()).toBeGreaterThan(0.9);
    for (let k = 1; k <= 3; k++) {
      e.positions[5] = NaN;
      e.step(10);
      expect(e.recoveries).toBe(k);
    }
    expect(e.hardResets).toBe(1);
    expect(e.getQ()).toBe(0);
    expect(e.getRmsd()).toBeGreaterThan(10);
    // Every rollback discarded the steps taken since the checkpoint at 1000
    // (first 50, then 10 and 10); the 10 steps of the last call then ran cleanly.
    expect(e.stepCount).toBe(1010);
    expect(e.time).toBeCloseTo(1010 * e.dt, 9);
    e.step(3000);
    expectHealthy(e);
    expect(e.recoveries).toBe(3);
  });

  it('absurd temperature or contact strength never makes a chain look folded', () => {
    // The old last-resort recovery copied the native structure in, so an extended
    // chain hit with T = 1e6 showed Q = 1. Now the inputs are limited on the way
    // in, nothing fails, and Q only rises if the chain actually gets there.
    for (const model of [hairpin, compact]) {
      const e = new GoEngine(model, { seed: 7, temperature: 0.5 });
      e.setExtended(7);
      e.setTemperature(1e6);
      expect(e.temperature).toBe(MAX_TEMPERATURE);
      let maxQ = 0;
      for (let k = 0; k < 100; k++) {
        e.step(500);
        expectHealthy(e);
        maxQ = Math.max(maxQ, e.getQ());
      }
      expect(e.stepCount).toBe(50000);
      expect(e.recoveries).toBe(0);
      expect(e.hardResets).toBe(0);
      expect(maxQ).toBeLessThan(0.6);

      // An overflowing contact scale for a moment, then back to normal, at a
      // temperature far too hot to fold: still unfolded, energy always finite.
      e.setContactScale(1.7e308);
      e.setTemperature(MAX_TEMPERATURE);
      e.step(30);
      expect(Number.isFinite(e.energies().potential)).toBe(true);
      e.resetContactStrengths();
      e.step(5000);
      expectHealthy(e);
      expect(e.hardResets).toBe(0);
      expect(e.getQ()).toBeLessThan(0.6);
    }
  });

  it('survives hostile parameter combinations: largest dt, high T, zero friction, random pulls', () => {
    const e = new GoEngine(compact, { seed: 9, temperature: 5 });
    e.setTimestep(1); // clamped to the largest accepted value
    e.setFriction(0);
    for (let k = 0; k < 200; k++) {
      // Pulls with absurd stiffness and, every other time, an absurd force cap too.
      if (k % 10 === 0) e.setPull(k % compact.n, (k * 37) % 400, -((k * 91) % 300), 1e3, 10 ** (k % 9), k % 20 === 0 ? 1e9 : 20);
      if (k % 25 === 0) e.setTemperature(10 ** ((k % 7) - 2));
      if (k % 40 === 0) e.setFriction(k % 80 === 0 ? 0 : 50);
      e.step(200);
      expectHealthy(e);
    }
    // Restore sane settings: it must run cleanly again.
    e.clearPull();
    e.setTimestep(RECOMMENDED_DT);
    e.setFriction(1);
    e.setTemperature(0.5);
    e.step(5000);
    const recoveries = e.recoveries;
    const steps = e.stepCount;
    e.step(20000);
    expect(e.recoveries).toBe(recoveries);
    expect(e.stepCount).toBe(steps + 20000);
    expectHealthy(e);
    console.log(`[hostile] recoveries=${recoveries} hardResets=${e.hardResets} pullReleases=${e.pullReleases} capEvents=${e.capEvents}`);
  });
});

describe('GoEngine: folding from an extended chain (synthetic models)', () => {
  // End-to-end: nothing but the Gō force field and the thermostat acts here.
  // Not every run folds in the allotted time (some get kinetically trapped,
  // which is real behaviour), so the assertion is statistical and the counts
  // are printed. Seeds are simply 1..6.
  const cases: Array<[GoModel, number]> = [
    [makeHelixHairpin(36), 0.4],
    [makeRandomCompact(40, 3), 0.5],
  ];
  for (const [model, temperature] of cases) {
    it(`${model.id} at T = ${temperature}: most runs reach Q >= 0.9 with the correct handedness`, () => {
      const maxSteps = 300000;
      let folded = 0;
      const report: string[] = [];
      for (let seed = 1; seed <= 6; seed++) {
        const e = new GoEngine(model, { seed, temperature });
        e.setExtended(seed);
        expect(e.getQ()).toBe(0);
        let at = -1;
        while (e.stepCount < maxSteps) {
          e.step(2000);
          if (e.getQ() >= 0.9) {
            at = e.stepCount;
            break;
          }
        }
        expect(e.recoveries).toBe(0);
        expect(e.capEvents).toBe(0);
        if (at >= 0) {
          // Let it settle briefly, then judge the structure by RMSD with proper
          // rotations only: a mirror-image fold would score > 5 Å here.
          e.step(5000);
          const rmsd = e.getRmsd();
          report.push(`seed ${seed}: Q>=0.9 after ${at} steps, RMSD ${rmsd.toFixed(1)} Å`);
          if (rmsd < 3) folded++;
        } else {
          report.push(`seed ${seed}: not folded in ${maxSteps} steps (Q ${e.getQ().toFixed(2)}, RMSD ${e.getRmsd().toFixed(1)} Å)`);
        }
      }
      console.log(`[fold] ${model.id} T=${temperature}: ${folded}/6 folded\n  ` + report.join('\n  '));
      expect(folded).toBeGreaterThanOrEqual(3);
    });
  }
});
