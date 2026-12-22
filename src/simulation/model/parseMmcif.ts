/**
 * Reads the text of an mmCIF file (the format the Protein Data Bank serves at
 * files.rcsb.org/download/1UBQ.cif) and returns the same thing parsePdb()
 * returns for a PDB-format file: clean protein chains (heavy atoms only, one
 * position per atom), the entry's title and citation, and a report of what was
 * removed, renamed or chosen along the way.
 *
 * It does not use Mol* or any other library, so the folding model of a
 * structure a visitor fetched is built by this site's own, tested code:
 *
 *   const parsed = parseMmcif(text);
 *   checkFoldableChains(parsed.chains)                 can it be folded here?
 *   mmcifToGoModel(text)  (mmcifToGoModel.ts)          the Gō model itself
 *
 * How the file's columns are used (the same choices parsePdb makes):
 *  - Only the first model is read unless another is asked for (NMR entries).
 *  - Chains and residue numbers are the AUTHOR ones (auth_asym_id, auth_seq_id,
 *    pdbx_PDB_ins_code): the ones printed in papers and in PDB-format files.
 *  - A residue with no place in the polymer sequence (label_seq_id is ".") is a
 *    ligand, an ion or water: exactly what a PDB file puts after its TER record.
 *  - Alternate positions (label_alt_id), modified residues
 *    (_pdbx_struct_mod_residue = MODRES), helices (_struct_conf = HELIX) and
 *    strands (_struct_sheet_range = SHEET) then go through cleanResidues(), the
 *    code parsePdb uses, so both formats give the same chain for the same entry.
 *
 * Pure TypeScript: runs in the browser, in a Web Worker and in Node.
 * Farrel: you do not need to open this folder.
 */
import { STANDARD_AMINO_ACIDS } from './aminoAcids';
import { readCif } from './cif';
import type { CifTable } from './cif';
import { cleanResidues } from './cleanResidues';
import type { RawResidue, SsRange } from './cleanResidues';
import { MmcifParseError, oneLine, wrapSyntax } from './mmcifEntry';
import { formatCitation } from './parsePdb';
import type { ParsedPdb, PdbCitation, PdbHeader } from './parsePdb';

export interface ParseMmcifOptions {
  /** Keep only this chain id (the author's, e.g. "A"). Default: every protein chain. */
  chain?: string;
  /** Which model of a multi-model (NMR) file to read, counting from 1. Default 1. */
  model?: number;
  /**
   * Give up (with an MmcifTooLargeError) as soon as the model has more than
   * this many polymer residues. For a quick "could this be folded here?" on a
   * file that may be a whole ribosome: reading stops after a few thousand
   * atom lines instead of walking through hundreds of thousands.
   */
  maxPolymerResidues?: number;
}

/** What parseMmcif() returns: the same shape parsePdb() returns. */
export type ParsedMmcif = ParsedPdb;

export { MmcifParseError, readMmcifEntry } from './mmcifEntry';

/** Thrown by parseMmcif() when `maxPolymerResidues` was given and the structure is larger. */
export class MmcifTooLargeError extends MmcifParseError {
  /** The limit that was passed. */
  readonly limit: number;
  constructor(limit: number) {
    super(`This structure has more than ${limit} residues in its chains.`);
    this.name = 'MmcifTooLargeError';
    this.limit = limit;
  }
}

/* ---------------------------------------------------------------- helpers */

const ATOM_COLUMNS = [
  'group_pdb',
  'type_symbol',
  'label_atom_id',
  'label_alt_id',
  'label_comp_id',
  'label_asym_id',
  'label_seq_id',
  'pdbx_pdb_ins_code',
  'cartn_x',
  'cartn_y',
  'cartn_z',
  'occupancy',
  'auth_seq_id',
  'auth_comp_id',
  'auth_asym_id',
  'auth_atom_id',
  'pdbx_pdb_model_num',
] as const;

/** The element of an atom whose file gives none: the first letter of its name (mmCIF names are not column-aligned). */
function elementFromName(name: string): string {
  const letters = name.replace(/[^A-Z]/g, '');
  return letters === '' ? '' : letters[0];
}

