import { readFileSync } from 'node:fs';
import { sameWords } from '../../../tools/structures/bundled';
import { describe, expect, it } from 'vitest';
import { MAX_FOLDABLE_RESIDUES, checkFoldableChains, estimateCalibration } from './buildGoModel';
import { FOLDABLE_SCAN_LIMIT, assessFoldableMmcif } from './foldableMmcif';
import { mmcifToGoModel } from './mmcifToGoModel';
import { MmcifParseError, MmcifTooLargeError, parseMmcif, readMmcifEntry } from './parseMmcif';
import { describeCleaning, parsePdb } from './parsePdb';
import { pdbToGoModel } from './pdbToGoModel';
import type { GoModel } from '../types';

/* ------------------------------------------------------------ real files */

const fixture = (name: string): string => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const rawPdb = (id: string): string => readFileSync(new URL(`../../../tools/structures/raw/${id}.pdb`, import.meta.url), 'utf8');
const bundled = (id: string): GoModel => JSON.parse(readFileSync(new URL(`../data/${id}.json`, import.meta.url), 'utf8')) as GoModel;

/** The largest difference between two lists of numbers. */
function maxDifference(a: readonly number[], b: readonly number[]): number {
  let worst = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
  return worst;
}

describe('parseMmcif on 1UBQ.cif: the same model as the bundled ubiquitin', () => {
  const text = fixture('1UBQ.cif');
  const built = mmcifToGoModel(text);
  const shipped = bundled('1UBQ');

  it('has the same residues, secondary structure and native contacts as the bundled model', () => {
    expect(built.model.id).toBe('1UBQ');
    expect(built.model.n).toBe(76);
    expect(built.model.n).toBe(shipped.n);
    expect(built.model.sequence).toEqual(shipped.sequence);
    expect(built.model.resSeq).toEqual(shipped.resSeq);
    expect(built.model.ss).toBe(shipped.ss);
    // The contact list is identical, pair for pair.
    expect(built.model.contacts.length / 2).toBe(159);
    expect(built.model.contacts).toEqual(shipped.contacts);
  });

  it('has the same C-alpha positions (the bundled file is rounded to 0.001 Å)', () => {
    expect(built.model.native.length).toBe(shipped.native.length);
    expect(maxDifference(built.model.native, shipped.native)).toBeLessThanOrEqual(0.0005 + 1e-9);
  });

  it('carries the entry\'s own title, method and DOI', () => {
    expect(built.model.source.pdbId).toBe('1UBQ');
    expect(built.model.source.chain).toBe(shipped.source.chain);
    expect(built.model.source.method).toBe(shipped.source.method);
    // The bundled file carries the same title with its capitals put right and "Å" for "ANGSTROMS".
    expect(sameWords(shipped.source.title, built.model.source.title)).toBe(true);
    expect(built.model.source.doi).toBe(shipped.source.doi);
    expect(built.model.source.citation).toBe('Vijay-Kumar, S., Bugg, C.E., Cook, W.J. Structure of ubiquitin refined at 1.8 A resolution. J.Mol.Biol. 194, 531 (1987).');
  });

  it('gives exactly the atoms and the cleaning report the PDB-format file of the entry gives', () => {
    const fromPdb = pdbToGoModel(rawPdb('1UBQ'));
    expect(built.chain).toEqual(fromPdb.chain);
    expect(built.parsed.report).toEqual(fromPdb.parsed.report);
    expect(built.model.native).toEqual(fromPdb.model.native);
    expect(built.model.contacts).toEqual(fromPdb.model.contacts);
    expect(built.ssSource).toBe('file');
    expect(built.parsed.report.watersDropped).toBe(58);
  });

  it('uses estimated simulation numbers and says so (the bundled model has measured ones)', () => {
    expect(built.calibrationEstimated).toBe(true);
    expect(built.model.calibration).toEqual(estimateCalibration(built.model));
    const measured = mmcifToGoModel(text, { calibration: shipped.calibration });
    expect(measured.calibrationEstimated).toBe(false);
    expect(measured.model.calibration).toEqual(shipped.calibration);
  });

  it('can be folded here', () => {
    expect(checkFoldableChains(built.parsed.chains)).toEqual({ ok: true });
    expect(assessFoldableMmcif(text)).toEqual({ ok: true, proteinChains: 1, residues: 76, chain: 'A', limit: MAX_FOLDABLE_RESIDUES, nucleicChains: 0 });
  });
});

