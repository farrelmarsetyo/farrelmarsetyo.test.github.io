/**
 * Experiment 6: does the calibration ESTIMATE work on proteins it was not fitted to?
 * Farrel: you do not need to open this folder.
 *
 *   npx tsx src/simulation/calibration/fetch-heldout.ts        (downloads the 18 PDB files, checks their checksums)
 *   npx tsx src/simulation/calibration/heldout.ts [--dir <folder with .pdb files>] [--seeds 10] [--max-n 120] [--budget-factor 20]
 *
 * The site will let a visitor fold a structure fetched from the PDB, for which
 * nothing has been measured. This script takes PDB files that are NOT among
 * the bundled four, builds each model with the placeholder numbers from
 * estimateCalibration(), and runs the three things the site does:
 *   - the fold schedule from an extended chain, `seeds` times (seeds 1..),
 *     with the same budget (20 x the estimated median) and the same
 *     independent verdict (nativeCheck.ts) as the tests of the bundled proteins;
 *   - 400,000 steps in the native state at the estimated tNative;
 *   - heating the native state to the estimated tUnfold until Q < 0.3.
 * Files the model builder rejects (several chains, gaps, ...) are listed and skipped.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { GoEngine } from '../engine';
import { pdbToGoModel } from '../model/pdbToGoModel';
import type { GoModel } from '../types';
import { expectedFoldSteps, runFoldSchedule } from '../worker/schedule';
import { argNumber, fmt, parseArgs, printTable, quantile, runJobs, saveResult } from './common';
import { defaultHeldOutDir } from './fetch-heldout';
import { NATIVE_Q, measureNativeTail } from './nativeCheck';

const args = parseArgs();
const dir = args.dir ?? defaultHeldOutDir();
if (!existsSync(dir)) {
  console.error(`There is no folder ${dir}. Run fetch-heldout.ts first, or give the folder with PDB files: --dir <folder>`);
  process.exit(1);
}
const nSeeds = argNumber(args, 'seeds', 10);
const maxN = argNumber(args, 'max-n', 120);
const budgetFactor = argNumber(args, 'budget-factor', 20);

interface Entry {
  file: string;
  model: GoModel | null;
  problem: string;
}

function build(file: string): Entry {
  const text = readFileSync(join(dir, file), 'utf8');
  for (const chain of [undefined, 'A']) {
    try {
      const { model } = pdbToGoModel(text, chain === undefined ? {} : { chain });
      if (model.n > maxN) return { file, model: null, problem: `${model.n} residues: more than ${maxN}` };
      return { file, model, problem: '' };
    } catch (err) {
      if (chain === 'A') return { file, model: null, problem: err instanceof Error ? err.message : String(err) };
    }
  }
  return { file, model: null, problem: 'unreachable' };
}

const entries = readdirSync(dir)
  .filter((f) => f.toLowerCase().endsWith('.pdb'))
  .sort()
  .map(build);
const usable = entries.filter((e): e is Entry & { model: GoModel } => e.model !== null);

interface Job {
  index: number;
  kind: 'fold' | 'native' | 'unfold';
  seed: number;
}
interface Result {
  /** fold: confirmed by the schedule within the budget AND native by the independent check. */
  success: boolean;
  steps: number;
  meanQ: number;
  minQ: number;
  meanRmsd: number;
  failedChecks: number;
  melts: number;
  /** fold: the schedule confirmed a cooling within the budget (whatever the independent check said afterwards). */
  confirmed: boolean;
}

function run(job: Job): Result {
  const model = usable[job.index].model;
  const e = new GoEngine(model, { seed: job.seed });
  if (job.kind === 'fold') {
    const r = runFoldSchedule(e, job.seed, budgetFactor * expectedFoldSteps(model));
    const fails = { failedChecks: r.controller.reheats, melts: r.controller.melts };
    if (!r.success) return { success: false, steps: r.steps, meanQ: r.q, minQ: 0, meanRmsd: e.getRmsd(), ...fails, confirmed: false };
    const tail = measureNativeTail(e);
    return { success: tail.native, steps: r.steps, meanQ: tail.meanQ, minQ: 0, meanRmsd: tail.meanRmsd, ...fails, confirmed: true };
  }
  if (job.kind === 'native') {
    e.setNative();
    let sq = 0;
    let sr = 0;
    let minQ = 1;
    for (let k = 0; k < 800; k++) {
      e.step(500);
      const q = e.getQ();
      sq += q;
      sr += e.getRmsd();
      if (q < minQ) minQ = q;
    }
    return { success: true, steps: 400000, meanQ: sq / 800, minQ, meanRmsd: sr / 800, failedChecks: 0, melts: 0, confirmed: false };
  }
  e.setTemperature(model.calibration.tUnfold);
  e.setNative();
  let steps = 0;
  while (steps < 300000 && e.getQ() >= 0.3) {
    e.step(100);
    steps += 100;
  }
  return { success: e.getQ() < 0.3, steps, meanQ: e.getQ(), minQ: 0, meanRmsd: 0, failedChecks: 0, melts: 0, confirmed: false };
}

