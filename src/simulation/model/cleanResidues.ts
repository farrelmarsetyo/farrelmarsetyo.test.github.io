/**
 * The second half of reading a structure file, shared by the PDB reader
 * (parsePdb.ts) and the mmCIF reader (parseMmcif.ts): takes the atoms as they
 * stand in the file, grouped by residue, and decides what is protein, what is
 * left out, which alternate position is kept and where the helices and strands
 * are. Both readers go through this one function, so the same molecule gives
 * the same chain whichever of the two file formats it was read from.
 *
 * Pure TypeScript: runs in the browser, in a Web Worker and in Node.
 * Farrel: you do not need to open this folder.
 */
import type { HeavyAtom, ResidueInput, SecondaryStructure } from '../types';
import {
  FORCE_FIELD_ALIASES,
  MODIFIED_RESIDUE_PARENT,
  NUCLEOTIDE_NAMES,
  RARE_AMINO_ACIDS,
  STANDARD_AMINO_ACIDS,
  WATER_NAMES,
  expectedHeavyAtoms,
} from './aminoAcids';

/* ------------------------------------------------------------------ types */

/** One protein chain, residues in file order. */
export interface PdbChain {
  id: string;
  residues: ResidueInput[];
}

export interface ResidueRef {
  chain: string;
  resSeq: number;
  iCode: string;
  /** Residue name as returned by the parser (after any renaming). */
  name: string;
}

export interface AltLocChoice extends ResidueRef {
  /** The alternate-location label that was kept. */
  kept: string;
  /** Every label found in this residue with its mean heavy-atom occupancy. */
  options: { label: string; occupancy: number }[];
  /** True when the best occupancies were equal and the first label was taken. */
  tie: boolean;
}

export interface RenamedResidue extends ResidueRef {
  /** Name in the file, e.g. "MSE". */
  from: string;
  /** Where the parent name came from: the file's own MODRES record or the built-in table. */
  basis: 'MODRES' | 'table';
}

export interface MissingAtoms extends ResidueRef {
  missing: string[];
}

export interface ChainSummary {
  id: string;
  proteinResidues: number;
  nucleicResidues: number;
  /** Length of this chain according to the file's SEQRES records, or null if it has none. */
  seqresResidues: number | null;
}

export interface PdbReport {
  /** Number of models in the file (1 for an ordinary crystal structure). */
  modelCount: number;
  /** Which model was read (1-based position in the file). */
  modelUsed: number;
  /** Every chain id that has polymer residues in the model used, even those not returned. */
  chainsFound: ChainSummary[];
  /** Hydrogen/deuterium atoms removed from the protein residues that were kept. */
  hydrogensRemoved: number;
  /** Water molecules left out. */
  watersDropped: number;
  /** Other non-protein groups left out (ligands, ions, caps), counted per molecule. */
  hetGroupsDropped: { name: string; count: number }[];
  /** Residues that had alternate positions, and which one was kept. */
  altLocs: AltLocChoice[];
  /** Modified residues renamed to their standard parent (e.g. MSE -> MET). */
  renamed: RenamedResidue[];
  /** Residues inside the chain that are not recognised amino acids. Kept under their own name. */
  unknownResidues: ResidueRef[];
  /** Standard residues with heavy atoms missing from the file. */
  missingAtoms: MissingAtoms[];
  helixRecords: number;
  sheetRecords: number;
  /** True if the file has HELIX or SHEET records, so `ss` on the residues comes from the file. */
  hasSecondaryStructureRecords: boolean;
}

export { StructureParseError } from './structureErrors';

/* ---------------------------------------------------- what a reader hands over */

/** One atom line of the file, before anything is decided about it. */
export interface RawAtom {
  name: string;
  altLoc: string;
  resName: string;
  x: number;
  y: number;
  z: number;
  occupancy: number;
  element: string;
}

