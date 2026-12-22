/**
 * Experiment 8: "Fold this one". How often, and how fast, does a structure
 * from the molecule viewer fold with settings nobody measured for it?
 * Farrel: you do not need to open this folder.
 *
 *   npx tsx src/simulation/calibration/foldthisone.ts --dir <folder with .cif files>
 *        [--seeds 10] [--first-seed 1] [--ids 1CRN,1SHG] [--rule now|before] [--budget-factor 20] [--out name]
 *
 * It does what the site does when a visitor presses "Fold this one": the text
 * of an entry's mmCIF file goes through assessFoldableMmcif() (files that are
 * refused are listed and skipped) and mmcifToGoModel(), the model gets the
 * numbers of estimateCalibration(), and then, per entry:
 *   - the fold schedule from an extended chain, `seeds` times, with a budget
 *     of 20 x the estimated typical fold and the same independent verdict
 *     (nativeCheck.ts) as the tests of the bundled proteins;
 *   - 400,000 steps in the native state at the estimated tNative (twice);
 *   - heating the native state to the estimated tUnfold until Q < 0.3 (twice).
 * "s on screen" is the length of the run at the speed the site plays it
 * (recommendedStepsPerSecond), up to the moment the schedule confirms the fold.
 *
 * The files are the entries' mmCIF files from the Protein Data Bank,
 * https://files.rcsb.org/download/<ID>.cif (the same address the viewer
 * uses). They are not kept in the repository (24 MB). The 31 foldable ones the
 * recorded results were made from, downloaded 2026-12-22:
 *   1APS 1BDD 1CRN 1CSP 1E0L 1ENH 1FKB 1FME 1HHP 1HRC 1IGD 1L2Y 1MJC 1PGB 1PRB
 *   1PSV 1RIS 1SHG 1SRL 1UBQ 1VII 1YPC 1YRF 2A3D 2ABD 2CI2 2GB1 2JOF 2PDD 2PTL 5PTI
 *
 * --rule before runs the estimate as it was before this experiment (tNative
 * 0.45 tMelt and tFold 0.8 tMelt for every protein), for comparison. It takes
 * the ratios of the rounded tMelt, so a temperature can differ by 0.001 from
 * what the old code gave.
 * Results: results/foldthisone*.json; the tables are in README.md.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { GoEngine } from '../engine';
import { estimateCalibration } from '../model/buildGoModel';
import { assessFoldableMmcif } from '../model/foldableMmcif';
import { mmcifToGoModel } from '../model/mmcifToGoModel';
import type { Calibration, GoModel } from '../types';
import { expectedFoldSteps, recommendedStepsPerSecond, runFoldSchedule } from '../worker/schedule';
import { argNumber, fmt, parseArgs, printTable, quantile, runJobs, saveResult } from './common';
import { NATIVE_Q, measureNativeTail } from './nativeCheck';

const args = parseArgs();
const dir = args.dir ?? '';
if (dir === '' || !existsSync(dir)) {
  console.error('Give the folder with the mmCIF files: --dir <folder>. Download them from https://files.rcsb.org/download/<ID>.cif');
  process.exit(1);
}
const nSeeds = argNumber(args, 'seeds', 10);
const firstSeed = argNumber(args, 'first-seed', 1);
const budgetFactor = argNumber(args, 'budget-factor', 20);
const only = args.ids ? args.ids.split(',').map((id) => id.trim().toUpperCase()) : null;
const rule = args.rule ?? 'now';

/** The estimate before this experiment: the same two ratios for every protein. */
function estimateBefore(model: GoModel): Calibration {
  const now = estimateCalibration(model);
  const round = (x: number): number => Math.round(x * 1000) / 1000;
  return { ...now, tNative: round(0.45 * now.tMelt), tFold: round(0.8 * now.tMelt) };
}

