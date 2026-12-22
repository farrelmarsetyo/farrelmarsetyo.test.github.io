/**
 * Reads the text of a PDB-format file and returns clean protein chains
 * (heavy atoms only, one position per atom) plus a report of everything that
 * was removed, renamed or chosen along the way.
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

export interface ParsePdbOptions {
  /** Keep only this chain id (e.g. "A"). Default: every protein chain. */
  chain?: string;
  /** Which model of a multi-model (NMR) file to read, counting from 1. Default 1. */
  model?: number;
}

/** One protein chain, residues in file order. */
export interface PdbChain {
  id: string;
  residues: ResidueInput[];
}

/** The primary citation, exactly as given in the file's JRNL records. */
export interface PdbCitation {
  authors: string[];
  title: string;
  journal: string;
  volume: string;
  page: string;
  year: string;
  pmid?: string;
  doi?: string;
}

export interface PdbHeader {
  /** Four-character PDB id from the HEADER record, or "" if absent. */
  idCode: string;
  classification: string;
  title: string;
  /** Experimental method from EXPDTA, e.g. "SOLUTION NMR". "" if absent. */
  method: string;
  /** Primary citation as one line of plain text built only from JRNL records. "" if the file has none. */
  citation: string;
  citationParts: PdbCitation | null;
  doi?: string;
  pmid?: string;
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

export interface ParsedPdb {
  header: PdbHeader;
  /** Protein chains in file order (only the selected chain if `chain` was given). */
  chains: PdbChain[];
  report: PdbReport;
}

/** Thrown when the text cannot be read as a PDB file. The message is written for non-programmers. */
export class PdbParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PdbParseError';
  }
}

/* ------------------------------------------------------------- internals */

interface RawAtom {
  name: string;
  altLoc: string;
  resName: string;
  x: number;
  y: number;
  z: number;
  occupancy: number;
  element: string;
}

interface RawResidue {
  chain: string;
  resSeq: number;
  iCode: string;
  atoms: RawAtom[];
  /** True if any of its records was HETATM. */
  het: boolean;
  /** True if it appeared after the TER record that closes its chain. */
  afterTer: boolean;
}

interface SsRange {
  chain: string;
  startSeq: number;
  startICode: string;
  endSeq: number;
  endICode: string;
  type: SecondaryStructure;
}

function field(line: string, start: number, end: number): string {
  // 1-based inclusive columns, as in the PDB format guide.
  return line.length >= start ? line.substring(start - 1, end) : '';
}

/** Joins continuation lines of a text record. A trailing hyphen means the word continues. */
function joinText(parts: string[]): string {
  let out = '';
  for (const raw of parts) {
    const part = raw.trim();
    if (part === '') continue;
    if (out === '') out = part;
    else if (out.endsWith('-')) out += part;
    else out += ' ' + part;
  }
  return out.replace(/\s+/g, ' ').trim();
}

function isHydrogenElement(element: string): boolean {
  return element === 'H' || element === 'D' || element === 'T';
}

/**
 * Works out the chemical element. Uses the element columns when present;
 * otherwise falls back on the atom-name columns (old files).
 */
function elementOf(rawName: string, elementField: string): string {
  const explicit = elementField.trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (explicit !== '') return explicit;
  const padded = rawName.padEnd(4, ' ').toUpperCase();
  const first = padded[0];
  if (first >= 'A' && first <= 'Z') {
    // Name starts in column 13: either a 4-character hydrogen name (HD11) or a two-letter element (FE, SE).
    if ((first === 'H' || first === 'D') && padded.trim().length === 4) return 'H';
    const two = padded.substring(0, 2).trim();
    return two.replace(/[^A-Z]/g, '');
  }
  const stripped = padded.replace(/^[\s\d]+/, '');
  return stripped === '' ? '' : stripped[0];
}

function describeResidue(r: { resSeq: number; iCode: string }): string {
  return `${r.resSeq}${r.iCode}`;
}

/* ----------------------------------------------------------- header part */

