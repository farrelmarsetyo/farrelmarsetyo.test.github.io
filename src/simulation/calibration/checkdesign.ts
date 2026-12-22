/**
 * Experiment 7: the measurements behind the fold schedule's check, warm-up and melt.
 * Farrel: you do not need to open this folder.
 *
 *   npx tsx src/simulation/calibration/checkdesign.ts [--proteins 1UBQ] [--seeds 120]      (about 10 minutes)
 *
 * Four questions, answered for each bundled protein with its baked calibration:
 *
 *  A. native:   what does the mean Q (and RMSD) over 10,000 steps look like for a
 *               chain that IS native, at tNative? (4 runs of 3 million steps from
 *               the native structure, cut into 10,000-step blocks.)
 *  B. left:     cool a folding chain the first time Q > 0.9 and then leave it
 *               alone, with no check at all (what the schedule did originally).
 *               What is its mean Q over the first 10,000 steps (what the check
 *               would see), and is it native 40,000 to 60,000 steps later?
 *  C. warm:     take the chains of B that are not native and hold them at tFold.
 *               How long until a cold test copy is native? (Probed every 5,000
 *               steps by copying the chain, cooling the copy for 20,000 steps
 *               and averaging Q over the second half; budget 300,000 steps.)
 *  D. melt:     take the same chains to tUnfold until Q < 0.3, hold there for
 *               0 / 10,000 / 20,000 steps, fold again at tFold and cool at
 *               Q > 0.9. How often is the result still not native (mean Q
 *               over the next 10,000 steps below 0.96)? 6 repeats per chain.
 *
 * Seeds: A 6001-6004; B 1..seeds; C and D derive theirs from the chain's seed.
 */
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { GoEngine } from '../engine';
import { CHECK_STEPS, CONFIRM_Q, FOLDED_Q, LOOK_EVERY, MELTED_Q } from '../worker/schedule';
import { PROTEIN_IDS, argList, argNumber, fmt, loadModel, parseArgs, printTable, quantile, resultPath, runJobs, saveResult } from './common';
import { NATIVE_Q, NATIVE_RMSD } from './nativeCheck';

type Job =
  | { kind: 'native'; id: string; seed: number }
  | { kind: 'left'; id: string; seed: number }
  | { kind: 'warm'; id: string; seed: number; x: number[] }
  | { kind: 'melt'; id: string; seed: number; rep: number; hold: number; x: number[] };

interface Result {
  /** native: block means. */
  blockQ?: number[];
  blockRmsd?: number[];
  /** left: steps to the cooling, mean Q of the first check-length, mean Q and RMSD 40,000-60,000 steps later, the chain if it is not native. */
  coolingAt?: number;
  firstQ?: number;
  lateQ?: number;
  lateRmsd?: number;
  x?: number[];
  /** warm: steps at tFold until a cold copy tested native (-1: not within the budget). */
  escape?: number;
  /** melt: steps spent at tUnfold, steps to refold, mean Q of the check after it. */
  meltSteps?: number;
  refoldSteps?: number;
  checkQ?: number;
}

const args = parseArgs();
const ids = argList(args, 'proteins', PROTEIN_IDS);
const nSeeds = argNumber(args, 'seeds', 120);
const BLOCK_LOOKS = CHECK_STEPS / LOOK_EVERY;
const WARM_BUDGET = 300_000;
const HOLDS = [0, 10_000, 20_000];

/** Mean Q (and RMSD) over the next CHECK_STEPS steps. */
function block(e: GoEngine): { q: number; rmsd: number } {
  let q = 0;
  let rmsd = 0;
  for (let k = 0; k < BLOCK_LOOKS; k++) {
    e.step(LOOK_EVERY);
    q += e.getQ();
    rmsd += e.getRmsd();
  }
  return { q: q / BLOCK_LOOKS, rmsd: rmsd / BLOCK_LOOKS };
}

/** Steps at the current temperature until Q passes the limit (on the schedule's 250-step grid). */
function runUntil(e: GoEngine, done: (q: number) => boolean, budget: number): number {
  let steps = 0;
  while (steps < budget) {
    e.step(LOOK_EVERY);
    steps += LOOK_EVERY;
    if (done(e.getQ())) break;
  }
  return steps;
}

