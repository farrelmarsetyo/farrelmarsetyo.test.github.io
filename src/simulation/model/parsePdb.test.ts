import { describe, expect, it } from 'vitest';
import { PdbParseError, describeCleaning, parsePdb } from './parsePdb';
import { atomLine, backboneLines } from './testHelpers';

const pdb = (...lines: (string | string[])[]): string => lines.flat().join('\n') + '\n';

describe('test helper atomLine', () => {
  it('puts fields in the columns of a real PDB line', () => {
    // A line copied from 1YRF.
    const real = 'ATOM      2  CA  LEU A  42      -6.429   9.299   6.989  1.00 17.02           C  ';
    const made = atomLine({ serial: 2, name: 'CA', resName: 'LEU', resSeq: 42, x: -6.429, y: 9.299, z: 6.989 });
    expect(made.slice(0, 60)).toBe(real.slice(0, 60));
    expect(made.slice(76, 78)).toBe(real.slice(76, 78));
  });
});

describe('parsePdb: models', () => {
  const text = pdb(
    'MODEL        1',
    backboneLines('GLY', 1, 0, 0, 0),
    backboneLines('ALA', 2, 3.8, 0, 0),
    'TER',
    'ENDMDL',
    'MODEL        2',
    backboneLines('GLY', 1, 0, 50, 0),
    backboneLines('ALA', 2, 3.8, 50, 0),
    'TER',
    'ENDMDL',
    'MODEL        3',
    backboneLines('GLY', 1, 0, 90, 0),
    backboneLines('ALA', 2, 3.8, 90, 0),
    'TER',
    'ENDMDL',
    'END',
  );

  it('uses model 1 and reports how many there are', () => {
    const p = parsePdb(text);
    expect(p.report.modelCount).toBe(3);
    expect(p.report.modelUsed).toBe(1);
    expect(p.chains).toHaveLength(1);
    expect(p.chains[0].residues).toHaveLength(2);
    const ca = p.chains[0].residues[0].atoms.find((a) => a.name === 'CA');
    expect(ca?.y).toBe(0);
    expect(describeCleaning(p.report).join(' ')).toContain('3 models');
  });

  it('can read another model on request', () => {
    const p = parsePdb(text, { model: 2 });
    expect(p.report.modelUsed).toBe(2);
    expect(p.chains[0].residues).toHaveLength(2);
    expect(p.chains[0].residues[1].atoms.find((a) => a.name === 'CA')?.y).toBe(50);
  });

  it('explains when the model does not exist', () => {
    expect(() => parsePdb(text, { model: 4 })).toThrow(PdbParseError);
    expect(() => parsePdb(text, { model: 4 })).toThrow(/only 3 models/);
  });

  it('counts a file without MODEL records as one model', () => {
    const p = parsePdb(pdb(backboneLines('GLY', 1, 0, 0, 0)));
    expect(p.report.modelCount).toBe(1);
  });
});