function parseCitation(jrnl: string[]): PdbCitation | null {
  if (jrnl.length === 0) return null;
  const auth: string[] = [];
  const titl: string[] = [];
  const journalParts: string[] = [];
  const doiParts: string[] = [];
  let volume = '';
  let page = '';
  let year = '';
  let pmid = '';
  let firstRef = true;
  for (const line of jrnl) {
    const sub = field(line, 13, 16).trim();
    const text = field(line, 20, 79);
    if (sub === 'AUTH') auth.push(text.trim());
    else if (sub === 'TITL') titl.push(text);
    else if (sub === 'REF') {
      if (firstRef) {
        firstRef = false;
        if (field(line, 50, 51) === 'V.' || field(line, 63, 66).trim() !== '') {
          journalParts.push(field(line, 20, 47));
          volume = field(line, 52, 55).trim();
          page = field(line, 57, 61).trim();
          year = field(line, 63, 66).trim();
        } else {
          // e.g. "TO BE PUBLISHED"
          journalParts.push(text);
        }
      } else {
        journalParts.push(field(line, 20, 47));
      }
    } else if (sub === 'PMID') pmid += text.trim();
    else if (sub === 'DOI') doiParts.push(text.trim());
  }
  const authors = auth
    .join('')
    .split(',')
    .map((a) => a.trim())
    .filter((a) => a !== '');
  const citation: PdbCitation = {
    authors,
    title: joinText(titl),
    journal: joinText(journalParts),
    volume,
    page,
    year,
  };
  if (pmid !== '') citation.pmid = pmid;
  const doi = doiParts.join('');
  if (doi !== '') citation.doi = doi;
  return citation;
}

/** One line of plain text built only from the pieces of the JRNL record. */
export function formatCitation(c: PdbCitation | null): string {
  if (c === null) return '';
  const pieces: string[] = [];
  if (c.authors.length > 0) pieces.push(c.authors.join(', ') + '.');
  if (c.title !== '') pieces.push(c.title.endsWith('.') || c.title.endsWith('?') ? c.title : c.title + '.');
  let ref = c.journal;
  if (c.volume !== '') ref += (ref === '' ? '' : ' ') + c.volume;
  if (c.page !== '') ref += (ref === '' ? '' : ', ') + c.page;
  if (c.year !== '') ref += (ref === '' ? '' : ' ') + `(${c.year})`;
  if (ref !== '') pieces.push(ref + '.');
  return pieces.join(' ');
}

/* ------------------------------------------------------------ main parse */

