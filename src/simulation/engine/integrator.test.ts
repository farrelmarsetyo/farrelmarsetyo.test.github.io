import { describe, expect, it } from 'vitest';
import type { GoModel, GoParams } from '../types';
import { ForceField } from './forces';
import {
  LangevinIntegrator,
  RECOMMENDED_DT,
  drawVelocities,
  fastestBondFrequency,
  kineticEnergy,
} from './integrator';
import { DEFAULT_PARAMS } from './params';
import { Rng } from './rng';
import { makeContactFreeChain, makeHelixHairpin, makeRandomCompact } from './synthetic';

const UNCAPPED: GoParams = { ...DEFAULT_PARAMS, forceCap: Infinity };

interface Sim {
  ff: ForceField;
  rng: Rng;
  x: Float64Array;
  v: Float64Array;
  f: Float64Array;
  n: number;
}

function makeSim(model: GoModel, params: GoParams, seed: number, temperature: number): Sim {
  const ff = new ForceField(model, params);
  const rng = new Rng(seed);
  const n = model.n;
  const x = Float64Array.from(model.native);
  const v = new Float64Array(3 * n);
  const f = new Float64Array(3 * n);
  drawVelocities(v, n, temperature, rng);
  ff.compute(x, f);
  return { ff, rng, x, v, f, n };
}

/** Equilibrate with the thermostat, then return a snapshot to start NVE runs from. */
function equilibrated(model: GoModel, temperature: number, seed: number): { x: Float64Array; v: Float64Array } {
  const s = makeSim(model, UNCAPPED, seed, temperature);
  new LangevinIntegrator(s.ff, s.rng, 0.005, temperature, 1).run(s.x, s.v, s.f, 20000);
  return { x: Float64Array.from(s.x), v: Float64Array.from(s.v) };
}

interface NveResult {
  dt: number;
  /** RMS fluctuation of the total energy about its mean, per bead. */
  rms: number;
  /** Largest |E - E0| per bead. */
  maxDev: number;
  /** Least-squares slope of E(t) per bead per τ. */
  drift: number;
  blewUp: boolean;
}

function runNve(model: GoModel, start: { x: Float64Array; v: Float64Array }, dt: number, duration: number): NveResult {
  const s = makeSim(model, UNCAPPED, 1, 0);
  s.x.set(start.x);
  s.v.set(start.v);
  const e0 = s.ff.compute(s.x, s.f) + kineticEnergy(s.v, s.n);
  const integ = new LangevinIntegrator(s.ff, s.rng, dt, 0, 0);
  const every = Math.max(1, Math.round(0.1 / dt));
  const samples = Math.round(duration / (every * dt));
  const ts: number[] = [];
  const es: number[] = [];
  let maxDev = 0;
  let blewUp = false;
  for (let k = 0; k < samples; k++) {
    integ.run(s.x, s.v, s.f, every);
    const e = s.ff.energy.potential + kineticEnergy(s.v, s.n);
    if (!Number.isFinite(e) || Math.abs(e - e0) > 10 * s.n) {
      blewUp = true;
      break;
    }
    ts.push((k + 1) * every * dt);
    es.push(e);
    maxDev = Math.max(maxDev, Math.abs(e - e0));
  }
  const m = es.length;
  const tm = ts.reduce((a, b) => a + b, 0) / m;
  const em = es.reduce((a, b) => a + b, 0) / m;
  let num = 0;
  let den = 0;
  let var_ = 0;
  for (let i = 0; i < m; i++) {
    num += (ts[i] - tm) * (es[i] - em);
    den += (ts[i] - tm) ** 2;
    var_ += (es[i] - em) ** 2;
  }
  return { dt, rms: Math.sqrt(var_ / m) / s.n, maxDev: maxDev / s.n, drift: num / den / s.n, blewUp };
}

