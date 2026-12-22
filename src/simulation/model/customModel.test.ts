/**
 * "Fold this one", from the text of an mmCIF file to a model or a refusal:
 * every reason for saying no, and that the model built from an entry's mmCIF
 * file is the one its PDB-format file gives. Small files only, no network
 * (fixtures/README.md says where each came from).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { GoModel } from '../types';
import { MAX_FOLDABLE_RESIDUES, estimateCalibration } from './buildGoModel';
import { ESTIMATED_NOTE, buildCustomModel } from './customModel';
import { assessFoldableMmcif } from './foldableMmcif';
import { pdbToGoModel } from './pdbToGoModel';

const fixture = (name: string): string => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const heldOutPdb = (id: string): string => readFileSync(new URL(`../calibration/heldout/${id}.pdb`, import.meta.url), 'utf8');
const rawPdb = (id: string): string => readFileSync(new URL(`../../../tools/structures/raw/${id}.pdb`, import.meta.url), 'utf8');
const bundled = (id: string): GoModel => JSON.parse(readFileSync(new URL(`../data/${id}.json`, import.meta.url), 'utf8')) as GoModel;

/* ---- real files, changed line by line (the Protein Data Bank writes one atom per line, 21 columns) ---- */

const COLUMN = { group: 0, comp: 5, labelAsym: 6, labelSeq: 8, authSeq: 16, authAsym: 18, model: 20 } as const;
const isAtomLine = (line: string): boolean => line.startsWith('ATOM ') || line.startsWith('HETATM ');
const cells = (line: string): string[] => line.trim().split(/\s+/);

/** The file with some of its atom lines taken out or rewritten (return null to drop a line). */
function editAtoms(text: string, edit: (c: string[]) => string[] | null): string {
  return text
    .split('\n')
    .flatMap((line) => {
      if (!isAtomLine(line)) return [line];
      const out = edit(cells(line));
      return out === null ? [] : [out.join(' ')];
    })
    .join('\n');
}

/** The atom lines of a file, each rewritten. */
function atomLines(text: string, edit: (c: string[]) => string[]): string[] {
  return text
    .split('\n')
    .filter(isAtomLine)
    .map((line) => edit(cells(line)).join(' '));
}

/** `extra` atom lines added at the end of the file's atom table. */
function withMoreAtoms(text: string, extra: string[]): string {
  const lines = text.split('\n');
  let last = -1;
  lines.forEach((line, i) => {
    if (isAtomLine(line)) last = i;
  });
  lines.splice(last + 1, 0, ...extra);
  return lines.join('\n');
}

const CRAMBIN = fixture('1CRN.cif');
/** The same chain again as chain `chain`, moved 60 Å away. */
const secondCopy = (chain: string): string[] =>
  atomLines(CRAMBIN, (c) => {
    const out = [...c];
    out[COLUMN.labelAsym] = chain;
    out[COLUMN.authAsym] = chain;
    out[10] = (Number(c[10]) + 60).toFixed(3);
    return out;
  });
/** The DNA of 1BNA as chains X and Y. */
const dna = (): string[] =>
  atomLines(fixture('1BNA.cif'), (c) => {
    const out = [...c];
    const chain = c[COLUMN.authAsym] === 'A' ? 'X' : 'Y';
    out[COLUMN.labelAsym] = chain;
    out[COLUMN.authAsym] = chain;
    return out;
  }).filter((line) => !line.startsWith('HETATM'));

