/**
 * The error every structure-file reader here throws (parsePdb, parseMmcif).
 * In a file of its own so that code which only needs to recognise the error
 * does not load a reader with it.
 * Farrel: you do not need to open this folder.
 */

/** Thrown when a structure file cannot be read. The message is written for non-programmers. */
export class StructureParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StructureParseError';
  }
}
