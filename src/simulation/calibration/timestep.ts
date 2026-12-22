/**
 * Experiment 1: how large can the timestep be on the real proteins?
 * Farrel: you do not need to open this folder.
 *
 *   npx tsx src/simulation/calibration/timestep.ts
 *
 * Two measurements per protein and timestep:
 *
 *  (a) NVE (friction 0): start from a snapshot equilibrated with the thermostat
 *      at temperature T ("native" = a cool folded state, "hot" = an unfolded
 *      chain well above melting), switch the thermostat off and follow the
 *      total energy. Reported per bead: rms fluctuation about the mean, the
 *      drift between the first and last fifth of the run, and whether the run
 *      survived (no rollback, no force cap).
 *
 *  (b) Langevin: the thermostat hides energy errors, so what matters for the
 *      site is whether equilibrium averages move with dt. Reported: kinetic
 *      temperature, mean potential energy per bead and mean Q at a fixed
 *      thermostat temperature, compared with the smallest dt.
 */
import { GoEngine } from '../engine';
import { PROTEIN_IDS, argList, argNumber, argNumbers, fmt, loadModel, parseArgs, printTable, runJobs, saveResult } from './common';

interface Job {
  id: string;
  kind: 'nve' | 'langevin';
  state: 'native' | 'hot';
  temperature: number;
  dt: number;
  seed: number;
}

interface Result {
  rms: number;
  drift: number;
  maxDev: number;
  recoveries: number;
  capEvents: number;
  tKin: number;
  ePot: number;
  q: number;
}

const args = parseArgs();
const ids = argList(args, 'proteins', PROTEIN_IDS);
const dts = argNumbers(args, 'dt', [0.005, 0.01, 0.015, 0.02, 0.025, 0.03, 0.04]);
const T_NATIVE = 0.5;
const T_HOT = 1.4;
const NVE_TIME = 2000; // τ
const LANGEVIN_TIME = argNumber(args, 'langevin-time', 20000); // τ
const only = args.only; // 'nve' or 'langevin' to run one half
const SEEDS = [1, 2, 3];

function run(job: Job): Result {
  const model = loadModel(job.id);
  const n = model.n;
  if (job.kind === 'nve') {
    // Equilibrate with a conservative timestep so every dt starts from the same snapshot.
    const e = new GoEngine(model, { seed: job.seed, dt: 0.005, temperature: job.temperature, friction: 1, recenter: false });
    e.setNative();
    e.step(40000);
    e.setFriction(0);
    e.setTimestep(job.dt);
    // Without a thermostat the centre of mass keeps whatever velocity the
    // random draw gave it and would carry the chain out of the engine's
    // bounding sphere within the run. Remove the net momentum first.
    const vel = e.velocities;
    for (let c = 0; c < 3; c++) {
      let p = 0;
      for (let i = 0; i < n; i++) p += vel[3 * i + c];
      p /= n;
      for (let i = 0; i < n; i++) vel[3 * i + c] -= p;
    }
    const chunk = Math.max(1, Math.round(0.5 / job.dt));
    const samples = Math.round(NVE_TIME / (chunk * job.dt));
    const energy = new Float64Array(samples);
    for (let s = 0; s < samples; s++) {
      e.step(chunk);
      energy[s] = e.energies().total / n;
    }
    let m = 0;
    for (let s = 0; s < samples; s++) m += energy[s];
    m /= samples;
    let v = 0;
    let maxDev = 0;
    for (let s = 0; s < samples; s++) {
      v += (energy[s] - m) ** 2;
      maxDev = Math.max(maxDev, Math.abs(energy[s] - energy[0]));
    }
    const fifth = Math.floor(samples / 5);
    let a = 0;
    let b = 0;
    for (let s = 0; s < fifth; s++) {
      a += energy[s];
      b += energy[samples - 1 - s];
    }
    return {
      rms: Math.sqrt(v / samples),
      drift: (b - a) / fifth,
      maxDev,
      recoveries: e.recoveries,
      capEvents: e.capEvents,
      tKin: e.kineticTemperature(),
      ePot: e.energies().potential / n,
      q: e.getQ(),
    };
  }
  const e = new GoEngine(model, { seed: job.seed, dt: job.dt, temperature: job.temperature, friction: 0.5 });
  e.setNative();
  const chunk = Math.max(1, Math.round(1 / job.dt));
  const warm = Math.round(1000 / (chunk * job.dt));
  const samples = Math.round(LANGEVIN_TIME / (chunk * job.dt));
  e.step(warm * chunk);
  let tKin = 0;
  let ePot = 0;
  let q = 0;
  for (let s = 0; s < samples; s++) {
    e.step(chunk);
    tKin += e.kineticTemperature();
    ePot += e.energies().potential / n;
    q += e.getQ();
  }
  return { rms: 0, drift: 0, maxDev: 0, recoveries: e.recoveries, capEvents: e.capEvents, tKin: tKin / samples, ePot: ePot / samples, q: q / samples };
}

