import { describe, expect, it } from 'vitest';
import type { GoModel, GoParams } from '../types';
import {
  ForceField,
  TERM_ALL,
  TERM_ANGLE,
  TERM_BOND,
  TERM_CONTACT,
  TERM_DIHEDRAL,
  TERM_PULL,
  TERM_REPULSIVE,
} from './forces';
import { bondAngle, buildChain, dihedralAngle, distance } from './geometry';
import { DEFAULT_PARAMS } from './params';
import { Rng } from './rng';
import { makeHelixHairpin, makeRandomCompact } from './synthetic';
import {
  allFinite,
  compareForces,
  maxAbs,
  maxBeadForce,
  netForceAndTorque,
  numericalForces,
  perturbedNative,
  unrelatedConformation,
} from './testUtils';

/** Caps disabled: with a cap the force is deliberately not the gradient of the energy. */
const UNCAPPED: GoParams = { ...DEFAULT_PARAMS, forceCap: Infinity };

const TERMS: Array<[string, number]> = [
  ['bond', TERM_BOND],
  ['angle', TERM_ANGLE],
  ['dihedral', TERM_DIHEDRAL],
  ['contact', TERM_CONTACT],
  ['repulsive', TERM_REPULSIVE],
];

const models: Array<[string, GoModel]> = [
  ['helix hairpin (36)', makeHelixHairpin(36)],
  ['random compact (40)', makeRandomCompact(40, 3)],
];

/** Three non-native conformations per model. */
function conformations(model: GoModel): Array<[string, Float64Array]> {
  // The third one is squeezed by 15 % so that plenty of non-native pairs are in
  // hard steric contact (otherwise the repulsive term would barely be tested).
  const squeezed = unrelatedConformation(model, 14);
  for (let k = 0; k < squeezed.length; k++) squeezed[k] *= 0.85;
  return [
    ['native + 1.5 Å noise', perturbedNative(model, 1.5, 12)],
    ['unrelated compact chain', unrelatedConformation(model, 13)],
    ['unrelated chain, squeezed 15 %', squeezed],
  ];
}

describe('analytic forces match numerical gradients', () => {
  for (const [modelName, model] of models) {
    for (const [confName, x] of conformations(model)) {
      for (const [termName, term] of TERMS) {
        it(`${termName}: ${modelName}, ${confName}`, () => {
          const ff = new ForceField(model, UNCAPPED);
          const f = new Float64Array(3 * model.n);
          ff.compute(x, f, term);
          const cmp = compareForces(f, numericalForces(ff, x, term));
          // The term must actually be doing something in this conformation.
          expect(cmp.compared).toBeGreaterThan(10);
          expect(cmp.maxForce).toBeGreaterThan(0.01);
          expect(cmp.maxRelative).toBeLessThan(1e-5);
          expect(cmp.maxAbsolute).toBeLessThan(1e-5 * Math.max(1, cmp.maxForce));
        });
      }
      it(`total: ${modelName}, ${confName}`, () => {
        const ff = new ForceField(model, UNCAPPED);
        const f = new Float64Array(3 * model.n);
        ff.compute(x, f, TERM_ALL);
        const cmp = compareForces(f, numericalForces(ff, x, TERM_ALL));
        expect(cmp.compared).toBeGreaterThan(3 * model.n * 0.9);
        expect(cmp.maxRelative).toBeLessThan(1e-5);
      });
    }
  }

  it('pull spring, harmonic regime and capped (constant-force) regime', () => {
    const model = makeHelixHairpin(36);
    const x = perturbedNative(model, 1.0, 21);
    for (const [k, cap] of [
      [3.0, Infinity],
      [3.0, 5.0],
    ] as const) {
      const ff = new ForceField(model, UNCAPPED);
      ff.setPull(7, 12.5, -3.0, 20.0, k);
      ff.pullForceCap = cap;
      const f = new Float64Array(3 * model.n);
      ff.compute(x, f, TERM_PULL);
      const cmp = compareForces(f, numericalForces(ff, x, TERM_PULL));
      expect(cmp.compared).toBe(3);
      expect(cmp.maxRelative).toBeLessThan(1e-5);
      const mag = Math.hypot(f[21], f[22], f[23]);
      if (cap === Infinity) {
        const d = Math.hypot(12.5 - x[21], -3.0 - x[22], 20.0 - x[23]);
        expect(mag).toBeCloseTo(k * d, 8);
        expect(ff.energy.pull).toBeCloseTo(0.5 * k * d * d, 8);
      } else {
        expect(mag).toBeCloseTo(cap, 10);
      }
      // The force points from the bead to the target.
      expect(f[21] * (12.5 - x[21]) + f[22] * (-3.0 - x[22]) + f[23] * (20.0 - x[23])).toBeGreaterThan(0);
      // And the total including the pull is still a gradient.
      ff.compute(x, f, TERM_ALL);
      expect(compareForces(f, numericalForces(ff, x, TERM_ALL)).maxRelative).toBeLessThan(1e-5);
    }
  });

  it('non-unit contact strengths (0, weakened, strengthened) and a global scale', () => {
    for (const [, model] of models) {
      const rng = new Rng(77);
      for (const [, x] of conformations(model)) {
        const ff = new ForceField(model, UNCAPPED);
        for (let k = 0; k < ff.nContacts; k++) {
          const u = rng.nextFloat();
          ff.contactStrength[k] = u < 0.2 ? 0 : u < 0.6 ? rng.uniform(0.05, 1) : rng.uniform(1, 2.5);
        }
        ff.contactScale = 0.8;
        const f = new Float64Array(3 * model.n);
        ff.compute(x, f, TERM_CONTACT);
        const cmp = compareForces(f, numericalForces(ff, x, TERM_CONTACT));
        expect(cmp.compared).toBeGreaterThan(10);
        expect(cmp.maxRelative).toBeLessThan(1e-5);
        ff.compute(x, f, TERM_ALL);
        expect(compareForces(f, numericalForces(ff, x, TERM_ALL)).maxRelative).toBeLessThan(1e-5);
      }
    }
  });
});