describe('timestep', () => {
  it('the recommended dt resolves the fastest bond vibration with about 20 steps per period', () => {
    const omega = fastestBondFrequency(DEFAULT_PARAMS.kBond);
    expect(omega).toBeCloseTo(Math.sqrt(800), 10);
    const period = (2 * Math.PI) / omega;
    expect(period / RECOMMENDED_DT).toBeGreaterThan(20);
    expect(period / RECOMMENDED_DT).toBeLessThan(40);
    // And sits a comfortable factor below the Verlet stability limit 2/ω.
    expect(2 / omega / RECOMMENDED_DT).toBeGreaterThan(5);
  });

  it('NVE energy conservation vs timestep (friction 0): error ∝ dt², no drift at the recommended dt', () => {
    // The hairpin is used because its bond angles stay far from 180°; see the
    // note on the dihedral singularity in the next test.
    const model = makeHelixHairpin(36);
    const start = equilibrated(model, 0.5, 5);
    const dts = [0.0025, 0.005, 0.01, 0.02, 0.04];
    const results = dts.map((dt) => runNve(model, start, dt, 200));
    console.log('[NVE] helix hairpin (36), started from a T = 0.5 equilibrium snapshot, 200 τ per run');
    console.log('[NVE]     dt    rms(E)/bead   max|E-E0|/bead   drift/bead/τ');
    for (const r of results) {
      console.log(
        `[NVE] ${r.dt.toFixed(4)}   ${r.rms.toExponential(2)}      ${r.maxDev.toExponential(2)}        ${r.drift.toExponential(2)}${r.blewUp ? '  BLEW UP' : ''}`,
      );
    }
    for (const r of results) expect(r.blewUp).toBe(false);
    // Second-order integrator: halving dt cuts the energy error by about 4.
    for (let i = 1; i < results.length; i++) {
      const ratio = results[i].rms / results[i - 1].rms;
      expect(ratio).toBeGreaterThan(2.8);
      expect(ratio).toBeLessThan(5.7);
    }
    const rec = results.find((r) => r.dt === RECOMMENDED_DT);
    expect(rec).toBeDefined();
    if (rec) {
      // Thermal energy per bead is 1.5 T = 0.75 ε here; the error is ~0.1 % of that.
      expect(rec.rms).toBeLessThan(1e-3);
      expect(rec.maxDev).toBeLessThan(5e-3);
      // Systematic drift over 200 τ stays below the fluctuation itself.
      expect(Math.abs(rec.drift) * 200).toBeLessThan(rec.rms);
    }
  });

  it('dt beyond the stability limit 2/ω_max blows up; dt at half the limit does not', () => {
    const limit = 2 / fastestBondFrequency(DEFAULT_PARAMS.kBond); // 0.0707 τ for a straight chain
    const rows: string[] = [];
    for (const model of [makeHelixHairpin(36), makeRandomCompact(76, 7)]) {
      const start = equilibrated(model, 0.5, 3);
      const safe = runNve(model, start, 0.5 * limit, 100);
      const over = runNve(model, start, 1.3 * limit, 100);
      rows.push(`[stability] ${model.id}: dt=${(0.5 * limit).toFixed(4)} blewUp=${safe.blewUp} max|ΔE|/bead=${safe.maxDev.toExponential(2)}; dt=${(1.3 * limit).toFixed(4)} blewUp=${over.blewUp}`);
      expect(safe.blewUp).toBe(false);
      expect(over.blewUp).toBe(true);
    }
    for (const r of rows) console.log(r);
  });
});

/** Time-averaged kinetic temperature 2<KE>/(3n) over a Langevin run. */
function averageKineticTemperature(s: Sim, integ: LangevinIntegrator, equilSteps: number, steps: number): number {
  integ.run(s.x, s.v, s.f, equilSteps);
  let sum = 0;
  let count = 0;
  for (let k = 0; k < steps; k += 10) {
    integ.run(s.x, s.v, s.f, 10);
    sum += kineticEnergy(s.v, s.n);
    count++;
  }
  return (2 * sum) / count / (3 * s.n);
}

