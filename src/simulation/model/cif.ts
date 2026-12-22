/**
 * A small reader for the CIF text format (the format of mmCIF files from the
 * Protein Data Bank). It only splits the text into its tables; what the tables
 * mean is decided in parseMmcif.ts.
 *
 * A CIF file is a list of named values. Names look like "_category.item".
 * A category either has one row, written as name/value pairs, or many rows,
 * written as "loop_", the column names, and then the values one after another.
 * Values are separated by spaces or line breaks; a value with spaces in it is
 * put in quotes or between two lines that start with a semicolon.
 *
 * No dependencies. Pure TypeScript: runs in the browser, in a Web Worker and
 * in Node. Farrel: you do not need to open this folder.
 */

/** One category of the file, e.g. "_struct" or "_atom_site". */
export interface CifTable {
  /** Category name with the leading underscore, lower case, e.g. "_atom_site". */
  name: string;
  /** Item names without the category, lower case, e.g. "label_atom_id". */
  columns: string[];
  rowCount: number;
  /**
   * The value in a row. "" when the file has "." or "?" there (not applicable /
   * unknown), when the column is not in the file, or when the row does not exist.
   */
  get(row: number, column: string): string;
  /** Does the file have this column? */
  has(column: string): boolean;
}

export interface ReadCifOptions {
  /**
   * Which categories to keep, with the columns wanted from each (lower case,
   * without the category name) or '*' for every column. Everything else is
   * skipped without being copied, which is what keeps a 30 MB file fast.
   */
  want: Readonly<Record<string, readonly string[] | '*'>>;
  /**
   * Called before each row of a wanted category is stored, with a function
   * that gives the row's value in any of the wanted columns. Return false to
   * leave the row out (it still counts in `rowsSeen`), or 'stop' to leave it
   * out and stop reading the file altogether.
   */
  keepRow?: (category: string, value: (column: string) => string) => boolean | 'stop';
  /** Stop reading as soon as every wanted category has been read completely. */
  stopWhenFound?: boolean;
}

export interface CifFile {
  /** The name after "data_" on the first line of content, e.g. "1UBQ". "" if the text has no data block. */
  blockName: string;
  /** The wanted categories that are in the file, by name (lower case, with underscore). */
  tables: Map<string, CifTable>;
  /** How many rows each wanted category has in the file, counting rows that keepRow() turned down. */
  rowsSeen: Map<string, number>;
  /**
   * The wanted categories whose table stops in the middle of a row because the
   * text ends there: the file was not saved or downloaded to its end. Their
   * complete rows are in `tables`; whoever needs the whole table (the atoms of
   * a structure) must look here.
   */
  cutOff: Set<string>;
}

/** Thrown when the text is not CIF at all, or stops in the middle of a value. */
export class CifSyntaxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CifSyntaxError';
  }
}

/* ------------------------------------------------------------- tokenizer */

const TAB = 9;
const LF = 10;
const CR = 13;
const SPACE = 32;
const DQUOTE = 34;
const HASH = 35;
const SQUOTE = 39;
const DOT = 46;
const SEMICOLON = 59;
const QUESTION = 63;
const UNDERSCORE = 95;

function isSpace(c: number): boolean {
  return c === SPACE || c === LF || c === CR || c === TAB;
}

/** What kind of thing the tokenizer is standing on. */
type Kind = 0 | 1 | 2;
const Kind = {
  End: 0,
  /** A plain word: a value, a name (starts with "_") or a keyword (loop_, data_...). */
  Word: 1,
  /** A value in quotes or between semicolon lines: never a name or a keyword. */
  Quoted: 2,
} as const;

/**
 * Walks through the text one value at a time. After next(), `kind` says what
 * was found and [start, end) is where its text is (without the quotes).
 */
class Tokenizer {
  kind: Kind = Kind.End;
  start = 0;
  end = 0;
  private pos = 0;
  private readonly text: string;
  private readonly length: number;

  constructor(text: string) {
    this.text = text;
    this.length = text.length;
  }

