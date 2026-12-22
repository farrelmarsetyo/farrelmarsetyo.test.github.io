/**
 * Turns the heavy atoms of one protein chain into a C-alpha structure-based
 * (Gō) model: one bead per residue, plus the list of native contacts.
 *
 * Pure TypeScript: runs in the browser, in a Web Worker and in Node.
 * Farrel: you do not need to open this folder.
 */
import type { Calibration, GoModel, ModelSource, ResidueInput } from '../types';

/* -------------------------------------------------------------- constants */

/** Two residues are in native contact if any of their heavy atoms are within this distance (Å). */
export const CONTACT_CUTOFF = 4.5;
/** Contacts are only counted between residues at least this far apart along the chain. */
export const MIN_SEQUENCE_SEPARATION = 4;
/** Fewer residues than this cannot make a meaningful folding model. */
export const MIN_RESIDUES = 10;
/** Largest chain the "Fold this one" button accepts. */
export const MAX_FOLDABLE_RESIDUES = 120;
/**
 * Consecutive C-alpha atoms sit about 3.8 Å apart (about 2.9-3.0 Å across a
 * cis peptide bond, which is rare but real). Anything outside this range
 * means residues are missing or the file is damaged.
 */
export const MIN_CA_CA = 2.8;
export const MAX_CA_CA = 4.2;

/* ----------------------------------------------------------------- errors */

export type GoModelErrorCode =
  | 'TOO_FEW_RESIDUES'
  | 'TOO_MANY_RESIDUES'
  | 'MISSING_CA'
  | 'CHAIN_BREAK'
  | 'NO_CONTACTS'
  | 'BAD_COORDINATES'
  | 'MULTIPLE_CHAINS'
  | 'NO_PROTEIN';

/** Thrown when a chain cannot be made into a model. The message is written for non-programmers. */
export class GoModelError extends Error {
  readonly code: GoModelErrorCode;
  constructor(code: GoModelErrorCode, message: string) {
    super(message);
    this.name = 'GoModelError';
    this.code = code;
  }
}

/* ------------------------------------------------------------------ types */

export interface GoModelMeta {
  /** Short id, normally the PDB id in upper case. */
  id: string;
  /** Human name, e.g. "Villin headpiece". */
  name: string;
  source: ModelSource;
  /** Calibrated numbers if known; otherwise estimateCalibration() fills in placeholders. */
  calibration?: Calibration;
}

export interface FoldableCheck {
  ok: boolean;
  /** Plain-language reason, present when ok is false. */
  reason?: string;
  /**
   * Which rule said no, present when ok is false, so the interface can use its
   * own words (my-site/wording.yml) instead of `reason`.
   */
  code?: GoModelErrorCode;
  /**
   * For a CHAIN_BREAK where residues are missing: the residue numbers on either
   * side of the hole (the last one before it and the first one after it), so
   * the interface can say "residues 23 to 27 are missing".
   */
  gap?: ChainGap;
}

/** A hole in a chain: `after` is the number of the last residue before it, `before` the first one after it. */
export interface ChainGap {
  after: number;
  before: number;
}

/* ---------------------------------------------------------------- helpers */

function residueLabel(r: ResidueInput): string {
  return `Residue ${r.resSeq}${r.iCode} (${r.name})`;
}

function isHydrogen(element: string): boolean {
  const e = element.toUpperCase();
  return e === 'H' || e === 'D' || e === 'T';
}

function findCa(r: ResidueInput): { x: number; y: number; z: number } | null {
  for (const a of r.atoms) {
    if (a.name === 'CA' && a.element.toUpperCase() === 'C') return a;
  }
  return null;
}

/**
 * Residues at the two ends of a chain whose C-alpha atom is not in the file.
 * Crystal structures often end in a residue of which only a few atoms could
 * be seen (1TEN starts with an arginine that has no C-alpha). Such a residue
 * cannot be a bead, and nothing is attached beyond it, so the chain simply
 * starts (or ends) at the first residue that can be traced. A residue without
 * a C-alpha INSIDE the chain is another matter: that is a hole, and it is
 * reported (MISSING_CA), never skipped.
 */