describe('parsePdb: alternate locations', () => {
  const text = pdb(
    backboneLines('GLY', 1, 0, 0, 0),
    // Residue 2: B is more occupied.
    atomLine({ name: 'N', resName: 'SER', resSeq: 2, x: 2.6, y: 0, z: 0 }),
    atomLine({ name: 'CA', resName: 'SER', resSeq: 2, x: 3.8, y: 0, z: 0 }),
    atomLine({ name: 'C', resName: 'SER', resSeq: 2, x: 5.0, y: 0, z: 0 }),
    atomLine({ name: 'O', resName: 'SER', resSeq: 2, x: 5.0, y: 1.2, z: 0 }),
    atomLine({ name: 'CB', resName: 'SER', resSeq: 2, altLoc: 'A', occupancy: 0.3, x: 3.8, y: -1.5, z: 0 }),
    atomLine({ name: 'CB', resName: 'SER', resSeq: 2, altLoc: 'B', occupancy: 0.7, x: 3.8, y: -1.5, z: 1 }),
    atomLine({ name: 'OG', resName: 'SER', resSeq: 2, altLoc: 'A', occupancy: 0.3, x: 3.8, y: -2.9, z: 0 }),
    atomLine({ name: 'OG', resName: 'SER', resSeq: 2, altLoc: 'B', occupancy: 0.7, x: 3.8, y: -2.9, z: 1 }),
    // Residue 3: a tie, including the C-alpha itself.
    atomLine({ name: 'N', resName: 'ALA', resSeq: 3, x: 6.4, y: 0, z: 0 }),
    atomLine({ name: 'CA', resName: 'ALA', resSeq: 3, altLoc: 'A', occupancy: 0.5, x: 7.6, y: 0, z: 0 }),
    atomLine({ name: 'CA', resName: 'ALA', resSeq: 3, altLoc: 'B', occupancy: 0.5, x: 7.6, y: 0, z: 9 }),
    atomLine({ name: 'C', resName: 'ALA', resSeq: 3, x: 8.8, y: 0, z: 0 }),
    atomLine({ name: 'O', resName: 'ALA', resSeq: 3, x: 8.8, y: 1.2, z: 0 }),
    atomLine({ name: 'CB', resName: 'ALA', resSeq: 3, altLoc: 'A', occupancy: 0.5, x: 7.6, y: -1.5, z: 0 }),
    atomLine({ name: 'CB', resName: 'ALA', resSeq: 3, altLoc: 'B', occupancy: 0.5, x: 7.6, y: -1.5, z: 9 }),
    // Residue 4: the side-chain atom exists only in the less occupied position.
    atomLine({ name: 'N', resName: 'ALA', resSeq: 4, altLoc: 'A', occupancy: 0.8, x: 10.2, y: 0, z: 0 }),
    atomLine({ name: 'N', resName: 'ALA', resSeq: 4, altLoc: 'B', occupancy: 0.2, x: 10.2, y: 0, z: 5 }),
    atomLine({ name: 'CA', resName: 'ALA', resSeq: 4, x: 11.4, y: 0, z: 0 }),
    atomLine({ name: 'C', resName: 'ALA', resSeq: 4, x: 12.6, y: 0, z: 0 }),
    atomLine({ name: 'O', resName: 'ALA', resSeq: 4, x: 12.6, y: 1.2, z: 0 }),
    atomLine({ name: 'CB', resName: 'ALA', resSeq: 4, altLoc: 'B', occupancy: 0.2, x: 11.4, y: -1.5, z: 5 }),
  );
  const p = parsePdb(text);
  const residues = p.chains[0].residues;

  it('keeps exactly one copy of every atom', () => {
    for (const r of residues) {
      const names = r.atoms.map((a) => a.name);
      expect(new Set(names).size).toBe(names.length);
    }
    expect(residues[1].atoms.map((a) => a.name).sort()).toEqual(['C', 'CA', 'CB', 'N', 'O', 'OG']);
  });

  it('keeps the more occupied position', () => {
    expect(residues[1].atoms.find((a) => a.name === 'CB')?.z).toBe(1);
    expect(residues[1].atoms.find((a) => a.name === 'OG')?.z).toBe(1);
    const choice = p.report.altLocs.find((a) => a.resSeq === 2);
    expect(choice).toMatchObject({ kept: 'B', tie: false, name: 'SER' });
    expect(choice?.options).toEqual([
      { label: 'A', occupancy: 0.3 },
      { label: 'B', occupancy: 0.7 },
    ]);
  });

  it('takes the first position (A) in a tie', () => {
    expect(residues[2].atoms.find((a) => a.name === 'CA')?.z).toBe(0);
    expect(residues[2].atoms.find((a) => a.name === 'CB')?.z).toBe(0);
    expect(p.report.altLocs.find((a) => a.resSeq === 3)).toMatchObject({ kept: 'A', tie: true });
  });

  it('does not lose an atom that only exists in the other position', () => {
    expect(residues[3].atoms.find((a) => a.name === 'N')?.z).toBe(0);
    expect(residues[3].atoms.find((a) => a.name === 'CB')?.z).toBe(5);
    expect(p.report.altLocs.find((a) => a.resSeq === 4)).toMatchObject({ kept: 'A', tie: false });
  });

  it('reports each residue with alternates once, in plain language', () => {
    expect(p.report.altLocs.map((a) => a.resSeq)).toEqual([2, 3, 4]);
    const notes = describeCleaning(p.report).join(' ');
    expect(notes).toContain('3 residues were recorded in more than one position');
    expect(notes).toContain('SER 2 (A 30%, B 70%; kept B)');
    expect(notes).toContain('kept A, a tie');
  });
});