  next(): void {
    const { text, length } = this;
    let p = this.pos;
    // Skip spaces, line breaks and comments.
    for (;;) {
      while (p < length && isSpace(text.charCodeAt(p))) p++;
      if (p < length && text.charCodeAt(p) === HASH) {
        while (p < length && text.charCodeAt(p) !== LF && text.charCodeAt(p) !== CR) p++;
        continue;
      }
      break;
    }
    if (p >= length) {
      this.kind = Kind.End;
      this.start = this.end = this.pos = length;
      return;
    }
    const c = text.charCodeAt(p);
    const atLineStart = p === 0 || text.charCodeAt(p - 1) === LF || text.charCodeAt(p - 1) === CR;

    if (c === SEMICOLON && atLineStart) {
      // A block of text: everything up to the next line that starts with a semicolon.
      const from = p + 1;
      let q = from;
      for (;;) {
        const lineEnd = text.indexOf('\n', q);
        if (lineEnd === -1) throw new CifSyntaxError('The file stops in the middle of a block of text.');
        q = lineEnd + 1;
        if (q < length && text.charCodeAt(q) === SEMICOLON) {
          this.kind = Kind.Quoted;
          this.start = from;
          this.end = lineEnd > from && text.charCodeAt(lineEnd - 1) === CR ? lineEnd - 1 : lineEnd;
          this.pos = q + 1;
          return;
        }
        if (q >= length) throw new CifSyntaxError('The file stops in the middle of a block of text.');
      }
    }

    if (c === SQUOTE || c === DQUOTE) {
      // A quoted value ends at the same quote character followed by a space (or the end of the file).
      let q = p + 1;
      for (;;) {
        while (q < length && text.charCodeAt(q) !== c && text.charCodeAt(q) !== LF) q++;
        if (q >= length || text.charCodeAt(q) === LF) throw new CifSyntaxError('A quoted value is not closed on its line.');
        if (q + 1 >= length || isSpace(text.charCodeAt(q + 1))) break;
        q++;
      }
      this.kind = Kind.Quoted;
      this.start = p + 1;
      this.end = q;
      this.pos = q + 1;
      return;
    }

    let q = p + 1;
    while (q < length && !isSpace(text.charCodeAt(q))) q++;
    this.kind = Kind.Word;
    this.start = p;
    this.end = q;
    this.pos = q;
  }

  /** The text of the value the tokenizer is on; "" for "." and "?". */
  value(): string {
    const { text, start, end } = this;
    if (this.kind === Kind.Word && end - start === 1) {
      const c = text.charCodeAt(start);
      if (c === DOT || c === QUESTION) return '';
    }
    return text.substring(start, end);
  }

  /** Is this a name ("_category.item")? */
  isName(): boolean {
    return this.kind === Kind.Word && this.text.charCodeAt(this.start) === UNDERSCORE;
  }

  /** Does this plain word start with `prefix` (lower case), whatever its own case? */
  startsWith(prefix: string): boolean {
    if (this.kind !== Kind.Word || this.end - this.start < prefix.length) return false;
    for (let i = 0; i < prefix.length; i++) {
      let c = this.text.charCodeAt(this.start + i);
      if (c >= 65 && c <= 90) c += 32; // A-Z -> a-z
      if (c !== prefix.charCodeAt(i)) return false;
    }
    return true;
  }

  /** Is this plain word exactly `word` (lower case), whatever its own case? */
  is(word: string): boolean {
    return this.end - this.start === word.length && this.startsWith(word);
  }

  /** A word that cannot be a value: a name, or one of loop_, data_, save_, global_, stop_. */
  endsValues(): boolean {
    if (this.kind !== Kind.Word) return this.kind === Kind.End;
    return this.isName() || this.is('loop_') || this.startsWith('data_') || this.startsWith('save_') || this.is('global_') || this.is('stop_');
  }

  raw(): string {
    return this.text.substring(this.start, this.end);
  }
}

/* ----------------------------------------------------------------- tables */

function splitName(name: string): { category: string; item: string } {
  const lower = name.toLowerCase();
  const dot = lower.indexOf('.');
  return dot === -1 ? { category: lower, item: '' } : { category: lower.substring(0, dot), item: lower.substring(dot + 1) };
}

class Table implements CifTable {
  readonly name: string;
  readonly columns: string[];
  rowCount = 0;
  /** One array per kept column, in the order of `kept`. */
  private readonly data: string[][];
  private readonly index = new Map<string, number>();

  constructor(name: string, columns: string[], kept: string[]) {
    this.name = name;
    this.columns = columns;
    this.data = kept.map(() => []);
    kept.forEach((column, i) => this.index.set(column, i));
  }

  get(row: number, column: string): string {
    const i = this.index.get(column);
    return i === undefined ? '' : (this.data[i][row] ?? '');
  }

  has(column: string): boolean {
    return this.columns.includes(column);
  }

  /** The position of a kept column in a row handed to push(), or -1. */
  slot(column: string): number {
    return this.index.get(column) ?? -1;
  }

  push(row: readonly string[]): void {
    for (let i = 0; i < this.data.length; i++) this.data[i].push(row[i]);
    this.rowCount++;
  }
}

/**
 * Reads the first data block of a CIF text and returns the wanted categories.
 * Throws a CifSyntaxError if the text is not CIF or is cut off inside a value.
 * A file that is cut off between values gives the rows that are complete, and
 * names the table that lost a row in `cutOff`.
 */
