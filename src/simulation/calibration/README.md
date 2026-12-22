# simulation/calibration/

Farrel: **you do not need to open this folder.** It holds the experiments that
produced the simulation numbers for the four bundled proteins
(`tools/structures/calibration.json`). Nothing here runs on the site.

Every script is a command-line tool, uses all CPU cores, and writes what it
measured to `results/`:

```
npx tsx src/simulation/calibration/timestep.ts     # 1. how large the timestep can be (about 12 min)
npx tsx src/simulation/calibration/melting.ts      # 2. equilibrium Q against temperature
npx tsx src/simulation/calibration/foldscan.ts     # 3. folding speed against temperature and friction
npx tsx src/simulation/calibration/stability.ts    # 4. candidate tNative and tUnfold
npx tsx src/simulation/calibration/foldtable.ts    # 5. the fold run as the site does it (about 2 min for 40 seeds)
npx tsx src/simulation/calibration/fetch-heldout.ts && npx tsx src/simulation/calibration/heldout.ts   # 6. the estimate on other proteins
npx tsx src/simulation/calibration/checkdesign.ts  # 7. the measurements behind the fold run's check (about 8 min)
npx tsx src/simulation/calibration/foldthisone.ts --dir <folder with .cif files>   # 8. "Fold this one": the estimate on mmCIF files (about 35 min)
```

Each file starts with a comment giving its options. After changing
`tools/structures/calibration.json`, run `npm run structures`.

Units: length Å, energy ε, mass 1, time τ. Temperatures in ε/k_B.

## The numbers in use

| protein | residues | native contacts | dt | friction | tNative | tFold | tMelt | tUnfold | foldSteps |
|---|---|---|---|---|---|---|---|---|---|
| 1L2Y | 20 | 20 | 0.02 | 0.1 | 0.3 | 0.45 | 0.84 | 1.4 | 5,800 |
| 1YRF | 35 | 52 | 0.02 | 0.1 | 0.4 | 0.7 | 0.93 | 1.5 | 12,000 |
| 1PGB | 56 | 112 | 0.02 | 0.1 | 0.5 | 0.85 | 0.985 | 1.5 | 78,000 |
| 1UBQ | 76 | 159 | 0.02 | 0.1 | 0.5 | 0.85 | 1.00 | 1.5 | 88,000 |

## Which seeds were used for what (read this before trusting a table)

- Fold temperatures and friction were chosen on seeds 1001 and up (experiment 3),
  tNative and tUnfold on 2001 and 3001 and up (experiment 4).
- **One exception, first version:** 1UBQ's fold temperature was raised from 0.7
  to 0.85 after a misfolded run was noticed in seed 21 of the seeds 1 to 40
  table. So "no value was chosen on seeds 1 to 40", which this file used to
  say, was not true. (`foldtable-superseded-*.json` are the tables from before.)
- **Second version (after review):** the fold run's check (10,000 steps, mean Q
  0.96), its warm-up and its melt were designed with runs of **seeds 1 to 160**
  in view (experiment 7 uses seeds 1 to 120). Villin's fold temperature was then
  raised from 0.55 to 0.7, and the four foldSteps values set, on seeds 1001 to
  1120 (`foldtable-tuning.json`).
- The automated tests use seeds 1 to 10 because that is the natural choice, not
  because they are untouched: see the previous point.
- **Seeds 700001 to 700200 were never run, by anyone, before the final code and
  numbers were fixed.** `foldtable-fresh.json` is the table to trust.

## What was measured

**Timestep** (`timestep-*.json`). dt = 0.02 τ for every protein.

- Thermostat off, folded state (T = 0.5): the energy error is bounded with no
  drift and grows as dt² from 0.005 up to the engine's cap of 0.05 (rms per
  bead at dt = 0.02: 1.2e-3 to 3.9e-3 ε).
- Thermostat off, hot unfolded chain (T = 1.4): energy is **not** conserved.
  It rises in sudden steps that do not shrink with dt, because the dihedral
  force diverges when a bond angle straightens to 180°. In six runs of 4,000 τ
  (1PGB, 1UBQ) the energy ended 0.00 to 0.54 ε per bead higher, the largest
  single step 0.28 ε per bead (16 ε); an independent review measured up to
  1.3 ε per bead. `timestep-nve.json` shows the same (1PGB hot, seed 3: 0.28 at
  dt 0.02, 0.76 at 0.04). An earlier version of this file called these "about
  0.1 ε per bead", which understated them.
