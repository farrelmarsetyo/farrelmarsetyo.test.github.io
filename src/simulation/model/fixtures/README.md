# Test files

Farrel: **you do not need to open this folder.** Nothing here is part of the site.

These are structure files from the Protein Data Bank, kept so the tests of the
mmCIF reader (`../parseMmcif.test.ts`, `../cif.test.ts`) never need the internet.
Each was downloaded from `https://files.rcsb.org/download/<ID>.cif` in December 2026.

| File | What it is | Changed? |
|---|---|---|
| `1UBQ.cif` | Ubiquitin, one protein chain, 76 residues, with water | no |
| `1CRN.cif` | Crambin, one protein chain, 46 residues | no |
| `1BNA.cif` | A DNA double helix: no protein at all | no |
| `1L2Y-models-1-2.cif` | Trp-cage (NMR): only the atoms of models 1 and 2 of the 38 in the entry | atoms of models 3 to 38 removed |