describe('energies agree with an independent, naive implementation', () => {
  // Written separately from forces.ts on purpose (atan2-based angles, Math.pow,
  // plain double loops) so that a consistent-but-wrong energy would be caught.
  function naive(model: GoModel, x: Float64Array, p: GoParams, rcFactor: number) {
    const n = model.n;
    const nat = model.native;
    let bond = 0;
    for (let i = 0; i < n - 1; i++) bond += p.kBond * (distance(x, i, i + 1) - distance(nat, i, i + 1)) ** 2;
    let angle = 0;
    for (let i = 0; i < n - 2; i++) {
      angle += p.kAngle * (bondAngle(x, i, i + 1, i + 2) - bondAngle(nat, i, i + 1, i + 2)) ** 2;
    }
    let dihedral = 0;
    for (let i = 0; i < n - 3; i++) {
      const d = dihedralAngle(x, i, i + 1, i + 2, i + 3) - dihedralAngle(nat, i, i + 1, i + 2, i + 3);
      dihedral += p.kDihedral1 * (1 - Math.cos(d)) + p.kDihedral3 * (1 - Math.cos(3 * d));
    }
    const isContact = new Set<number>();
    let contact = 0;
    for (let k = 0; k < model.contacts.length; k += 2) {
      const i = model.contacts[k];
      const j = model.contacts[k + 1];
      isContact.add(i * n + j);
      const s = distance(nat, i, j) / distance(x, i, j);
      contact += p.epsContact * (5 * Math.pow(s, 12) - 6 * Math.pow(s, 10));
    }
    let repulsive = 0;
    const rc = rcFactor * p.sigmaRepulsive;
    for (let i = 0; i < n; i++) {
      for (let j = i + 4; j < n; j++) {
        if (isContact.has(i * n + j)) continue;
        const r = distance(x, i, j);
        if (r >= rc) continue;
        const sr = Math.pow(p.sigmaRepulsive, 12);
        repulsive +=
          p.epsRepulsive * sr * (Math.pow(r, -12) - Math.pow(rc, -12) + 6 * Math.pow(rc, -14) * (r * r - rc * rc));
      }
    }
    return { bond, angle, dihedral, contact, repulsive };
  }

  for (const [modelName, model] of models) {
    it(modelName, () => {
      for (const [, x] of conformations(model)) {
        const ff = new ForceField(model, UNCAPPED);
        const f = new Float64Array(3 * model.n);
        ff.compute(x, f);
        const ref = naive(model, x, UNCAPPED, 2);
        const rel = (a: number, b: number) => Math.abs(a - b) / Math.max(1e-12, Math.abs(b));
        expect(rel(ff.energy.bond, ref.bond)).toBeLessThan(1e-10);
        expect(rel(ff.energy.angle, ref.angle)).toBeLessThan(1e-10);
        expect(rel(ff.energy.dihedral, ref.dihedral)).toBeLessThan(1e-10);
        expect(rel(ff.energy.contact, ref.contact)).toBeLessThan(1e-10);
        expect(rel(ff.energy.repulsive, ref.repulsive)).toBeLessThan(1e-10);
        expect(ff.energy.potential).toBeCloseTo(
          ff.energy.bond + ff.energy.angle + ff.energy.dihedral + ff.energy.contact + ff.energy.repulsive,
          9,
        );
      }
    });
  }

  it('the smooth cutoff changes the repulsion only slightly relative to a bare (σ/r)^12', () => {
    const model = makeRandomCompact(40, 3);
    const x = unrelatedConformation(model, 5);
    const f = new Float64Array(3 * model.n);
    const cut = new ForceField(model, UNCAPPED);
    cut.compute(x, f, TERM_REPULSIVE);
    // A cutoff of 100 σ is, for a 40-bead chain, no cutoff at all.
    const bare = new ForceField(model, UNCAPPED, { repulsiveCutoffFactor: 100 });
    const fb = new Float64Array(3 * model.n);
    bare.compute(x, fb, TERM_REPULSIVE);
    let pure = 0;
    for (let i = 0; i < model.n; i++) {
      for (let j = i + 4; j < model.n; j++) {
        if (model.contacts.some((_, k) => k % 2 === 0 && model.contacts[k] === i && model.contacts[k + 1] === j)) continue;
        pure += Math.pow(4 / distance(x, i, j), 12);
      }
    }
    expect(Math.abs(bare.energy.repulsive - pure) / pure).toBeLessThan(1e-9);
    expect(pure).toBeGreaterThan(1);
    let within = 0;
    for (let i = 0; i < model.n; i++) {
      for (let j = i + 4; j < model.n; j++) if (distance(x, i, j) < 8) within++;
    }
    // Analytically, bare - shifted = (σ/rc)^12 [1 + 6 (1 - r²/rc²)] per pair inside
    // the cutoff: between 2.4e-4 and 1.7e-3 ε. The force differs by 12 (σ/rc)^12 r/rc²,
    // at most 3.7e-4 ε/Å per pair.
    const dE = pure - cut.energy.repulsive;
    let dmax = 0;
    for (let k = 0; k < f.length; k++) dmax = Math.max(dmax, Math.abs(f[k] - fb[k]));
    console.log(
      `[cutoff] E_rep bare=${pure.toFixed(4)} shifted=${cut.energy.repulsive.toFixed(4)} ` +
        `(${within} pairs within 8 Å, ${(dE / within).toExponential(2)} ε per pair), ` +
        `max |ΔF| = ${dmax.toExponential(2)} of max |F| = ${maxAbs(fb).toFixed(2)} ε/Å`,
    );
    expect(dE).toBeGreaterThan(0);
    expect(dE).toBeLessThan(1.71e-3 * within);
    expect(dmax).toBeLessThan(0.01);
  });
});

