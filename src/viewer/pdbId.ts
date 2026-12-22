/**
 * pdbId.ts: what counts as a Protein Data Bank id, and the addresses that go with one.
 * Farrel: you do not need to open this folder.
 *
 * A PDB id is 4 characters: a digit, then three letters or digits ("1UBQ").
 * Upper and lower case mean the same. The Protein Data Bank is introducing a
 * longer form, "pdb_" followed by 8 characters ("pdb_00001ubq" is 1UBQ); the
 * long form of an ordinary id is turned into the short one, and a long id that
 * has no short form is passed on as it is.
 */

export interface PdbEntryRef {
  /** The id as it is shown and compared: "1UBQ", or "pdb_1234abcd" for an id with no short form. */
  id: string;
  /** Where the structure file is. */
  fileUrl: string;
  /** The entry's page at the Protein Data Bank, for a link. */
  pageUrl: string;
}

const SHORT = /^[0-9][A-Z0-9]{3}$/;
const LONG = /^PDB_([0-9A-Z]{8})$/;

/** "1ubq " -> the entry 1UBQ. Anything that cannot be a PDB id -> null. */
export function parsePdbId(raw: string | null | undefined): PdbEntryRef | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim().toUpperCase();
  let id: string | null = null;
  if (SHORT.test(text)) {
    id = text;
  } else {
    const long = LONG.exec(text);
    if (long) {
      const eight = long[1];
      if (eight.startsWith('0000')) {
        const short = eight.slice(4);
        if (SHORT.test(short)) id = short;
      } else {
        id = `pdb_${eight.toLowerCase()}`;
      }
    }
  }
  if (id === null) return null;
  return { id, fileUrl: `https://files.rcsb.org/download/${id}.cif`, pageUrl: `https://www.rcsb.org/structure/${id}` };
}

/** "1ubq.cif", "1UBQ.pdb.gz": a structure file named after its entry. */
const FILE_NAME = /^(.+?)\.(?:cif|bcif|pdb|ent|xml)(?:\.gz)?$/i;
/** The sites of the Protein Data Bank and its partners, as they appear in an address. */
const PDB_SITE = /(?:^|[/.@])(?:rcsb\.org|wwpdb\.org|pdbj\.org|pdbe\.org|ebi\.ac\.uk\/pdbe)(?:[/:?#]|$)/i;

/**
 * What a person typed or pasted, read generously: a PDB id as parsePdbId()
 * takes it, or an id inside something that is clearly about one entry:
 *   - the address of the entry's page or file at the Protein Data Bank
 *     ("https://www.rcsb.org/structure/1UBQ", "files.rcsb.org/download/1ubq.cif")
 *   - a file name ("1ubq.cif")
 * Anything else -> null. Use this where people type (the id field, an address
 * someone wrote by hand); use parsePdbId() where an id is expected.
 */
export function pickPdbId(raw: string | null | undefined): PdbEntryRef | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  const direct = parsePdbId(text);
  if (direct) return direct;
  if (text.length > 300) return null;
  const file = FILE_NAME.exec(text);
  if (file && !/[/\s]/.test(file[1])) return parsePdbId(file[1]);
  if (!PDB_SITE.test(text)) return null;
  // An address at a PDB site: its last part that is an id ("…/structure/1UBQ", "…/3d-view/1UBQ/1", "…/download/1UBQ.cif").
  const parts = text.split(/[/?#=&\s]+/).reverse();
  for (const part of parts) {
    const entry = parsePdbId(FILE_NAME.exec(part)?.[1] ?? part);
    if (entry) return entry;
  }
  return null;
}

/** Could this be a PDB id? */
export function isValidPdbId(raw: string | null | undefined): boolean {
  return parsePdbId(raw) !== null;
}