describe('parseMmcif on 1CRN.cif', () => {
  it('matches the PDB-format file of the same entry atom for atom', () => {
    const fromCif = mmcifToGoModel(fixture('1CRN.cif'));
    const fromPdb = pdbToGoModel(readFileSync(new URL('../calibration/heldout/1CRN.pdb', import.meta.url), 'utf8'));
    expect(fromCif.model.n).toBe(46);
    expect(fromCif.chain).toEqual(fromPdb.chain);
    expect(fromCif.parsed.report).toEqual(fromPdb.parsed.report);
    expect(fromCif.model.ss).toBe(fromPdb.model.ss);
    expect(fromCif.model.contacts).toEqual(fromPdb.model.contacts);
    expect(fromCif.model.native).toEqual(fromPdb.model.native);
    expect(fromCif.model.calibration).toEqual(fromPdb.model.calibration);
  });
});

describe('parseMmcif on an NMR entry (1L2Y, models 1 and 2)', () => {
  const text = fixture('1L2Y-models-1-2.cif');

  it('reads the first model only, and it is the bundled Trp-cage', () => {
    const built = mmcifToGoModel(text);
    const shipped = bundled('1L2Y');
    expect(built.parsed.report.modelCount).toBe(2);
    expect(built.parsed.report.modelUsed).toBe(1);
    expect(built.model.n).toBe(20);
    expect(built.model.sequence).toEqual(shipped.sequence);
    expect(built.model.ss).toBe(shipped.ss);
    expect(built.model.contacts).toEqual(shipped.contacts);
    expect(maxDifference(built.model.native, shipped.native)).toBeLessThanOrEqual(0.0005 + 1e-9);
    expect(built.parsed.report.hydrogensRemoved).toBe(150);
    // The same atoms as model 1 of the PDB-format file.
    expect(built.chain).toEqual(parsePdb(rawPdb('1L2Y')).chains[0]);
  });

  it('reads another model when asked, and refuses one that is not there', () => {
    const one = parseMmcif(text).chains[0].residues[0].atoms[0];
    const two = parseMmcif(text, { model: 2 }).chains[0].residues[0].atoms[0];
    expect(two.name).toBe(one.name);
    expect(two.x).not.toBe(one.x);
    expect(() => parseMmcif(text, { model: 3 })).toThrow(/has only 2 models/);
    expect(() => parseMmcif(text, { model: 0 })).toThrow(MmcifParseError);
  });
});

describe('parseMmcif on an entry without protein (1BNA, DNA)', () => {
  const text = fixture('1BNA.cif');

  it('returns no protein chain and counts the nucleotides', () => {
    const parsed = parseMmcif(text);
    expect(parsed.chains).toEqual([]);
    expect(parsed.report.chainsFound).toEqual([
      { id: 'A', proteinResidues: 0, nucleicResidues: 12, seqresResidues: 12 },
      { id: 'B', proteinResidues: 0, nucleicResidues: 12, seqresResidues: 12 },
    ]);
    expect(parsed.report.watersDropped).toBe(80);
    expect(parsed.header.title).toBe('STRUCTURE OF A B-DNA DODECAMER. CONFORMATION AND DYNAMICS');
  });

  it('cannot be folded, and the reason says why', () => {
    const verdict = assessFoldableMmcif(text);
    expect(verdict.ok).toBe(false);
    expect(verdict.code).toBe('NO_PROTEIN');
    expect(verdict.reason).toMatch(/No protein chain/);
    expect(() => mmcifToGoModel(text)).toThrow(/No protein chain/);
  });
});