describe('parsePdb: two residue types sharing one position', () => {
  it('keeps the more occupied residue type and only its atoms', () => {
    const text = pdb(
      backboneLines('GLY', 1, 0, 0, 0),
      backboneLines('SER', 2, 3.8, 0, 0, { altLoc: 'A', occupancy: 0.4 }),
      atomLine({ name: 'OG', resName: 'SER', resSeq: 2, altLoc: 'A', occupancy: 0.4, x: 3.8, y: -2.9, z: 0 }),
      backboneLines('THR', 2, 3.8, 0, 1, { altLoc: 'B', occupancy: 0.6 }),
      atomLine({ name: 'OG1', resName: 'THR', resSeq: 2, altLoc: 'B', occupancy: 0.6, x: 3.8, y: -2.9, z: 1 }),
      backboneLines('GLY', 3, 7.6, 0, 0),
    );
    const p = parsePdb(text);
    const r = p.chains[0].residues;
    expect(r.map((x) => x.name)).toEqual(['GLY', 'THR', 'GLY']);
    expect(r[1].atoms.map((a) => a.name)).toEqual(['N', 'CA', 'C', 'O', 'OG1']);
    expect(r[1].atoms.every((a) => a.z === 1)).toBe(true);
    expect(p.report.altLocs[0]).toMatchObject({ resSeq: 2, name: 'THR', kept: 'B' });
  });
});

describe('parsePdb: hydrogens', () => {
  it('removes hydrogen and deuterium, with or without element columns', () => {
    const text = pdb(
      backboneLines('ALA', 1, 0, 0, 0),
      atomLine({ name: 'CB', resName: 'ALA', resSeq: 1, x: 0, y: -1.5, z: 0 }),
      atomLine({ name: 'H', resName: 'ALA', resSeq: 1, x: -1.2, y: 1, z: 0, element: 'H' }),
      atomLine({ name: 'HA', resName: 'ALA', resSeq: 1, x: 0, y: 1, z: 0, element: 'H' }),
      atomLine({ name: 'D', resName: 'ALA', resSeq: 1, x: -1.2, y: 1, z: 1, element: 'D' }),
      // Old style: no element columns, hydrogen names starting with a digit or filling all four columns.
      atomLine({ name: '1HB', rawName: '1HB ', resName: 'ALA', resSeq: 1, x: 0, y: -2, z: 1, element: '' }),
      atomLine({ name: 'HB2', rawName: ' HB2', resName: 'ALA', resSeq: 1, x: 0, y: -2, z: -1, element: '' }),
      atomLine({ name: 'HD11', rawName: 'HD11', resName: 'ALA', resSeq: 1, x: 1, y: -2, z: -1, element: '' }),
    );
    const p = parsePdb(text);
    expect(p.chains[0].residues[0].atoms.map((a) => a.name)).toEqual(['N', 'CA', 'C', 'O', 'CB']);
    expect(p.report.hydrogensRemoved).toBe(6);
    expect(p.report.missingAtoms).toEqual([]);
  });

  it('infers elements when the element columns are blank, without mistaking C-alpha for calcium', () => {
    const text = pdb(
      atomLine({ name: 'N', resName: 'GLY', resSeq: 1, x: 0, y: 0, z: 0, element: '' }),
      atomLine({ name: 'CA', resName: 'GLY', resSeq: 1, x: 1, y: 0, z: 0, element: '' }),
      atomLine({ name: 'C', resName: 'GLY', resSeq: 1, x: 2, y: 0, z: 0, element: '' }),
      atomLine({ name: 'O', resName: 'GLY', resSeq: 1, x: 2, y: 1, z: 0, element: '' }),
      'TER',
      atomLine({ het: true, name: 'CA', rawName: 'CA  ', resName: 'CA', resSeq: 99, x: 9, y: 9, z: 9, element: '' }),
    );
    const p = parsePdb(text);
    expect(p.chains[0].residues).toHaveLength(1);
    expect(p.chains[0].residues[0].atoms.map((a) => a.element)).toEqual(['N', 'C', 'C', 'O']);
    expect(p.report.hetGroupsDropped).toEqual([{ name: 'CA', count: 1 }]);
  });

  it('reads lines that stop after the coordinates', () => {
    const short = backboneLines('GLY', 1, 0, 0, 0).map((l) => l.slice(0, 54));
    const p = parsePdb(pdb(short));
    expect(p.chains[0].residues[0].atoms).toHaveLength(4);
    expect(p.chains[0].residues[0].atoms[1]).toMatchObject({ name: 'CA', element: 'C', x: 0 });
  });
});