export function trimUntracedEnds(residues: ResidueInput[]): { residues: ResidueInput[]; start: ResidueInput[]; end: ResidueInput[] } {
  let from = 0;
  let to = residues.length;
  while (from < to && findCa(residues[from]) === null) from++;
  while (to > from && findCa(residues[to - 1]) === null) to--;
  if (from === 0 && to === residues.length) return { residues, start: [], end: [] };
  // Nothing in the chain can be traced: left as it is, so the message names the first residue.
  if (from === to) return { residues, start: [], end: [] };
  return { residues: residues.slice(from, to), start: residues.slice(0, from), end: residues.slice(to) };
}

/** One sentence for the model's notes about the ends that were left out; '' if none were. */
export function describeTrimmedEnds(trimmed: { start: ResidueInput[]; end: ResidueInput[] }): string {
  const left = [...trimmed.start, ...trimmed.end];
  if (left.length === 0) return '';
  const names = left.map((r) => `${r.name} ${r.resSeq}${r.iCode}`).join(', ');
  return left.length === 1
    ? `The residue ${names} at the end of the chain has no C-alpha atom in the file, so the model leaves it out.`
    : `${left.length} residues at the ends of the chain (${names}) have no C-alpha atom in the file, so the model leaves them out.`;
}

interface ChainProblem {
  code: GoModelErrorCode;
  message: string;
  gap?: ChainGap;
}

/** Checks that the residues form one unbroken chain that can be traced through its C-alpha atoms. */
function findChainProblem(residues: ResidueInput[]): ChainProblem | null {
  if (residues.length < MIN_RESIDUES) {
    return {
      code: 'TOO_FEW_RESIDUES',
      message:
        residues.length === 0
          ? 'No protein residues were found.'
          : `This chain has only ${residues.length} residue${residues.length === 1 ? '' : 's'}. ` +
            `At least ${MIN_RESIDUES} are needed to make a folding model.`,
    };
  }
  let prev: { x: number; y: number; z: number } | null = null;
  for (let i = 0; i < residues.length; i++) {
    const r = residues[i];
    const ca = findCa(r);
    if (ca === null) {
      return {
        code: 'MISSING_CA',
        message: `${residueLabel(r)} has no C-alpha atom, so the chain cannot be traced through it.`,
      };
    }
    for (const a of r.atoms) {
      if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(a.z)) {
        return {
          code: 'BAD_COORDINATES',
          message: `${residueLabel(r)} has an atom (${a.name}) whose position is not a number.`,
        };
      }
    }
    if (prev !== null) {
      const d = Math.hypot(ca.x - prev.x, ca.y - prev.y, ca.z - prev.z);
      if (d > MAX_CA_CA) {
        const before = residues[i - 1];
        return {
          code: 'CHAIN_BREAK',
          message:
            `There is a gap in the chain between residue ${before.resSeq}${before.iCode} (${before.name}) and ` +
            `residue ${r.resSeq}${r.iCode} (${r.name}): their C-alpha atoms are ${d.toFixed(1)} Å apart, ` +
            `but neighbours should be about 3.8 Å apart. Some residues are probably missing from the file.`,
          gap: { after: before.resSeq, before: r.resSeq },
        };
      }
      if (d < MIN_CA_CA) {
        const before = residues[i - 1];
        return {
          code: 'CHAIN_BREAK',
          message:
            `Residue ${before.resSeq}${before.iCode} (${before.name}) and residue ${r.resSeq}${r.iCode} (${r.name}) ` +
            `are only ${d.toFixed(1)} Å apart at their C-alpha atoms, but neighbours should be about 3.8 Å apart. ` +
            `The file may be damaged or list the same residue twice.`,
        };
      }
    }
    prev = ca;
  }
  return null;
}

/**
 * Can this chain be folded on the site? One unbroken protein chain of at
 * most 120 residues. Gates the "Fold this one" button.
 */