const jobs: Job[] = [];
for (const id of ids) {
  for (const dt of dts) {
    for (const seed of SEEDS) {
      if (only !== 'langevin') {
        jobs.push({ id, kind: 'nve', state: 'native', temperature: T_NATIVE, dt, seed });
        jobs.push({ id, kind: 'nve', state: 'hot', temperature: T_HOT, dt, seed });
      }
      if (only !== 'nve') {
        jobs.push({ id, kind: 'langevin', state: 'native', temperature: T_NATIVE, dt, seed });
        jobs.push({ id, kind: 'langevin', state: 'hot', temperature: T_HOT, dt, seed });
      }
    }
  }
}

const results = await runJobs(import.meta.url, jobs, run);

function avg(sel: (j: Job) => boolean, f: (r: Result) => number): number {
  let s = 0;
  let c = 0;
  jobs.forEach((j, i) => {
    if (sel(j)) {
      s += f(results[i]);
      c++;
    }
  });
  return s / c;
}

for (const state of only === 'langevin' ? [] : (['native', 'hot'] as const)) {
  console.log(`\nNVE, ${state} (equilibrated at T = ${state === 'native' ? T_NATIVE : T_HOT}), ${NVE_TIME} τ, mean of ${SEEDS.length} seeds, energies in ε per bead`);
  const rows: (string | number)[][] = [];
  for (const id of ids) {
    for (const dt of dts) {
      const sel = (j: Job): boolean => j.id === id && j.kind === 'nve' && j.state === state && j.dt === dt;
      rows.push([
        id,
        dt,
        avg(sel, (r) => r.rms).toExponential(2),
        avg(sel, (r) => r.drift).toExponential(2),
        avg(sel, (r) => r.maxDev).toExponential(2),
        avg(sel, (r) => r.recoveries),
        avg(sel, (r) => r.capEvents),
      ]);
    }
  }
  printTable(['protein', 'dt', 'rms dE', 'drift', 'max |dE|', 'rollbacks', 'cap events'], rows);
}
for (const state of only === 'nve' ? [] : (['native', 'hot'] as const)) {
  const T = state === 'native' ? T_NATIVE : T_HOT;
  console.log(`\nLangevin (friction 0.5), ${state}, thermostat T = ${T}, ${LANGEVIN_TIME} τ, mean of ${SEEDS.length} seeds`);
  const rows: (string | number)[][] = [];
  for (const id of ids) {
    for (const dt of dts) {
      const sel = (j: Job): boolean => j.id === id && j.kind === 'langevin' && j.state === state && j.dt === dt;
      rows.push([id, dt, fmt(avg(sel, (r) => r.tKin), 4), fmt(avg(sel, (r) => r.ePot), 4), fmt(avg(sel, (r) => r.q), 4), avg(sel, (r) => r.recoveries), avg(sel, (r) => r.capEvents)]);
    }
  }
  printTable(['protein', 'dt', 'T kinetic', 'E pot/bead', 'mean Q', 'rollbacks', 'cap events'], rows);
}
saveResult(`timestep${only ? '-' + only : ''}.json`, jobs.map((j, i) => ({ ...j, ...results[i] })));