describe('parsePdb: waters, ligands and non-standard residues', () => {
  const het = { het: true };
  const text = pdb(
    'SEQRES   1 A    5  GLY MSE ALA XYZ SEP',
    'MODRES 1ABC MSE A    2  MET  SELENOMETHIONINE',
    backboneLines('GLY', 1, 0, 0, 0),
    backboneLines('MSE', 2, 3.8, 0, 0, het),
    atomLine({ het: true, name: 'CB', resName: 'MSE', resSeq: 2, x: 3.8, y: -1.5, z: 0 }),
    atomLine({ het: true, name: 'CG', resName: 'MSE', resSeq: 2, x: 3.8, y: -3.0, z: 0 }),
    atomLine({ het: true, name: 'SE', resName: 'MSE', resSeq: 2, x: 3.8, y: -4.9, z: 0, element: 'SE' }),
    atomLine({ het: true, name: 'CE', resName: 'MSE', resSeq: 2, x: 5.5, y: -5.5, z: 0 }),
    backboneLines('ALA', 3, 7.6, 0, 0),
    atomLine({ name: 'CB', resName: 'ALA', resSeq: 3, x: 7.6, y: -1.5, z: 0 }),
    backboneLines('XYZ', 4, 11.4, 0, 0, het),
    backboneLines('SEP', 5, 15.2, 0, 0, het),
    'TER      40      SEP A   5',
    // After TER: a ligand, an ion, a free amino acid used as a ligand, and waters.
    atomLine({ het: true, name: 'C1', resName: 'GOL', resSeq: 101, x: 30, y: 0, z: 0 }),
    atomLine({ het: true, name: 'O1', resName: 'GOL', resSeq: 101, x: 31, y: 0, z: 0 }),
    atomLine({ het: true, name: 'ZN', resName: 'ZN', resSeq: 102, x: 40, y: 0, z: 0, element: 'ZN' }),
    backboneLines('GLY', 103, 50, 0, 0, het),
    atomLine({ het: true, name: 'O', resName: 'HOH', resSeq: 201, x: 60, y: 0, z: 0 }),
    atomLine({ het: true, name: 'O', resName: 'HOH', resSeq: 202, x: 61, y: 0, z: 0 }),
    atomLine({ het: true, name: 'O', resName: 'HOH', resSeq: 203, x: 62, y: 0, z: 0 }),
  );
  const p = parsePdb(text);
  const residues = p.chains[0].residues;

  it('keeps modified residues inside the chain and drops everything else', () => {
    expect(residues.map((r) => r.name)).toEqual(['GLY', 'MET', 'ALA', 'XYZ', 'SER']);
    expect(residues.map((r) => r.resSeq)).toEqual([1, 2, 3, 4, 5]);
  });

  it('maps MSE to MET (selenium becomes the sulphur) and says so', () => {
    const met = residues[1];
    expect(met.atoms.map((a) => a.name)).toEqual(['N', 'CA', 'C', 'O', 'CB', 'CG', 'SD', 'CE']);
    expect(met.atoms.find((a) => a.name === 'SD')).toMatchObject({ element: 'S', y: -4.9 });
    expect(p.report.renamed).toEqual([
      { chain: 'A', resSeq: 2, iCode: '', name: 'MET', from: 'MSE', basis: 'MODRES' },
      { chain: 'A', resSeq: 5, iCode: '', name: 'SER', from: 'SEP', basis: 'table' },
    ]);
    const notes = describeCleaning(p.report).join(' ');
    expect(notes).toContain('Residue 2 is a modified amino acid (MSE) and was treated as MET');
  });

  it('reports unknown residues clearly and keeps them under their own name', () => {
    expect(p.report.unknownResidues).toEqual([{ chain: 'A', resSeq: 4, iCode: '', name: 'XYZ' }]);
    expect(describeCleaning(p.report).join(' ')).toContain('Residue 4 (XYZ) is not a recognised amino acid');
  });

  it('counts waters and other dropped groups per molecule', () => {
    expect(p.report.watersDropped).toBe(3);
    expect(p.report.hetGroupsDropped).toEqual([
      { name: 'GLY', count: 1 },
      { name: 'GOL', count: 1 },
      { name: 'ZN', count: 1 },
    ]);
  });

  it('lists heavy atoms missing from standard residues', () => {
    // SEP -> SER was given backbone only; MET and ALA are complete.
    expect(p.report.missingAtoms).toEqual([
      { chain: 'A', resSeq: 5, iCode: '', name: 'SER', missing: ['CB', 'OG'] },
    ]);
  });

  it('drops a ligand without TER or SEQRES if it has no amino-acid backbone', () => {
    const noTer = pdb(
      backboneLines('GLY', 1, 0, 0, 0),
      backboneLines('MSE', 2, 3.8, 0, 0, het),
      atomLine({ het: true, name: 'C1', resName: 'GOL', resSeq: 101, x: 30, y: 0, z: 0 }),
      atomLine({ het: true, name: 'O', resName: 'HOH', resSeq: 201, x: 60, y: 0, z: 0 }),
    );
    const q = parsePdb(noTer);
    expect(q.chains[0].residues.map((r) => r.name)).toEqual(['GLY', 'MET']);
    expect(q.report.renamed[0]).toMatchObject({ from: 'MSE', name: 'MET', basis: 'table' });
    expect(q.report.hetGroupsDropped).toEqual([{ name: 'GOL', count: 1 }]);
    expect(q.report.watersDropped).toBe(1);
  });
});