export function checkFoldable(all: ResidueInput[]): FoldableCheck {
  // The same residues buildGoModel() will use: ends that cannot be traced are not part of the model.
  const { residues } = trimUntracedEnds(all);
  if (residues.length > MAX_FOLDABLE_RESIDUES) {
    return {
      ok: false,
      code: 'TOO_MANY_RESIDUES',
      reason:
        `This chain has ${residues.length} residues. Only chains of up to ${MAX_FOLDABLE_RESIDUES} residues ` +
        `can be folded here, because larger ones are too slow to simulate in a browser.`,
    };
  }
  const problem = findChainProblem(residues);
  if (problem !== null) {
    const no: FoldableCheck = { ok: false, code: problem.code, reason: problem.message };
    if (problem.gap !== undefined) no.gap = problem.gap;
    return no;
  }
  if (computeContacts(residues).length === 0) {
    return { ok: false, code: 'NO_CONTACTS', reason: NO_CONTACTS_MESSAGE };
  }
  return { ok: true };
}

/**
 * The same check for a whole file: exactly one protein chain, and that chain
 * passes checkFoldable().
 */
export function checkFoldableChains(chains: { id: string; residues: ResidueInput[] }[]): FoldableCheck {
  const protein = chains.filter((c) => c.residues.length > 0);
  if (protein.length === 0) return { ok: false, code: 'NO_PROTEIN', reason: 'No protein chain was found in this file.' };
  if (protein.length > 1) {
    return {
      ok: false,
      code: 'MULTIPLE_CHAINS',
      reason:
        `This file contains ${protein.length} protein chains (${protein.map((c) => c.id).join(', ')}). ` +
        `Only a single chain can be folded here.`,
    };
  }
  return checkFoldable(protein[0].residues);
}

const NO_CONTACTS_MESSAGE =
  'No two residues that are far apart along the chain touch each other in this structure, ' +
  'so there is nothing to hold a fold together. It may be a straight or disordered fragment.';

/* --------------------------------------------------------------- contacts */

/**
 * Native contacts: residue pairs (i, j) with j - i >= 4 that have ANY pair of
 * heavy atoms within 4.5 Å of each other (4.5 Å exactly still counts).
 * Returned flat as [i0, j0, i1, j1, ...] with i < j, sorted by i and then j.
 */
export function computeContacts(
  residues: ResidueInput[],
  cutoff: number = CONTACT_CUTOFF,
  minSeparation: number = MIN_SEQUENCE_SEPARATION,
): number[] {
  const n = residues.length;
  // Heavy atoms packed per residue, with a bounding sphere to skip far-apart pairs cheaply.
  const start = new Int32Array(n + 1);
  let total = 0;
  for (let i = 0; i < n; i++) {
    start[i] = total;
    for (const a of residues[i].atoms) if (!isHydrogen(a.element)) total++;
  }
  start[n] = total;
  const xyz = new Float64Array(total * 3);
  const centre = new Float64Array(n * 3);
  const radius = new Float64Array(n);
  let k = 0;
  for (let i = 0; i < n; i++) {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    const first = k;
    for (const a of residues[i].atoms) {
      if (isHydrogen(a.element)) continue;
      xyz[3 * k] = a.x;
      xyz[3 * k + 1] = a.y;
      xyz[3 * k + 2] = a.z;
      cx += a.x;
      cy += a.y;
      cz += a.z;
      k++;
    }
    const count = k - first;
    if (count > 0) {
      cx /= count;
      cy /= count;
      cz /= count;
    }
    centre[3 * i] = cx;
    centre[3 * i + 1] = cy;
    centre[3 * i + 2] = cz;
    let r2 = 0;
    for (let a = first; a < k; a++) {
      const dx = xyz[3 * a] - cx;
      const dy = xyz[3 * a + 1] - cy;
      const dz = xyz[3 * a + 2] - cz;
      r2 = Math.max(r2, dx * dx + dy * dy + dz * dz);
    }
    radius[i] = Math.sqrt(r2);
  }

  const cutoff2 = cutoff * cutoff;
  const contacts: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + minSeparation; j < n; j++) {
      const dcx = centre[3 * i] - centre[3 * j];
      const dcy = centre[3 * i + 1] - centre[3 * j + 1];
      const dcz = centre[3 * i + 2] - centre[3 * j + 2];
      const reach = radius[i] + radius[j] + cutoff + 1e-6;
      if (dcx * dcx + dcy * dcy + dcz * dcz > reach * reach) continue;
      let touching = false;
      for (let a = start[i]; a < start[i + 1] && !touching; a++) {
        const ax = xyz[3 * a];
        const ay = xyz[3 * a + 1];
        const az = xyz[3 * a + 2];
        for (let b = start[j]; b < start[j + 1]; b++) {
          const dx = ax - xyz[3 * b];
          const dy = ay - xyz[3 * b + 1];
          const dz = az - xyz[3 * b + 2];
          if (dx * dx + dy * dy + dz * dz <= cutoff2) {
            touching = true;
            break;
          }
        }
      }
      if (touching) contacts.push(i, j);
    }
  }
  return contacts;
}