describe('Langevin thermostat', () => {
  const cases: Array<[string, GoModel, number, number]> = [
    ['hairpin, T=0.5, γ=1', makeHelixHairpin(36), 0.5, 1],
    ['hairpin, T=1.2, γ=0.2', makeHelixHairpin(36), 1.2, 0.2],
    ['random compact 56, T=0.8, γ=1', makeRandomCompact(56, 2), 0.8, 1],
    ['random compact 56, T=0.3, γ=5', makeRandomCompact(56, 2), 0.3, 5],
  ];
  for (const [name, model, temperature, friction] of cases) {
    it(`reproduces the target kinetic temperature within 2 %: ${name}`, () => {
      const s = makeSim(model, DEFAULT_PARAMS, 17, temperature);
      const integ = new LangevinIntegrator(s.ff, s.rng, RECOMMENDED_DT, temperature, friction);
      const tKin = averageKineticTemperature(s, integ, 5000, 150000);
      console.log(`[thermostat] ${name}: <T_kin> = ${tKin.toFixed(4)} (target ${temperature}, ${(100 * (tKin / temperature - 1)).toFixed(2)} %)`);
      expect(Math.abs(tKin / temperature - 1)).toBeLessThan(0.02);
    });
  }

  it('follows temperature and friction changes made during a run', () => {
    const model = makeHelixHairpin(36);
    const s = makeSim(model, DEFAULT_PARAMS, 23, 0.4);
    const integ = new LangevinIntegrator(s.ff, s.rng, RECOMMENDED_DT, 0.4, 1);
    const t1 = averageKineticTemperature(s, integ, 3000, 60000);
    integ.setTemperature(1.6);
    const t2 = averageKineticTemperature(s, integ, 3000, 60000);
    integ.setFriction(0.1);
    integ.setTemperature(0.8);
    // Weaker friction: allow several relaxation times (1/γ = 10 τ) before averaging.
    const t3 = averageKineticTemperature(s, integ, 10000, 100000);
    console.log(`[thermostat] on-the-fly changes: ${t1.toFixed(3)} (0.4) -> ${t2.toFixed(3)} (1.6) -> ${t3.toFixed(3)} (0.8)`);
    expect(Math.abs(t1 / 0.4 - 1)).toBeLessThan(0.03);
    expect(Math.abs(t2 / 1.6 - 1)).toBeLessThan(0.03);
    expect(Math.abs(t3 / 0.8 - 1)).toBeLessThan(0.03);
  });

  it('samples the exact Boltzmann distribution of bonds, angles and dihedrals of a free chain', () => {
    // For a chain with only bonded terms, the internal coordinates are
    // statistically independent with weights r² e^{-V/T}, sin θ e^{-V/T} and
    // e^{-V/T}, so the exact mean energy of every term is a 1-D integral. This
    // checks the positions (not just velocities) are sampled correctly.
    // A short chain and low friction are used because the dihedrals of a long
    // chain relax slowly (measured: a 40-bead chain at γ = 1 still reads 3 % low
    // after 6000 τ, while 8 different seeds of this setup scatter by 0.8 %).
    const n = 16;
    const model = makeContactFreeChain(n);
    const params: GoParams = { ...DEFAULT_PARAMS, epsRepulsive: 0 };
    const T = 1.0;
    const s = makeSim(model, params, 31, T);
    expect(s.ff.nContacts).toBe(0);
    const integ = new LangevinIntegrator(s.ff, s.rng, RECOMMENDED_DT, T, 0.3);
    integ.run(s.x, s.v, s.f, 20000);
    let eb = 0;
    let ea = 0;
    let ed = 0;
    let count = 0;
    for (let k = 0; k < 1200000; k += 20) {
      integ.run(s.x, s.v, s.f, 20);
      expect(s.ff.energy.repulsive).toBe(0);
      eb += s.ff.energy.bond;
      ea += s.ff.energy.angle;
      ed += s.ff.energy.dihedral;
      count++;
    }
    const bond = eb / count / (n - 1);
    const angle = ea / count / (n - 2);
    const dihedral = ed / count / (n - 3);

    const integrate = (lo: number, hi: number, weight: (q: number) => number, energy: (q: number) => number) => {
      const m = 20000;
      let num = 0;
      let den = 0;
      for (let i = 0; i < m; i++) {
        const q = lo + ((i + 0.5) * (hi - lo)) / m;
        const w = weight(q) * Math.exp(-energy(q) / T);
        num += w * energy(q);
        den += w;
      }
      return num / den;
    };
    const r0 = 3.8;
    const theta0 = (120 * Math.PI) / 180;
    const exactBond = integrate(0, 8, (r) => r * r, (r) => params.kBond * (r - r0) ** 2);
    const exactAngle = integrate(0, Math.PI, (t) => Math.sin(t), (t) => params.kAngle * (t - theta0) ** 2);
    const exactDihedral = integrate(-Math.PI, Math.PI, () => 1, (p) => params.kDihedral1 * (1 - Math.cos(p)) + params.kDihedral3 * (1 - Math.cos(3 * p)));
    console.log(
      `[boltzmann] mean energy per term at T = 1: bond ${bond.toFixed(4)} (exact ${exactBond.toFixed(4)}), ` +
        `angle ${angle.toFixed(4)} (exact ${exactAngle.toFixed(4)}), dihedral ${dihedral.toFixed(4)} (exact ${exactDihedral.toFixed(4)})`,
    );
    // Tolerances are about 4-5 standard deviations of the seed-to-seed scatter.
    expect(Math.abs(bond / exactBond - 1)).toBeLessThan(0.025);
    expect(Math.abs(angle / exactAngle - 1)).toBeLessThan(0.025);
    expect(Math.abs(dihedral / exactDihedral - 1)).toBeLessThan(0.04);
  });

  it('with friction 0 the random stream is not consumed and the run is time-reversible', () => {
    const model = makeHelixHairpin(36);
    const start = equilibrated(model, 0.5, 9);
    const s = makeSim(model, UNCAPPED, 1, 0);
    s.x.set(start.x);
    s.v.set(start.v);
    s.ff.compute(s.x, s.f);
    s.rng.seed(99);
    const probe = new Rng(99);
    const integ = new LangevinIntegrator(s.ff, s.rng, RECOMMENDED_DT, 0.5, 0);
    integ.run(s.x, s.v, s.f, 500);
    expect(s.rng.nextInt32()).toBe(probe.nextInt32());
    // Flip the velocities and integrate back: velocity Verlet retraces its path.
    for (let k = 0; k < s.v.length; k++) s.v[k] = -s.v[k];
    integ.run(s.x, s.v, s.f, 500);
    let worst = 0;
    for (let k = 0; k < s.x.length; k++) worst = Math.max(worst, Math.abs(s.x[k] - start.x[k]));
    expect(worst).toBeLessThan(1e-6);
  });
});