interface Entry {
  id: string;
  model: GoModel;
}
const entries: Entry[] = [];
const skipped: string[] = [];
for (const file of readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.cif')).sort()) {
  const id = file.replace(/\.cif$/i, '').toUpperCase();
  if (only && !only.includes(id)) continue;
  const text = readFileSync(join(dir, file), 'utf8');
  const verdict = assessFoldableMmcif(text);
  if (!verdict.ok) {
    skipped.push(`${id}: ${verdict.code}`);
    continue;
  }
  const model = mmcifToGoModel(text, { id }).model;
  if (rule === 'before') model.calibration = estimateBefore(model);
  else if (rule !== 'now') throw new Error(`--rule is "now" or "before", not "${rule}"`);
  entries.push({ id, model });
}

interface Job {
  index: number;
  kind: 'fold' | 'native' | 'unfold';
  seed: number;
}
interface Result {
  /** Fold runs: native by the independent verdict. Unfold runs: Q went below 0.3. */
  success: boolean;
  /** Fold runs: the schedule confirmed the fold within the budget. */
  confirmed: boolean;
  /** Steps of folding (fold runs), or until unfolded. */
  steps: number;
  /** Fold runs: every step until the fold was confirmed, checks included. */
  totalSteps: number;
  meanQ: number;
  minQ: number;
  meanRmsd: number;
  reheats: number;
  melts: number;
}

function run(job: Job): Result {
  const model = entries[job.index].model;
  const engine = new GoEngine(model, { seed: job.seed });
  const none = { reheats: 0, melts: 0, minQ: 0, totalSteps: 0 };
  if (job.kind === 'fold') {
    const r = runFoldSchedule(engine, job.seed, budgetFactor * expectedFoldSteps(model));
    const counts = { reheats: r.controller.reheats, melts: r.controller.melts, totalSteps: r.totalSteps, minQ: 0 };
    if (!r.success) return { success: false, confirmed: false, steps: r.steps, meanQ: r.q, meanRmsd: engine.getRmsd(), ...counts };
    const tail = measureNativeTail(engine);
    return { success: tail.native, confirmed: true, steps: r.steps, meanQ: tail.meanQ, meanRmsd: tail.meanRmsd, ...counts };
  }
  if (job.kind === 'native') {
    engine.setNative();
    let sumQ = 0;
    let sumRmsd = 0;
    let minQ = 1;
    for (let k = 0; k < 800; k++) {
      engine.step(500);
      const q = engine.getQ();
      sumQ += q;
      sumRmsd += engine.getRmsd();
      if (q < minQ) minQ = q;
    }
    return { success: true, confirmed: false, steps: 400_000, meanQ: sumQ / 800, meanRmsd: sumRmsd / 800, ...none, minQ };
  }
  engine.setTemperature(model.calibration.tUnfold);
  engine.setNative();
  let steps = 0;
  while (steps < 300_000 && engine.getQ() >= 0.3) {
    engine.step(100);
    steps += 100;
  }
  return { success: engine.getQ() < 0.3, confirmed: false, steps, meanQ: engine.getQ(), meanRmsd: 0, ...none };
}

const jobs: Job[] = [];
entries.forEach((_, index) => {
  for (let seed = firstSeed; seed < firstSeed + nSeeds; seed++) jobs.push({ index, kind: 'fold', seed });
  jobs.push({ index, kind: 'native', seed: 1 }, { index, kind: 'native', seed: 2 });
  jobs.push({ index, kind: 'unfold', seed: 1 }, { index, kind: 'unfold', seed: 2 });
});
const results = await runJobs(import.meta.url, jobs, run, {
  onResult: (_job, _result, done, total) => {
    if (done % 20 === 0) console.error(`${done}/${total}`);
  },
});