export function readCif(text: string, options: ReadCifOptions): CifFile {
  const t = new Tokenizer(text);
  const tables = new Map<string, CifTable>();
  const rowsSeen = new Map<string, number>();
  const cutOff = new Set<string>();
  const wantedNames = Object.keys(options.want);
  let blockName = '';
  let sawBlock = false;
  let stopped = false;

  /** The pair-style category being collected (name/value pairs), if it is wanted. */
  let pairs: { category: string; columns: string[]; values: string[] } | null = null;
  const done = new Set<string>();

  const finish = (category: string): void => {
    done.add(category);
  };

  const store = (category: string, columns: string[], rows: () => readonly string[] | null, wantedColumns: readonly string[] | '*'): void => {
    const kept = wantedColumns === '*' ? columns : columns.filter((c) => wantedColumns.includes(c));
    const table = new Table(category, columns, kept);
    const slots = kept.map((c) => columns.indexOf(c));
    const picked: string[] = new Array<string>(kept.length);
    let current: readonly string[] | null = null;
    const lookup = (column: string): string => {
      const at = columns.indexOf(column);
      return at === -1 || current === null ? '' : current[at];
    };
    let seen = 0;
    for (current = rows(); current !== null; current = rows()) {
      seen++;
      const verdict = options.keepRow ? options.keepRow(category, lookup) : true;
      if (verdict === 'stop') {
        stopped = true;
        break;
      }
      if (verdict === false) continue;
      for (let i = 0; i < slots.length; i++) picked[i] = current[slots[i]];
      table.push(picked);
    }
    tables.set(category, table);
    rowsSeen.set(category, seen);
    finish(category);
  };

  const flushPairs = (): void => {
    if (pairs === null) return;
    const { category, columns, values } = pairs;
    pairs = null;
    let given = false;
    store(
      category,
      columns,
      () => {
        if (given) return null;
        given = true;
        return values;
      },
      options.want[category],
    );
  };

  const allFound = (): boolean => options.stopWhenFound === true && wantedNames.every((name) => done.has(name));

  t.next();
  while (t.kind !== Kind.End && !stopped) {
    if (t.kind === Kind.Quoted) {
      // A value with no name in front of it.
      if (!sawBlock) throw new CifSyntaxError('This does not look like an mmCIF file: it does not start with "data_".');
      t.next();
      continue;
    }
    if (t.startsWith('data_')) {
      flushPairs();
      if (sawBlock) break; // Only the first block is read.
      sawBlock = true;
      blockName = t.raw().substring(5);
      t.next();
      continue;
    }
    if (!sawBlock) throw new CifSyntaxError('This does not look like an mmCIF file: it does not start with "data_".');

    if (t.is('loop_')) {
      flushPairs();
      if (allFound()) break;
      t.next();
      const names: string[] = [];
      let category = '';
      while (t.isName()) {
        const { category: c, item } = splitName(t.raw());
        if (names.length === 0) category = c;
        names.push(item);
        t.next();
      }
      if (names.length === 0) continue;
      const wanted = options.want[category];
      if (wanted === undefined) {
        // Not wanted: walk over its values without copying anything.
        while (!t.endsValues()) t.next();
        continue;
      }
      // Copy only the columns that are wanted: an atom table has 21 of them and hundreds of thousands of rows.
      const width = names.length;
      const row: string[] = new Array<string>(width).fill('');
      const copy = new Uint8Array(width);
      for (let i = 0; i < width; i++) copy[i] = wanted === '*' || wanted.includes(names[i]) ? 1 : 0;
      store(
        category,
        names,
        () => {
          for (let i = 0; i < width; i++) {
            if (t.endsValues()) {
              // End of the loop. In the middle of a row at the very end of the text: the file is cut off there.
              if (i > 0 && t.kind === Kind.End) cutOff.add(category);
              return null;
            }
            row[i] = copy[i] === 1 ? t.value() : '';
            t.next();
          }
          return row;
        },
        wanted,
      );
      // After a 'stop' the loop was not walked to its end; nothing more is read anyway.
      continue;
    }

    if (t.isName()) {
      const { category, item } = splitName(t.raw());
      if (pairs !== null && pairs.category !== category) flushPairs();
      if (pairs === null && allFound()) break;
      t.next();
      if (t.endsValues()) continue; // A name without a value: treat as unknown.
      if (options.want[category] !== undefined) {
        pairs ??= { category, columns: [], values: [] };
        pairs.columns.push(item);
        pairs.values.push(t.value());
      }
      t.next();
      continue;
    }

    // save_ frames, global_, stop_ or a stray value: nothing in PDB files uses them.
    flushPairs();
    t.next();
  }
  if (!stopped) flushPairs();
  if (!sawBlock) {
    throw new CifSyntaxError(text.trim() === '' ? 'The file is empty.' : 'This does not look like an mmCIF file: it does not start with "data_".');
  }
  return { blockName, tables, rowsSeen, cutOff };
}