/* ---------------------------------------------------- secondary structure */

const DEG = Math.PI / 180;

function dist(ca: ArrayLike<number>, i: number, j: number): number {
  return Math.hypot(ca[3 * i] - ca[3 * j], ca[3 * i + 1] - ca[3 * j + 1], ca[3 * i + 2] - ca[3 * j + 2]);
}

/** Dihedral angle (radians, -π..π) defined by four consecutive C-alpha atoms starting at i. */
function virtualDihedral(ca: ArrayLike<number>, i: number): number {
  const b1x = ca[3 * i + 3] - ca[3 * i];
  const b1y = ca[3 * i + 4] - ca[3 * i + 1];
  const b1z = ca[3 * i + 5] - ca[3 * i + 2];
  const b2x = ca[3 * i + 6] - ca[3 * i + 3];
  const b2y = ca[3 * i + 7] - ca[3 * i + 4];
  const b2z = ca[3 * i + 8] - ca[3 * i + 5];
  const b3x = ca[3 * i + 9] - ca[3 * i + 6];
  const b3y = ca[3 * i + 10] - ca[3 * i + 7];
  const b3z = ca[3 * i + 11] - ca[3 * i + 8];
  const n1x = b1y * b2z - b1z * b2y;
  const n1y = b1z * b2x - b1x * b2z;
  const n1z = b1x * b2y - b1y * b2x;
  const n2x = b2y * b3z - b2z * b3y;
  const n2y = b2z * b3x - b2x * b3z;
  const n2z = b2x * b3y - b2y * b3x;
  const b2len = Math.hypot(b2x, b2y, b2z);
  // IUPAC sign convention: a right-handed twist (as in an alpha helix) is positive.
  const mx = n1y * n2z - n1z * n2y;
  const my = n1z * n2x - n1x * n2z;
  const mz = n1x * n2y - n1y * n2x;
  const x = n1x * n2x + n1y * n2y + n1z * n2z;
  const y = (mx * b2x + my * b2y + mz * b2z) / (b2len === 0 ? 1 : b2len);
  return Math.atan2(y, x);
}

/**
 * Thresholds for estimateSecondaryStructure(). Starting points are textbook
 * values for regular structure seen through C-alpha atoms only (see e.g.
 * Labesse et al., P-SEA, CABIOS 13:291, 1997):
 *   alpha helix: dihedral of 4 consecutive Cα ≈ +50°, d(i,i+2) ≈ 5.4 Å, d(i,i+3) ≈ 5.0 Å
 *   3-10 helix:  dihedral ≈ +75°, d(i,i+3) ≈ 5.9 Å
 *   beta strand: d(i,i+2) ≈ 6.4-6.7 Å, and a partner strand whose Cα atoms lie 4.4-5.5 Å away.
 * The exact cut-offs were then tuned on 17 other small proteins (not the four
 * bundled ones); see estimateSecondaryStructure.test.ts for how well it does.
 */
export interface SsEstimateParams {
  /** Allowed range (degrees) of the dihedral of four consecutive Cα in a helix. */
  helixDihedralMin: number;
  helixDihedralMax: number;
  /** Largest Cα(i)-Cα(i+2) distance in a helix, Å. */
  helixD13Max: number;
  /** Largest Cα(i)-Cα(i+3) distance in a helix, Å. */
  helixD14Max: number;
  /** A helix needs at least this many overlapping helical windows of four residues. */
  helixMinWindows: number;
  /** Residues trimmed from each end of a helical run (the cap residues are not counted as helix). */
  helixTrim: number;
  /** Smallest Cα(i-1)-Cα(i+1) distance for a residue to count as stretched out, Å. */
  strandD13Min: number;
  /** Largest Cα-Cα distance between partner residues on neighbouring strands, Å. */
  strandPairMax: number;
  /** Largest Cα-Cα distance for the next pair along the ladder, Å. */
  strandNeighbourMax: number;
}

