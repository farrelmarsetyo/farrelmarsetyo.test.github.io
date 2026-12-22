import { describe, expect, it } from 'vitest';
import { CifSyntaxError, readCif } from './cif';

const text = [
  'data_TEST',
  '#',
  '_entry.id   TEST',
  '#',
  "_struct.entry_id   TEST",
  "_struct.title      'A title with spaces, and it's got a quote in it'",
  '_struct.pdbx_descriptor ?',
  '_struct.other .',
  '#',
  'loop_',
  '_thing.id',
  '_thing.name',
  '_thing.note',
  '1 alpha "double quoted"',
  "2 'two words' ?",
  '3 ;not-a-text-block .',
  '4',
  ';a block of text',
  'on two lines',
  ';',
  'last',
  '# a comment line',
  '_after.x 5 # trailing comment',
  '_after.y loop_not_keyword',
  '',
].join('\n');

describe('readCif', () => {
  it('reads name/value pairs and the block name', () => {
    const file = readCif(text, { want: { _entry: '*', _struct: '*' } });
    expect(file.blockName).toBe('TEST');
    expect(file.tables.get('_entry')?.get(0, 'id')).toBe('TEST');
    const struct = file.tables.get('_struct');
    expect(struct?.rowCount).toBe(1);
    expect(struct?.get(0, 'title')).toBe("A title with spaces, and it's got a quote in it");
    expect(struct?.columns).toEqual(['entry_id', 'title', 'pdbx_descriptor', 'other']);
  });

  it('gives "" for "?" and ".", for a column that is not there and for a row that is not there', () => {
    const struct = readCif(text, { want: { _struct: '*' } }).tables.get('_struct');
    expect(struct?.get(0, 'pdbx_descriptor')).toBe('');
    expect(struct?.get(0, 'other')).toBe('');
    expect(struct?.get(0, 'no_such_column')).toBe('');
    expect(struct?.get(7, 'title')).toBe('');
    expect(struct?.has('title')).toBe(true);
    expect(struct?.has('no_such_column')).toBe(false);
  });

  it('reads a loop with quoted values, a text block and values spread over lines', () => {
    const thing = readCif(text, { want: { _thing: '*' } }).tables.get('_thing');
    expect(thing?.rowCount).toBe(4);
    expect([0, 1, 2, 3].map((r) => thing?.get(r, 'id'))).toEqual(['1', '2', '3', '4']);
    expect(thing?.get(0, 'note')).toBe('double quoted');
    expect(thing?.get(1, 'name')).toBe('two words');
    expect(thing?.get(1, 'note')).toBe('');
    // A semicolon that is not at the start of a line is an ordinary character.
    expect(thing?.get(2, 'name')).toBe(';not-a-text-block');
    expect(thing?.get(3, 'name')).toBe('a block of text\non two lines');
    expect(thing?.get(3, 'note')).toBe('last');
  });

  it('skips comments, and what follows a loop is read normally', () => {
    const after = readCif(text, { want: { _after: '*' } }).tables.get('_after');
    expect(after?.get(0, 'x')).toBe('5');
    expect(after?.get(0, 'y')).toBe('loop_not_keyword');
  });

  it('keeps only the wanted categories and columns', () => {
    const file = readCif(text, { want: { _thing: ['name'] } });
    expect([...file.tables.keys()]).toEqual(['_thing']);
    const thing = file.tables.get('_thing');
    expect(thing?.get(0, 'name')).toBe('alpha');
    expect(thing?.get(0, 'note')).toBe(''); // not asked for, so not copied
    expect(thing?.has('note')).toBe(true); // but the file does have it
  });

  it('names are case-insensitive', () => {
    const file = readCif('DATA_x\n_Entry.ID abc\nLOOP_\n_T.A\n_T.B\n1 2\n', { want: { _entry: ['id'], _t: '*' } });
    expect(file.blockName).toBe('x');
    expect(file.tables.get('_entry')?.get(0, 'id')).toBe('abc');
    expect(file.tables.get('_t')?.get(0, 'b')).toBe('2');
  });

  it('keepRow can leave rows out and can stop the reading', () => {
    const seen: string[] = [];
    const file = readCif(text, {
      want: { _thing: ['id', 'name'], _after: '*' },
      keepRow(category, value) {
        if (category !== '_thing') return true;
        seen.push(value('id'));
        if (value('id') === '3') return 'stop';
        return value('id') !== '1';
      },
    });
    expect(seen).toEqual(['1', '2', '3']);
    expect(file.tables.get('_thing')?.rowCount).toBe(1);
    expect(file.tables.get('_thing')?.get(0, 'name')).toBe('two words');
    expect(file.rowsSeen.get('_thing')).toBe(3);
    expect(file.tables.has('_after')).toBe(false); // reading stopped before it
  });

  it('stopWhenFound stops once every wanted category has been read', () => {
    // Everything after _struct is broken; it is never looked at.
    const broken = "data_X\n_entry.id X\n_struct.title 'T'\nloop_\n_a.b\n'never closed\n";
    const file = readCif(broken, { want: { _entry: ['id'], _struct: ['title'] }, stopWhenFound: true });
    expect(file.tables.get('_struct')?.get(0, 'title')).toBe('T');
    expect(() => readCif(broken, { want: { _entry: ['id'], _a: '*' } })).toThrow(CifSyntaxError);
  });

  it('reads only the first data block', () => {
    const file = readCif('data_one\n_a.x 1\ndata_two\n_a.x 2\n_b.y 3\n', { want: { _a: '*', _b: '*' } });
    expect(file.blockName).toBe('one');
    expect(file.tables.get('_a')?.get(0, 'x')).toBe('1');
    expect(file.tables.has('_b')).toBe(false);
  });

  it('a loop that is cut off in the middle of a row gives the complete rows', () => {
    const file = readCif('data_x\nloop_\n_t.a\n_t.b\n1 2\n3 4\n5', { want: { _t: '*' } });
    expect(file.tables.get('_t')?.rowCount).toBe(2);
    // …and says which table lost a row, so a reader that needs all of it can refuse.
    expect([...file.cutOff]).toEqual(['_t']);
  });

  it('does not call a table cut off when it ends on a whole row, or when another table follows', () => {
    expect(readCif('data_x\nloop_\n_t.a\n_t.b\n1 2\n3 4\n', { want: { _t: '*' } }).cutOff.size).toBe(0);
    // A row that is short because the next table begins is a damaged file of another kind, not one that stops early.
    expect(readCif('data_x\nloop_\n_t.a\n_t.b\n1 2\n3\n_u.c 1\n', { want: { _t: '*', _u: '*' } }).cutOff.size).toBe(0);
  });

  it('reads Windows line endings', () => {
    const file = readCif('data_x\r\n_s.title\r\n;line one\r\nline two\r\n;\r\n_s.id 7\r\n', { want: { _s: '*' } });
    expect(file.tables.get('_s')?.get(0, 'title')).toBe('line one\r\nline two');
    expect(file.tables.get('_s')?.get(0, 'id')).toBe('7');
  });

  it('says so when the text is not CIF', () => {
    expect(() => readCif('', { want: {} })).toThrow(/empty/);
    expect(() => readCif('<!DOCTYPE html><html><body>404 Not Found</body></html>', { want: {} })).toThrow(/does not look like an mmCIF file/);
    expect(() => readCif('HEADER    CHROMOSOMAL PROTEIN  02-JAN-87   1UBQ', { want: {} })).toThrow(CifSyntaxError);
    expect(() => readCif('data_x\n_s.title\n;never closed\n', { want: { _s: '*' } })).toThrow(/stops in the middle/);
  });
});