describe('invariances', () => {
  for (const [modelName, model] of models) {
    it(`net force and net torque vanish without a pull: ${modelName}`, () => {
      for (const [, x] of conformations(model)) {
        const ff = new ForceField(model, UNCAPPED);
        const f = new Float64Array(3 * model.n);
        for (const [, term] of [...TERMS, ['total', TERM_ALL] as [string, number]]) {
          ff.compute(x, f, term);
          const scale = Math.max(1, maxAbs(f));
          const net = netForceAndTorque(x, f);
          expect(net.force / scale).toBeLessThan(1e-11);
          // Torque is |x| × |F| in size, so compare against that scale.
          expect(net.torque / (scale * 30)).toBeLessThan(1e-11);
        }
      }
    });
  }

  it('a pull does produce a net force (sanity check of the test above)', () => {
    const model = makeHelixHairpin(36);
    const x = perturbedNative(model, 1, 4);
    const ff = new ForceField(model, UNCAPPED);
    ff.setPull(3, 30, 0, 0, 1);
    const f = new Float64Array(3 * model.n);
    ff.compute(x, f);
    expect(netForceAndTorque(x, f).force).toBeGreaterThan(1);
  });

  it('energies are unchanged by rotating and translating the conformation', () => {
    const model = makeRandomCompact(40, 3);
    const x = perturbedNative(model, 1.2, 9);
    const y = new Float64Array(x.length);
    // Rotation by 0.7 rad about the axis (1,2,3)/sqrt(14), then a shift.
    const [ux, uy, uz] = [1 / Math.sqrt(14), 2 / Math.sqrt(14), 3 / Math.sqrt(14)];
    const c = Math.cos(0.7);
    const s = Math.sin(0.7);
    for (let a = 0; a < x.length; a += 3) {
      const [px, py, pz] = [x[a], x[a + 1], x[a + 2]];
      const dot = ux * px + uy * py + uz * pz;
      y[a] = c * px + s * (uy * pz - uz * py) + (1 - c) * dot * ux + 5;
      y[a + 1] = c * py + s * (uz * px - ux * pz) + (1 - c) * dot * uy - 7;
      y[a + 2] = c * pz + s * (ux * py - uy * px) + (1 - c) * dot * uz + 11;
    }
    const ff = new ForceField(model, UNCAPPED);
    const f = new Float64Array(x.length);
    const e1 = ff.compute(x, f);
    const e2 = ff.compute(y, f);
    expect(Math.abs(e1 - e2) / Math.abs(e1)).toBeLessThan(1e-11);
  });
});