export function parsePdb(text: string, options: ParsePdbOptions = {}): ParsedPdb {
  if (typeof text !== 'string' || text.trim() === '') {
    throw new PdbParseError('The file is empty.');
  }
  if (/^\s*data_/.test(text) && /_atom_site\./.test(text)) {
    throw new PdbParseError(
      'This looks like an mmCIF file. Only the older PDB text format (.pdb) can be read here.',
    );
  }

  const wantedModel = options.model ?? 1;
  if (!Number.isInteger(wantedModel) || wantedModel < 1) {
    throw new PdbParseError('The model number must be a whole number, 1 or more.');
  }

  const lines = text.split(/\r\n|\n|\r/);

  let idCode = '';
  let classification = '';
  const titleParts: string[] = [];
  const expdtaParts: string[] = [];
  const jrnl: string[] = [];
  const ssRanges: SsRange[] = [];
  let helixRecords = 0;
  let sheetRecords = 0;
  /** MODRES: "chain|resSeq|iCode" -> standard parent name. */
  const modres = new Map<string, string>();
  /** SEQRES residue names per chain, and how many residues SEQRES lists. */
  const seqres = new Map<string, Set<string>>();
  const seqresLength = new Map<string, number>();

  // Coordinates of the model being read.
  const residues: RawResidue[] = [];
  const byKey = new Map<string, RawResidue>();
  const terSeen = new Set<string>();
  let modelRecords = 0;
  let modelIndex = 0; // 1-based position of the model currently being read; 0 = before any MODEL
  let sawAtomOutsideModel = false;
  let lastChain = '';

  for (const line of lines) {
    const rec = field(line, 1, 6);
    switch (rec) {
      case 'ATOM  ':
      case 'HETATM': {
        if (modelRecords === 0) sawAtomOutsideModel = true;
        const current = modelRecords === 0 ? 1 : modelIndex;
        if (current !== wantedModel) break;
        const x = Number(field(line, 31, 38));
        const y = Number(field(line, 39, 46));
        const z = Number(field(line, 47, 54));
        if (field(line, 31, 54).trim() === '' || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
          throw new PdbParseError(
            `An atom line has unreadable coordinates (atom number ${field(line, 7, 11).trim() || '?'}). The file may be damaged.`,
          );
        }
        const rawName = field(line, 13, 16);
        const resName = field(line, 18, 20).trim().toUpperCase();
        const chain = field(line, 22, 22).trim() === '' ? ' ' : field(line, 22, 22);
        const resSeq = parseInt(field(line, 23, 26), 10);
        if (!Number.isFinite(resSeq)) {
          throw new PdbParseError(
            `An atom line has an unreadable residue number (atom number ${field(line, 7, 11).trim() || '?'}). The file may be damaged.`,
          );
        }
        const iCode = field(line, 27, 27).trim();
        const occText = field(line, 55, 60).trim();
        const occ = occText === '' ? 1 : Number(occText);
        const key = `${chain}|${resSeq}|${iCode}`;
        let res = byKey.get(key);
        if (res === undefined) {
          res = { chain, resSeq, iCode, atoms: [], het: false, afterTer: terSeen.has(chain) };
          byKey.set(key, res);
          residues.push(res);
        }
        if (rec === 'HETATM') res.het = true;
        res.atoms.push({
          name: rawName.trim().toUpperCase(),
          altLoc: field(line, 17, 17).trim(),
          resName,
          x,
          y,
          z,
          occupancy: Number.isFinite(occ) ? occ : 1,
          element: elementOf(rawName, field(line, 77, 78)),
        });
        lastChain = chain;
        break;
      }
      case 'TER   ':
      case 'TER': {
        const current = modelRecords === 0 ? 1 : modelIndex;
        if (current !== wantedModel) break;
        const c = field(line, 22, 22).trim();
        terSeen.add(c === '' ? lastChain : c);
        break;
      }
      case 'MODEL ':
        modelRecords += 1;
        modelIndex = modelRecords;
        break;
      case 'HEADER':
        classification = field(line, 11, 50).trim();
        idCode = field(line, 63, 66).trim().toUpperCase();
        break;
      case 'TITLE ':
        titleParts.push(field(line, 11, 80));
        break;
      case 'EXPDTA':
        expdtaParts.push(field(line, 11, 79));
        break;
      case 'JRNL  ':
        jrnl.push(line);
        break;
      case 'HELIX ': {
        helixRecords += 1;
        const startSeq = parseInt(field(line, 22, 25), 10);
        const endSeq = parseInt(field(line, 34, 37), 10);
        if (Number.isFinite(startSeq) && Number.isFinite(endSeq)) {
          ssRanges.push({
            chain: field(line, 20, 20).trim() === '' ? ' ' : field(line, 20, 20),
            startSeq,
            startICode: field(line, 26, 26).trim(),
            endSeq,
            endICode: field(line, 38, 38).trim(),
            type: 'H',
          });
        }
        break;
      }
      case 'SHEET ': {
        sheetRecords += 1;
        const startSeq = parseInt(field(line, 23, 26), 10);
        const endSeq = parseInt(field(line, 34, 37), 10);
        if (Number.isFinite(startSeq) && Number.isFinite(endSeq)) {
          ssRanges.push({
            chain: field(line, 22, 22).trim() === '' ? ' ' : field(line, 22, 22),
            startSeq,
            startICode: field(line, 27, 27).trim(),
            endSeq,
            endICode: field(line, 38, 38).trim(),
            type: 'E',
          });
        }
        break;
      }
      case 'MODRES': {
        const chain = field(line, 17, 17).trim() === '' ? ' ' : field(line, 17, 17);
        const seq = parseInt(field(line, 19, 22), 10);
        const parent = field(line, 25, 27).trim().toUpperCase();
        if (Number.isFinite(seq) && STANDARD_AMINO_ACIDS.has(parent)) {
          modres.set(`${chain}|${seq}|${field(line, 23, 23).trim()}`, parent);
        }
        break;
      }
      case 'SEQRES': {
        const chain = field(line, 12, 12).trim() === '' ? ' ' : field(line, 12, 12);
        let set = seqres.get(chain);
        if (set === undefined) {
          set = new Set<string>();
          seqres.set(chain, set);
        }
        for (const name of field(line, 20, 70).trim().split(/\s+/)) {
          if (name === '') continue;
          set.add(name.toUpperCase());
          seqresLength.set(chain, (seqresLength.get(chain) ?? 0) + 1);
        }
        break;
      }
      default:
        break;
    }
  }

  const modelCount = modelRecords > 0 ? modelRecords : sawAtomOutsideModel ? 1 : 0;
  if (modelCount === 0) {
    throw new PdbParseError(
      'No atom coordinates were found. Is this a PDB file? (It should contain lines starting with ATOM.)',
    );
  }
  if (wantedModel > modelCount) {
    throw new PdbParseError(
      `Model ${wantedModel} was asked for, but the file has only ${modelCount} model${modelCount === 1 ? '' : 's'}.`,
    );
  }

  /* ---- sort every residue into protein / nucleic / water / other ---- */

  const report: PdbReport = {
    modelCount,
    modelUsed: wantedModel,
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
  const selected = options.chain;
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
      throw new PdbParseError(
        found === ''
          ? `Chain ${selected} was asked for, but this file has no protein chains.`
          : `Chain ${selected} is not a protein chain in this file. Protein chains found: ${found}.`,
      );
    }
  }

  const citationParts = parseCitation(jrnl);
  const header: PdbHeader = {
    idCode,
    classification,
    title: joinText(titleParts),
    method: joinText(expdtaParts),
    citation: formatCitation(citationParts),
    citationParts,
  };
  if (citationParts?.doi !== undefined) header.doi = citationParts.doi;
  if (citationParts?.pmid !== undefined) header.pmid = citationParts.pmid;

  return { header, chains, report };
}

