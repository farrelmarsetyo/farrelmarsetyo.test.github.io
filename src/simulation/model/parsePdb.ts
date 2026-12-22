/**
 * Reads the text of a PDB-format file and returns clean protein chains
 * (heavy atoms only, one position per atom) plus a report of everything that
 * was removed, renamed or chosen along the way.
 *
 * Pure TypeScript: runs in the browser, in a Web Worker and in Node.
 * Farrel: you do not need to open this folder.
 */
import { STANDARD_AMINO_ACIDS } from './aminoAcids';
import { StructureParseError, cleanResidues } from './cleanResidues';
import type { PdbChain, PdbReport, RawResidue, SsRange } from './cleanResidues';

export type {
  AltLocChoice,
  ChainSummary,
  MissingAtoms,
  PdbChain,
  PdbReport,
  RenamedResidue,
  ResidueRef,
} from './cleanResidues';
export { StructureParseError } from './cleanResidues';

/* ------------------------------------------------------------------ types */

export interface ParsePdbOptions {
  /** Keep only this chain id (e.g. "A"). Default: every protein chain. */
  chain?: string;
  /** Which model of a multi-model (NMR) file to read, counting from 1. Default 1. */
  model?: number;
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

export interface ParsedPdb {
  header: PdbHeader;
  /** Protein chains in file order (only the selected chain if `chain` was given). */
  chains: PdbChain[];
  report: PdbReport;
}

/** Thrown when the text cannot be read as a PDB file. The message is written for non-programmers. */
export class PdbParseError extends StructureParseError {
  constructor(message: string) {
    super(message);
    this.name = 'PdbParseError';
  }
}

/* ------------------------------------------------------------- internals */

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
  // mmCIF files write a name as "Bugg, C.E.", which already ends in a full stop.
  if (c.authors.length > 0) pieces.push(c.authors.join(', ').replace(/\.$/, '') + '.');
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

  const { chains, report } = cleanResidues({
    residues,
    modelCount,
    modelUsed: wantedModel,
    chain: options.chain,
    modres,
    seqres,
    seqresLength,
    ssRanges,
    helixRecords,
    sheetRecords,
    fail: (message) => new PdbParseError(message),
  });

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