describe('parsePdb: insertion codes, secondary structure, chains', () => {
  const text = pdb(
    'HEADER    TEST PROTEIN                            01-JAN-00   9XYZ',
    'HELIX    1   1 GLY A   10  ALA A   10A 1                                   2',
    'SHEET    1   A 2 SER A  11  THR A  12  0',
    'SHEET    2   A 2 GLY B   1  GLY B   2 -1',
    backboneLines('ALA', 9, 0, 0, 0),
    backboneLines('GLY', 10, 3.8, 0, 0),
    backboneLines('ALA', 10, 7.6, 0, 0, { iCode: 'A' }),
    backboneLines('SER', 11, 11.4, 0, 0),
    backboneLines('THR', 12, 15.2, 0, 0),
    backboneLines('GLY', 13, 19.0, 0, 0),
    'TER',
    backboneLines('GLY', 1, 0, 20, 0, { chain: 'B' }),
    backboneLines('GLY', 2, 3.8, 20, 0, { chain: 'B' }),
    backboneLines('GLY', 3, 7.6, 20, 0, { chain: 'B' }),
    'TER',
  );

  it('keeps residues with insertion codes as separate residues, in file order', () => {
    const p = parsePdb(text);
    const a = p.chains[0].residues;
    expect(a.map((r) => `${r.resSeq}${r.iCode}`)).toEqual(['9', '10', '10A', '11', '12', '13']);
    expect(a.map((r) => r.name)).toEqual(['ALA', 'GLY', 'ALA', 'SER', 'THR', 'GLY']);
    expect(a[2].iCode).toBe('A');
  });

  it('maps HELIX and SHEET records onto residues, per chain', () => {
    const p = parsePdb(text);
    expect(p.report.hasSecondaryStructureRecords).toBe(true);
    expect(p.report.helixRecords).toBe(1);
    expect(p.report.sheetRecords).toBe(2);
    expect(p.chains[0].residues.map((r) => r.ss).join('')).toBe('CHHEEC');
    expect(p.chains[1].residues.map((r) => r.ss).join('')).toBe('EEC');
  });

  it('leaves ss undefined when the file has no HELIX or SHEET records', () => {
    const p = parsePdb(pdb(backboneLines('GLY', 1, 0, 0, 0), backboneLines('GLY', 2, 3.8, 0, 0)));
    expect(p.report.hasSecondaryStructureRecords).toBe(false);
    expect(p.chains[0].residues.every((r) => r.ss === undefined)).toBe(true);
  });

  it('returns every protein chain, or just the one asked for', () => {
    const all = parsePdb(text);
    expect(all.chains.map((c) => c.id)).toEqual(['A', 'B']);
    expect(all.report.chainsFound.map((c) => [c.id, c.proteinResidues])).toEqual([
      ['A', 6],
      ['B', 3],
    ]);
    const b = parsePdb(text, { chain: 'B' });
    expect(b.chains.map((c) => c.id)).toEqual(['B']);
    expect(b.chains[0].residues).toHaveLength(3);
    expect(b.header.idCode).toBe('9XYZ');
  });

  it('says which chains exist when the chain asked for is missing', () => {
    expect(() => parsePdb(text, { chain: 'Z' })).toThrow(/Chain Z is not a protein chain in this file. Protein chains found: A, B\./);
  });

  it('does not treat a DNA chain as protein', () => {
    const dna = pdb(
      backboneLines('GLY', 1, 0, 0, 0),
      'TER',
      atomLine({ name: 'P', resName: 'DA', chain: 'C', resSeq: 1, x: 0, y: 40, z: 0 }),
      atomLine({ name: "C1'", resName: 'DA', chain: 'C', resSeq: 1, x: 1, y: 40, z: 0 }),
      atomLine({ name: 'P', resName: 'DT', chain: 'C', resSeq: 2, x: 6, y: 40, z: 0 }),
    );
    const p = parsePdb(dna);
    expect(p.chains.map((c) => c.id)).toEqual(['A']);
    expect(p.report.chainsFound).toEqual([
      { id: 'A', proteinResidues: 1, nucleicResidues: 0, seqresResidues: null },
      { id: 'C', proteinResidues: 0, nucleicResidues: 2, seqresResidues: null },
    ]);
  });
});