/** All atom lines that share one chain, residue number and insertion code. */
export interface RawResidue {
  chain: string;
  resSeq: number;
  iCode: string;
  atoms: RawAtom[];
  /** True if any of its records was HETATM. */
  het: boolean;
  /**
   * True if it is not part of the chain itself: in a PDB file it appeared after the TER record that
   * closes its chain; in an mmCIF file it has no position in the polymer sequence (label_seq_id is ".").
   */
  afterTer: boolean;
}

/** One HELIX or SHEET record (PDB), or one struct_conf / struct_sheet_range row (mmCIF). */
export interface SsRange {
  chain: string;
  startSeq: number;
  startICode: string;
  endSeq: number;
  endICode: string;
  type: SecondaryStructure;
}

/** Everything cleanResidues() needs from a reader. */
export interface CleanInput {
  /** The residues of the model being read, in file order. */
  residues: RawResidue[];
  /** Number of models in the file, and which one `residues` is (1-based). */
  modelCount: number;
  modelUsed: number;
  /** Keep only this chain id. Undefined: every protein chain. */
  chain?: string;
  /** What the file itself says a modified residue derives from: "chain|resSeq|iCode" -> standard parent name. */
  modres: Map<string, string>;
  /** Residue names in each chain's declared sequence (SEQRES), and how long that sequence is. */
  seqres: Map<string, Set<string>>;
  seqresLength: Map<string, number>;
  ssRanges: SsRange[];
  helixRecords: number;
  sheetRecords: number;
  /** Makes the error to throw when the wanted chain is not there (each reader has its own error class). */
  fail(message: string): Error;
}

/* ---------------------------------------------------------------- helpers */

export function isHydrogenElement(element: string): boolean {
  return element === 'H' || element === 'D' || element === 'T';
}

/* ------------------------------------------------------------------ clean */