/* ----------------------------------------------------------- header part */

function readCitation(citation: CifTable | undefined, authors: CifTable | undefined): PdbCitation | null {
  if (citation === undefined || citation.rowCount === 0) return null;
  let row = 0;
  for (let i = 0; i < citation.rowCount; i++) {
    if (citation.get(i, 'id').toLowerCase() === 'primary') {
      row = i;
      break;
    }
  }
  const id = citation.get(row, 'id');
  const names: { name: string; ordinal: number }[] = [];
  if (authors !== undefined) {
    for (let i = 0; i < authors.rowCount; i++) {
      if (authors.get(i, 'citation_id') !== id) continue;
      const ordinal = Number(authors.get(i, 'ordinal'));
      names.push({ name: oneLine(authors.get(i, 'name')), ordinal: Number.isFinite(ordinal) ? ordinal : i });
    }
    names.sort((a, b) => a.ordinal - b.ordinal);
  }
  const out: PdbCitation = {
    authors: names.map((a) => a.name).filter((a) => a !== ''),
    title: oneLine(citation.get(row, 'title')),
    journal: oneLine(citation.get(row, 'journal_abbrev')),
    volume: citation.get(row, 'journal_volume'),
    page: citation.get(row, 'page_first'),
    year: citation.get(row, 'year'),
  };
  const pmid = citation.get(row, 'pdbx_database_id_pubmed');
  if (pmid !== '' && pmid !== '-1') out.pmid = pmid;
  const doi = citation.get(row, 'pdbx_database_id_doi');
  if (doi !== '') out.doi = doi;
  const empty = out.authors.length === 0 && out.title === '' && out.journal === '';
  return empty ? null : out;
}

/* ------------------------------------------------------------ main parse */