describe('parsePdb: header and citation', () => {
  const header = [
    'HEADER    STRUCTURAL PROTEIN                      03-FEB-05   1YRF              ',
    'TITLE     HIGH-RESOLUTION STRUCTURE OF AN ULTRAFAST-                            ',
    'TITLE    2 FOLDING PROTEIN, PART ONE                                            ',
    'EXPDTA    X-RAY DIFFRACTION                                                     ',
    'JRNL        AUTH   T.K.CHIU,J.KUBELKA,R.HERBST-IRMER,W.A.EATON,J.HOFRICHTER,    ',
    'JRNL        AUTH 2 D.R.DAVIES                                                   ',
    'JRNL        TITL   HIGH-RESOLUTION X-RAY CRYSTAL STRUCTURES OF THE VILLIN       ',
    'JRNL        TITL 2 HEADPIECE SUBDOMAIN, AN ULTRAFAST FOLDING PROTEIN.           ',
    'JRNL        REF    PROC.NATL.ACAD.SCI.USA        V. 102  7517 2005              ',
    'JRNL        REFN                   ISSN 0027-8424                               ',
    'JRNL        PMID   15894611                                                     ',
    'JRNL        DOI    10.1073/PNAS.0502495102                                      ',
    'REMARK   1 REFERENCE 1                                                          ',
    'REMARK   1  AUTH   SOMEONE ELSE                                                 ',
  ];

  it('reads id, title (with continuation lines), method and the JRNL citation', () => {
    const p = parsePdb(pdb(header, backboneLines('GLY', 42, 0, 0, 0)));
    expect(p.header.idCode).toBe('1YRF');
    expect(p.header.classification).toBe('STRUCTURAL PROTEIN');
    // A hyphen at the end of a line means the word carries on without a space.
    expect(p.header.title).toBe('HIGH-RESOLUTION STRUCTURE OF AN ULTRAFAST-FOLDING PROTEIN, PART ONE');
    expect(p.header.method).toBe('X-RAY DIFFRACTION');
    expect(p.header.citationParts).toEqual({
      authors: ['T.K.CHIU', 'J.KUBELKA', 'R.HERBST-IRMER', 'W.A.EATON', 'J.HOFRICHTER', 'D.R.DAVIES'],
      title: 'HIGH-RESOLUTION X-RAY CRYSTAL STRUCTURES OF THE VILLIN HEADPIECE SUBDOMAIN, AN ULTRAFAST FOLDING PROTEIN.',
      journal: 'PROC.NATL.ACAD.SCI.USA',
      volume: '102',
      page: '7517',
      year: '2005',
      pmid: '15894611',
      doi: '10.1073/PNAS.0502495102',
    });
    expect(p.header.citation).toBe(
      'T.K.CHIU, J.KUBELKA, R.HERBST-IRMER, W.A.EATON, J.HOFRICHTER, D.R.DAVIES. ' +
        'HIGH-RESOLUTION X-RAY CRYSTAL STRUCTURES OF THE VILLIN HEADPIECE SUBDOMAIN, AN ULTRAFAST FOLDING PROTEIN. ' +
        'PROC.NATL.ACAD.SCI.USA 102, 7517 (2005).',
    );
    expect(p.header.doi).toBe('10.1073/PNAS.0502495102');
    expect(p.header.citation).not.toContain('SOMEONE ELSE');
  });

  it('builds the citation only from words that are in the file', () => {
    const p = parsePdb(pdb(header, backboneLines('GLY', 42, 0, 0, 0)));
    const source = header.join(' ');
    for (const word of p.header.citation.split(/[\s,()]+/).filter((w) => w !== '')) {
      expect(source).toContain(word.replace(/\.$/, ''));
    }
  });

  it('gives an empty citation, not an invented one, when the file has no JRNL record', () => {
    const p = parsePdb(pdb('HEADER    X                                       01-JAN-00   1ABC', backboneLines('GLY', 1, 0, 0, 0)));
    expect(p.header.citation).toBe('');
    expect(p.header.citationParts).toBeNull();
    expect(p.header.doi).toBeUndefined();
    expect(p.header.title).toBe('');
    expect(p.header.method).toBe('');
  });

  it('handles an unpublished reference', () => {
    const p = parsePdb(
      pdb(
        'JRNL        AUTH   A.B.SMITH                                                    ',
        'JRNL        TITL   A STRUCTURE                                                  ',
        'JRNL        REF    TO BE PUBLISHED                                              ',
        backboneLines('GLY', 1, 0, 0, 0),
      ),
    );
    expect(p.header.citation).toBe('A.B.SMITH. A STRUCTURE. TO BE PUBLISHED.');
  });
});

describe('parsePdb: files that cannot be read', () => {
  it('explains each problem in plain language', () => {
    expect(() => parsePdb('')).toThrow(/The file is empty/);
    expect(() => parsePdb('hello world\n')).toThrow(/No atom coordinates were found/);
    expect(() => parsePdb('data_1ABC\nloop_\n_atom_site.group_PDB\nATOM 1 N\n')).toThrow(/mmCIF/);
    const broken = atomLine({ name: 'CA', resName: 'GLY', resSeq: 1, x: 0, y: 0, z: 0 }).replace('   0.000   0.000', '   x.xxx   0.000');
    expect(() => parsePdb(broken)).toThrow(/unreadable coordinates/);
    for (const bad of ['', 'hello world\n']) {
      try {
        parsePdb(bad);
      } catch (e) {
        expect(e).toBeInstanceOf(PdbParseError);
      }
    }
  });

  it('accepts Windows line endings', () => {
    const p = parsePdb(backboneLines('GLY', 1, 0, 0, 0).join('\r\n') + '\r\nTER\r\nEND\r\n');
    expect(p.chains[0].residues[0].atoms).toHaveLength(4);
  });
});