/* ------------------------------------------------- plain-language summary */

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * Turns the cleaning report into short plain-language sentences for
 * "About this simulation". Only states things that actually happened.
 */
export function describeCleaning(report: PdbReport): string[] {
  const notes: string[] = [];
  if (report.modelCount > 1) {
    notes.push(`The file holds ${report.modelCount} models of the same molecule; model ${report.modelUsed} was used.`);
  }
  const proteinChains = report.chainsFound.filter((c) => c.proteinResidues > 0);
  if (proteinChains.length > 1) {
    notes.push(
      `The file has ${proteinChains.length} protein chains (${proteinChains.map((c) => c.id).join(', ')}); one was used.`,
    );
  }
  if (report.hydrogensRemoved > 0) {
    notes.push(`${plural(report.hydrogensRemoved, 'hydrogen atom was', 'hydrogen atoms were')} removed.`);
  }
  if (report.altLocs.length > 0) {
    const parts = report.altLocs.map((a) => {
      const pct = a.options
        .map((o) => `${o.label} ${Math.round(o.occupancy * 100)}%`)
        .join(', ');
      return `${a.name} ${describeResidue(a)} (${pct}; kept ${a.kept}${a.tie ? ', a tie' : ''})`;
    });
    notes.push(
      `${plural(report.altLocs.length, 'residue was', 'residues were')} recorded in more than one position; ` +
        `the more occupied position was kept, or the first one in a tie: ${parts.join('; ')}.`,
    );
  }
  for (const r of report.renamed) {
    notes.push(
      `Residue ${describeResidue(r)} is a modified amino acid (${r.from}) and was treated as ${r.name}` +
        (r.basis === 'MODRES' ? ', as the file itself states.' : '.'),
    );
  }
  for (const r of report.unknownResidues) {
    notes.push(
      `Residue ${describeResidue(r)} (${r.name}) is not a recognised amino acid. It was kept in the chain under its own name.`,
    );
  }
  if (report.watersDropped > 0) {
    notes.push(`${plural(report.watersDropped, 'water molecule was', 'water molecules were')} left out.`);
  }
  if (report.hetGroupsDropped.length > 0) {
    const total = report.hetGroupsDropped.reduce((s, h) => s + h.count, 0);
    const names = report.hetGroupsDropped.map((h) => (h.count > 1 ? `${h.name} ×${h.count}` : h.name)).join(', ');
    notes.push(`${plural(total, 'other small molecule or ion was', 'other small molecules or ions were')} left out (${names}).`);
  }
  if (report.missingAtoms.length > 0) {
    const parts = report.missingAtoms.map((m) => `${m.name} ${describeResidue(m)} (${m.missing.join(', ')})`);
    notes.push(
      `${plural(report.missingAtoms.length, 'residue has', 'residues have')} atoms missing from the file: ${parts.join('; ')}.`,
    );
  }
  return notes;
}
