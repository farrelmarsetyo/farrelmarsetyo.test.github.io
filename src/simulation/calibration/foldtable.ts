/**
 * Experiment 5: the fold run exactly as the site does it, measured.
 * Farrel: you do not need to open this folder.
 *
 *   npx tsx src/simulation/calibration/foldtable.ts [--proteins 1YRF,1UBQ] [--budget-factor 20]
 *        [--first-seed 1 --seeds 40] [--tag final]
 *        [--tfold 0.7 --tnative 0.5 --friction 0.1 --dt 0.02]     (overrides, for trying values before baking them in)
 *
 * Protocol (worker/schedule.ts, the same code the worker runs): extended chain
 * from engine.setExtended(seed) at tFold; cooled to tNative when Q > 0.9;
 * checked (mean Q over the next 10,000 steps at least 0.96); warmed or melted
 * and tried again if the check fails. A run's fold time is the number of steps
 * from the extended chain to the cooling that passed its check. The budget is
 * `budget-factor` times calibration.foldSteps.
 *
 * "Native" is then judged independently of the schedule (which has finished
 * and no longer touches anything): the chain runs 50,000 more steps at tNative
 * and must have mean Q > 0.96 and mean Cα RMSD < 3 Å over the last 10,000 of
 * them. Why those numbers: see NATIVE_Q and NATIVE_RMSD in nativeCheck.ts.
 *
 * Seeds 1-10 are the ones the automated tests use and 11-40 the other thirty
 * of the reported table. See the README for which seeds anything was chosen on.
 */
import { GoEngine } from '../engine';
import type { GoModel } from '../types';
import { runFoldSchedule } from '../worker/schedule';
import { PROTEIN_IDS, argList, argNumber, fmt, loadModel, parseArgs, printTable, quantile, runJobs, saveResult } from './common';
import { AFTER_STEPS, measureNativeTail } from './nativeCheck';

interface Job {
  id: string;
  seed: number;
}
interface Result {
  seed: number;
  /** A cooling was confirmed within the budget. */
  success: boolean;
  /** ... and the chain was native by the independent check afterwards. */
  native: boolean;
  steps: number;
  firstSettleSteps: number;
  seconds: number;
  qEnd: number;
  tailQ: number;
  tailRmsd: number;
  reheats: number;
  melts: number;
  recoveries: number;
}

const args = parseArgs();
const ids = argList(args, 'proteins', PROTEIN_IDS);
const budgetFactor = argNumber(args, 'budget-factor', 20);
const tag = args.tag ?? 'final';
const firstSeed = argNumber(args, 'first-seed', 1);
const nSeeds = argNumber(args, 'seeds', 40);

function modelFor(id: string): GoModel {
  const m = loadModel(id);
  const c = { ...m.calibration };
  if (args.tfold !== undefined) c.tFold = Number(args.tfold);
  if (args.tnative !== undefined) c.tNative = Number(args.tnative);
  if (args.friction !== undefined) c.friction = Number(args.friction);
  if (args.dt !== undefined) c.dt = Number(args.dt);
  return { ...m, calibration: c };
}

function budgetFor(model: GoModel): number {
  return budgetFactor * (model.calibration.foldSteps ?? 0);
}

function run(job: Job): Result {
  const model = modelFor(job.id);
  const e = new GoEngine(model, { seed: job.seed });
  const t0 = performance.now();
  const r = runFoldSchedule(e, job.seed, budgetFor(model));
  const seconds = (performance.now() - t0) / 1000;
  let tailQ = NaN;
  let tailRmsd = NaN;
  let native = false;
  if (r.success) {
    const tail = measureNativeTail(e);
    tailQ = tail.meanQ;
    tailRmsd = tail.meanRmsd;
    native = tail.native;
  }
  return {
    seed: job.seed,
    success: r.success,
    native,
    steps: r.steps,
    firstSettleSteps: r.firstSettleSteps,
    seconds,
    qEnd: r.q,
    tailQ,
    tailRmsd,
    reheats: r.controller.reheats,
    melts: r.controller.melts,
    recoveries: e.recoveries,
  };
}

const jobs: Job[] = [];
for (const id of ids) for (let seed = firstSeed; seed < firstSeed + nSeeds; seed++) jobs.push({ id, seed });
const results = await runJobs(import.meta.url, jobs, run);