function run(job: Job): Result {
  const model = loadModel(job.id);
  const c = model.calibration;
  if (job.kind === 'native') {
    const e = new GoEngine(model, { seed: job.seed });
    const blockQ: number[] = [];
    const blockRmsd: number[] = [];
    for (let b = 0; b < 300; b++) {
      const m = block(e);
      blockQ.push(m.q);
      blockRmsd.push(m.rmsd);
    }
    return { blockQ, blockRmsd };
  }
  if (job.kind === 'left') {
    const e = new GoEngine(model, { seed: job.seed, temperature: c.tFold });
    e.setExtended(job.seed);
    const coolingAt = runUntil(e, (q) => q > FOLDED_Q, 5_000_000);
    e.setTemperature(c.tNative);
    const first = block(e);
    e.step(30_000);
    const a = block(e);
    const b = block(e);
    const lateQ = (a.q + b.q) / 2;
    const lateRmsd = (a.rmsd + b.rmsd) / 2;
    const native = lateQ > NATIVE_Q && lateRmsd < NATIVE_RMSD;
    return { coolingAt, firstQ: first.q, lateQ, lateRmsd, x: native ? undefined : Array.from(e.positions) };
  }
  if (job.kind === 'warm') {
    const hot = new GoEngine(model, { seed: 5000 + job.seed, temperature: c.tFold });
    hot.setPositions(job.x);
    const probe = new GoEngine(model, { seed: 9000 + job.seed });
    for (let t = 5000; t <= WARM_BUDGET; t += 5000) {
      hot.step(5000);
      probe.setPositions(hot.positions);
      probe.setTemperature(c.tNative);
      probe.step(CHECK_STEPS);
      if (block(probe).q >= CONFIRM_Q) return { escape: t };
    }
    return { escape: -1 };
  }
  const e = new GoEngine(model, { seed: 70_000 + job.seed * 100 + job.rep, temperature: c.tUnfold });
  e.setPositions(job.x);
  const meltSteps = runUntil(e, (q) => q < MELTED_Q, 500_000) + job.hold;
  e.step(job.hold);
  e.setTemperature(c.tFold);
  const refoldSteps = runUntil(e, (q) => q > FOLDED_Q, 5_000_000);
  e.setTemperature(c.tNative);
  return { meltSteps, refoldSteps, checkQ: block(e).q };
}

// Stage 1: A and B.
const stage1: Job[] = [];
for (const id of ids) {
  for (let s = 0; s < 4; s++) stage1.push({ kind: 'native', id, seed: 6001 + s });
  for (let s = 1; s <= nSeeds; s++) stage1.push({ kind: 'left', id, seed: s });
}
// Stage 2 (C and D) needs the chains found in stage 1. The worker processes of runJobs() re-run this script
// and must build the same job list as the parent, so the parent writes the stage-1 results to a file first
// and the stage-2 workers (started with CAL_STAGE=2) read them from there.
const handoff = resultPath('checkdesign-stage1.tmp.json');
let results1: Result[];
if (process.env.CAL_STAGE === '2') {
  results1 = JSON.parse(readFileSync(handoff, 'utf8')) as Result[];
} else {
  results1 = await runJobs(import.meta.url, stage1, run);
  writeFileSync(handoff, JSON.stringify(results1));
}
const stage2: Job[] = [];
stage1.forEach((job, i) => {
  const r = results1[i];
  if (job.kind !== 'left' || r.x === undefined) return;
  stage2.push({ kind: 'warm', id: job.id, seed: job.seed, x: r.x });
  for (const hold of HOLDS) for (let rep = 0; rep < 6; rep++) stage2.push({ kind: 'melt', id: job.id, seed: job.seed, rep, hold, x: r.x });
});
process.env.CAL_STAGE = '2';
const results2 = stage2.length > 0 ? await runJobs(import.meta.url, stage2, run) : [];
if (existsSync(handoff)) unlinkSync(handoff);