- With the thermostat (as the site runs) it does not matter measurably: the mean
  potential energy and mean Q do not move between dt = 0.005 and 0.04 (0.2 %);
  only the kinetic temperature read from the velocities drops (1.2 to 1.8 % at
  0.02, 5 % at 0.04). No force-cap events and no rollbacks in any fold run.
- The linear instability is at 0.075 to 0.08 (engine tests).

**Force field as it runs.** Exactly the brief's terms, with one documented
difference: the non-native repulsion ε(4.0/r)¹² is evaluated in a
shifted-force form that goes smoothly to zero at 8 Å (`engine/forces.ts`,
note 1). Against the bare form this changes the total repulsive energy by 4 to
14 % (0.01 to 0.05 ε out of −70 to −110 ε) and no force by more than
0.002 ε/Å (measured by the physics reviewer against an independent
implementation of the bare form; every other term agreed to 6 decimals).

**Melting** (`melting-*.json`; Q = 0.5 crossing, runs from native and extended):
1L2Y 0.84 (broad, hundreds of transitions), 1YRF 0.93, 1PGB 0.985,
1UBQ about 1.00 (only a handful of transitions in 6 million steps, so ± 0.02).

**Native state** at tNative (`stability-*.json`, 4 runs of 3 million steps each;
`checkdesign.json` part A repeats it on the current engine, in 10,000-step blocks):

| protein | tNative | mean Q | lowest Q | mean RMSD | lowest block-mean Q | highest block-mean RMSD |
|---|---|---|---|---|---|---|
| 1L2Y | 0.3 | 0.989 | 0.75 | 0.68 Å | 0.966 | 1.01 Å |
| 1YRF | 0.4 | 0.986 | 0.83 | 0.86 Å | 0.968 | 1.25 Å |
| 1PGB | 0.5 | 0.986 | 0.88 | 0.80 Å | 0.974 | 0.97 Å |
| 1UBQ | 0.5 | 0.987 | 0.90 | 1.09 Å | 0.975 | 2.50 Å |

(1UBQ's larger RMSD swings come from its last four residues, which have at most
one native contact each.)

**Unfolding** from native at tUnfold (1.4 / 1.5 / 1.5 / 1.5): Q < 0.3 within
1,100 to 5,200 steps in 8 of 8 runs each.

**Fold temperature and friction** (`foldscan-*.json`, first version of the
schedule: time to the first Q > 0.9). Friction 0.05 to 0.2 folds 2 to 5 times
faster than 0.5 to 1; 0.1 was taken for all four. The large proteins have
long-lived wrong structures that are commoner when colder:

- 1PGB, friction 0.1: at T = 0.70, 36 of 40 runs reached Q > 0.9 within
  2 million steps (the rest sat at Q ≈ 0.63 to 0.76); at T = 0.85, 120 of 120.
- 1UBQ, friction 0.1 (`foldscan-ubq5.json`): every run reached Q > 0.9, but
  afterwards 14 of 120 were not native at T = 0.70 (12 at Q ≈ 0.88, 2 at 0.94),
  6 of 120 at 0.80, **5 of 120 at 0.85** and 3 of 120 at 0.90. (This file used
  to say 1 of 120 at 0.85. That counted only the Q ≈ 0.88 kind.)
- 1YRF with the current schedule (seeds 1001 to 1120): at tFold 0.55, 18 of 120
  runs failed the check and 6 had to be melted (90th percentile 24,075 steps for
  a median of 9,000); at 0.70, 3 of 120 and none (21,300 for 12,250). Hence 0.7.

## Telling native from almost native (experiment 7, `checkdesign.json`)

The first version cooled the chain the first time Q > 0.9 and called that
folded. Reviewers showed that this passes wrong structures. Reproduced here
(seeds 1 to 120, cooled at the first Q > 0.9 and then left alone, judged 40,000
to 60,000 steps later):

