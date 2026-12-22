/**
 * Small helpers for the tests in this folder: they write PDB-format lines
 * with every field in its proper column, and make toy residues.
 * Not used by the site itself.
 */
import type { ResidueInput } from '../types';

export interface AtomLineSpec {
  het?: boolean;
  serial?: number;
  /** Atom name, e.g. "CA". */
  name: string;
  altLoc?: string;
  resName: string;
  chain?: string;
  resSeq: number;
  iCode?: string;
  x: number;
  y: number;
  z: number;
  occupancy?: number;
  /** Element symbol; pass "" to leave the element columns blank (old files). Default: first letter of the name. */
  element?: string;
  /** Write the atom-name columns exactly as given (4 characters) instead of the usual placement. */
  rawName?: string;
}

let nextSerial = 1;

/** One ATOM or HETATM line with every field in its PDB column. */
export function atomLine(spec: AtomLineSpec): string {
  const element = spec.element ?? spec.name.replace(/[^A-Za-z]/g, '')[0].toUpperCase();
  const nameField =
    spec.rawName ?? (spec.name.length >= 4 || element.length === 2 ? spec.name.padEnd(4, ' ') : (' ' + spec.name).padEnd(4, ' '));
  const serial = spec.serial ?? nextSerial++;
  const num = (v: number, width: number, digits: number): string => v.toFixed(digits).padStart(width, ' ');
  return (
    (spec.het ? 'HETATM' : 'ATOM  ') +
    String(serial).padStart(5, ' ') +
    ' ' +
    nameField +
    (spec.altLoc ?? ' ') +
    spec.resName.padStart(3, ' ') +
    ' ' +
    (spec.chain ?? 'A') +
    String(spec.resSeq).padStart(4, ' ') +
    (spec.iCode ?? ' ') +
    '   ' +
    num(spec.x, 8, 3) +
    num(spec.y, 8, 3) +
    num(spec.z, 8, 3) +
    num(spec.occupancy ?? 1, 6, 2) +
    num(20, 6, 2) +
    '          ' +
    element.padStart(2, ' ')
  );
}

/** The N, CA, C, O lines of one residue, laid out near (x, y, z). */
export function backboneLines(
  resName: string,
  resSeq: number,
  x: number,
  y: number,
  z: number,
  extra: Partial<AtomLineSpec> = {},
): string[] {
  return [
    atomLine({ name: 'N', resName, resSeq, x: x - 1.2, y, z, ...extra }),
    atomLine({ name: 'CA', resName, resSeq, x, y, z, ...extra }),
    atomLine({ name: 'C', resName, resSeq, x: x + 1.2, y, z, ...extra }),
    atomLine({ name: 'O', resName, resSeq, x: x + 1.2, y: y + 1.2, z, ...extra }),
  ];
}

/** A toy residue with a C-alpha at the given position and optional extra atoms. */
export function toyResidue(
  index: number,
  ca: [number, number, number],
  extra: { name: string; element: string; at: [number, number, number] }[] = [],
  name = 'ALA',
): ResidueInput {
  return {
    name,
    resSeq: index + 1,
    iCode: '',
    atoms: [
      { name: 'CA', element: 'C', x: ca[0], y: ca[1], z: ca[2] },
      ...extra.map((e) => ({ name: e.name, element: e.element, x: e.at[0], y: e.at[1], z: e.at[2] })),
    ],
  };
}

/**
 * A 12-residue "U": residues 0-5 run along +x, residues 6-11 run back along
 * -x one row up, neighbours 3.8 Å apart everywhere. Facing residues (i, 11-i)
 * are 3.8 Å apart; everything else is at least 5.37 Å apart.
 */
export function toyHairpin(): ResidueInput[] {
  const out: ResidueInput[] = [];
  for (let i = 0; i < 6; i++) out.push(toyResidue(i, [3.8 * i, 0, 0]));
  for (let i = 6; i < 12; i++) out.push(toyResidue(i, [3.8 * (11 - i), 3.8, 0]));
  return out;
}

/** C-alpha positions of an ideal right-handed alpha helix (flat array). Pass handedness -1 for the mirror image. */
export function idealHelix(n: number, handedness: 1 | -1 = 1): number[] {
  const out: number[] = [];
  const radius = 2.3;
  const risePerResidue = 1.5;
  const turn = (100 * Math.PI) / 180;
  for (let i = 0; i < n; i++) {
    out.push(radius * Math.cos(turn * i), handedness * radius * Math.sin(turn * i), risePerResidue * i);
  }
  return out;
}
