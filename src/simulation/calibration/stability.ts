/**
 * Experiment 4: the two ends of the heat slider.
 * Farrel: you do not need to open this folder.
 *
 *   npx tsx src/simulation/calibration/stability.ts [--proteins 1YRF] [--tnative 0.4,0.45,0.5] [--tunfold 1.2,1.5,2]
 *        [--friction 0.1] [--dt 0.02] [--steps 5000000] [--seeds 4]
 *
 *  native:  start from the native structure at a candidate tNative and run for
 *           `steps` steps. Reports mean and lowest Q, mean and highest RMSD and
 *           the fraction of samples with Q < 0.8. A good tNative keeps the mean
 *           Q comfortably above 0.9 and never comes near unfolding.
 *  unfold:  start from the native structure at a candidate tUnfold and count
 *           the steps until Q first drops below 0.3 (budget 500,000), then the
 *           mean Q over the following 50,000 steps.
 */
import { GoEngine } from '../engine';
import { PROTEIN_IDS, argList, argNumber, argNumbers, fmt, loadModel, parseArgs, printTable, quantile, runJobs, saveResult } from './common';

interface Job {
  id: string;
  kind: 'native' | 'unfold';
  temperature: number;
  seed: number;
}
interface Result {
  meanQ: number;
  minQ: number;
  meanRmsd: number;
  maxRmsd: number;
  fracLow: number;
  unfoldSteps: number;
  unfolded: boolean;
  recoveries: number;
  capEvents: number;
}

const args = parseArgs();
const ids = argList(args, 'proteins', PROTEIN_IDS);
const tNatives = argNumbers(args, 'tnative', [0.3, 0.4, 0.5]);
const tUnfolds = argNumbers(args, 'tunfold', [1.2, 1.5, 2.0]);
const friction = argNumber(args, 'friction', 0.1);
const dt = argNumber(args, 'dt', 0.02);
const steps = argNumber(args, 'steps', 3_000_000);
const nSeeds = argNumber(args, 'seeds', 4);
const tag = args.tag ?? 'scan';
const UNFOLD_BUDGET = 500_000;

function run(job: Job): Result {
  const model = loadModel(job.id);
  const e = new GoEngine(model, { seed: job.seed, dt, friction, temperature: job.temperature });
  e.setNative();
  if (job.kind === 'native') {
    const SAMPLE = 500;
    const samples = Math.floor(steps / SAMPLE);
    let sq = 0;
    let minQ = 1;
    let sr = 0;
    let maxR = 0;
    let low = 0;
    for (let s = 0; s < samples; s++) {
      e.step(SAMPLE);
      const q = e.getQ();
      const r = e.getRmsd();
      sq += q;
      sr += r;
      if (q < minQ) minQ = q;
      if (r > maxR) maxR = r;
      if (q < 0.8) low++;
    }
    return { meanQ: sq / samples, minQ, meanRmsd: sr / samples, maxRmsd: maxR, fracLow: low / samples, unfoldSteps: 0, unfolded: false, recoveries: e.recoveries, capEvents: e.capEvents };
  }
  const CHECK = 100;
  let n = 0;
  let unfolded = false;
  while (n < UNFOLD_BUDGET) {
    e.step(CHECK);
    n += CHECK;
    if (e.getQ() < 0.3) {
      unfolded = true;
      break;
    }
  }
  let sq = 0;
  for (let k = 0; k < 100; k++) {
    e.step(500);
    sq += e.getQ();
  }
  return { meanQ: sq / 100, minQ: 0, meanRmsd: 0, maxRmsd: 0, fracLow: 0, unfoldSteps: n, unfolded, recoveries: e.recoveries, capEvents: e.capEvents };
}

const jobs: Job[] = [];
for (const id of ids) {
  for (const temperature of tNatives) for (let s = 0; s < nSeeds; s++) jobs.push({ id, kind: 'native', temperature, seed: 2001 + s });
  for (const temperature of tUnfolds) for (let s = 0; s < 2 * nSeeds; s++) jobs.push({ id, kind: 'unfold', temperature, seed: 3001 + s });
}
const results = await runJobs(import.meta.url, jobs, run);
const pick = (id: string, kind: string, t: number): Result[] => results.filter((_, i) => jobs[i].id === id && jobs[i].kind === kind && jobs[i].temperature === t);

console.log(`\nnative state at candidate tNative: ${steps} steps per run, ${nSeeds} seeds, dt ${dt}, friction ${friction}`);
const nativeRows: (string | number)[][] = [];
for (const id of ids)
  for (const t of tNatives) {
    const rs = pick(id, 'native', t);
    nativeRows.push([
      id,
      t,
      fmt(rs.reduce((a, r) => a + r.meanQ, 0) / rs.length),
      fmt(Math.min(...rs.map((r) => r.minQ)), 2),
      fmt(rs.reduce((a, r) => a + r.meanRmsd, 0) / rs.length, 2),
      fmt(Math.max(...rs.map((r) => r.maxRmsd)), 2),
      (rs.reduce((a, r) => a + r.fracLow, 0) / rs.length).toExponential(1),
      rs.reduce((a, r) => a + r.recoveries, 0),
    ]);
  }
printTable(['protein', 'T', 'mean Q', 'lowest Q', 'mean RMSD', 'max RMSD', 'time Q<0.8', 'rollbacks'], nativeRows);

console.log(`\nunfolding from native at candidate tUnfold: steps until Q < 0.3 (budget ${UNFOLD_BUDGET}), ${2 * nSeeds} seeds`);
const unfoldRows: (string | number)[][] = [];
for (const id of ids)
  for (const t of tUnfolds) {
    const rs = pick(id, 'unfold', t);
    const s = rs.map((r) => r.unfoldSteps);
    unfoldRows.push([
      id,
      t,
      `${rs.filter((r) => r.unfolded).length}/${rs.length}`,
      Math.round(quantile(s, 0.5)),
      Math.max(...s),
      fmt(rs.reduce((a, r) => a + r.meanQ, 0) / rs.length),
      rs.reduce((a, r) => a + r.recoveries, 0),
      rs.reduce((a, r) => a + r.capEvents, 0),
    ]);
  }
printTable(['protein', 'T', 'unfolded', 'median steps', 'max steps', 'mean Q after', 'rollbacks', 'cap events'], unfoldRows);
saveResult(`stability-${tag}.json`, { dt, friction, steps, nSeeds, runs: jobs.map((j, i) => ({ ...j, ...results[i] })) });