describe('the native structure', () => {
  for (const [modelName, model] of models) {
    it(`bonded energy is zero and native is a force minimum: ${modelName}`, () => {
      const ff = new ForceField(model, UNCAPPED);
      const x = Float64Array.from(model.native);
      const f = new Float64Array(3 * model.n);
      ff.compute(x, f, TERM_BOND | TERM_ANGLE | TERM_DIHEDRAL | TERM_CONTACT);
      expect(ff.energy.bond).toBeLessThan(1e-20);
      expect(ff.energy.angle).toBeLessThan(1e-20);
      expect(ff.energy.dihedral).toBeLessThan(1e-12);
      // Every native contact sits exactly at the bottom of its well.
      expect(ff.energy.contact).toBeCloseTo(-ff.nContacts, 9);
      expect(ff.nContacts).toBeGreaterThan(model.n);
      expect(maxBeadForce(f)).toBeLessThan(1e-9);

      // With the non-native repulsion included the residual force is small but
      // not exactly zero (a few non-contact pairs sit inside the 8 Å cutoff).
      ff.compute(x, f, TERM_ALL);
      const residual = maxBeadForce(f);
      console.log(`[native] ${modelName}: max |F| at native = ${residual.toExponential(2)} ε/Å, E_rep = ${ff.energy.repulsive.toExponential(2)}`);
      expect(residual).toBeLessThan(0.01);

      // A true minimum, not a saddle: every small random displacement raises the energy.
      const e0 = ff.energy.potential;
      const rng = new Rng(5);
      const y = new Float64Array(x.length);
      for (let trial = 0; trial < 200; trial++) {
        for (let k = 0; k < x.length; k++) y[k] = x[k] + 0.05 * rng.gaussian();
        expect(ff.compute(y, f, TERM_ALL)).toBeGreaterThan(e0);
      }
    });

    it(`the mirror image has clearly higher dihedral energy (handedness): ${modelName}`, () => {
      const ff = new ForceField(model, UNCAPPED);
      const x = Float64Array.from(model.native);
      for (let a = 0; a < x.length; a += 3) x[a] = -x[a];
      const f = new Float64Array(3 * model.n);
      ff.compute(x, f);
      // A reflection keeps every distance and angle, so only the dihedral term can tell.
      expect(ff.energy.bond).toBeLessThan(1e-20);
      expect(ff.energy.angle).toBeLessThan(1e-20);
      expect(ff.energy.contact).toBeCloseTo(-ff.nContacts, 9);
      const perDihedral = ff.energy.dihedral / (model.n - 3);
      console.log(`[mirror] ${modelName}: dihedral energy of mirror image = ${ff.energy.dihedral.toFixed(2)} ε (${perDihedral.toFixed(2)} per dihedral)`);
      expect(perDihedral).toBeGreaterThan(0.5);
    });
  }
});