export const DEFAULT_SS_PARAMS: Readonly<SsEstimateParams> = {
  helixDihedralMin: 20,
  helixDihedralMax: 90,
  helixD13Max: 6.2,
  helixD14Max: 6.2,
  helixMinWindows: 4,
  helixTrim: 1,
  strandD13Min: 5.8,
  strandPairMax: 5.6,
  strandNeighbourMax: 5.9,
};

/**
 * Estimates secondary structure (H helix, E strand, C other) from C-alpha
 * positions alone. Used only when the file has no HELIX/SHEET records.
 *
 * Helix: several overlapping windows of four residues wound like a helix.
 * Strand: a locally stretched-out residue lying next to another stretched-out
 * residue further along the chain, with their neighbours also side by side
 * (a "ladder"), as in a beta sheet.
 *
 * @param ca flat [x0,y0,z0,x1,...] C-alpha coordinates in Å
 */
export function estimateSecondaryStructure(
  ca: ArrayLike<number>,
  params: Readonly<SsEstimateParams> = DEFAULT_SS_PARAMS,
): string {
  const n = Math.floor(ca.length / 3);
  const ss: string[] = new Array<string>(n).fill('C');
  if (n < 5) return ss.join('');

  /* helices */
  const tauMin = params.helixDihedralMin * DEG;
  const tauMax = params.helixDihedralMax * DEG;
  const helicalWindow = new Uint8Array(n);
  for (let i = 0; i + 3 < n; i++) {
    const tau = virtualDihedral(ca, i);
    if (
      tau >= tauMin &&
      tau <= tauMax &&
      dist(ca, i, i + 2) <= params.helixD13Max &&
      dist(ca, i + 1, i + 3) <= params.helixD13Max &&
      dist(ca, i, i + 3) <= params.helixD14Max
    ) {
      helicalWindow[i] = 1;
    }
  }
  for (let i = 0; i + 3 < n; ) {
    if (helicalWindow[i] === 0) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 + 3 < n && helicalWindow[j + 1] === 1) j++;
    // Windows i..j are helical and cover residues i..j+3.
    if (j - i + 1 >= params.helixMinWindows) {
      // A helix that runs to the very end of the chain has no cap residue to trim there.
      const first = i === 0 ? i : i + params.helixTrim;
      const last = j + 3 === n - 1 ? j + 3 : j + 3 - params.helixTrim;
      for (let k = first; k <= last; k++) ss[k] = 'H';
    }
    i = j + 1;
  }

  /* strands */
  const extended = new Uint8Array(n);
  for (let i = 1; i + 1 < n; i++) {
    if (ss[i] !== 'H' && dist(ca, i - 1, i + 1) >= params.strandD13Min) extended[i] = 1;
  }
  // The two chain ends have no neighbours on one side: they follow the residue next to them.
  extended[0] = ss[0] === 'H' ? 0 : extended[1];
  extended[n - 1] = ss[n - 1] === 'H' ? 0 : extended[n - 2];
  const close = (i: number, j: number, limit: number): boolean =>
    i >= 0 && j >= 0 && i < n && j < n && extended[i] === 1 && extended[j] === 1 && dist(ca, i, j) <= limit;
  const inLadder = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (extended[i] === 0) continue;
    for (let j = i + 3; j < n; j++) {
      if (!close(i, j, params.strandPairMax)) continue;
      // Antiparallel partner pairs run in opposite directions; parallel ones in the same direction.
      const anti =
        (j - 1 - (i + 1) >= 3 && close(i + 1, j - 1, params.strandNeighbourMax)) ||
        close(i - 1, j + 1, params.strandNeighbourMax);
      const para =
        j - i >= 5 &&
        (close(i + 1, j + 1, params.strandNeighbourMax) || close(i - 1, j - 1, params.strandNeighbourMax));
      if (anti || para) {
        inLadder[i] = 1;
        inLadder[j] = 1;
      }
    }
  }
  // Bridge single-residue interruptions (beta bulges), then drop lone residues.
  for (let i = 1; i + 1 < n; i++) {
    if (inLadder[i] === 0 && extended[i] === 1 && inLadder[i - 1] === 1 && inLadder[i + 1] === 1) inLadder[i] = 2;
  }
  for (let i = 0; i < n; i++) {
    if (inLadder[i] === 0) continue;
    const left = i > 0 && inLadder[i - 1] !== 0;
    const right = i + 1 < n && inLadder[i + 1] !== 0;
    if (left || right) ss[i] = 'E';
  }
  return ss.join('');
}