export function parseMmcif(text: string, options: ParseMmcifOptions = {}): ParsedMmcif {
  if (typeof text !== 'string' || text.trim() === '') {
    throw new MmcifParseError('The file is empty.');
  }
  if (/^(HEADER|ATOM  |HETATM|CRYST1|REMARK|MODEL )/m.test(text.substring(0, 2000)) && !/^\s*data_/.test(text)) {
    throw new MmcifParseError('This looks like a PDB-format file (.pdb), not an mmCIF file (.cif).');
  }
  const wantedModel = options.model ?? 1;
  if (!Number.isInteger(wantedModel) || wantedModel < 1) {
    throw new MmcifParseError('The model number must be a whole number, 1 or more.');
  }

  // Coordinates of the model being read.
  const residues: RawResidue[] = [];
  const byKey = new Map<string, RawResidue>();
  /** Model numbers in the order they appear in the file. */
  const models: string[] = [];
  let currentModel: string | null = null;
  let currentPosition = 0;
  let atomRow = 0;
  let polymerResidues = 0;
  const maxPolymerResidues = options.maxPolymerResidues ?? Infinity;
  // Consecutive atom lines nearly always belong to the same residue: remember it.
  let last: RawResidue | null = null;
  let lastKey = '';

  const file = wrapSyntax(() =>
    readCif(text, {
      want: {
        _entry: ['id'],
        _struct: ['title'],
        _struct_keywords: ['pdbx_keywords'],
        _exptl: ['method'],
        _citation: ['id', 'title', 'journal_abbrev', 'journal_volume', 'page_first', 'year', 'pdbx_database_id_pubmed', 'pdbx_database_id_doi'],
        _citation_author: ['citation_id', 'name', 'ordinal'],
        _pdbx_poly_seq_scheme: ['pdb_strand_id', 'seq_id', 'mon_id'],
        _pdbx_struct_mod_residue: ['auth_asym_id', 'auth_seq_id', 'pdb_ins_code', 'parent_comp_id'],
        _struct_conf: ['conf_type_id', 'beg_auth_asym_id', 'beg_auth_seq_id', 'pdbx_beg_pdb_ins_code', 'end_auth_seq_id', 'pdbx_end_pdb_ins_code'],
        _struct_sheet_range: ['beg_auth_asym_id', 'beg_auth_seq_id', 'pdbx_beg_pdb_ins_code', 'end_auth_seq_id', 'pdbx_end_pdb_ins_code'],
        _atom_site: ATOM_COLUMNS,
      },
      // The atoms are taken straight from the file as they are read, not stored as a table first.
      keepRow(category, value) {
        if (category !== '_atom_site') return true;
        atomRow++;
        const model = value('pdbx_pdb_model_num');
        if (model !== currentModel) {
          currentModel = model;
          let position = models.indexOf(model);
          if (position === -1) {
            models.push(model);
            position = models.length - 1;
          }
          currentPosition = position + 1;
        }
        if (currentPosition !== wantedModel) return false;

        const xText = value('cartn_x');
        const yText = value('cartn_y');
        const zText = value('cartn_z');
        const x = Number(xText);
        const y = Number(yText);
        const z = Number(zText);
        if (xText === '' || yText === '' || zText === '' || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
          throw new MmcifParseError(`An atom line has unreadable coordinates (atom line ${atomRow}). The file may be damaged.`);
        }
        const labelAsym = value('label_asym_id');
        const chain = value('auth_asym_id') || labelAsym || ' ';
        const labelSeq = value('label_seq_id');
        const seqText = value('auth_seq_id') || labelSeq;
        const iCode = value('pdbx_pdb_ins_code');
        const key = `${labelAsym}|${chain}|${seqText}|${iCode}`;
        let res = key === lastKey ? last : (byKey.get(key) ?? null);
        if (res === null) {
          const resSeq = parseInt(seqText, 10);
          if (!Number.isFinite(resSeq)) {
            throw new MmcifParseError(`An atom line has an unreadable residue number (atom line ${atomRow}). The file may be damaged.`);
          }
          res = { chain, resSeq, iCode, atoms: [], het: false, afterTer: labelSeq === '' };
          byKey.set(key, res);
          residues.push(res);
          if (labelSeq !== '') {
            polymerResidues++;
            if (polymerResidues > maxPolymerResidues) throw new MmcifTooLargeError(maxPolymerResidues);
          }
        }
        last = res;
        lastKey = key;
        if (value('group_pdb').toUpperCase() === 'HETATM') res.het = true;
        const name = (value('label_atom_id') || value('auth_atom_id')).toUpperCase();
        const occText = value('occupancy');
        const occ = occText === '' ? 1 : Number(occText);
        const symbol = value('type_symbol').toUpperCase().replace(/[^A-Z]/g, '');
        res.atoms.push({
          name,
          altLoc: value('label_alt_id'),
          resName: (value('label_comp_id') || value('auth_comp_id')).toUpperCase(),
          x,
          y,
          z,
          occupancy: Number.isFinite(occ) ? occ : 1,
          element: symbol !== '' ? symbol : elementFromName(name),
        });
        return false;
      },
    }),
  );

  const atomSite = file.tables.get('_atom_site');
  if (atomSite === undefined || atomRow === 0) {
    throw new MmcifParseError('No atom coordinates were found. Is this an mmCIF structure file? (It should contain a table called _atom_site.)');
  }
  // Half a structure is not the structure: a chain that stops where the download stopped must not be
  // shown, counted or folded as if it were the whole protein.
  if (file.cutOff.has('_atom_site')) {
    throw new MmcifParseError('The file stops in the middle of its list of atoms, so part of the structure is missing. It was probably not downloaded completely.');
  }
  if (!atomSite.has('cartn_x') || !atomSite.has('cartn_y') || !atomSite.has('cartn_z')) {
    throw new MmcifParseError('The atom table of this file has no x, y, z positions, so no structure can be read from it.');
  }
  // A file without label_seq_id cannot say which residues are outside the chain: fall back on the residue names.
  if (!atomSite.has('label_seq_id')) for (const r of residues) r.afterTer = false;

  const modelCount = models.length;
  if (wantedModel > modelCount) {
    throw new MmcifParseError(`Model ${wantedModel} was asked for, but the file has only ${modelCount} model${modelCount === 1 ? '' : 's'}.`);
  }

  /* ---- what the file says about modified residues, sequences, helices and strands ---- */

  const modres = new Map<string, string>();
  const mod = file.tables.get('_pdbx_struct_mod_residue');
  if (mod !== undefined) {
    for (let i = 0; i < mod.rowCount; i++) {
      const parent = mod.get(i, 'parent_comp_id').toUpperCase();
      const seq = parseInt(mod.get(i, 'auth_seq_id'), 10);
      if (Number.isFinite(seq) && STANDARD_AMINO_ACIDS.has(parent)) {
        modres.set(`${mod.get(i, 'auth_asym_id') || ' '}|${seq}|${mod.get(i, 'pdb_ins_code')}`, parent);
      }
    }
  }

  const seqres = new Map<string, Set<string>>();
  const seqresLength = new Map<string, number>();
  const scheme = file.tables.get('_pdbx_poly_seq_scheme');
  if (scheme !== undefined) {
    const positions = new Map<string, Set<string>>();
    for (let i = 0; i < scheme.rowCount; i++) {
      const chain = scheme.get(i, 'pdb_strand_id') || ' ';
      let set = seqres.get(chain);
      if (set === undefined) {
        set = new Set<string>();
        seqres.set(chain, set);
        positions.set(chain, new Set<string>());
      }
      set.add(scheme.get(i, 'mon_id').toUpperCase());
      // Two residue types at one position (microheterogeneity) are one place in the sequence.
      positions.get(chain)?.add(scheme.get(i, 'seq_id'));
    }
    for (const [chain, set] of positions) seqresLength.set(chain, set.size);
  }

  const ssRanges: SsRange[] = [];
  let helixRecords = 0;
  let sheetRecords = 0;
  const addRange = (table: CifTable, row: number, type: 'H' | 'E'): void => {
    const startSeq = parseInt(table.get(row, 'beg_auth_seq_id'), 10);
    const endSeq = parseInt(table.get(row, 'end_auth_seq_id'), 10);
    if (!Number.isFinite(startSeq) || !Number.isFinite(endSeq)) return;
    ssRanges.push({
      chain: table.get(row, 'beg_auth_asym_id') || ' ',
      startSeq,
      startICode: table.get(row, 'pdbx_beg_pdb_ins_code'),
      endSeq,
      endICode: table.get(row, 'pdbx_end_pdb_ins_code'),
      type,
    });
  };
  const conf = file.tables.get('_struct_conf');
  if (conf !== undefined) {
    for (let i = 0; i < conf.rowCount; i++) {
      // HELX_P and its variants are the HELIX records of a PDB file. Turns (TURN_P) are not secondary structure here.
      if (!conf.get(i, 'conf_type_id').toUpperCase().startsWith('HELX')) continue;
      helixRecords++;
      addRange(conf, i, 'H');
    }
  }
  const sheet = file.tables.get('_struct_sheet_range');
  if (sheet !== undefined) {
    for (let i = 0; i < sheet.rowCount; i++) {
      sheetRecords++;
      addRange(sheet, i, 'E');
    }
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
    fail: (message) => new MmcifParseError(message),
  });

  /* ---- header ---- */

  const methods: string[] = [];
  const exptl = file.tables.get('_exptl');
  if (exptl !== undefined) {
    for (let i = 0; i < exptl.rowCount; i++) {
      const method = oneLine(exptl.get(i, 'method'));
      if (method !== '' && !methods.includes(method)) methods.push(method);
    }
  }
  const citationParts = readCitation(file.tables.get('_citation'), file.tables.get('_citation_author'));
  const header: PdbHeader = {
    idCode: (file.tables.get('_entry')?.get(0, 'id') || file.blockName).toUpperCase(),
    classification: oneLine(file.tables.get('_struct_keywords')?.get(0, 'pdbx_keywords') ?? ''),
    title: oneLine(file.tables.get('_struct')?.get(0, 'title') ?? ''),
    method: methods.join('; '),
    citation: formatCitation(citationParts),
    citationParts,
  };
  if (citationParts?.doi !== undefined) header.doi = citationParts.doi;
  if (citationParts?.pmid !== undefined) header.pmid = citationParts.pmid;

  return { header, chains, report };
}
