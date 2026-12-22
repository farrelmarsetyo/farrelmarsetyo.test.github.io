import { describe, expect, it } from 'vitest';
import { isValidPdbId, parsePdbId, pickPdbId } from './pdbId';

describe('parsePdbId', () => {
  it('accepts 4 characters starting with a digit, in any case, with spaces around', () => {
    expect(parsePdbId('1UBQ')?.id).toBe('1UBQ');
    expect(parsePdbId(' 1ubq\n')?.id).toBe('1UBQ');
    expect(parsePdbId('4v9d')?.id).toBe('4V9D');
    expect(parsePdbId('0abc')?.id).toBe('0ABC');
  });

  it('gives the address of the file and of the entry page', () => {
    expect(parsePdbId('1ubq')).toEqual({
      id: '1UBQ',
      fileUrl: 'https://files.rcsb.org/download/1UBQ.cif',
      pageUrl: 'https://www.rcsb.org/structure/1UBQ',
    });
  });

  it('turns the long form of an ordinary id into the short one', () => {
    expect(parsePdbId('pdb_00001ubq')?.id).toBe('1UBQ');
    expect(parsePdbId('PDB_00004V9D')?.id).toBe('4V9D');
  });

  it('passes on a long id that has no short form', () => {
    expect(parsePdbId('pdb_1234abcd')).toEqual({
      id: 'pdb_1234abcd',
      fileUrl: 'https://files.rcsb.org/download/pdb_1234abcd.cif',
      pageUrl: 'https://www.rcsb.org/structure/pdb_1234abcd',
    });
  });

  it('rejects everything else', () => {
    for (const bad of ['', '   ', 'UBQ1', 'ubiquitin', '1UB', '1UBQA', '1UB-', '1UB Q', '../x', '1UBQ.cif', 'pdb_0000ubq1', 'pdb_1ubq', 'pdb_000001ubq', '１UBQ', 'https://www.rcsb.org/structure/1UBQ']) {
      expect(parsePdbId(bad), bad).toBeNull();
    }
    expect(parsePdbId(null)).toBeNull();
    expect(parsePdbId(undefined)).toBeNull();
    expect(isValidPdbId('1ubq')).toBe(true);
    expect(isValidPdbId('nope')).toBe(false);
  });
});

describe('pickPdbId (what a person pasted)', () => {
  it('takes a plain id exactly as parsePdbId does', () => {
    expect(pickPdbId(' 1ubq ')).toEqual(parsePdbId('1UBQ'));
    expect(pickPdbId('pdb_00001ubq')?.id).toBe('1UBQ');
  });

  it('finds the id in the address of the entry at the Protein Data Bank', () => {
    for (const [text, id] of [
      ['https://www.rcsb.org/structure/1UBQ', '1UBQ'],
      ['rcsb.org/structure/1crn', '1CRN'],
      ['https://www.rcsb.org/structure/1UBQ/', '1UBQ'],
      ['https://www.rcsb.org/3d-view/4HHB/1', '4HHB'],
      ['https://files.rcsb.org/download/1CRN.cif', '1CRN'],
      ['https://files.rcsb.org/download/4hhb.pdb.gz', '4HHB'],
      ['https://www.rcsb.org/structure/1UBQ?foo=bar#sequence', '1UBQ'],
      ['https://www.ebi.ac.uk/pdbe/entry/pdb/1ubq', '1UBQ'],
      ['https://pdbj.org/mine/summary/1ubq', '1UBQ'],
      ['https://www.rcsb.org/structure/pdb_00001ubq', '1UBQ'],
    ] as const) {
      expect(pickPdbId(text)?.id, text).toBe(id);
    }
  });

  it('finds the id in a file name', () => {
    expect(pickPdbId('1ubq.cif')?.id).toBe('1UBQ');
    expect(pickPdbId('4HHB.pdb')?.id).toBe('4HHB');
    expect(pickPdbId('1crn.cif.gz')?.id).toBe('1CRN');
  });

  it('does not guess: other addresses, words and near misses are not ids', () => {
    for (const bad of ['', 'ubiquitin', '1UBQA', 'https://example.com/2024/page', 'https://www.rcsb.org/', 'https://www.rcsb.org/structure/', 'notes.cif', 'my 1ubq.cif', '../1ubq.cif', '!!!!', 'x'.repeat(400) + ' rcsb.org/structure/1UBQ']) {
      expect(pickPdbId(bad), bad).toBeNull();
    }
    expect(pickPdbId(null)).toBeNull();
    expect(pickPdbId(undefined)).toBeNull();
  });
});