/** Fraction (0..1) of positions at which two secondary-structure strings agree. */
export function secondaryStructureAgreement(a: string, b: string): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let same = 0;
  for (let i = 0; i < a.length; i++) if (a[i] === b[i]) same++;
  return same / a.length;
}

/* ------------------------------------------------------------ calibration */

/**
 * An estimate of the simulation numbers for a protein nobody has measured
 * (a structure a visitor fetched). The bundled proteins do NOT use this: their
 * numbers were found by experiment and live in tools/structures/calibration.json.
 *
 * The estimate is fitted to those four experiments (src/simulation/calibration/,
 * results in its results/ folder):
 *
 *   protein   n   contacts/residue   measured tMelt   this estimate
 *   1L2Y     20         1.00              0.84            0.84
 *   1YRF     35         1.49              0.93            0.91
 *   1PGB     56         2.00              0.985           0.98
 *   1UBQ     76         2.09              1.00            1.00
 *
 *  - tMelt rises with the number of native contacts per residue, roughly
 *    linearly over the range measured: tMelt = 0.69 + 0.147 x contacts/residue,
 *    kept within 0.6 .. 1.15.
 *  - tNative = 0.45 tMelt, less for a protein with few contacts (below).
 *    Measured: mean Q 0.98-0.99 and no unfolding at 0.36-0.51 tMelt for the
 *    four proteins.
 *  - tFold = 0.8 tMelt, less for a protein with few contacts (below). The
 *    bundled proteins use 0.54 (1L2Y), 0.75 (1YRF),
 *    0.86 (1PGB) and 0.85 (1UBQ) tMelt. Colder is faster for the small ones
 *    but leaves more chains almost-but-not-quite folded when they are cooled
 *    (villin: 15 % of runs failed the schedule's check at 0.59 tMelt against
 *    2.5 % at 0.75). The two larger ones have misfolded states that last
 *    millions of steps, and colder is worse: at 0.7 tMelt ubiquitin ended in
 *    one in 14 of 120 runs (5 of 120 at 0.85 tMelt; 4 to 5 % in later, larger
 *    samples), and protein G failed to fold within 2 million steps in up to
 *    10 % of runs at 0.66-0.76 tMelt against 0 of 120 at 0.86 tMelt. For an
 *    unknown protein the safe side is high. What is left is caught by the fold
 *    schedule's check (worker/schedule.ts), which warms or melts such a chain
 *    and folds it again. Warmer than 0.8 was tried for the large ones
 *    (0.85 tMelt, 12 entries of 56 to 107 residues, calibration/README.md): no
 *    more runs folded and the typical fold got up to 1.6 times longer.
 *  - Few contacts (fewer than about 60): both ratios go down with the number
 *    of native contacts C, along the straight line through the two small
 *    bundled proteins, which were measured:
 *        tNative / tMelt = 0.31 + 0.0023 C   (1L2Y, C = 20: 0.357; 1YRF, C = 52: 0.430)
 *        tFold   / tMelt = 0.40 + 0.0070 C   (1L2Y: 0.536; 1YRF: 0.753)
 *    kept within 0.36 .. 0.45 and 0.55 .. 0.80. A chain held together by a
 *    few dozen contacts melts over a wide range of temperature, so at the
 *    same fraction of tMelt it is less folded than a large one: at 0.45 tMelt
 *    the native state of a 20-residue protein averaged only Q 0.97, right at
 *    the limit that counts as folded, and its fold runs kept failing the
 *    check. The rule looks at nothing but C. It was checked on six small
 *    proteins that are not bundled (1E0L 1FME 1PSV 1VII 2JOF 2PDD; with the
 *    two bundled ones 80 of 80 runs native, against 75 of 80 before) in
 *    calibration/foldthisone.ts.
 *  - tUnfold = 1.5 tMelt. Measured: all four unfold (Q < 0.3) within a few
 *    thousand steps at 1.4-1.7 tMelt.
 *  - dt = 0.02 τ and friction = 0.1 /τ are the same for every protein: the
 *    timestep is 3.5 times below the instability of the stiffest bond vibration
 *    and changes no equilibrium average measurably; see calibration/timestep.ts.
 *  - foldSteps (median length of a fold run; sets the playback speed, the
 *    schedule's warm-up and the test budget) grows roughly as n squared: 15 n^2
 *    gives 6,000 / 18,400 / 47,000 / 86,600 steps against a measured 5,800 /
 *    12,000 / 78,000 / 88,000.
 *
 * calibration/heldout.ts and calibration/foldthisone.ts check this estimate on
 * proteins it was not fitted to (31 PDB entries of 20 to 107 residues, helical,
 * sheet and mixed, 27 of them not bundled); the outcome, with the proteins
 * that do not fold reliably, is in calibration/README.md. Two of them (1CRN, 1SHG) are also an
 * automated test, calibration/heldout.test.ts.
 */
