/**
 * Experiment 3: how fast does an extended chain fold at constant temperature?
 * Farrel: you do not need to open this folder.
 *
 *   npx tsx src/simulation/calibration/foldscan.ts --proteins 1YRF --t 0.5,0.6,0.7 --friction 0.1,0.5 [--seeds 20] [--budget 2000000] [--dt 0.02]
 *
 * For each protein, temperature and friction: `seeds` runs from
 * engine.setExtended(seed) (seeds 1001, 1002, ...: deliberately not the seeds
 * used by the tests), stepping until Q > 0.9 or the step budget is spent.
 * Q is looked at every 250 steps. Reports how many runs got there, the median
 * and 90th-percentile step count of those that did (failures count as the
 * budget), the mean Q of the 20,000 steps after success at the SAME
 * temperature, and how many runs are truly native (mean Q > 0.95) once cooled
 * to the protein's tNative for 40,000 steps, as opposed to stuck in an
 * almost-right shape.
 */
import { GoEngine } from '../engine';
import { PROTEIN_IDS, argList, argNumber, argNumbers, fmt, loadModel, parseArgs, printTable, quantile, runJobs, saveResult } from './common';

interface Job {
  id: string;
  temperature: number;
  friction: number;
  seed: number;
}
interface Result {
  steps: number;
  success: boolean;
  qAfter: number;
  qQuenched: number;
  qEnd: number;
  recoveries: number;
}

const args = parseArgs();
const ids = argList(args, 'proteins', PROTEIN_IDS);
const temps = argNumbers(args, 't', [0.5, 0.6, 0.7, 0.8]);
const frictions = argNumbers(args, 'friction', [0.2]);
const nSeeds = argNumber(args, 'seeds', 12);
const budget = argNumber(args, 'budget', 2_000_000);
const dt = argNumber(args, 'dt', 0.02);
const tag = args.tag ?? 'scan';
const CHECK = 250;

function run(job: Job): Result {
  const model = loadModel(job.id);
  const e = new GoEngine(model, { seed: job.seed, dt, friction: job.friction, temperature: job.temperature });
  e.setExtended(job.seed);
  let steps = 0;
  let success = false;
  while (steps < budget) {
    e.step(CHECK);
    steps += CHECK;
    if (e.getQ() > 0.9) {
      success = true;
      break;
    }
  }
  const qEnd = e.getQ();
  let qAfter = NaN;
  let qQuenched = NaN;
  if (success) {
    let s = 0;
    for (let k = 0; k < 80; k++) {
      e.step(CHECK);
      s += e.getQ();
    }
    qAfter = s / 80;
    // Then cool to the protein's tNative for 40,000 steps: a truly folded chain ends near Q = 0.98,
    // one stuck in an almost-right shape stays lower.
    e.setTemperature(model.calibration.tNative);
    e.step(30000);
    s = 0;
    for (let k = 0; k < 40; k++) {
      e.step(CHECK);
      s += e.getQ();
    }
    qQuenched = s / 40;
  }
  return { steps, success, qAfter, qQuenched, qEnd, recoveries: e.recoveries };
}

const jobs: Job[] = [];
for (const id of ids)
  for (const temperature of temps)
    for (const friction of frictions) for (let s = 0; s < nSeeds; s++) jobs.push({ id, temperature, friction, seed: 1001 + s });

const results = await runJobs(import.meta.url, jobs, run);

const rows: (string | number)[][] = [];
const summary: unknown[] = [];
for (const id of ids)
  for (const friction of frictions)
    for (const temperature of temps) {
      const rs = results.filter((_, i) => jobs[i].id === id && jobs[i].temperature === temperature && jobs[i].friction === friction);
      const ok = rs.filter((r) => r.success);
      const steps = rs.map((r) => (r.success ? r.steps : budget));
      const row = {
        id,
        friction,
        temperature,
        success: ok.length,
        runs: rs.length,
        median: quantile(steps, 0.5),
        p90: quantile(steps, 0.9),
        max: Math.max(...steps),
        qAfter: ok.reduce((a, r) => a + r.qAfter, 0) / ok.length,
        native: ok.filter((r) => r.qQuenched > 0.95).length,
        notNative: ok.filter((r) => !(r.qQuenched > 0.95)).map((r) => Number(r.qQuenched.toFixed(2))),
        qEndFailed: rs.filter((r) => !r.success).map((r) => Number(r.qEnd.toFixed(2))),
        recoveries: rs.reduce((a, r) => a + r.recoveries, 0),
      };
      summary.push(row);
      rows.push([id, friction, temperature, `${row.success}/${row.runs}`, Math.round(row.median), Math.round(row.p90), row.max, fmt(row.qAfter, 3), `${row.native}/${row.runs}`, row.notNative.join(' '), row.qEndFailed.join(' '), row.recoveries]);
    }
console.log(`\nconstant-temperature folding from extended, dt ${dt}, budget ${budget} steps, seeds 1001..${1000 + nSeeds}`);
printTable(['protein', 'friction', 'T', 'folded', 'median', 'p90', 'max', 'Q after', 'native when cooled', 'Q of those not', 'Q of failures', 'rollbacks'], rows);
saveResult(`foldscan-${tag}.json`, { dt, budget, nSeeds, summary });
