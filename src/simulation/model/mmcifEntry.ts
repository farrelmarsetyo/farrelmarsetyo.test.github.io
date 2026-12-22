/**
 * The small part of the mmCIF reader that the molecule viewer needs as soon as
 * a file has arrived: the entry's id and title, without reading the atoms.
 * Kept apart from parseMmcif.ts so that showing a title does not load the code
 * that builds folding models.
 *
 * Pure TypeScript: runs in the browser, in a Web Worker and in Node.
 * Farrel: you do not need to open this folder.
 */
import { CifSyntaxError, readCif } from './cif';
import { StructureParseError } from './structureErrors';

/** Thrown when the text cannot be read as an mmCIF structure file. The message is written for non-programmers. */
export class MmcifParseError extends StructureParseError {
  constructor(message: string) {
    super(message);
    this.name = 'MmcifParseError';
  }
}

/** Text values may run over several lines in the file: make one line of them. */
export function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Runs a piece of reading and turns the CIF reader's own error into an MmcifParseError. */
export function wrapSyntax<T>(read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (error instanceof CifSyntaxError) throw new MmcifParseError(error.message);
    throw error;
  }
}

/**
 * The id and title of the entry, without reading the atoms. For showing "what
 * is this" as soon as a file has arrived. Both are "" if the file has none.
 * Throws an MmcifParseError if the text is not an mmCIF file at all.
 */
export function readMmcifEntry(text: string): { id: string; title: string } {
  const file = wrapSyntax(() => readCif(text, { want: { _entry: ['id'], _struct: ['title'] }, stopWhenFound: true }));
  const id = file.tables.get('_entry')?.get(0, 'id') || file.blockName;
  return { id: id.toUpperCase(), title: oneLine(file.tables.get('_struct')?.get(0, 'title') ?? '') };
}