const rows: (string | number)[][] = [];
const summary: Record<string, unknown> = {};
for (const id of ids) {
  const model = modelFor(id);
  const c = model.calibration;
  const budget = budgetFor(model);
  const of = (lo: number, hi: number): Result[] => results.filter((r, i) => jobs[i].id === id && r.seed >= lo && r.seed <= hi);
  const first = of(firstSeed, firstSeed + 9);
  const more = of(firstSeed + 10, firstSeed + nSeeds - 1);
  const all = of(firstSeed, firstSeed + nSeeds - 1);
  const good = (r: Result): boolean => r.success && r.native;
  const steps = all.map((r) => (good(r) ? r.steps : budget));
  const ok = all.filter(good);
  const row = {
    dt: c.dt,
    friction: c.friction,
    tFold: c.tFold,
    tNative: c.tNative,
    budget,
    first10: first.filter(good).length,
    others: more.filter(good).length,
    medianSteps: quantile(steps, 0.5),
    p90Steps: quantile(steps, 0.9),
    maxSteps: Math.max(...steps),
    medianFirstCoolingSteps: quantile(all.map((r) => r.firstSettleSteps), 0.5),
    medianSeconds: quantile(all.map((r) => r.seconds), 0.5),
    tailQ: { lowest: Math.min(...ok.map((r) => r.tailQ)), mean: ok.reduce((a, r) => a + r.tailQ, 0) / ok.length },
    tailRmsd: { highest: Math.max(...ok.map((r) => r.tailRmsd)), mean: ok.reduce((a, r) => a + r.tailRmsd, 0) / ok.length },
    runsWithAFailedCheck: all.filter((r) => r.reheats > 0).length,
    runsMelted: all.filter((r) => r.melts > 0).length,
    confirmedButNotNative: all.filter((r) => r.success && !r.native).map((r) => ({ seed: r.seed, tailQ: Number(r.tailQ.toFixed(3)), tailRmsd: Number(r.tailRmsd.toFixed(2)) })),
    notConfirmed: all.filter((r) => !r.success).map((r) => ({ seed: r.seed, qEnd: Number(r.qEnd.toFixed(2)) })),
    recoveries: all.reduce((a, r) => a + r.recoveries, 0),
    runs: all.map((r) => ({
      seed: r.seed,
      steps: r.success ? r.steps : -1,
      firstCooling: r.firstSettleSteps,
      failedChecks: r.reheats,
      melts: r.melts,
      tailQ: Number(r.tailQ.toFixed(3)),
      tailRmsd: Number(r.tailRmsd.toFixed(2)),
    })),
  };
  summary[id] = row;
  rows.push([
    id,
    `${row.tFold}>${row.tNative}`,
    `${row.first10}/${first.length}`,
    `${row.others}/${more.length}`,
    Math.round(row.medianSteps),
    Math.round(row.p90Steps),
    row.maxSteps,
    fmt(row.medianSeconds, 2),
    `${fmt(row.tailQ.lowest, 3)} / ${fmt(row.tailQ.mean, 3)}`,
    `${fmt(row.tailRmsd.highest, 2)} / ${fmt(row.tailRmsd.mean, 2)}`,
    row.runsWithAFailedCheck,
    row.runsMelted,
    row.confirmedButNotNative.length,
    row.notConfirmed.length,
    row.recoveries,
  ]);
}
console.log(
  `\nfold schedule from an extended chain, seeds ${firstSeed}-${firstSeed + nSeeds - 1}, budget ${budgetFactor} x foldSteps; ` +
    `native = mean Q and RMSD over the last 10,000 of ${AFTER_STEPS} further steps`,
);
printTable(
  [
    'protein',
    'tFold>tNative',
    'native, first 10',
    'native, others',
    'median steps',
    'p90 steps',
    'max steps',
    'median s (Node)',
    'tail Q lowest / mean',
    'tail RMSD highest / mean',
    'runs with a failed check',
    'runs melted',
    'confirmed, not native',
    'not confirmed',
    'rollbacks',
  ],
  rows,
);
saveResult(`foldtable-${tag}.json`, { budgetFactor, firstSeed, nSeeds, summary });
