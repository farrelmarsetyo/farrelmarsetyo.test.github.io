# simulation/

Farrel: **you do not need to open this folder.** It contains the physics that
folds the protein in the middle of the site. Nothing in here holds text,
colours, links or layout. Everything you might want to edit is in `my-site/`.

For programmers (or Claude Code):

- `types.ts`    shared data shapes: the Gō model, parameters, calibration
- `model/`      turns atom coordinates into a Gō model (contacts, secondary structure)
                It reads two file formats: PDB (`parsePdb.ts`, used when the bundled proteins
                are built) and mmCIF (`parseMmcif.ts` on the small reader `cif.ts`; used in the
                browser by the molecule viewer and "Fold this one", through `mmcifToGoModel.ts`
                and `foldableMmcif.ts`). Both hand their residues to `cleanResidues.ts`, so a
                chain comes out identical from either format; `parseMmcif.test.ts` proves it
                against the bundled models. `customModel.ts` is the one call "Fold this one"
                makes (mmCIF text in; a model with estimated settings, or the reason it cannot
                be folded, out). No Mol* in here
- `engine/`     forces, Langevin integrator, Q and RMSD
- `worker/`     Web Worker wrapper around the engine (`SimClient` is what the page uses),
                and the fold schedule the site runs (`schedule.ts`)
- `calibration/` the experiments behind the numbers in `tools/structures/calibration.json`
                (timestep, melting curves, fold temperatures, the schedule's check); its
                README has the measured tables. Rerun with `npx tsx`
- `folding.<ID>.test.ts`  the proof for each bundled protein: stays folded, unfolds when hot,
                folds from an extended chain to the native structure in at least 8 of 10 runs
- `calibration/heldout.test.ts`  the same on two proteins that are not bundled, with estimated numbers
- `calibration/foldthisone.ts`  how often and how fast 31 entries fold with estimated numbers (the
                table, with the ones that do not fold reliably, is in `calibration/README.md`)
- `data/`       generated JSON for the bundled proteins (`npm run structures`)

Three things the rest of the site relies on:

1. **Nothing but the Gō force field and the thermostat moves the beads** (plus the spring when a
   visitor drags one). The fold run only changes the temperature. If the engine ever has to give up
   on a broken chain it starts a new *extended* one, never the native structure.
2. **"Folded" means checked.** Reaching Q > 0.9 once is not enough: the fold run cools the chain,
   averages Q over 10,000 steps, and warms or melts the chain and tries again if the average is
   below 0.96 (`Snapshot.foldConfirmed`).
3. **A seed reproduces a run in the same browser**, at any speed, but not from one browser (or
   Node) to another: they differ in the last bit of `Math.acos`, `Math.exp` and `Math.log`.