describe('readMmcifEntry', () => {
  it('gives id and title without reading the atoms', () => {
    expect(readMmcifEntry(fixture('1UBQ.cif'))).toEqual({ id: '1UBQ', title: 'STRUCTURE OF UBIQUITIN REFINED AT 1.8 ANGSTROMS RESOLUTION' });
    expect(readMmcifEntry(fixture('1L2Y-models-1-2.cif')).title).toBe('NMR Structure of Trp-Cage Miniprotein Construct TC5b');
  });

  it('joins a title written over several lines, and falls back on the block name', () => {
    const text = 'data_9xyz\n_struct.title\n;A long title that\n  runs over two lines\n;\n_other.x 1\n';
    expect(readMmcifEntry(text)).toEqual({ id: '9XYZ', title: 'A long title that runs over two lines' });
    expect(readMmcifEntry('data_1abc\n_a.b 1\n')).toEqual({ id: '1ABC', title: '' });
  });

  it('throws a plain-language error for text that is not mmCIF', () => {
    expect(() => readMmcifEntry('<html>Not found</html>')).toThrow(MmcifParseError);
  });
});

/* ------------------------------------------------------- hand-made files */

interface Atom {
  het?: boolean;
  name: string;
  element?: string;
  alt?: string;
  comp: string;
  /** label_asym_id; default: the same as `chain`. */
  labelAsym?: string;
  /** label_seq_id; '.' for a ligand or water. Default: the same as `seq`. */
  labelSeq?: string;
  ins?: string;
  x: number;
  y: number;
  z: number;
  occ?: number;
  seq: number;
  chain?: string;
  model?: number;
}

const COLUMNS = [
  'group_PDB', 'id', 'type_symbol', 'label_atom_id', 'label_alt_id', 'label_comp_id', 'label_asym_id', 'label_entity_id',
  'label_seq_id', 'pdbx_PDB_ins_code', 'Cartn_x', 'Cartn_y', 'Cartn_z', 'occupancy', 'B_iso_or_equiv', 'pdbx_formal_charge',
  'auth_seq_id', 'auth_comp_id', 'auth_asym_id', 'auth_atom_id', 'pdbx_PDB_model_num',
];

/** An _atom_site table in the column order the Protein Data Bank writes. `leaveOut` drops columns. */
function atomSite(atoms: Atom[], leaveOut: string[] = []): string {
  const quote = (v: string): string => (v.includes("'") ? `"${v}"` : v);
  const rows = atoms.map((a, i) => {
    const chain = a.chain ?? 'A';
    const cells: Record<string, string> = {
      group_PDB: a.het ? 'HETATM' : 'ATOM',
      id: String(i + 1),
      type_symbol: a.element ?? a.name[0],
      label_atom_id: quote(a.name),
      label_alt_id: a.alt ?? '.',
      label_comp_id: a.comp,
      label_asym_id: a.labelAsym ?? chain,
      label_entity_id: '1',
      label_seq_id: a.labelSeq ?? String(a.seq),
      pdbx_PDB_ins_code: a.ins ?? '?',
      Cartn_x: a.x.toFixed(3),
      Cartn_y: a.y.toFixed(3),
      Cartn_z: a.z.toFixed(3),
      occupancy: (a.occ ?? 1).toFixed(2),
      B_iso_or_equiv: '20.00',
      pdbx_formal_charge: '?',
      auth_seq_id: String(a.seq),
      auth_comp_id: a.comp,
      auth_asym_id: chain,
      auth_atom_id: quote(a.name),
      pdbx_PDB_model_num: String(a.model ?? 1),
    };
    return COLUMNS.filter((c) => !leaveOut.includes(c)).map((c) => cells[c]).join(' ');
  });
  return ['loop_', ...COLUMNS.filter((c) => !leaveOut.includes(c)).map((c) => `_atom_site.${c}`), ...rows, '#'].join('\n');
}

const cif = (...parts: string[]): string => ['data_TEST', '#', '_entry.id TEST', '#', ...parts, ''].join('\n');

/** N, CA, C, O of one residue near (x, y, z). */
function backbone(comp: string, seq: number, x: number, y: number, z: number, extra: Partial<Atom> = {}): Atom[] {
  return [
    { name: 'N', comp, seq, x: x - 1.2, y, z, ...extra },
    { name: 'CA', comp, seq, x, y, z, ...extra },
    { name: 'C', comp, seq, x: x + 1.2, y: y + 0.5, z, ...extra },
    { name: 'O', comp, seq, x: x + 1.3, y: y + 1.7, z, ...extra },
  ];
}

/**
 * A chain of `count` glycines wound like an alpha helix (C-alpha atoms 3.8 Å apart; the O of each
 * residue 3.2 Å from the N four residues on), so it is unbroken and has contacts.
 */