| protein | not native | their mean Q | their RMSD | what is wrong |
|---|---|---|---|---|
| 1L2Y | 0 of 120 | | | |
| 1YRF (tFold 0.7) | 0 of 120 | | | (at the earlier tFold 0.55: 6 of 120, Q 0.81 to 0.91, RMSD 2.6 to 5.4 Å; a run that is not kept in `results/`) |
| 1PGB | 17 of 120 | 0.92 to 0.93 | 1.7 to 1.8 Å | last two residues flipped; anneals by itself only after 300,000 to 500,000 steps (reviewers' measurement) |
| 1UBQ | 5 of 120 | 0.94 to 0.95 | 3.9 to 4.1 Å | C-terminal strand misplaced; stable for at least 5 million steps (reviewers' measurement) |

All of these have Q > 0.9. What separates them from a native chain is the
*average* of Q: over any 10,000 steps a native chain at tNative never fell
below 0.966 (1,200 blocks per protein, table above), and none of the 22 wrong
chains had a first 10,000-step average above 0.940. So the fold run now checks:
mean Q ≥ 0.96 over the 10,000 steps after cooling. On these 480 runs that check
passes no wrong chain and fails 8 chains that were on their way to native
(5 villin, 3 protein G); those are simply warmed once more.

What to do with a chain that fails:

- Holding it at tFold fixes protein G's flipped end (12 of 17 within 10,000
  steps, 14 within 30,000, all 17 within 300,000) but not ubiquitin's strand
  (1 of 5 within 300,000).
- Melting fixes both, **if the chain is kept hot long enough to forget**: taken
  back to tFold as soon as Q < 0.3, ubiquitin went straight back into the same
  trap in 24 of 30 runs; held at tUnfold for 10,000 more steps, in 1 of 30
  (20,000: 1 of 30), which is the rate for a fresh chain.

Hence the schedule in `../worker/schedule.ts`: fold, cool, check; on a failed
check warm (at tFold, at least foldSteps/2 steps, at most 30,000); on a second
failure melt (tUnfold until Q < 0.3, plus 10,000 steps) and start again. Only
the thermostat is touched, and only Q is looked at.

## The fold run as the site does it (experiment 5)

"Native" in these tables is a verdict independent of the schedule
(`nativeCheck.ts`): 50,000 more steps at tNative, then mean Q > 0.96 **and**
mean Cα RMSD < 3 Å over the last 10,000. "Steps" is from the extended chain to
the cooling that passed the check (failed attempts included, the check itself
not). Budget: 20 × foldSteps.

**Seeds never used before, 700001 to 700200** (`foldtable-fresh.json`):

| protein | native, first 30 | native, all 200 | median steps | 90th pct | longest | runs with a failed check | of which melted | confirmed but not native |
|---|---|---|---|---|---|---|---|---|
| 1L2Y | 30/30 | 200/200 | 5,250 | 10,800 | 38,750 | 2 | 0 | 0 |
| 1YRF | 30/30 | 199/200 | 11,375 | 25,075 | 97,000 | 10 | 1 | 1 (see below) |
| 1PGB | 30/30 | 200/200 | 72,250 | 193,700 | 873,000 | 21 | 2 | 0 |
| 1UBQ | 30/30 | 200/200 | 82,125 | 152,300 | 941,250 | 7 | 5 | 0 |

(A run that is not native counts as the whole budget in the median and the
90th percentile; "longest" is the longest run that was native.)

The one villin run judged not native (seed 700116) was followed for 400,000
more steps: its 10,000-step averages were Q 0.990, 0.988, 0.986, **0.959,
0.950**, 0.978, 0.988, ... and RMSD 0.80, 0.82, 0.78, **1.40, 2.22**, 0.97,
0.83, ... Å. It was native before and after; the verdict's single window fell
on a brief excursion. It stays counted as a failure in the table.

No rollbacks, force-cap events or restarts in any of these 800 runs.

**The test seeds and the earlier table, seeds 1 to 40** (`foldtable-final.json`):

| protein | tFold → tNative | native, seeds 1-10 | seeds 11-40 | median steps | 90th pct | longest | runs with a failed check | of which melted |
|---|---|---|---|---|---|---|---|---|
| 1L2Y | 0.45 → 0.3 | 10/10 | 30/30 | 5,625 | 11,575 | 31,500 | 0 | 0 |
| 1YRF | 0.7 → 0.4 | 10/10 | 30/30 | 10,625 | 26,650 | 53,000 | 3 | 0 |
| 1PGB | 0.85 → 0.5 | 10/10 | 30/30 | 73,125 | 167,725 | 604,000 | 8 | 1 |
| 1UBQ | 0.85 → 0.5 | 10/10 | 30/30 | 74,750 | 148,325 | 258,750 | 3 | 3 |

(Seeds 12, 16 and 36 of 1UBQ are three of the misplaced-strand runs that the
first version counted as folded. Seed 12 is now a regression test in
`../worker/schedule.test.ts`, as is protein G's seed 4.)

`foldtable-tuning.json` is the same on seeds 1001 to 1120 (480 of 480 native),
the table the foldSteps values were read from.

**In a browser** (headless Chromium 159, production build, this development
machine, one session): at the recommended speed (1,200 / 2,400 / 15,600 /
17,600 steps per second) three seeded folds each took 4.8 to 7.7 s (1L2Y),
3.2 to 5.4 s (1YRF), 3.0 to 5.7 s (1PGB) and 2.8 to 9.6 s (1UBQ) to the
confirmed cooling, at 60.1 to 60.3 snapshots per second with the target speed
met to 1 %. Flat out: 120,000 to 172,000 / 64,000 to 100,000 / 39,000 to
55,000 / 22,000 to 41,000 steps per second. A seed gave the same fold length in
two separate browser sessions at different speeds, and the same as Node for
runs of up to about 5,000 steps; longer runs differ between Chromium and Node
because their `Math.acos`, `Math.exp` and `Math.log` differ in the last bit.

## The estimate for other proteins (experiment 6, `heldout.json`)

*This section describes the estimate as it was before experiment 8 added the
rule for proteins with few contacts. `heldout.json` was not made again; the
same 15 entries are in the table of experiment 8 with the rule in use now.*

`estimateCalibration` in `../model/buildGoModel.ts` supplies the numbers for a
structure nobody has measured. It was tried on 15 PDB entries of 20 to 107
residues that are not bundled (1APS 1BDD 1CRN 1CSP 1E0L 1ENH 1FKB 1HRC 1SHG
1SRL 1VII 2ABD 2CI2 2JOF 2PTL; `fetch-heldout.ts` downloads them and checks
their SHA-256), 10 fold runs each, with the same budget (20 × the estimated
median) and the same verdict as above:

- **138 of 150 runs folded to the native structure** by the strict verdict.
  (The first version of this file said 150 of 150; that was "Q > 0.9 was
  reached" with twice the budget.)
- All 15 held mean Q 0.97 to 0.99 at the estimated tNative and unfolded at the
  estimated tUnfold.
- The 12 failures:
  - 2PTL, 8 of 10: every run reaches Q 0.99, but the first 15 residues of this
    NMR structure have no native contact at all and the RMSD of the *native*
    state at tNative is already 4.6 Å, above the fixed 3 Å limit. With the
    limit set relative to each protein's own native state (its mean RMSD
    + 2 Å, a rule added after seeing this) 7 of 10 pass, and 143 of 150 overall.
  - 2JOF (20 residues), 2 of 10: folded, mean Q 0.96 in the verdict window, a
    hair under the limit. The estimated tNative (0.45 tMelt) is too warm for
    so small a protein: its native state only averages Q 0.970 there.
  - 1E0L, 1 of 10: confirmed by the schedule, Q 0.94 in the verdict window.
  - 1APS (98 residues), 1 of 10: not folded within the budget (Q 0.62 after
    2.9 million steps); 6 of its 10 runs needed a melt, and its median fold is
    2.2 times the estimate.
- Median fold lengths were 0.7 to 2.4 times the 15 n² estimate (2PTL aside).

1CRN and 1SHG are kept in `heldout/` and run as an automated test
(`heldout.test.ts`: 5 of 5 each).

## "Fold this one" (experiment 8, `foldthisone.json`)

A visitor can fold a structure from the molecule viewer. Its model is built in
the browser from the entry's mmCIF file and runs on the estimate, so this
experiment does exactly that for 31 single-chain entries of 20 to 107 residues
(all-helical, all-sheet, mixed, with and without disulphides; the 15 of
experiment 6, the bundled four as mmCIF, and 12 more), 10 fold runs each from
an extended chain, seeds 1 to 10, budget 20 × the estimated typical fold.
"confirmed" is what the visitor sees: the fold run's own check passed. "native"
is the independent verdict of `nativeCheck.ts` (Q > 0.96 and RMSD < 3 Å over a
later window); "(rel.)" allows 2 Å above the RMSD the chain has when started in
its native state. "s" is seconds on screen at the speed the site plays the run.

| entry | residues | contacts | native | native (rel.) | confirmed | median s | longest s | runs over 60 s |
|-------|---------:|---------:|-------:|--------------:|----------:|---------:|----------:|---------------:|
| 1APS  |  98 | 229 |  9/10 |  9/10 |  9/10 | 11.5 | 100 (not folded) | 1 |
| 1BDD  |  60 |  84 | 10/10 | 10/10 | 10/10 |  5.7 | 22 | 0 |
| 1CRN  |  46 |  80 | 10/10 | 10/10 | 10/10 |  6.7 | 15 | 0 |
| 1CSP  |  67 | 141 | 10/10 | 10/10 | 10/10 |  7.3 | 26 | 0 |
| 1E0L  |  37 |  53 | 10/10 | 10/10 | 10/10 |  6.2 | 11 | 0 |
| 1ENH  |  54 |  99 | 10/10 | 10/10 | 10/10 |  4.9 | 18 | 0 |
| 1FKB  | 107 | 267 | 10/10 | 10/10 | 10/10 |  4.9 | 43 | 0 |
| 1FME  |  28 |  34 | 10/10 | 10/10 | 10/10 |  7.1 | 25 | 0 |
| 1HHP  |  99 | 193 |  2/10 |  2/10 |  2/10 |  100 (not folded) | 100 (not folded) | 8 |
| 1HRC  | 104 | 213 | 10/10 | 10/10 | 10/10 |  3.8 |  5 | 0 |
| 1IGD  |  61 | 119 | 10/10 | 10/10 | 10/10 |  6.4 | 19 | 0 |
| 1L2Y  |  20 |  20 | 10/10 | 10/10 | 10/10 | 13.8 | 35 | 0 |
| 1MJC  |  69 | 148 | 10/10 | 10/10 | 10/10 |  8.3 | 19 | 0 |
| 1PGB  |  56 | 112 | 10/10 | 10/10 | 10/10 |  6.8 | 15 | 0 |
| 1PRB  |  53 |  82 | 10/10 | 10/10 | 10/10 |  4.9 | 13 | 0 |
| 1PSV  |  28 |  31 | 10/10 | 10/10 | 10/10 |  8.6 | 24 | 0 |
| 1RIS  |  97 | 211 | 10/10 | 10/10 | 10/10 |  7.2 | 25 | 0 |
| 1SHG  |  57 | 131 | 10/10 | 10/10 | 10/10 |  6.8 |  8 | 0 |
| 1SRL  |  56 | 108 | 10/10 | 10/10 | 10/10 |  8.7 | 19 | 0 |
| 1UBQ  |  76 | 159 | 10/10 | 10/10 | 10/10 |  3.7 |  5 | 0 |
| 1VII  |  36 |  50 | 10/10 | 10/10 | 10/10 |  5.0 | 12 | 0 |
| 1YPC  |  64 | 133 | 10/10 | 10/10 | 10/10 |  7.3 | 15 | 0 |
| 1YRF  |  35 |  52 | 10/10 | 10/10 | 10/10 |  5.9 | 11 | 0 |
| 2A3D  |  73 | 106 | 10/10 | 10/10 | 10/10 |  5.2 | 20 | 0 |
| 2ABD  |  86 | 159 | 10/10 | 10/10 | 10/10 |  4.7 | 11 | 0 |
| 2CI2  |  65 | 131 | 10/10 | 10/10 | 10/10 | 10.4 | 52 | 0 |
| 2GB1  |  56 | 108 | 10/10 | 10/10 | 10/10 |  5.7 |  9 | 0 |
| 2JOF  |  20 |  21 | 10/10 | 10/10 | 10/10 | 12.3 | 24 | 0 |
| 2PDD  |  43 |  59 | 10/10 | 10/10 | 10/10 |  5.5 | 14 | 0 |
| 2PTL  |  78 | 122 |  2/10 |  7/10 | 10/10 |  4.7 | 34 | 0 |
| 5PTI  |  58 | 115 | 10/10 | 10/10 | 10/10 |  7.6 | 27 | 0 |
| **all** | | | **293/310** | **298/310** | **301/310** | 7 | | **9** |

All 31 held mean Q 0.980 to 0.994 at the estimated tNative and unfolded at the
estimated tUnfold (2 runs each). The model built from an entry's mmCIF file is
the one its PDB-format file gives (`../model/customModel.test.ts`).

**What does not fold reliably, and is not hidden:**

- **1HHP** (HIV-1 protease, one chain of a protein that is a dimer in nature,
  99 residues, mostly sheet): 2 of 10. The other 8 were still at Q 0.65 to 0.80
  after 20 × the estimated fold length, having failed the check and been
  melted. A warmer fold temperature did not help (below).
- **1APS** (98 residues, the sheet-rich acylphosphatase): 9 of 10; one run
  did not fold within the budget (Q 0.62); 6 of 10 failed a check on the way.
- **2PTL**: every run is confirmed and reaches Q 0.99, but 8 fail the strict
  verdict because the first 15 residues of this NMR structure have no native
  contact and flop about (the native state itself has RMSD 4.6 Å). The site
  shows that RMSD as it is.

So the site says, for every protein from the viewer, that its settings are
estimates; and when a fold run has gone on for 12 × the estimated typical fold
(60 s on screen at the recommended speed; or 90 s by the clock on a device
that cannot keep up) it says "This one has not folded yet. Automatic settings
do not suit every protein. Try again or pick another." (`DIRECTOR.stallMedians`
in `../../protein/director/FoldDirector.ts`). In this table that point is
reached by 9 of 310 runs, none of which folded within 100 s either; the slowest
run that did fold took 52 s. Nothing is done to the chain when the message is
shown.

**What was changed because of this experiment** (`estimateCalibration`). With
the earlier rule (tNative 0.45 tMelt and tFold 0.8 tMelt for every protein;
`--rule before`, `foldthisone-before.json`) the result was 289 of 310 native
(294 relative), 302 confirmed. (`--rule before` takes the two ratios of the
rounded tMelt, so its temperatures can differ by 0.001 from what the old code
gave; a run with the old code itself gave 288, 293 and 301. The difference is
one run of 1HHP, 3 of 10 against 2 of 10: that is the size of the noise in
ten runs.) The proteins with few contacts were the weak
group: 1L2Y 9/10, 2JOF 8/10, 1FME 9/10, 1E0L 9/10, with a longest run of 104 s
(1L2Y), because at 0.45 tMelt their native state is only just above the limit
that counts as folded (mean Q 0.970 to 0.983). The rule now lowers both
ratios for a protein with fewer than about 60 native contacts, along the
straight line through the two small bundled proteins, whose numbers were
measured (the comment on `estimateCalibration` has the formula). It depends on
nothing but the number of contacts. On the eight entries it changes (1E0L 1FME
1L2Y 1PSV 1VII 1YRF 2JOF 2PDD): 80 of 80 native against 75 of 80, longest run
35 s against 104 s. The other 23 entries get the same numbers as before.

**What was tried and not adopted.** A warmer fold run for the larger proteins
(tFold 0.85 tMelt, as the two large bundled proteins use), on 12 entries of 56
to 107 residues: 1HHP still 2 of 10, 1APS still 9 of 10, and the typical fold
got longer for 9 of the 12 (up to 1.6 times) and shorter for 2. The rule
stays at 0.8. (That run was made with a variant of the script; its output was
not kept as a results file.)

No force, no per-protein number and no steering was added anywhere.

## Known weak points

- **Long tails.** About 1 run in 10 takes more than twice the median (2.7 times
  for protein G), and the longest of 200 took 7 (1L2Y), 9 (1YRF), 12 (1PGB) and
  11 (1UBQ) times the median. At the recommended speed that is 32 to 56
  seconds, once in 200.
- **Wrong structures still form**; they are now caught, at a cost: 10 % of
  protein G runs and 3.5 % of ubiquitin runs fail a check and take
  correspondingly longer (a melted ubiquitin run: 225,000 to 940,000 steps).
- **The check is statistical.** A wrong chain whose 10,000-step mean Q reached
  0.96 would be accepted. In the 1,440 runs of the three tables above, every
  chain the check accepted was native by the independent verdict, bar the one
  villin excursion; in experiment 7 the highest first-check average of a wrong
  chain was 0.940.
- **The verdict used by the tests has its own blind spots** (one window; a
  fixed 3 Å): see `nativeCheck.ts`.
- **The estimate for unmeasured proteins is rough**: 293 of 310 runs by the
  strict verdict in experiment 8 (97 % confirmed by the fold run's check),
  with two entries of about 100 residues that fold unreliably (1HHP 2 of 10,
  1APS 9 of 10), a typical fold time off by up to 2.2 times, and no measured
  melting temperatures. Experiment 6 was run before the rule for small
  proteins was added; its numbers describe the earlier rule.
- The 1UBQ melting temperature is the least certain calibrated number.
- At tFold 0.85 the two large proteins look hot while folding (their folded
  state has Q ≈ 0.88 there until cooled).
- Friction 0.1 is underdamped; whether that looks right in 3D is untested.
- Hot unfolded chains do not conserve energy without the thermostat (above).
- Experiments 1 to 4 were not re-run after the engine's recentring was moved
  to fixed step counts (a rigid translation; it changes individual
  trajectories, not averages). Parts of them were repeated on the current
  engine: the native-state table (experiment 7, part A), unfolding and
  stability (the folding tests), and the energy check quoted above.