describe('geometry conventions', () => {
  it('a right-handed helix has positive dihedrals near +50° and a 91° bond angle', () => {
    // Right-handed: counter-clockwise in x-y while advancing along +z.
    const n = 12;
    const x = new Float64Array(3 * n);
    for (let i = 0; i < n; i++) {
      const a = (i * 100 * Math.PI) / 180;
      x[3 * i] = 2.3 * Math.cos(a);
      x[3 * i + 1] = 2.3 * Math.sin(a);
      x[3 * i + 2] = 1.5 * i;
    }
    expect(distance(x, 0, 1)).toBeCloseTo(3.83, 1);
    expect((bondAngle(x, 0, 1, 2) * 180) / Math.PI).toBeGreaterThan(88);
    expect((bondAngle(x, 0, 1, 2) * 180) / Math.PI).toBeLessThan(93);
    const phi = (dihedralAngle(x, 0, 1, 2, 3) * 180) / Math.PI;
    expect(phi).toBeGreaterThan(45);
    expect(phi).toBeLessThan(55);
    // And its mirror image is left-handed with the opposite sign.
    for (let i = 0; i < n; i++) x[3 * i] = -x[3 * i];
    expect((dihedralAngle(x, 0, 1, 2, 3) * 180) / Math.PI).toBeCloseTo(-phi, 9);
  });

  it('buildChain reproduces the requested bond lengths, angles and dihedrals', () => {
    const n = 25;
    const rng = new Rng(8);
    const bonds = Float64Array.from({ length: n - 1 }, () => rng.uniform(3.6, 4.0));
    const angles = Float64Array.from({ length: n - 2 }, () => rng.uniform(1.4, 2.6));
    const dihedrals = Float64Array.from({ length: n - 3 }, () => rng.uniform(-3.1, 3.1));
    const x = new Float64Array(3 * n);
    buildChain(n, bonds, angles, dihedrals, x);
    for (let i = 0; i < n - 1; i++) expect(distance(x, i, i + 1)).toBeCloseTo(bonds[i], 10);
    for (let i = 0; i < n - 2; i++) expect(bondAngle(x, i, i + 1, i + 2)).toBeCloseTo(angles[i], 10);
    for (let i = 0; i < n - 3; i++) expect(dihedralAngle(x, i, i + 1, i + 2, i + 3)).toBeCloseTo(dihedrals[i], 9);
  });
});

describe('neighbour list', () => {
  it('gives the same energies and forces as the plain all-pairs loop, along a random walk', () => {
    const model = makeRandomCompact(60, 4);
    const withList = new ForceField(model, UNCAPPED, { neighborList: true });
    const without = new ForceField(model, UNCAPPED, { neighborList: false });
    const x = perturbedNative(model, 0.5, 3);
    const f1 = new Float64Array(x.length);
    const f2 = new Float64Array(x.length);
    const rng = new Rng(19);
    let worst = 0;
    for (let step = 0; step < 3000; step++) {
      // Diffuse and slowly swell so pairs keep crossing the cutoff and the list keeps rebuilding.
      for (let k = 0; k < x.length; k++) x[k] = x[k] * 1.0002 + 0.08 * rng.gaussian();
      const e1 = withList.compute(x, f1);
      const e2 = without.compute(x, f2);
      expect(Math.abs(e1 - e2)).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(e2)));
      for (let k = 0; k < x.length; k++) worst = Math.max(worst, Math.abs(f1[k] - f2[k]) / Math.max(1, Math.abs(f2[k])));
    }
    expect(worst).toBeLessThan(1e-10);
    expect(withList.listBuilds).toBeGreaterThan(5);
    expect(withList.listBuilds).toBeLessThan(1500);
  });
});

