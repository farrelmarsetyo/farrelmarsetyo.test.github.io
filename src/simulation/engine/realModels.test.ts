/**
 * The same core checks as the synthetic tests, run on the bundled protein
 * models when their JSON files exist (they are produced by another build step,
 * so every test here is skipped rather than failed if none are present).
 */
import { describe, expect, it } from 'vitest';
import type { GoModel } from '../types';
import { GoEngine } from './GoEngine';
import { ForceField, TERM_ALL, TERM_ANGLE, TERM_BOND, TERM_CONTACT, TERM_DIHEDRAL } from './forces';
import { bondAngle } from './geometry';
import { DEFAULT_PARAMS } from './params';
import { compareForces, maxBeadForce, netForceAndTorque, numericalForces, perturbedNative } from './testUtils';

const files = import.meta.glob('../data/*.json', { eager: true }) as Record<string, { default?: unknown }>;

function isModel(v: unknown): v is GoModel {
  const m = v as Partial<GoModel> | null;
  return !!m && typeof m.n === 'number' && Array.isArray(m.native) && Array.isArray(m.contacts) && m.native.length === 3 * m.n;
}

const models: GoModel[] = [];
for (const key of Object.keys(files).sort()) {
  const candidate = files[key].default ?? files[key];
  if (isModel(candidate)) models.push(candidate);
}

const UNCAPPED = { ...DEFAULT_PARAMS, forceCap: Infinity };

describe.skipIf(models.length === 0)('bundled protein models', () => {
  for (const model of models) {
    describe(`${model.id} (${model.n} residues, ${model.contacts.length / 2} contacts)`, () => {
      it('forces match numerical gradients on a perturbed conformation; no net force or torque', () => {
        const ff = new ForceField(model, UNCAPPED);
        const x = perturbedNative(model, 1.0, 3);
        const f = new Float64Array(3 * model.n);
        ff.compute(x, f, TERM_ALL);
        const cmp = compareForces(f, numericalForces(ff, x, TERM_ALL));
        expect(cmp.compared).toBeGreaterThan(3 * model.n * 0.9);
        expect(cmp.maxRelative).toBeLessThan(1e-5);
        const net = netForceAndTorque(x, f);
        expect(net.force / cmp.maxForce).toBeLessThan(1e-10);
        expect(net.torque / (cmp.maxForce * 50)).toBeLessThan(1e-10);
      });

      it('native: bonded energy 0, every contact at the bottom of its well, Q = 1, RMSD = 0', () => {
        const ff = new ForceField(model, UNCAPPED);
        const x = Float64Array.from(model.native);
        const f = new Float64Array(3 * model.n);
        ff.compute(x, f, TERM_BOND | TERM_ANGLE | TERM_DIHEDRAL | TERM_CONTACT);
        expect(ff.energy.bond + ff.energy.angle).toBeLessThan(1e-18);
        expect(ff.energy.dihedral).toBeLessThan(1e-10);
        expect(ff.energy.contact).toBeCloseTo(-ff.nContacts, 8);
        expect(maxBeadForce(f)).toBeLessThan(1e-8);
        ff.compute(x, f, TERM_ALL);
        let widest = 0;
        for (let i = 0; i < model.n - 2; i++) widest = Math.max(widest, bondAngle(x, i, i + 1, i + 2));
        console.log(
          `[real] ${model.id}: residual max |F| at native (non-native repulsion only) = ${maxBeadForce(f).toFixed(3)} ε/Å, ` +
            `E_rep(native) = ${ff.energy.repulsive.toFixed(3)} ε, widest native bond angle = ${((widest * 180) / Math.PI).toFixed(1)}°`,
        );
        const e = new GoEngine(model);
        expect(e.getQ()).toBe(1);
        expect(e.getRmsd()).toBeLessThan(1e-6);
      });

      it('runs cleanly at its native temperature and from an extended chain (no cap, no rollback)', () => {
        const e = new GoEngine(model, { seed: 1 });
        e.step(30000);
        expect(e.recoveries).toBe(0);
        expect(e.capEvents).toBe(0);
        const qNative = e.getQ();
        const rmsdNative = e.getRmsd();
        expect(Number.isFinite(qNative)).toBe(true);
        e.setExtended(1);
        expect(e.getQ()).toBe(0);
        e.step(30000);
        expect(e.recoveries).toBe(0);
        expect(e.capEvents).toBe(0);
        console.log(
          `[real] ${model.id}: T = ${e.temperature}: after 30,000 steps from native Q = ${qNative.toFixed(2)}, RMSD = ${rmsdNative.toFixed(2)} Å; ` +
            `30,000 steps after an extended start Q = ${e.getQ().toFixed(2)}`,
        );
      });
    });
  }
});
