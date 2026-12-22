/**
 * challengeExperiment.ts: the experiment behind the numbers of "Fold it yourself".
 * Not part of the site. Farrel: you do not need to open this folder.
 *
 *   npx tsx src/protein/director/challengeExperiment.ts                everything below, all cores (about 5 minutes)
 *   npx tsx src/protein/director/challengeExperiment.ts noinput 1L2Y   one part (options: --seeds 1-4 --seconds 300)
 *   npx tsx src/protein/director/challengeExperiment.ts bot 1UBQ       (options: --seeds 1-8 --seconds 600)
 *   ... --set latched=3 --set reach=1                                   try other numbers than CHALLENGE
 *   ... --bot viewTiltDeg=90 --bot badPickChance=1                      try a clumsier bot
 *
 * It plays the real thing: the FoldDirector on the real simulation host
 * (testRig.ts), 60 snapshots per second on a virtual clock. "Seconds" are
 * seconds of play at the speed the game runs at: 60 steps per residue per
 * second, which is Trp-cage's normal 1,200 steps per second, and 2,100 /
 * 3,360 / 4,560 for villin, protein G and ubiquitin (their normal fold speed
 * is 2,400 / 15,600 / 17,600).
 *
 * (a) NO INPUT. Nobody touches the chain, for as many simulation steps as
 *     5 minutes at the protein's NORMAL fold speed take (5 minutes of play
 *     for Trp-cage, 5.7 / 23 / 19 minutes for the others). It must not win.
 * (b) NEWCOMER BOT (newcomerBot.ts). An unskilled player: picks a guide line,
 *     drags one end towards where the other appears on screen (it cannot move
 *     anything in depth), with imprecise aim, for 1 to 2 s, lets go, thinks
 *     for 1.5 to 2.5 s; sometimes idles, sometimes drags something at random.
 *
 * MEASURED with the numbers in challengeRules.ts (a full run of this file):
 *
 *   nobody playing            runs        won   highest smoothed score   highest Q in one snapshot   mean Q
 *   1L2Y Trp-cage             4 × 300 s   0     0.61                     0.90 (2 of 72,000)          0.24
 *   1YRF villin               4 × 343 s   0     0.43                     0.64                        0.24
 *   1PGB protein G            4 × 1393 s  0     0.17                     0.29                        0.08
 *   1UBQ ubiquitin            4 × 1158 s  0     0.14                     0.25                        0.08
 *   (Trp-cage, 24 runs of 300 s: won 0, smoothed score at most 0.66; single
 *   snapshots reached Q 0.9 or more 35 times in 432,000, which is why the
 *   score that wins is smoothed over 0.4 s.)
 *
 *   newcomer bot              won       time to win: median (quartiles; range)       within 2 / 4 / 10 min   drags per win
 *   1L2Y Trp-cage, 24 seeds   24 of 24  80 s (68 / 115; 51 to 146)                   20 / 24 / 24            24
 *   1YRF villin, 8 seeds      8 of 8    104 s (89 / 136; 64 to 150)                  6 / 8 / 8               31
 *   1PGB protein G, 8 seeds   8 of 8    258 s (191 / 306; 171 to 423)                0 / 3 / 8               77
 *   1UBQ ubiquitin, 8 seeds   8 of 8    374 s (237 / 524; 197 to 546)                0 / 3 / 8               114
 *   Guide lines: 26 to 35 new ones per minute over the three lines, median
 *   life 5 to 7 s, at most 4 % gone within a second without having been latched.
 *   A slower, sloppier bot on Trp-cage (thinks 3 to 5 s, grabs the residue
 *   next to the ringed one 6 times in 10; --bot thinkScale=2 --bot
 *   neighbourGrabChance=0.6), 24 games of 5 minutes: 16 won, median 216 s.
 *
 * THE HAND. These numbers are for the bot dragging as the stage does (testRig's
 * grab / drag / letGo). Until the review of Milestone 2 the bot held the
 * spring's end at a fixed place in the simulation with no limit to its reach,
 * which the stage never did, and the figures then quoted here (Trp-cage 83 s,
 * villin 66 s, protein G 203 s, ubiquitin 247 s) were better than the real
 * thing. What the hand is matters (ubiquitin, 4 games of 10 minutes each):
 *   - spring end follows the picture, friction 3 while holding (the hand
 *     outside the game, and the short chains' hand in it): 2 won (3 of 8);
 *   - the same at friction 0.1 / 0.5 / 1: 2 / 2 / 1 won;
 *   - anchored end, friction 3: 2 won; anchored, friction 0.1: 4 won (the long
 *     chains' hand: challengeRules.ts, anchorFromResidues);
 *   - a stiffer spring (pullStiffness 2.2): 0 won. It tears locked pairs apart.
 *   Trp-cage with the long chains' hand: 23 of 24, median 112 s; the slower,
 *   sloppier bot then wins only 6 of 24.
 *
 * What the numbers do (Trp-cage, 24 seeds, 4 minutes, other numbers as tuned;
 * measured with the EARLIER hand, against its 83 s, and not repeated since):
 *   - a clumsier bot (screen facing any direction, twice the aim error, 30 %
 *     random drags): 24 of 24, median 88 s, slowest 206 s;
 *   - a bot that ignores the guide lines and only drags at random: 14 of 24,
 *     median 202 s. So the lines matter;
 *   - reach 1 (the residues next to the grabbed one can latch too): median
 *     59 s, and random dragging then wins almost as easily (24 of 24, 97 s);
 *   - no limit per drag (latchShare 1): median 30 s in 8 drags; with reach 1
 *     as well, 19 s in 5 drags;
 *   - latched 2 instead of 2.5: median 127 s, 23 of 24; latched 1.5: progress
 *     does not stick (4 of 24);
 *   - latchLevel 0.8: median 91 s, 23 of 24;
 *   - warmer, temperatureOverMelt 0.9: median 105 s, 22 of 24.
 * An earlier version ran the game at each protein's normal fold speed and
 * asked for a contact to stay formed for 0.4 s of real time: protein G was
 * then not winnable (not one contact latched in about 180 drags per game,
 * 4 games), because its chain moves 13 times faster under the hand than
 * Trp-cage's. Hence the hand-paced speed and the hold measured in steps.
 *
 * NOT MEASURED: a person. The bot stands in for one. Apart from it there are
 * only scripted browser sessions (real pointer events on fold-test.html,
 * headless Chromium, a script that reads where the ringed ends are drawn and
 * drags like the bot): Trp-cage won 3 of 3 in 57, 61 and 115 s; villin 2 of 2
 * in 108 and 112 s.
 */
