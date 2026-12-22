# simulation/

Farrel: **you do not need to open this folder.** It contains the physics that
folds the protein in the middle of the site. Nothing in here holds text,
colours, links or layout. Everything you might want to edit is in `my-site/`.

For programmers (or Claude Code):

- `types.ts`    shared data shapes: the Gō model, parameters, worker messages
- `model/`      turns atom coordinates into a Gō model (contacts, secondary structure)
- `engine/`     forces, Langevin integrator, Q and RMSD
- `worker/`     Web Worker wrapper around the engine
- `data/`       generated JSON for the bundled proteins (`npm run structures`)