const summary: Record<string, unknown> = {};
const rowsA: (string | number)[][] = [];
const rowsB: (string | number)[][] = [];
const rowsC: (string | number)[][] = [];
for (const id of ids) {
  const c = loadModel(id).calibration;
  const nat = stage1.map((j, i) => ({ j, r: results1[i] })).filter((p) => p.j.id === id && p.j.kind === 'native');
  const q = nat.flatMap((p) => p.r.blockQ ?? []);
  const rm = nat.flatMap((p) => p.r.blockRmsd ?? []);
  const left = stage1.map((j, i) => ({ j, r: results1[i] })).filter((p) => p.j.id === id && p.j.kind === 'left');
  const wrong = left.filter((p) => p.r.x !== undefined);
  const right = left.filter((p) => p.r.x === undefined);
  const firstRight = right.map((p) => p.r.firstQ ?? NaN);
  const firstWrong = wrong.map((p) => p.r.firstQ ?? NaN);
  const second = stage2.map((j, i) => ({ j, r: results2[i] })).filter((p) => p.j.id === id);
  const warm = second.filter((p) => p.j.kind === 'warm').map((p) => p.r.escape ?? -1);
  const melt = HOLDS.map((hold) => {
    const rs = second.filter((p) => p.j.kind === 'melt' && p.j.hold === hold).map((p) => p.r);
    return { hold, runs: rs.length, notNative: rs.filter((r) => (r.checkQ ?? 0) < CONFIRM_Q).length, medianMeltSteps: quantile(rs.map((r) => r.meltSteps ?? NaN), 0.5) };
  });
  const row = {
    tNative: c.tNative,
    tFold: c.tFold,
    native: {
      blocks: q.length,
      lowestBlockQ: Math.min(...q),
      medianBlockQ: quantile(q, 0.5),
      blocksBelowConfirmQ: q.filter((v) => v < CONFIRM_Q).length,
      medianBlockRmsd: quantile(rm, 0.5),
      highestBlockRmsd: Math.max(...rm),
    },
    left: {
      runs: left.length,
      nativeLater: right.length,
      notNativeLater: wrong.map((p) => ({ seed: p.j.seed, firstQ: Number((p.r.firstQ ?? NaN).toFixed(3)), lateQ: Number((p.r.lateQ ?? NaN).toFixed(3)), lateRmsd: Number((p.r.lateRmsd ?? NaN).toFixed(2)) })),
      // What a check of mean Q >= CONFIRM_Q on the first block would have said:
      nativeLaterButFirstBlockFails: firstRight.filter((v) => v < CONFIRM_Q).length,
      notNativeLaterButFirstBlockPasses: firstWrong.filter((v) => v >= CONFIRM_Q).length,
      lowestFirstBlockAmongNative: firstRight.length > 0 ? Math.min(...firstRight) : NaN,
      highestFirstBlockAmongNotNative: firstWrong.length > 0 ? Math.max(...firstWrong) : NaN,
    },
    warmAtTFold: { chains: warm.length, escapedWithinBudget: warm.filter((v) => v > 0).length, escapeSteps: warm },
    melt,
  };
  summary[id] = row;
  rowsA.push([id, c.tNative, row.native.blocks, fmt(row.native.lowestBlockQ), fmt(row.native.medianBlockQ), row.native.blocksBelowConfirmQ, fmt(row.native.medianBlockRmsd, 2), fmt(row.native.highestBlockRmsd, 2)]);
  rowsB.push([
    id,
    row.left.runs,
    row.left.notNativeLater.length,
    row.left.notNativeLater.length > 0 ? `${fmt(Math.min(...wrong.map((p) => p.r.lateQ ?? NaN)), 2)}-${fmt(Math.max(...wrong.map((p) => p.r.lateQ ?? NaN)), 2)}` : '-',
    row.left.notNativeLater.length > 0 ? `${fmt(Math.min(...wrong.map((p) => p.r.lateRmsd ?? NaN)), 1)}-${fmt(Math.max(...wrong.map((p) => p.r.lateRmsd ?? NaN)), 1)}` : '-',
    row.left.nativeLaterButFirstBlockFails,
    row.left.notNativeLaterButFirstBlockPasses,
    fmt(row.left.highestFirstBlockAmongNotNative),
  ]);
  rowsC.push([
    id,
    warm.length,
    warm.filter((v) => v > 0 && v <= 10_000).length,
    warm.filter((v) => v > 0 && v <= 30_000).length,
    warm.filter((v) => v > 0).length,
    ...melt.map((m) => `${m.notNative}/${m.runs}`),
  ]);
}
console.log(`\nA. native state at tNative, ${CHECK_STEPS}-step blocks`);
printTable(['protein', 'tNative', 'blocks', 'lowest mean Q', 'median', `blocks < ${CONFIRM_Q}`, 'median RMSD', 'highest RMSD'], rowsA);
console.log(`\nB. cooled at the first Q > ${FOLDED_Q} and left alone`);
printTable(['protein', 'runs', 'not native later', 'their Q', 'their RMSD', 'native later, first block fails', 'not native, first block passes', 'highest first block of a non-native'], rowsB);
console.log(`\nC, D. the non-native chains of B: held at tFold (steps until a cold copy is native), or melted, held, refolded (still not native / runs)`);
printTable(['protein', 'chains', 'native within 10,000', 'within 30,000', `within ${WARM_BUDGET}`, ...HOLDS.map((h) => `melt, hold ${h}`)], rowsC);
saveResult('checkdesign.json', { nSeeds, summary });