import { spawn } from 'node:child_process';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { loadBundledModel } from '../../simulation/data';
import { recommendedStepsPerSecond } from '../../simulation/worker';
import { CHALLENGE } from './challengeRules';
import type { ChallengeTuning } from './challengeRules';
import { BOT, BOT_SCALARS, median, playGame } from './newcomerBot';
import type { BotScalar, GameResult } from './newcomerBot';

const PROTEINS = ['1L2Y', '1YRF', '1PGB', '1UBQ'] as const;

// ---- command line --------------------------------------------------------------------

interface Job {
  mode: 'noinput' | 'bot';
  protein: string;
  seed: number;
  seconds: number;
}

function parseSeeds(text: string): number[] {
  const [a, b] = text.split('-').map(Number);
  const out: number[] = [];
  for (let s = a; s <= (b ?? a); s++) out.push(s);
  return out;
}

function parseArgs(argv: string[]): { positional: string[]; seeds?: number[]; seconds?: number; tuning: Partial<ChallengeTuning>; quiet: boolean; setArgs: string[] } {
  const positional: string[] = [];
  const tuning: Record<string, number> = {};
  const setArgs: string[] = [];
  let seeds: number[] | undefined;
  let seconds: number | undefined;
  let quiet = false;
  for (let k = 0; k < argv.length; k++) {
    const a = argv[k];
    if (a === '--seeds') seeds = parseSeeds(argv[++k]);
    else if (a === '--seconds') seconds = Number(argv[++k]);
    else if (a === '--quiet') quiet = true;
    else if (a === '--bot') {
      const pair = argv[++k];
      const [key, value] = pair.split('=');
      if (!(BOT_SCALARS as readonly string[]).includes(key) || !Number.isFinite(Number(value))) throw new Error(`--bot ${pair}: not one of ${BOT_SCALARS.join(', ')}`);
      BOT[key as BotScalar] = Number(value);
      setArgs.push('--bot', pair);
    } else if (a === '--set') {
      const pair = argv[++k];
      const [key, value] = pair.split('=');
      if (!(key in CHALLENGE) || !Number.isFinite(Number(value))) throw new Error(`--set ${pair}: not one of the numbers in CHALLENGE`);
      tuning[key] = Number(value);
      setArgs.push('--set', pair);
    } else positional.push(a);
  }
  return { positional, seeds, seconds, tuning: tuning as Partial<ChallengeTuning>, quiet, setArgs };
}

