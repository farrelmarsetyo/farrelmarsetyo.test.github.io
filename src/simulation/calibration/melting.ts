/**
 * Experiment 2: equilibrium Q against temperature (the melting curve).
 * Farrel: you do not need to open this folder.
 *
 *   npx tsx src/simulation/calibration/melting.ts [--proteins 1YRF,1UBQ] [--t 0.5,0.6,...] [--steps 4000000] [--seeds 1,2]
 *
 * For every protein and temperature, runs start both from the native structure
 * and from an extended chain. The first half of each run is discarded; the
 * second half gives the mean Q, the fraction of time spent folded (Q > 0.5),
 * and the mean RMSD. Where the two starting points disagree the run was too
 * short to equilibrate (hysteresis) and the true value lies between them.
 * tMelt is the temperature at which the averaged curve crosses Q = 0.5.
 */
import { GoEngine } from '../engine';
import { PROTEIN_IDS, argList, argNumber, argNumbers, fmt, loadModel, parseArgs, printTable, runJobs, saveResult } from './common';

interface Job {
  id: string;
  temperature: number;
  start: 'native' | 'extended';
  seed: number;
}
interface Result {
  meanQ: number;
  fracFolded: number;
  meanRmsd: number;
  minQ: number;
  maxQ: number;
  transitions: number;
  recoveries: number;
}

const args = parseArgs();
const ids = argList(args, 'proteins', PROTEIN_IDS);
const temps = argNumbers(args, 't', [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3]);
const steps = argNumber(args, 'steps', 2_000_000);
const seeds = argNumbers(args, 'seeds', [1, 2]);
const dt = argNumber(args, 'dt', 0.02);
const friction = argNumber(args, 'friction', 0.2);
const tag = args.tag ?? 'coarse';
const SAMPLE = 500;

function run(job: Job): Result {
  const model = loadModel(job.id);
  const e = new GoEngine(model, { seed: job.seed, dt, friction, temperature: job.temperature });
  if (job.start === 'native') e.setNative();
  else e.setExtended(job.seed);
  const half = Math.floor(steps / 2);
  e.step(half);
  const samples = Math.floor(half / SAMPLE);
  let sq = 0;
  let folded = 0;
  let sr = 0;
  let minQ = 1;
  let maxQ = 0;
  let transitions = 0;
  // Two-threshold state so that one noisy sample does not count as a transition.
  let state = e.getQ() > 0.5 ? 1 : 0;
  for (let s = 0; s < samples; s++) {
    e.step(SAMPLE);
    const q = e.getQ();
    sq += q;
    if (q > 0.5) folded++;
    if (q < minQ) minQ = q;
    if (q > maxQ) maxQ = q;
    if (state === 1 && q < 0.3) {
      state = 0;
      transitions++;
    } else if (state === 0 && q > 0.7) {
      state = 1;
      transitions++;
    }
    if (s % 10 === 0) sr += e.getRmsd();
  }
  return {
    meanQ: sq / samples,
    fracFolded: folded / samples,
    meanRmsd: sr / Math.ceil(samples / 10),
    minQ,
    maxQ,
    transitions,
    recoveries: e.recoveries,
  };
}

const jobs: Job[] = [];
for (const id of ids)
  for (const temperature of temps)
    for (const start of ['native', 'extended'] as const) for (const seed of seeds) jobs.push({ id, temperature, start, seed });

const results = await runJobs(import.meta.url, jobs, run);

const summary: Record<string, { tMelt: number; curve: { t: number; qNative: number; qExtended: number }[] }> = {};
for (const id of ids) {
  console.log(`\n${id}: ${steps} steps per run (second half measured), dt ${dt}, friction ${friction}, seeds ${seeds.join(',')}`);
  const rows: (string | number)[][] = [];
  const curve: { t: number; qNative: number; qExtended: number }[] = [];
  for (const t of temps) {
    const pick = (start: string): Result[] => results.filter((_, i) => jobs[i].id === id && jobs[i].temperature === t && jobs[i].start === start);
    const nat = pick('native');
    const ext = pick('extended');
    const m = (rs: Result[], f: (r: Result) => number): number => rs.reduce((a, r) => a + f(r), 0) / rs.length;
    const qn = m(nat, (r) => r.meanQ);
    const qe = m(ext, (r) => r.meanQ);
    curve.push({ t, qNative: qn, qExtended: qe });
    rows.push([
      t,
      fmt(qn),
      fmt(qe),
      fmt(m(nat, (r) => r.fracFolded), 2),
      fmt(m(ext, (r) => r.fracFolded), 2),
      fmt(m(nat, (r) => r.meanRmsd), 2),
      fmt(m(ext, (r) => r.meanRmsd), 2),
      fmt(Math.min(...nat.map((r) => r.minQ)), 2),
      nat.concat(ext).reduce((a, r) => a + r.transitions, 0),
      nat.concat(ext).reduce((a, r) => a + r.recoveries, 0),
    ]);
  }
  printTable(['T', 'Q(nat)', 'Q(ext)', 'fold(nat)', 'fold(ext)', 'rmsd(nat)', 'rmsd(ext)', 'minQ(nat)', 'transitions', 'rollbacks'], rows);
  // Crossing of Q = 0.5 by linear interpolation of the mean of both starts.
  let tMelt = NaN;
  for (let k = 0; k + 1 < curve.length; k++) {
    const a = (curve[k].qNative + curve[k].qExtended) / 2;
    const b = (curve[k + 1].qNative + curve[k + 1].qExtended) / 2;
    if (a >= 0.5 && b < 0.5) tMelt = curve[k].t + ((a - 0.5) / (a - b)) * (curve[k + 1].t - curve[k].t);
  }
  console.log(`  Q = 0.5 crossing (mean of both starts): T = ${fmt(tMelt)}`);
  summary[id] = { tMelt, curve };
}
saveResult(`melting-${tag}.json`, { steps, dt, friction, seeds, summary, runs: jobs.map((j, i) => ({ ...j, ...results[i] })) });