describe('numerical safety and caps', () => {
  it('stays finite for collinear beads (θ = π, undefined dihedral) and coincident beads (r = 0)', () => {
    const model = makeHelixHairpin(20);
    const ff = new ForceField(model, DEFAULT_PARAMS);
    const n = model.n;
    const f = new Float64Array(3 * n);
    // Perfectly straight chain along x.
    const straight = new Float64Array(3 * n);
    for (let i = 0; i < n; i++) straight[3 * i] = 3.8 * i;
    expect(Number.isFinite(ff.compute(straight, f))).toBe(true);
    expect(allFinite(f)).toBe(true);
    // Chain folded back on itself: θ = 0 everywhere, many beads exactly on top of each other.
    const zigzag = new Float64Array(3 * n);
    for (let i = 0; i < n; i++) zigzag[3 * i] = i % 2 === 0 ? 0 : 3.8;
    expect(Number.isFinite(ff.compute(zigzag, f))).toBe(true);
    expect(allFinite(f)).toBe(true);
    // Everything at one point.
    const collapsed = new Float64Array(3 * n);
    expect(Number.isFinite(ff.compute(collapsed, f))).toBe(true);
    expect(allFinite(f)).toBe(true);
    // Nearly, but not exactly, degenerate.
    const rng = new Rng(2);
    for (let k = 0; k < collapsed.length; k++) collapsed[k] = 1e-9 * rng.gaussian();
    expect(Number.isFinite(ff.compute(collapsed, f))).toBe(true);
    expect(allFinite(f)).toBe(true);
    expect(maxBeadForce(f)).toBeLessThanOrEqual(DEFAULT_PARAMS.forceCap * (1 + 1e-12));
  });

  it('the per-bead cap rescales the magnitude and keeps the direction', () => {
    const model = makeRandomCompact(40, 3);
    const x = unrelatedConformation(model, 6);
    // Squash the chain so that there are serious clashes.
    for (let k = 0; k < x.length; k++) x[k] *= 0.55;
    const free = new ForceField(model, UNCAPPED);
    const capped = new ForceField(model, { ...DEFAULT_PARAMS, forceCap: 50 });
    const f0 = new Float64Array(x.length);
    const f1 = new Float64Array(x.length);
    free.compute(x, f0);
    capped.compute(x, f1);
    expect(maxBeadForce(f0)).toBeGreaterThan(500);
    let nCapped = 0;
    for (let a = 0; a < x.length; a += 3) {
      const m0 = Math.hypot(f0[a], f0[a + 1], f0[a + 2]);
      const m1 = Math.hypot(f1[a], f1[a + 1], f1[a + 2]);
      if (m0 > 50) {
        nCapped++;
        expect(m1).toBeCloseTo(50, 9);
        const cos = (f0[a] * f1[a] + f0[a + 1] * f1[a + 1] + f0[a + 2] * f1[a + 2]) / (m0 * m1);
        expect(cos).toBeCloseTo(1, 12);
      } else {
        expect(m1).toBeCloseTo(m0, 12);
      }
    }
    expect(nCapped).toBeGreaterThan(0);
    expect(capped.capCount).toBe(nCapped);
    expect(capped.maxForce).toBeCloseTo(maxBeadForce(f0), 6);
    // The energy is reported for the true (uncapped) potential.
    expect(capped.energy.potential).toBeCloseTo(free.energy.potential, 6);
  });

  it('strength 0 turns a native contact into an ordinary repulsive pair; strength 2 doubles its well', () => {
    const model = makeHelixHairpin(36);
    const x = Float64Array.from(model.native);
    const f = new Float64Array(x.length);
    const ff = new ForceField(model, UNCAPPED);
    ff.compute(x, f, TERM_CONTACT);
    expect(ff.energy.contact).toBeCloseTo(-ff.nContacts, 9);
    ff.contactStrength[0] = 2;
    ff.compute(x, f, TERM_CONTACT);
    expect(ff.energy.contact).toBeCloseTo(-ff.nContacts - 1, 9);
    ff.contactStrength.fill(0);
    ff.compute(x, f, TERM_CONTACT);
    // No attraction left anywhere: the energy is purely repulsive (>= 0) ...
    expect(ff.energy.contact).toBeGreaterThanOrEqual(0);
    // ... and equals what a model without any native contacts would give for those pairs.
    const noContacts = new ForceField({ ...model, contacts: [] }, UNCAPPED);
    const g = new Float64Array(x.length);
    noContacts.compute(x, g, TERM_REPULSIVE);
    const withContacts = new ForceField(model, UNCAPPED);
    const h = new Float64Array(x.length);
    withContacts.compute(x, h, TERM_REPULSIVE);
    expect(ff.energy.contact + withContacts.energy.repulsive).toBeCloseTo(noContacts.energy.repulsive, 10);
    for (let k = 0; k < x.length; k++) expect(f[k] + h[k]).toBeCloseTo(g[k], 10);
  });
});