export function cleanResidues(input: CleanInput): { chains: PdbChain[]; report: PdbReport } {
  const { residues, modres, seqres, seqresLength, ssRanges, helixRecords, sheetRecords } = input;

  /* ---- sort every residue into protein / nucleic / water / other ---- */

  const report: PdbReport = {
    modelCount: input.modelCount,
    modelUsed: input.modelUsed,
    chainsFound: [],
    hydrogensRemoved: 0,
    watersDropped: 0,
    hetGroupsDropped: [],
    altLocs: [],
    renamed: [],
    unknownResidues: [],
    missingAtoms: [],
    helixRecords,
    sheetRecords,
    hasSecondaryStructureRecords: helixRecords + sheetRecords > 0,
  };

  const chainOrder: string[] = [];
  const chainResidues = new Map<string, ResidueInput[]>();
  const nucleicCount = new Map<string, number>();
  const hetDropped = new Map<string, number>();
  const selected = input.chain;
  const isSelected = (chain: string): boolean => selected === undefined || chain === selected;

  const noteChain = (chain: string): void => {
    if (!chainResidues.has(chain)) {
      chainResidues.set(chain, []);
      nucleicCount.set(chain, 0);
      chainOrder.push(chain);
    }
  };

  for (const res of residues) {
    // Residue name: with alternate locations two different residue types can share one position
    // (microheterogeneity); the name is settled together with the alternate location below.
    const firstName = res.atoms[0].resName;

    if (WATER_NAMES.has(firstName)) {
      report.watersDropped += 1;
      continue;
    }

    /* alternate locations: pick one label for the whole residue */
    const heavy = res.atoms.filter((a) => !isHydrogenElement(a.element));
    const labels: string[] = [];
    const occSum = new Map<string, number>();
    const occN = new Map<string, number>();
    for (const a of heavy) {
      if (a.altLoc === '') continue;
      if (!occSum.has(a.altLoc)) {
        labels.push(a.altLoc);
        occSum.set(a.altLoc, 0);
        occN.set(a.altLoc, 0);
      }
      occSum.set(a.altLoc, (occSum.get(a.altLoc) ?? 0) + a.occupancy);
      occN.set(a.altLoc, (occN.get(a.altLoc) ?? 0) + 1);
    }
    let kept = '';
    let tie = false;
    const altOptions: { label: string; occupancy: number }[] = [];
    if (labels.length > 0) {
      let best = -Infinity;
      for (const label of labels) {
        const mean = (occSum.get(label) ?? 0) / (occN.get(label) ?? 1);
        altOptions.push({ label, occupancy: Math.round(mean * 1000) / 1000 });
        if (mean > best + 1e-6) {
          best = mean;
          kept = label;
          tie = false;
        } else if (Math.abs(mean - best) <= 1e-6) {
          tie = true;
        }
      }
    }
    // Settle the residue name, then keep one copy of each atom.
    let resName = firstName;
    if (kept !== '') {
      const keptAtom = res.atoms.find((a) => a.altLoc === kept);
      if (keptAtom !== undefined) resName = keptAtom.resName;
    }
    const chosen = new Map<string, RawAtom>();
    let hydrogens = 0;
    for (const a of res.atoms) {
      if (a.resName !== resName) continue;
      if (isHydrogenElement(a.element)) {
        hydrogens += 1;
        continue;
      }
      const prev = chosen.get(a.name);
      if (prev === undefined) {
        chosen.set(a.name, a);
        continue;
      }
      // Preference: no label or the kept label; otherwise the more occupied copy; ties keep the first.
      const rank = (atom: RawAtom): number => (atom.altLoc === '' || atom.altLoc === kept ? 2 : 0);
      if (rank(a) > rank(prev) || (rank(a) === rank(prev) && rank(a) === 0 && a.occupancy > prev.occupancy + 1e-6)) {
        chosen.set(a.name, a);
      }
    }
    const atomNames = new Set(chosen.keys());
    const hasBackbone = atomNames.has('N') && atomNames.has('CA') && atomNames.has('C');

    /* what kind of residue is this? */
    let outName = resName;
    let renamedFrom: string | null = null;
    let basis: 'MODRES' | 'table' = 'table';
    let unknown = false;
    let isProtein = false;

    const key = `${res.chain}|${res.resSeq}|${res.iCode}`;
    const modresParent = modres.get(key);
    const tableParent = MODIFIED_RESIDUE_PARENT[resName];
    const alias = FORCE_FIELD_ALIASES[resName];
    const inSeqres = seqres.get(res.chain)?.has(resName);
    const ligandPosition = res.het && (res.afterTer || inSeqres === false);

    if (!res.het && (STANDARD_AMINO_ACIDS.has(resName) || RARE_AMINO_ACIDS.has(resName))) {
      isProtein = true;
    } else if (!res.het && alias !== undefined) {
      isProtein = true;
      outName = alias;
    } else if (!res.het && NUCLEOTIDE_NAMES.has(resName)) {
      noteChain(res.chain);
      nucleicCount.set(res.chain, (nucleicCount.get(res.chain) ?? 0) + 1);
      continue;
    } else if (ligandPosition) {
      isProtein = false;
    } else if (res.het && (STANDARD_AMINO_ACIDS.has(resName) || RARE_AMINO_ACIDS.has(resName))) {
      // A standard amino acid written as HETATM inside the chain: accept if it has a backbone.
      isProtein = hasBackbone;
    } else if (modresParent !== undefined && modresParent !== resName) {
      isProtein = true;
      outName = modresParent;
      renamedFrom = resName;
      basis = 'MODRES';
    } else if (tableParent !== undefined) {
      isProtein = true;
      outName = tableParent;
      renamedFrom = resName;
      basis = 'table';
    } else if (hasBackbone) {
      // Looks like an amino acid sitting in the chain, but not one we recognise.
      isProtein = true;
      unknown = true;
    }

    if (!isProtein) {
      hetDropped.set(resName, (hetDropped.get(resName) ?? 0) + 1);
      continue;
    }

    noteChain(res.chain);
    const atoms: HeavyAtom[] = [];
    for (const a of chosen.values()) {
      let name = a.name;
      let element = a.element;
      if (renamedFrom === 'MSE' && element === 'SE') {
        // Selenomethionine: the selenium stands where methionine has its sulphur.
        name = 'SD';
        element = 'S';
      }
      atoms.push({ name, element, x: a.x, y: a.y, z: a.z });
    }
    const out: ResidueInput = { name: outName, resSeq: res.resSeq, iCode: res.iCode, atoms };
    chainResidues.get(res.chain)?.push(out);

    if (!isSelected(res.chain)) continue;
    const ref: ResidueRef = { chain: res.chain, resSeq: res.resSeq, iCode: res.iCode, name: outName };
    report.hydrogensRemoved += hydrogens;
    if (labels.length > 1) report.altLocs.push({ ...ref, kept, options: altOptions, tie });
    if (renamedFrom !== null) report.renamed.push({ ...ref, from: renamedFrom, basis });
    if (unknown) report.unknownResidues.push(ref);
    const expected = expectedHeavyAtoms(outName);
    if (expected !== null) {
      const present = new Set(atoms.map((a) => a.name));
      const missing = expected.filter((n) => !present.has(n));
      if (missing.length > 0) report.missingAtoms.push({ ...ref, missing });
    }
  }

  report.hetGroupsDropped = [...hetDropped.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  report.chainsFound = chainOrder.map((id) => ({
    id,
    proteinResidues: chainResidues.get(id)?.length ?? 0,
    nucleicResidues: nucleicCount.get(id) ?? 0,
    seqresResidues: seqresLength.get(id) ?? null,
  }));

  /* ---- secondary structure from HELIX / SHEET ---- */

  if (report.hasSecondaryStructureRecords) {
    for (const id of chainOrder) {
      const list = chainResidues.get(id) ?? [];
      const index = new Map<string, number>();
      list.forEach((r, i) => index.set(`${r.resSeq}|${r.iCode}`, i));
      const ss: SecondaryStructure[] = list.map(() => 'C');
      // Strands first, helices second: if a residue is in both, the helix record wins.
      for (const type of ['E', 'H'] as const) {
        for (const range of ssRanges) {
          if (range.type !== type || range.chain !== id) continue;
          const a = index.get(`${range.startSeq}|${range.startICode}`);
          const b = index.get(`${range.endSeq}|${range.endICode}`);
          if (a !== undefined && b !== undefined && a <= b) {
            for (let i = a; i <= b; i++) ss[i] = type;
          } else {
            // An end of the range is not in the file (missing residue): fall back on the numbers.
            const lo = Math.min(range.startSeq, range.endSeq);
            const hi = Math.max(range.startSeq, range.endSeq);
            list.forEach((r, i) => {
              if (r.resSeq >= lo && r.resSeq <= hi) ss[i] = type;
            });
          }
        }
      }
      list.forEach((r, i) => {
        r.ss = ss[i];
      });
    }
  }

  /* ---- assemble ---- */

  const proteinChains: PdbChain[] = chainOrder
    .filter((id) => (chainResidues.get(id)?.length ?? 0) > 0)
    .map((id) => ({ id, residues: chainResidues.get(id) ?? [] }));

  let chains = proteinChains;
  if (selected !== undefined) {
    chains = proteinChains.filter((c) => c.id === selected);
    if (chains.length === 0) {
      const found = proteinChains.map((c) => (c.id === ' ' ? '(blank)' : c.id)).join(', ');
      throw input.fail(
        found === ''
          ? `Chain ${selected} was asked for, but this file has no protein chains.`
          : `Chain ${selected} is not a protein chain in this file. Protein chains found: ${found}.`,
      );
    }
  }

  return { chains, report };
}