describe('buildCustomModel: a structure that can be folded', () => {
  const built = buildCustomModel({ id: '1crn', cifText: CRAMBIN, title: '  WATER STRUCTURE OF\n A HYDROPHOBIC PROTEIN ' });

  it('gives the model under the entry\'s id (not under the title of a paper), with the entry\'s own title and citation', () => {
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.model.id).toBe('1CRN');
    // The name is what the site calls the protein everywhere: its PDB id.
    expect(built.model.name).toBe('1CRN');
    // The title stays the entry's own, from the file, for the reference in "About this simulation".
    expect(built.model.source.title).toMatch(/^WATER STRUCTURE OF A HYDROPHOBIC PROTEIN AT ATOMIC RESOLUTION/);
    expect(built.model.n).toBe(46);
    expect(built.model.source.pdbId).toBe('1CRN');
    expect(built.model.source.method).toBe('X-RAY DIFFRACTION');
    expect(built.model.source.citation).toMatch(/Teeter/);
    expect(built.verdict).toMatchObject({ ok: true, proteinChains: 1, residues: 46, chain: 'A', nucleicChains: 0 });
  });

  it('is the model the entry\'s PDB-format file gives: same residues, contacts, coordinates and secondary structure', () => {
    if (!built.ok) throw new Error('not built');
    const fromPdb = pdbToGoModel(heldOutPdb('1CRN')).model;
    expect(built.model.sequence).toEqual(fromPdb.sequence);
    expect(built.model.resSeq).toEqual(fromPdb.resSeq);
    expect(built.model.ss).toBe(fromPdb.ss);
    expect(built.model.contacts).toEqual(fromPdb.contacts);
    expect(built.model.native).toEqual(fromPdb.native);
    expect(built.model.calibration).toEqual(fromPdb.calibration);
  });

  it('carries estimated settings, and says so in its notes', () => {
    if (!built.ok) throw new Error('not built');
    expect(built.calibrationEstimated).toBe(true);
    expect(built.model.calibration).toEqual(estimateCalibration(built.model));
    expect(built.model.source.notes).toContain(ESTIMATED_NOTE);
  });

  it('uses the entry\'s id when no title is given', () => {
    const untitled = buildCustomModel({ id: '1CRN', cifText: CRAMBIN });
    expect(untitled.ok && untitled.model.name).toBe('1CRN');
  });

  it('for a bundled protein gives the bundled model\'s chain and contacts (only the settings differ)', () => {
    const ubiquitin = buildCustomModel({ id: '1UBQ', cifText: fixture('1UBQ.cif'), title: 'UBIQUITIN' });
    if (!ubiquitin.ok) throw new Error('not built');
    const shipped = bundled('1UBQ');
    const fromPdb = pdbToGoModel(rawPdb('1UBQ')).model;
    expect(ubiquitin.model.sequence).toEqual(shipped.sequence);
    expect(ubiquitin.model.resSeq).toEqual(shipped.resSeq);
    expect(ubiquitin.model.ss).toBe(shipped.ss);
    expect(ubiquitin.model.contacts).toEqual(shipped.contacts);
    expect(ubiquitin.model.native).toEqual(fromPdb.native);
    // Water (58 molecules in this entry) is ignored.
    expect(ubiquitin.verdict.proteinChains).toBe(1);
    // The bundled model has measured settings; this one has the estimate.
    expect(ubiquitin.model.calibration).toEqual(estimateCalibration(shipped));
    expect(ubiquitin.model.calibration).not.toEqual(shipped.calibration);
  });

  it('takes the first model of an NMR entry', () => {
    const cage = buildCustomModel({ id: '1L2Y', cifText: fixture('1L2Y-models-1-2.cif'), title: 'Trp-cage' });
    if (!cage.ok) throw new Error('not built');
    const shipped = bundled('1L2Y');
    expect(cage.model.source.modelNumber).toBe(1);
    expect(cage.model.n).toBe(20);
    expect(cage.model.contacts).toEqual(shipped.contacts);
  });

  it('ignores ions and small molecules next to the chain', () => {
    const ion = 'HETATM 9001 ZN ZN . ZN B 2 . ? 30.000 30.000 30.000 1.00 20.00 ? 101 ZN A ZN 1';
    const ligand = ['C1', 'C2', 'O1'].map((name, k) => `HETATM ${9002 + k} ${name[0]} ${name} . EOH C 3 . ? ${(5 + k).toFixed(3)} 40.000 40.000 1.00 20.00 ? 102 EOH A ${name} 1`);
    const built2 = buildCustomModel({ id: '1CRN', cifText: withMoreAtoms(CRAMBIN, [ion, ...ligand]), title: 'CRAMBIN' });
    expect(built2.ok).toBe(true);
    if (built.ok && built2.ok) expect(built2.model.contacts).toEqual(built.model.contacts);
  });
});

