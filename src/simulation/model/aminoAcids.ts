/**
 * Reference tables about amino acids, used when reading structure files.
 * Farrel: you do not need to open this folder.
 */

const BACKBONE = ['N', 'CA', 'C', 'O'] as const;

/** Heavy (non-hydrogen) side-chain atoms of the 20 standard amino acids. */
const SIDE_CHAINS: Readonly<Record<string, readonly string[]>> = {
  ALA: ['CB'],
  ARG: ['CB', 'CG', 'CD', 'NE', 'CZ', 'NH1', 'NH2'],
  ASN: ['CB', 'CG', 'OD1', 'ND2'],
  ASP: ['CB', 'CG', 'OD1', 'OD2'],
  CYS: ['CB', 'SG'],
  GLN: ['CB', 'CG', 'CD', 'OE1', 'NE2'],
  GLU: ['CB', 'CG', 'CD', 'OE1', 'OE2'],
  GLY: [],
  HIS: ['CB', 'CG', 'ND1', 'CD2', 'CE1', 'NE2'],
  ILE: ['CB', 'CG1', 'CG2', 'CD1'],
  LEU: ['CB', 'CG', 'CD1', 'CD2'],
  LYS: ['CB', 'CG', 'CD', 'CE', 'NZ'],
  MET: ['CB', 'CG', 'SD', 'CE'],
  PHE: ['CB', 'CG', 'CD1', 'CD2', 'CE1', 'CE2', 'CZ'],
  PRO: ['CB', 'CG', 'CD'],
  SER: ['CB', 'OG'],
  THR: ['CB', 'OG1', 'CG2'],
  TRP: ['CB', 'CG', 'CD1', 'CD2', 'NE1', 'CE2', 'CE3', 'CZ2', 'CZ3', 'CH2'],
  TYR: ['CB', 'CG', 'CD1', 'CD2', 'CE1', 'CE2', 'CZ', 'OH'],
  VAL: ['CB', 'CG1', 'CG2'],
};

/** The 20 standard amino acids, three-letter codes. */
export const STANDARD_AMINO_ACIDS: ReadonlySet<string> = new Set(Object.keys(SIDE_CHAINS));

/**
 * Genetically encoded but rare amino acids. The PDB gives them no "parent"
 * residue, so they are kept under their own name without comment.
 */
export const RARE_AMINO_ACIDS: ReadonlySet<string> = new Set(['SEC', 'PYL']);

/**
 * Modified amino acids that appear inside protein chains (usually as HETATM
 * records) and the standard residue each one derives from. Parents were
 * checked against the wwPDB Chemical Component Dictionary
 * (_chem_comp.mon_nstd_parent_comp_id) in December 2026. A MODRES record in
 * the file itself takes precedence over this table.
 */
export const MODIFIED_RESIDUE_PARENT: Readonly<Record<string, string>> = {
  MSE: 'MET', // selenomethionine
  FME: 'MET', // N-formylmethionine
  CXM: 'MET',
  MHO: 'MET', // methionine sulfoxide
  SEP: 'SER', // phosphoserine
  TPO: 'THR', // phosphothreonine
  PTR: 'TYR', // phosphotyrosine
  TYS: 'TYR', // sulfotyrosine
  CSO: 'CYS',
  CME: 'CYS',
  CSD: 'CYS',
  OCS: 'CYS',
  CSS: 'CYS',
  CSX: 'CYS',
  CSW: 'CYS',
  CSP: 'CYS',
  CAS: 'CYS',
  SMC: 'CYS',
  SCY: 'CYS',
  YCM: 'CYS',
  HYP: 'PRO', // hydroxyproline
  PCA: 'GLN', // pyroglutamic acid
  MLY: 'LYS',
  M3L: 'LYS',
  MLZ: 'LYS',
  ALY: 'LYS', // acetyllysine
  KCX: 'LYS', // carboxylated lysine
  LLP: 'LYS', // lysine bound to pyridoxal phosphate
  NLE: 'LEU', // norleucine
  HIC: 'HIS',
  NEP: 'HIS',
  CGU: 'GLU', // gamma-carboxyglutamate
  ABA: 'ALA',
  AIB: 'ALA',
  SAR: 'GLY', // sarcosine
  TRO: 'TRP',
  HTR: 'TRP',
  MEN: 'ASN',
  SNN: 'ASN',
  ASQ: 'ASP',
  PHD: 'ASP',
  BFD: 'ASP',
};

/**
 * Names that molecular-dynamics programs give to protonation variants of
 * standard residues. Same heavy atoms, so they are renamed silently.
 */
export const FORCE_FIELD_ALIASES: Readonly<Record<string, string>> = {
  HID: 'HIS',
  HIE: 'HIS',
  HIP: 'HIS',
  HSD: 'HIS',
  HSE: 'HIS',
  HSP: 'HIS',
  CYX: 'CYS',
  CYM: 'CYS',
  ASH: 'ASP',
  GLH: 'GLU',
  LYN: 'LYS',
};

/** Residue names used for water. */
export const WATER_NAMES: ReadonlySet<string> = new Set(['HOH', 'WAT', 'DOD', 'H2O', 'D2O', 'TIP', 'TIP3', 'SOL']);

/** Residue names used for DNA and RNA nucleotides. */
export const NUCLEOTIDE_NAMES: ReadonlySet<string> = new Set([
  'A', 'C', 'G', 'U', 'T', 'I', 'N',
  'DA', 'DC', 'DG', 'DT', 'DU', 'DI', 'DN',
]);

/**
 * Heavy atoms a complete standard residue should have (the C-terminal OXT is
 * not included). Returns null for residues that are not one of the 20.
 */
export function expectedHeavyAtoms(resName: string): readonly string[] | null {
  const side = SIDE_CHAINS[resName];
  if (side === undefined) return null;
  return [...BACKBONE, ...side];
}