function curledChain(count: number, extra: Partial<Atom> = {}, firstSeq = 1): Atom[] {
  const atoms: Atom[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (i * 100 * Math.PI) / 180;
    const x = 2.3 * Math.cos(angle);
    const y = 2.3 * Math.sin(angle);
    const z = 1.5 * i;
    const seq = firstSeq + i;
    atoms.push(
      { name: 'N', comp: 'GLY', seq, x, y, z: z - 1, ...extra },
      { name: 'CA', comp: 'GLY', seq, x, y, z, ...extra },
      { name: 'C', comp: 'GLY', seq, x, y, z: z + 1.1, ...extra },
      { name: 'O', comp: 'GLY', seq, x, y, z: z + 2.2, ...extra },
    );
  }
  return atoms;
}

describe('parseMmcif: what is kept and what is left out', () => {
  it('leaves out water, ligands and hydrogens, and reports them', () => {
    const text = cif(
      atomSite([
        ...backbone('GLY', 1, 0, 0, 0),
        { name: 'H', element: 'H', comp: 'GLY', seq: 1, x: 0, y: 1, z: 1 },
        { name: 'D2', element: 'D', comp: 'GLY', seq: 1, x: 0, y: 1, z: 2 },
        ...backbone('ALA', 2, 3.8, 0, 0),
        { name: 'CB', comp: 'ALA', seq: 2, x: 3.8, y: -1.5, z: 0 },
        { het: true, name: 'ZN', element: 'ZN', comp: 'ZN', seq: 101, labelSeq: '.', labelAsym: 'B', x: 9, y: 9, z: 9 },
        { het: true, name: "O5'", element: 'O', comp: 'ADP', seq: 102, labelSeq: '.', labelAsym: 'C', x: 12, y: 9, z: 9 },
        { het: true, name: 'O', comp: 'HOH', seq: 201, labelSeq: '.', labelAsym: 'D', x: 20, y: 0, z: 0 },
        { het: true, name: 'O', comp: 'HOH', seq: 202, labelSeq: '.', labelAsym: 'D', x: 22, y: 0, z: 0 },
      ]),
    );
    const parsed = parseMmcif(text);
    expect(parsed.chains.map((c) => c.id)).toEqual(['A']);
    expect(parsed.chains[0].residues.map((r) => r.name)).toEqual(['GLY', 'ALA']);
    expect(parsed.chains[0].residues[0].atoms.map((a) => a.name)).toEqual(['N', 'CA', 'C', 'O']);
    expect(parsed.report.hydrogensRemoved).toBe(2);
    expect(parsed.report.watersDropped).toBe(2);
    expect(parsed.report.hetGroupsDropped).toEqual([
      { name: 'ADP', count: 1 },
      { name: 'ZN', count: 1 },
    ]);
    expect(describeCleaning(parsed.report)).toContain('2 water molecules were left out.');
  });

  it('keeps a standard amino acid that is a ligand out of the chain (label_seq_id ".")', () => {
    // A free glycine bound to the protein: HETATM, same author chain, no place in the sequence.
    const text = cif(atomSite([...backbone('GLY', 1, 0, 0, 0), ...backbone('ALA', 2, 3.8, 0, 0), ...backbone('GLY', 301, 30, 30, 30, { het: true, labelSeq: '.', labelAsym: 'B' })]));
    const parsed = parseMmcif(text);
    expect(parsed.chains[0].residues.map((r) => r.resSeq)).toEqual([1, 2]);
    expect(parsed.report.hetGroupsDropped).toEqual([{ name: 'GLY', count: 1 }]);
  });

  it('renames a modified residue to its parent: from the file\'s own list, or from the built-in table', () => {
    const atoms = [
      ...backbone('GLY', 1, 0, 0, 0),
      ...backbone('MSE', 2, 3.8, 0, 0, { het: true }),
      { het: true, name: 'SE', element: 'SE', comp: 'MSE', seq: 2, x: 3.8, y: -3, z: 0 },
      ...backbone('XYZ', 3, 7.6, 0, 0, { het: true }),
      ...backbone('GLY', 4, 11.4, 0, 0),
    ];
    const modList = [
      'loop_',
      '_pdbx_struct_mod_residue.id',
      '_pdbx_struct_mod_residue.auth_asym_id',
      '_pdbx_struct_mod_residue.auth_seq_id',
      '_pdbx_struct_mod_residue.PDB_ins_code',
      '_pdbx_struct_mod_residue.parent_comp_id',
      '1 A 3 ? LYS',
      '#',
    ].join('\n');
    const parsed = parseMmcif(cif(modList, atomSite(atoms)));
    expect(parsed.chains[0].residues.map((r) => r.name)).toEqual(['GLY', 'MET', 'LYS', 'GLY']);
    // Selenomethionine: the selenium stands where methionine has its sulphur.
    expect(parsed.chains[0].residues[1].atoms.find((a) => a.name === 'SD')).toMatchObject({ element: 'S', y: -3 });
    expect(parsed.report.renamed.map((r) => [r.from, r.name, r.basis])).toEqual([
      ['MSE', 'MET', 'table'],
      ['XYZ', 'LYS', 'MODRES'],
    ]);
  });

  it('keeps the more occupied alternate position, as parsePdb does', () => {
    const atoms: Atom[] = [
      ...backbone('GLY', 1, 0, 0, 0),
      { name: 'N', comp: 'SER', seq: 2, x: 2.6, y: 0, z: 0 },
      { name: 'CA', comp: 'SER', seq: 2, x: 3.8, y: 0, z: 0 },
      { name: 'C', comp: 'SER', seq: 2, x: 5, y: 0.5, z: 0 },
      { name: 'O', comp: 'SER', seq: 2, x: 5.1, y: 1.7, z: 0 },
      { name: 'CB', comp: 'SER', seq: 2, alt: 'A', occ: 0.3, x: 3.8, y: -1.5, z: 0 },
      { name: 'OG', comp: 'SER', seq: 2, alt: 'A', occ: 0.3, x: 3.8, y: -2.9, z: 0 },
      { name: 'CB', comp: 'SER', seq: 2, alt: 'B', occ: 0.7, x: 3.8, y: -1.5, z: 1 },
      { name: 'OG', comp: 'SER', seq: 2, alt: 'B', occ: 0.7, x: 3.8, y: -2.9, z: 1 },
    ];
    const parsed = parseMmcif(cif(atomSite(atoms)));
    const ser = parsed.chains[0].residues[1];
    expect(ser.atoms.map((a) => a.name)).toEqual(['N', 'CA', 'C', 'O', 'CB', 'OG']);
    expect(ser.atoms.find((a) => a.name === 'OG')?.z).toBe(1);
    expect(parsed.report.altLocs).toEqual([
      { chain: 'A', resSeq: 2, iCode: '', name: 'SER', kept: 'B', options: [{ label: 'A', occupancy: 0.3 }, { label: 'B', occupancy: 0.7 }], tie: false },
    ]);
  });

  it('keeps residues with insertion codes apart and in file order', () => {
    const text = cif(atomSite([...backbone('GLY', 10, 0, 0, 0), ...backbone('ALA', 10, 3.8, 0, 0, { ins: 'A', labelSeq: '11' }), ...backbone('SER', 11, 7.6, 0, 0, { labelSeq: '12' })]));
    const residues = parseMmcif(text).chains[0].residues;
    expect(residues.map((r) => `${r.resSeq}${r.iCode}:${r.name}`)).toEqual(['10:GLY', '10A:ALA', '11:SER']);
  });

  it('returns every protein chain under its author name, or only the one asked for', () => {
    const text = cif(
      atomSite([
        ...backbone('GLY', 1, 0, 0, 0, { chain: 'H', labelAsym: 'A' }),
        ...backbone('ALA', 2, 3.8, 0, 0, { chain: 'H', labelAsym: 'A' }),
        ...backbone('SER', 1, 0, 20, 0, { chain: 'L', labelAsym: 'B' }),
        ...backbone('THR', 2, 3.8, 20, 0, { chain: 'L', labelAsym: 'B' }),
      ]),
    );
    expect(parseMmcif(text).chains.map((c) => c.id)).toEqual(['H', 'L']);
    const onlyL = parseMmcif(text, { chain: 'L' });
    expect(onlyL.chains.map((c) => c.id)).toEqual(['L']);
    expect(onlyL.chains[0].residues.map((r) => r.name)).toEqual(['SER', 'THR']);
    expect(() => parseMmcif(text, { chain: 'X' })).toThrow(/Chain X is not a protein chain in this file. Protein chains found: H, L\./);
  });

  it('takes helices and strands from the file; a residue in both is a helix', () => {
    const conf = [
      'loop_',
      '_struct_conf.conf_type_id',
      '_struct_conf.id',
      '_struct_conf.beg_auth_asym_id',
      '_struct_conf.beg_auth_seq_id',
      '_struct_conf.pdbx_beg_PDB_ins_code',
      '_struct_conf.end_auth_asym_id',
      '_struct_conf.end_auth_seq_id',
      '_struct_conf.pdbx_end_PDB_ins_code',
      'HELX_P HELX_P1 A 2 ? A 4 ?',
      'TURN_P TURN_P1 A 6 ? A 7 ?',
      '#',
    ].join('\n');
    const sheet = [
      'loop_',
      '_struct_sheet_range.sheet_id',
      '_struct_sheet_range.id',
      '_struct_sheet_range.beg_auth_asym_id',
      '_struct_sheet_range.beg_auth_seq_id',
      '_struct_sheet_range.pdbx_beg_PDB_ins_code',
      '_struct_sheet_range.end_auth_asym_id',
      '_struct_sheet_range.end_auth_seq_id',
      '_struct_sheet_range.pdbx_end_PDB_ins_code',
      'A 1 A 4 ? A 5 ?',
      '#',
    ].join('\n');
    const atoms: Atom[] = [];
    for (let i = 1; i <= 8; i++) atoms.push(...backbone('GLY', i, i * 3.8, 0, 0));
    const parsed = parseMmcif(cif(conf, sheet, atomSite(atoms)));
    expect(parsed.chains[0].residues.map((r) => r.ss).join('')).toBe('CHHHECCC');
    expect(parsed.report.helixRecords).toBe(1); // the turn is not a helix
    expect(parsed.report.sheetRecords).toBe(1);
    expect(parsed.report.hasSecondaryStructureRecords).toBe(true);
    // Without those tables the residues carry no secondary structure (buildGoModel then estimates it).
    const bare = parseMmcif(cif(atomSite(atoms)));
    expect(bare.chains[0].residues.every((r) => r.ss === undefined)).toBe(true);
    expect(bare.report.hasSecondaryStructureRecords).toBe(false);
  });

  it('reads a file without the label_seq_id column (not from the Protein Data Bank) by residue names', () => {
    const atoms: Atom[] = [...backbone('GLY', 1, 0, 0, 0), ...backbone('ALA', 2, 3.8, 0, 0), { het: true, name: 'O', comp: 'HOH', seq: 50, x: 20, y: 0, z: 0 }];
    const parsed = parseMmcif(cif(atomSite(atoms, ['label_seq_id', 'type_symbol'])));
    expect(parsed.chains[0].residues.map((r) => r.name)).toEqual(['GLY', 'ALA']);
    // No element column either: the element is the first letter of the atom name.
    expect(parsed.chains[0].residues[0].atoms.map((a) => a.element)).toEqual(['N', 'C', 'C', 'O']);
    expect(parsed.report.watersDropped).toBe(1);
  });

  it('reads the citation and the method from the file, and invents nothing when they are missing', () => {
    const header = [
      "_exptl.method 'SOLUTION NMR'",
      '#',
      '_citation.id primary',
      "_citation.title 'A paper.'",
      '_citation.journal_abbrev Nature',
      '_citation.journal_volume 1',
      '_citation.page_first 2',
      '_citation.year 2001',
      '_citation.pdbx_database_id_PubMed ?',
      '_citation.pdbx_database_id_DOI 10.1000/x',
      '#',
      'loop_',
      '_citation_author.citation_id',
      '_citation_author.name',
      '_citation_author.ordinal',
      "primary 'Second, B.' 2",
      "primary 'First, A.' 1",
      "other 'Nobody, N.' 3",
      '#',
    ].join('\n');
    const atoms = [...backbone('GLY', 1, 0, 0, 0), ...backbone('ALA', 2, 3.8, 0, 0)];
    const withHeader = parseMmcif(cif(header, atomSite(atoms))).header;
    expect(withHeader.method).toBe('SOLUTION NMR');
    expect(withHeader.citation).toBe('First, A., Second, B. A paper. Nature 1, 2 (2001).');
    expect(withHeader.doi).toBe('10.1000/x');
    expect(withHeader.pmid).toBeUndefined();
    const without = parseMmcif(cif(atomSite(atoms))).header;
    expect(without).toEqual({ idCode: 'TEST', classification: '', title: '', method: '', citation: '', citationParts: null });
  });
});