describe('buildCustomModel: every reason for saying no', () => {
  const refuse = (cifText: string) => {
    const result = buildCustomModel({ id: 'TEST', cifText, title: 'test' });
    if (result.ok) throw new Error('was built');
    // The verdict the viewer shows before the click agrees with the answer after it.
    expect(assessFoldableMmcif(cifText).code ?? 'ok').toBe(result.code);
    expect(result.reason.length).toBeGreaterThan(10);
    return result;
  };

  it('no protein chain (DNA only)', () => {
    const no = refuse(fixture('1BNA.cif'));
    expect(no.code).toBe('NO_PROTEIN');
    expect(no.verdict).toMatchObject({ proteinChains: 0, nucleicChains: 2 });
  });

  it('several protein chains, with their number', () => {
    const two = refuse(withMoreAtoms(CRAMBIN, secondCopy('B')));
    expect(two.code).toBe('MULTIPLE_CHAINS');
    expect(two.verdict?.proteinChains).toBe(2);
    const four = refuse(withMoreAtoms(CRAMBIN, [...secondCopy('B'), ...secondCopy('C'), ...secondCopy('D')]));
    expect(four.verdict?.proteinChains).toBe(4);
    expect(four.reason).toMatch(/4 protein chains/);
  });

  it('one protein chain together with DNA or RNA', () => {
    const complex = refuse(withMoreAtoms(CRAMBIN, dna()));
    expect(complex.code).toBe('NUCLEIC_ACID');
    expect(complex.verdict).toMatchObject({ proteinChains: 1, residues: 46, nucleicChains: 2 });
    expect(complex.reason).toMatch(/2 DNA or RNA chains/);
  });

  it(`more than ${MAX_FOLDABLE_RESIDUES} residues, with the number and the limit`, () => {
    // Three copies of crambin numbered as one chain: 138 residues.
    const renumbered = (offset: number): string[] =>
      atomLines(CRAMBIN, (c) => {
        const out = [...c];
        out[COLUMN.labelSeq] = String(Number(c[COLUMN.labelSeq]) + offset);
        out[COLUMN.authSeq] = String(Number(c[COLUMN.authSeq]) + offset);
        return out;
      });
    const long = refuse(withMoreAtoms(CRAMBIN, [...renumbered(46), ...renumbered(92)]));
    expect(long.code).toBe('TOO_MANY_RESIDUES');
    expect(long.verdict).toMatchObject({ residues: 138, limit: 120 });
    expect(long.reason).toMatch(/138 residues/);
  });

  it('fewer than 10 residues', () => {
    const short = refuse(editAtoms(CRAMBIN, (c) => (Number(c[COLUMN.authSeq]) > 8 ? null : c)));
    expect(short.code).toBe('TOO_FEW_RESIDUES');
    expect(short.verdict?.residues).toBe(8);
  });

  it('residues missing inside the chain, with the numbers on either side of the hole', () => {
    const holed = refuse(editAtoms(CRAMBIN, (c) => (Number(c[COLUMN.authSeq]) >= 23 && Number(c[COLUMN.authSeq]) <= 27 ? null : c)));
    expect(holed.code).toBe('CHAIN_BREAK');
    expect(holed.verdict?.gap).toEqual({ after: 22, before: 28 });
    expect(holed.verdict?.residues).toBe(41);
    expect(holed.reason).toMatch(/gap in the chain between residue 22 .* and residue 28/);
  });

  it('a residue without its C-alpha atom', () => {
    const noCa = refuse(editAtoms(CRAMBIN, (c) => (Number(c[COLUMN.authSeq]) === 30 && c[3] === 'CA' ? null : c)));
    expect(noCa.code).toBe('MISSING_CA');
    expect(noCa.verdict?.gap).toBeUndefined();
  });

  it('a straight piece of chain with nothing to hold a fold together', () => {
    const rows: string[] = [];
    for (let i = 0; i < 12; i++) {
      const x = (3.8 * i).toFixed(3);
      rows.push(`ATOM ${3 * i + 1} N N . GLY A 1 ${i + 1} ? ${x} 1.000 0.000 1.00 20.00 ? ${i + 1} GLY A N 1`);
      rows.push(`ATOM ${3 * i + 2} C CA . GLY A 1 ${i + 1} ? ${x} 0.000 0.000 1.00 20.00 ? ${i + 1} GLY A CA 1`);
      rows.push(`ATOM ${3 * i + 3} C C . GLY A 1 ${i + 1} ? ${x} -1.000 0.000 1.00 20.00 ? ${i + 1} GLY A C 1`);
    }
    const straight = refuse(withMoreAtoms(editAtoms(CRAMBIN, () => null).replace('_atom_site.pdbx_PDB_model_num', `_atom_site.pdbx_PDB_model_num\n${rows[0]}`), rows.slice(1)));
    expect(straight.code).toBe('NO_CONTACTS');
  });

  it('text that is not an mmCIF file, or nothing at all', () => {
    expect(refuse('<html><body>404 Not Found</body></html>').code).toBe('UNREADABLE');
    expect(refuse('').code).toBe('UNREADABLE');
    expect(buildCustomModel({ id: '', cifText: CRAMBIN })).toMatchObject({ ok: false, code: 'FAILED' });
    expect(buildCustomModel({ id: '1CRN', cifText: undefined as unknown as string })).toMatchObject({ ok: false, code: 'FAILED' });
  });
});