const rows: (string | number)[][] = [];
const proteins: unknown[] = [];
let native = 0;
let nativeRelative = 0;
let confirmed = 0;
let total = 0;
const allSeconds: number[] = [];
entries.forEach((entry, index) => {
  const m = entry.model;
  const c = m.calibration;
  const of = (kind: Job['kind']): Result[] => results.filter((_, i) => jobs[i].index === index && jobs[i].kind === kind);
  const folds = of('fold');
  const nat = of('native');
  const unf = of('unfold');
  const expected = expectedFoldSteps(m);
  const speed = recommendedStepsPerSecond(m);
  const budget = budgetFactor * expected;
  const ok = folds.filter((r) => r.success);
  const nativeRmsd = nat.reduce((a, r) => a + r.meanRmsd, 0) / nat.length;
  // The fixed 3 Å limit is strict for a protein whose own native state moves more than that (a floppy tail):
  // the second count allows 2 Å above the RMSD the chain has when started in its native state.
  const relative = folds.filter((r) => r.confirmed && r.meanQ > NATIVE_Q && r.meanRmsd < nativeRmsd + 2);
  const conf = folds.filter((r) => r.confirmed);
  native += ok.length;
  nativeRelative += relative.length;
  confirmed += conf.length;
  total += folds.length;
  const seconds = folds.map((r) => (r.confirmed ? r.totalSteps : budget) / speed);
  allSeconds.push(...seconds);
  const steps = folds.map((r) => (r.confirmed ? r.steps : budget));
  const row = {
    id: entry.id,
    n: m.n,
    contacts: m.contacts.length / 2,
    ss: m.ss,
    method: m.source.method,
    calibration: c,
    expectedSteps: expected,
    stepsPerSecond: speed,
    runs: folds.length,
    native: ok.length,
    nativeRelative: relative.length,
    confirmed: conf.length,
    medianSteps: quantile(steps, 0.5),
    medianSeconds: quantile(seconds, 0.5),
    maxSeconds: Math.max(...seconds),
    seconds: seconds.map((s) => Number(s.toFixed(1))),
    over60s: seconds.filter((s) => s > 60).length,
    failedChecks: folds.filter((r) => r.reheats > 0).length,
    melted: folds.filter((r) => r.melts > 0).length,
    failQ: folds.filter((r) => !r.success).map((r) => Number(r.meanQ.toFixed(2))),
    failRmsd: folds.filter((r) => !r.success).map((r) => Number(r.meanRmsd.toFixed(1))),
    nativeMeanQ: nat.reduce((a, r) => a + r.meanQ, 0) / nat.length,
    nativeMinQ: Math.min(...nat.map((r) => r.minQ)),
    nativeRmsd,
    unfolded: unf.filter((r) => r.success).length,
    unfoldSteps: Math.max(...unf.map((r) => r.steps)),
  };
  proteins.push(row);
  rows.push([
    row.id,
    row.n,
    row.contacts,
    `${c.tNative}/${c.tFold}/${c.tMelt}`,
    `${row.native}/${row.runs}`,
    `${row.nativeRelative}/${row.runs}`,
    `${row.confirmed}/${row.runs}`,
    fmt(row.medianSteps / expected, 1),
    fmt(row.medianSeconds, 1),
    fmt(row.maxSeconds, 0),
    row.over60s,
    `${row.failedChecks}/${row.melted}`,
    fmt(row.nativeMeanQ, 3),
    fmt(row.nativeMinQ, 2),
    fmt(row.nativeRmsd, 2),
    `${row.unfolded}/${unf.length}`,
  ]);
});
printTable(
  ['id', 'n', 'contacts', 'T native/fold/melt', 'native', 'native (rel.)', 'confirmed', 'median x est.', 'median s', 'max s', '>60 s', 'failed check/melted', 'native Q', 'min Q', 'native RMSD', 'unfolded'],
  rows,
);
if (skipped.length > 0) console.log(`skipped (cannot be folded here): ${skipped.join(', ')}`);
const over60 = allSeconds.filter((s) => s > 60).length;
console.log(
  `rule "${rule}": native ${native}/${total} (${nativeRelative}/${total} with the RMSD limit relative to the protein's own native state); ` +
    `confirmed by the schedule ${confirmed}/${total}; still going after 60 s on screen: ${over60}/${total}`,
);
saveResult(`${args.out ?? 'foldthisone'}.json`, { rule, budgetFactor, nSeeds, firstSeed, native, nativeRelative, confirmed, over60, total, skipped, proteins });