describe('parseMmcif: files that cannot be read', () => {
  it('says what is wrong in plain language', () => {
    expect(() => parseMmcif('')).toThrow(/empty/);
    expect(() => parseMmcif('   \n')).toThrow(MmcifParseError);
    expect(() => parseMmcif('<!DOCTYPE html><html><body>Not Found</body></html>')).toThrow(/does not look like an mmCIF file/);
    expect(() => parseMmcif(rawPdb('1UBQ'))).toThrow(/looks like a PDB-format file/);
    expect(() => parseMmcif('data_X\n_entry.id X\n')).toThrow(/No atom coordinates were found/);
  });

  it('refuses unreadable coordinates and residue numbers instead of guessing', () => {
    const good = atomSite([...backbone('GLY', 1, 0, 0, 0)]);
    expect(() => parseMmcif(cif(good.replace('0.000 0.000 0.000', '0.000 abc 0.000')))).toThrow(/unreadable coordinates \(atom line 2\)/);
    expect(() => parseMmcif(cif(good.replace('-1.200 0.000 0.000', '? 0.000 0.000')))).toThrow(/unreadable coordinates \(atom line 1\)/);
    const noNumber = atomSite([{ name: 'CA', comp: 'GLY', seq: Number.NaN, labelSeq: '.', x: 0, y: 0, z: 0 }]).replace(' NaN ', ' ? ');
    expect(() => parseMmcif(cif(noNumber))).toThrow(/unreadable residue number/);
  });

  it('stops early when asked to and the structure is larger than the limit', () => {
    const text = cif(atomSite(curledChain(30)));
    expect(parseMmcif(text, { maxPolymerResidues: 30 }).chains[0].residues.length).toBe(30);
    expect(() => parseMmcif(text, { maxPolymerResidues: 29 })).toThrow(MmcifTooLargeError);
  });
});