function summarise(results: GameResult[]): void {
  const groups = new Map<string, GameResult[]>();
  for (const r of results) {
    const key = `${r.mode} ${r.protein}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  for (const [key, list] of groups) {
    if (list[0].mode === 'noinput') {
      const wins = list.filter((r) => r.won).length;
      console.log(
        `${key}: ${list.length} runs of ${Math.max(...list.map((r) => r.seconds))} s, won ${wins}; highest Q in any snapshot ${Math.max(...list.map((r) => r.maxQ)).toFixed(2)}, highest smoothed score ${Math.max(...list.map((r) => r.maxScore)).toFixed(2)}, mean Q ${(list.reduce((a, r) => a + r.meanQ, 0) / list.length).toFixed(2)}; snapshots with Q at 0.9 or more: ${list.reduce((a, r) => a + r.snapshotsAtWinQ, 0)} of ${list.reduce((a, r) => a + Math.round(r.seconds * 60), 0)}`,
      );
    } else {
      const wins = list.filter((r) => r.won);
      const times = wins.map((r) => r.seconds).sort((a, b) => a - b);
      // A run that did not win counts as longer than every run that did.
      const all = [...times, ...list.filter((r) => !r.won).map(() => Infinity)];
      const within = (limit: number): number => wins.filter((r) => r.seconds <= limit).length;
      console.log(
        `${key}: won ${wins.length} of ${list.length}; time to win: median ${median(all)} s, quartiles ${all[Math.floor(all.length / 4)]} / ${all[Math.floor((3 * all.length) / 4)]} s, fastest ${times[0] ?? '-'} s, slowest win ${times[times.length - 1] ?? '-'} s; within 2 min ${within(120)}, 4 min ${within(240)}, 10 min ${within(600)}; pulls per win (median) ${median(wins.map((r) => r.pulls).sort((a, b) => a - b))}`,
      );
      const shown = list.reduce((a, r) => a + r.guidesShown, 0);
      console.log(
        `   guide lines: ${(shown / Math.max(1, list.reduce((a, r) => a + r.seconds, 0) / 60)).toFixed(1)} new ones per minute, median life ${median(list.map((r) => r.guideMedianLife).sort((a, b) => a - b))} s, ${((100 * list.reduce((a, r) => a + r.guidesBrief, 0)) / Math.max(1, shown)).toFixed(0)} % gone within a second without being latched`,
      );
      console.log(`   times: ${list.map((r) => (r.won ? r.seconds.toFixed(0) : `(no: Q ${r.trace[r.trace.length - 1] ?? '?'})`)).join(' ')}`);
    }
  }
}

/** Run the jobs in child processes, one per core. */
async function runPool(jobs: Job[], setArgs: string[]): Promise<GameResult[]> {
  const self = fileURLToPath(import.meta.url);
  const results: GameResult[] = [];
  const queue = [...jobs];
  const workers = Math.max(1, Math.min(cpus().length, queue.length));
  await Promise.all(
    Array.from({ length: workers }, async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        const args = [...process.execArgv, self, job.mode, job.protein, '--seeds', String(job.seed), '--seconds', String(job.seconds), '--quiet', ...setArgs];
        const out = await new Promise<string>((resolve, reject) => {
          const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'inherit'] });
          let text = '';
          child.stdout.on('data', (chunk: Buffer) => {
            text += chunk.toString();
          });
          child.on('error', reject);
          child.on('close', () => resolve(text));
        });
        for (const line of out.split('\n')) {
          if (!line.startsWith('{')) continue;
          const r = JSON.parse(line) as GameResult;
          results.push(r);
          console.error(`  ${r.mode} ${r.protein} seed ${r.seed}: ${r.won ? `won in ${r.seconds} s` : `not won in ${r.seconds} s`} (max Q ${r.maxQ}, max score ${r.maxScore}, pulls ${r.pulls}, latched ${r.maxLatched})`);
        }
      }
    }),
  );
  results.sort((a, b) => a.seed - b.seed);
  return results;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const [mode, protein] = args.positional;
  if (args.quiet && (mode === 'noinput' || mode === 'bot') && protein) {
    // A child: play the games asked for and print one line each.
    for (const seed of args.seeds ?? [1]) {
      const r = await playGame(protein, mode, seed, args.seconds ?? 300, args.tuning);
      console.log(JSON.stringify(r));
    }
    return;
  }
  const jobs: Job[] = [];
  const add = (m: 'noinput' | 'bot', p: string, seeds: number[], seconds: number): void => {
    for (const seed of seeds) jobs.push({ mode: m, protein: p, seed, seconds });
  };
  if (mode === 'noinput' || mode === 'bot') {
    const list = protein ? [protein] : [...PROTEINS];
    for (const p of list) {
      if (mode === 'noinput') add('noinput', p, args.seeds ?? [1, 2, 3], args.seconds ?? 300);
      else add('bot', p, args.seeds ?? parseSeeds(p === '1L2Y' ? '1-24' : '1-8'), args.seconds ?? (p === '1L2Y' ? 240 : 600));
    }
  } else {
    for (const p of PROTEINS) {
      // Nobody plays for as many simulation steps as 5 minutes at the protein's NORMAL fold speed take.
      // The game runs slower than that for the larger proteins, so this is 5 minutes of play or more.
      const model = await loadBundledModel(p);
      const normal = recommendedStepsPerSecond(model);
      const game = Math.min(normal, Math.round(({ ...CHALLENGE, ...args.tuning }).stepsPerResiduePerSecond * model.n));
      add('noinput', p, [1, 2, 3, 4], Math.ceil((300 * normal) / game));
    }
    add('bot', '1L2Y', parseSeeds('1-24'), 240);
    for (const p of PROTEINS.slice(1)) add('bot', p, parseSeeds('1-8'), 600);
  }
  // Longest first, so the cores stay busy to the end.
  const size: Record<string, number> = { '1L2Y': 1, '1YRF': 2, '1PGB': 13, '1UBQ': 15 };
  jobs.sort((a, b) => b.seconds * size[b.protein] - a.seconds * size[a.protein]);
  console.log(`CHALLENGE = ${JSON.stringify({ ...CHALLENGE, ...args.tuning })}`);
  const results = await runPool(jobs, args.setArgs);
  summarise(results);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