const jobs: Job[] = [];
usable.forEach((_, index) => {
  for (let s = 1; s <= nSeeds; s++) jobs.push({ index, kind: 'fold', seed: s });
  jobs.push({ index, kind: 'native', seed: 1 }, { index, kind: 'native', seed: 2 });
  jobs.push({ index, kind: 'unfold', seed: 1 }, { index, kind: 'unfold', seed: 2 });
});
const results = await runJobs(import.meta.url, jobs, run);

console.log('\nskipped:');
for (const e of entries) if (e.model === null) console.log(`  ${e.file}: ${e.problem}`);
console.log(`\nheld-out proteins with ESTIMATED calibration; fold budget ${budgetFactor} x the estimated median`);
const rows: (string | number)[][] = [];
const out: unknown[] = [];
let folded = 0;
let foldedRelative = 0;
let total = 0;
usable.forEach((entry, index) => {
  const m = entry.model;
  const c = m.calibration;
  const sel = (kind: string): Result[] => results.filter((_, i) => jobs[i].index === index && jobs[i].kind === kind);
  const folds = sel('fold');
  const ok = folds.filter((r) => r.success);
  const budget = budgetFactor * expectedFoldSteps(m);
  const steps = folds.map((r) => (r.success ? r.steps : budget));
  const nat = sel('native');
  const unf = sel('unfold');
  folded += ok.length;
  total += folds.length;
  // A second verdict, added after the first results were seen (so: explanatory, not the headline).
  // The fixed 3 Å limit suits compact proteins. A protein whose own native state is floppier than
  // that at tNative (2PTL: a disordered N-terminal tail, native-state RMSD 4.6 Å) fails it even
  // when perfectly folded. Here the RMSD limit is that protein's native-state mean RMSD + 2 Å.
  const nativeRmsd = nat.reduce((a, r) => a + r.meanRmsd, 0) / nat.length;
  const relative = folds.filter((r) => r.confirmed && r.meanQ > NATIVE_Q && r.meanRmsd < nativeRmsd + 2);
  foldedRelative += relative.length;
  const row = {
    id: m.id,
    n: m.n,
    contactsPerResidue: m.contacts.length / 2 / m.n,
    calibration: c,
    folded: ok.length,
    foldedWithRmsdLimitRelativeToNativeState: relative.length,
    confirmedBySchedule: folds.filter((r) => r.confirmed).length,
    runs: folds.length,
    medianSteps: quantile(steps, 0.5),
    maxSteps: Math.max(...steps),
    settledQ: ok.reduce((a, r) => a + r.meanQ, 0) / ok.length,
    settledRmsd: ok.reduce((a, r) => a + r.meanRmsd, 0) / ok.length,
    highestSettledRmsd: Math.max(...ok.map((r) => r.meanRmsd)),
    runsWithAFailedCheck: folds.filter((r) => r.failedChecks > 0).length,
    runsMelted: folds.filter((r) => r.melts > 0).length,
    failedQ: folds.filter((r) => !r.success).map((r) => Number(r.meanQ.toFixed(2))),
    nativeMeanQ: nat.reduce((a, r) => a + r.meanQ, 0) / nat.length,
    nativeMinQ: Math.min(...nat.map((r) => r.minQ)),
    nativeRmsd: nat.reduce((a, r) => a + r.meanRmsd, 0) / nat.length,
    unfolded: unf.filter((r) => r.success).length,
    unfoldSteps: Math.max(...unf.map((r) => r.steps)),
  };
  out.push(row);
  rows.push([
    row.id,
    row.n,
    fmt(row.contactsPerResidue, 2),
    `${c.tNative}/${c.tFold}/${c.tMelt}/${c.tUnfold}`,
    `${row.folded}/${row.runs}`,
    `${row.foldedWithRmsdLimitRelativeToNativeState}/${row.runs}`,
    Math.round(row.medianSteps),
    c.foldSteps ?? '-',
    row.maxSteps,
    fmt(row.settledQ, 3),
    fmt(row.highestSettledRmsd, 2),
    `${row.runsWithAFailedCheck} / ${row.runsMelted}`,
    row.failedQ.join(' '),
    fmt(row.nativeMeanQ, 3),
    fmt(row.nativeMinQ, 2),
    fmt(row.nativeRmsd, 2),
    `${row.unfolded}/${unf.length}`,
    row.unfoldSteps,
  ]);
});
printTable(
  ['protein', 'n', 'contacts/res', 'T native/fold/melt/unfold (est.)', 'native', 'native (relative RMSD limit)', 'median steps', 'estimated', 'max steps', 'tail Q', 'highest tail RMSD', 'runs with a failed check / melted', 'Q of failures', 'native mean Q', 'native min Q', 'native RMSD', 'unfolded', 'unfold steps (max)'],
  rows,
);
console.log(`\nfolded to the native structure in ${folded} of ${total} runs (${foldedRelative} with the RMSD limit taken relative to each protein's own native state)`);
saveResult('heldout.json', { budgetFactor, nSeeds, folded, foldedRelative, total, skipped: entries.filter((e) => e.model === null).map((e) => ({ file: e.file, problem: e.problem })), proteins: out });
