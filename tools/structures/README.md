# tools/structures/

Farrel: **you never need to edit anything in this folder.**

This is the pipeline that turns published protein structures into the small
data files the folding simulation uses.

- `raw/`                 the original PDB files, exactly as downloaded from the RCSB
                         (https://files.rcsb.org/download/<ID>.pdb). Kept in the
                         repository so the build works offline and never changes.
- `bundled.ts`           the list of bundled proteins and the build steps
- `build-structures.ts`  the command itself: `npm run structures`
- `calibration.json`     per-protein simulation numbers found by experiment,
                         keyed by PDB id. A protein without an entry gets a
                         placeholder estimate.
- `bundled.test.ts`      checks the generated files against the raw files

`npm run structures` writes `src/simulation/data/<ID>.json` and
`src/simulation/data/index.ts`, and prints a check report for every file:
how many models it holds, alternate positions and which was kept, non-standard
residues, what was dropped, missing atoms, chain gaps, residue and contact
counts, and the secondary structure.

To add a protein: add a line to `BUNDLED` in `bundled.ts`, run
`npm run structures`, read the check report, then add the protein to
`EXPECTED` in `bundled.test.ts` with what you found in the raw file.