describe('assessFoldableMmcif', () => {
  it('accepts one unbroken chain of up to 120 residues', () => {
    const verdict = assessFoldableMmcif(cif(atomSite(curledChain(MAX_FOLDABLE_RESIDUES))));
    expect(verdict).toEqual({ ok: true, proteinChains: 1, residues: 120, chain: 'A', limit: 120, nucleicChains: 0 });
  });

  it('refuses a longer chain, with the numbers', () => {
    const verdict = assessFoldableMmcif(cif(atomSite(curledChain(MAX_FOLDABLE_RESIDUES + 1))));
    expect(verdict).toMatchObject({ ok: false, code: 'TOO_MANY_RESIDUES', proteinChains: 1, residues: 121, chain: 'A', limit: 120 });
    expect(verdict.reason).toMatch(/121 residues/);
  });

  it('refuses a chain with a gap', () => {
    const atoms = curledChain(40).filter((a) => a.seq !== 20);
    const verdict = assessFoldableMmcif(cif(atomSite(atoms)));
    expect(verdict).toMatchObject({ ok: false, code: 'CHAIN_BREAK', proteinChains: 1, residues: 39 });
    expect(verdict.reason).toMatch(/gap in the chain between residue 19 \(GLY\) and residue 21 \(GLY\)/);
  });

  it('refuses several protein chains, and says how many', () => {
    const atoms = [...curledChain(30), ...curledChain(40, { chain: 'B' }).map((a) => ({ ...a, x: a.x + 40 }))];
    const verdict = assessFoldableMmcif(cif(atomSite(atoms)));
    expect(verdict).toMatchObject({ ok: false, code: 'MULTIPLE_CHAINS', proteinChains: 2, residues: 40, chain: 'B' });
  });

  it('refuses a chain that is too short or has no C-alpha somewhere', () => {
    expect(assessFoldableMmcif(cif(atomSite(curledChain(6))))).toMatchObject({ ok: false, code: 'TOO_FEW_RESIDUES', residues: 6 });
    const noCa = curledChain(30).filter((a) => !(a.seq === 7 && a.name === 'CA'));
    expect(assessFoldableMmcif(cif(atomSite(noCa)))).toMatchObject({ ok: false, code: 'MISSING_CA' });
  });

  it('takes a chain whose first or last residue has no C-alpha in the file (1TEN starts like that): the model leaves those ends out', () => {
    // Residue 1 has only its N, the last one only N and C: seen in crystal structures whose ends are disordered.
    const frayed = curledChain(30).filter((a) => !(a.seq === 1 && a.name !== 'N') && !(a.seq === 30 && (a.name === 'CA' || a.name === 'O')));
    const text = cif(atomSite(frayed));
    expect(assessFoldableMmcif(text)).toMatchObject({ ok: true, residues: 28 });
    const { model } = mmcifToGoModel(text);
    expect(model.n).toBe(28);
    expect(model.sequence).toHaveLength(28);
    // The model says what it left out.
    expect(model.source.notes.join(' ')).toMatch(/2 residues at the ends of the chain \(GLY 1, GLY 30\) have no C-alpha atom in the file/);
    // And names them one by one, for the sentence in "About this simulation" (the model is shorter than the entry).
    expect(model.source.endsLeftOut).toEqual(['GLY 1', 'GLY 30']);
    // A chain that is whole carries no such list.
    expect(mmcifToGoModel(cif(atomSite(curledChain(30)))).model.source.endsLeftOut).toBeUndefined();
    // A hole inside the chain is still refused, with or without frayed ends.
    const holed = frayed.filter((a) => !(a.seq === 12 && a.name === 'CA'));
    expect(assessFoldableMmcif(cif(atomSite(holed)))).toMatchObject({ ok: false, code: 'MISSING_CA' });
    expect(() => mmcifToGoModel(cif(atomSite(holed)))).toThrow(/Residue 12 \(GLY\) has no C-alpha atom/);
  });

  it('counts the length limit on what the model would use', () => {
    const atoms = curledChain(MAX_FOLDABLE_RESIDUES + 1).filter((a) => !(a.seq === 1 && a.name === 'CA'));
    expect(assessFoldableMmcif(cif(atomSite(atoms)))).toMatchObject({ ok: true, residues: MAX_FOLDABLE_RESIDUES });
  });

  it('refuses a file that stops in the middle of its atoms (a download that was cut short), instead of folding half a protein', () => {
    const whole = fixture('1UBQ.cif');
    const row = /^ATOM\s+400\s/m.exec(whole);
    if (!row) throw new Error('fixture changed');
    const cut = whole.slice(0, row.index + 30);
    expect(() => parseMmcif(cut)).toThrow(MmcifParseError);
    expect(() => parseMmcif(cut)).toThrow(/stops in the middle of its list of atoms/);
    const verdict = assessFoldableMmcif(cut);
    expect(verdict).toMatchObject({ ok: false, code: 'UNREADABLE' });
    expect(verdict.reason).toMatch(/not downloaded completely/);
  });

  it('gives up quickly on a structure that is far too big, without reading it all', () => {
    // The row after the limit is broken on purpose: it must never be reached.
    const big = curledChain(FOLDABLE_SCAN_LIMIT + 1);
    const table = atomSite(big).split('\n');
    const firstRow = table.findIndex((line) => line.startsWith('ATOM'));
    table.splice(firstRow + (FOLDABLE_SCAN_LIMIT + 1) * 4, 0, 'ATOM 1 C CA . GLY A 1 9999 ? not-a-number 0 0 1.00 20.00 ? 9999 GLY A CA 1');
    const verdict = assessFoldableMmcif(cif(table.join('\n')));
    expect(verdict).toMatchObject({ ok: false, code: 'TOO_LARGE_TO_CHECK', proteinChains: 0, residues: 0 });
    expect(verdict.reason).toMatch(/more than 2000 residues/);
  });

  it('never throws: unreadable text is a verdict too', () => {
    const verdict = assessFoldableMmcif('<html>Not found</html>');
    expect(verdict).toMatchObject({ ok: false, code: 'UNREADABLE', proteinChains: 0 });
    expect(verdict.reason).toMatch(/does not look like an mmCIF file/);
  });
});