export function estimateCalibration(model: Pick<GoModel, 'n' | 'contacts'>): Calibration {
  const n = Math.max(model.n, 1);
  const contactsPerResidue = model.contacts.length / 2 / n;
  const tMelt = Math.min(Math.max(0.69 + 0.147 * contactsPerResidue, 0.6), 1.15);
  const round = (x: number): number => Math.round(x * 1000) / 1000;
  const within = (x: number, low: number, high: number): number => Math.min(Math.max(x, low), high);
  // Few contacts: a broad melting transition, so a lower share of tMelt (see the comment above).
  const contacts = model.contacts.length / 2;
  const nativeShare = within(0.31 + 0.0023 * contacts, 0.36, 0.45);
  const foldShare = within(0.4 + 0.007 * contacts, 0.55, 0.8);
  return {
    dt: 0.02,
    friction: 0.1,
    tNative: round(nativeShare * tMelt),
    tFold: round(foldShare * tMelt),
    tMelt: round(tMelt),
    tUnfold: round(1.5 * tMelt),
    foldSteps: Math.round((15 * n * n) / 100) * 100,
  };
}

/* ------------------------------------------------------------------ build */

/**
 * Builds the Gō model for one protein chain.
 * Throws a GoModelError with a plain-language message if the chain cannot be used.
 */
export function buildGoModel(all: ResidueInput[], meta: GoModelMeta): GoModel {
  const { residues } = trimUntracedEnds(all);
  const problem = findChainProblem(residues);
  if (problem !== null) throw new GoModelError(problem.code, problem.message);

  const n = residues.length;
  const ca = new Float64Array(3 * n);
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    const a = findCa(residues[i]);
    if (a === null) {
      // findChainProblem() has already ruled this out.
      throw new GoModelError('MISSING_CA', `${residueLabel(residues[i])} has no C-alpha atom.`);
    }
    ca[3 * i] = a.x;
    ca[3 * i + 1] = a.y;
    ca[3 * i + 2] = a.z;
    cx += a.x;
    cy += a.y;
    cz += a.z;
  }
  cx /= n;
  cy /= n;
  cz /= n;
  const native: number[] = new Array<number>(3 * n);
  for (let i = 0; i < n; i++) {
    native[3 * i] = ca[3 * i] - cx;
    native[3 * i + 1] = ca[3 * i + 1] - cy;
    native[3 * i + 2] = ca[3 * i + 2] - cz;
  }

  const contacts = computeContacts(residues);
  if (contacts.length === 0) throw new GoModelError('NO_CONTACTS', NO_CONTACTS_MESSAGE);

  // Use the file's secondary structure only if every residue carries one; otherwise estimate.
  const fromFile = residues.every((r) => r.ss === 'H' || r.ss === 'E' || r.ss === 'C');
  const ss = fromFile ? residues.map((r) => r.ss ?? 'C').join('') : estimateSecondaryStructure(native);

  const model: GoModel = {
    id: meta.id,
    name: meta.name,
    n,
    sequence: residues.map((r) => r.name),
    resSeq: residues.map((r) => r.resSeq),
    ss,
    native,
    contacts,
    source: meta.source,
    calibration: meta.calibration ?? estimateCalibration({ n, contacts }),
  };
  return model;
}
