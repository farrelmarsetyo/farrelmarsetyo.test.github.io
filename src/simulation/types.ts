/**
 * Shared data shapes for the folding simulation.
 * Farrel: you do not need to open this folder (see README.md here).
 *
 * Units ("reduced units"): length in Å, energy in ε (the native-contact well
 * depth), mass 1 per bead, k_B = 1. Time is in τ = Å·sqrt(mass/ε) and is NOT
 * real time.
 */

/** One heavy atom, as read from a PDB or mmCIF file. Input to buildGoModel(). */
export interface HeavyAtom {
  /** Atom name, e.g. "CA", "N", "CB". */
  name: string;
  /** Chemical element, upper case, e.g. "C". Hydrogens must already be removed. */
  element: string;
  x: number;
  y: number;
  z: number;
}

/** One residue with its heavy atoms. Input to buildGoModel(). */
export interface ResidueInput {
  /** Three-letter residue name, e.g. "LEU". */
  name: string;
  /** Author residue number from the file. */
  resSeq: number;
  /** Insertion code, or "" if none. */
  iCode: string;
  /** 'H' helix, 'E' strand, 'C' anything else. Optional: estimated from Cα geometry if absent. */
  ss?: SecondaryStructure;
  atoms: HeavyAtom[];
}

export type SecondaryStructure = 'H' | 'E' | 'C';

/** Where a model came from. Shown in "About this simulation". */
export interface ModelSource {
  pdbId: string;
  chain: string;
  /** Which model of an NMR ensemble was used (1-based), or 1 for crystal structures. */
  modelNumber: number;
  /** e.g. "SOLUTION NMR", "X-RAY DIFFRACTION". */
  method: string;
  /** Title of the PDB entry. */
  title: string;
  /** Primary citation as plain text, from the PDB entry itself. Never invented. */
  citation: string;
  /** DOI of the primary citation, if the entry gives one. */
  doi?: string;
  /** Plain-language notes on cleaning: models dropped, altlocs chosen, residues renamed or removed. */
  notes: string[];
  /**
   * Residues at the two ends of the chain that the file gives no C-alpha atom for and that the model
   * therefore leaves out, by name and number ("ARG 802"). Left out when there are none. The model is
   * this many residues shorter than the entry; "About this simulation" says so.
   */
  endsLeftOut?: string[];
}

/** Per-protein numbers found by experiment (see tools/structures and the calibration tests). */
export interface Calibration {
  /** Integration timestep in τ. */
  dt: number;
  /** Langevin friction in 1/τ. */
  friction: number;
  /** Temperature at which the folded protein "breathes" gently and Q stays high. */
  tNative: number;
  /** Temperature used for folding from an extended chain. */
  tFold: number;
  /** Approximate folding/melting temperature: above this the protein is mostly unfolded. */
  tMelt: number;
  /** Temperature that reliably unfolds the protein fast (top of the heat slider). */
  tUnfold: number;
  /**
   * Median number of integration steps the fold schedule (worker/schedule.ts)
   * takes from an extended chain to the cooling that passes its check.
   * Measured for the bundled proteins, estimated for others. Used to choose a
   * comfortable playback speed, the length of the schedule's warm-up, and the
   * step budget of the fold tests.
   */
  foldSteps?: number;
}

/** A Cα structure-based (Gō) model of one protein chain. */
export interface GoModel {
  /** Short id, normally the PDB id in upper case, e.g. "1YRF". */
  id: string;
  /** Human name, e.g. "Villin headpiece". */
  name: string;
  /** Number of residues (= number of beads). */
  n: number;
  /** Three-letter residue names, length n. */
  sequence: string[];
  /** Author residue numbers, length n. */
  resSeq: number[];
  /** Secondary structure, one character per residue: H, E or C. */
  ss: string;
  /** Native Cα coordinates in Å, flat [x0,y0,z0,x1,...], length 3n, centred on the origin. */
  native: number[];
  /** Native contacts as a flat list of residue-index pairs [i0,j0,i1,j1,...], i<j, j-i >= 4. */
  contacts: number[];
  source: ModelSource;
  calibration: Calibration;
}

/** Force-field parameters. Defaults live in engine/; all energies in ε. */
export interface GoParams {
  /** Bond: V = kBond (r - r0)^2, ε/Å². */
  kBond: number;
  /** Angle: V = kAngle (θ - θ0)^2, ε/rad². */
  kAngle: number;
  /** Dihedral: V = kDihedral1 [1 - cos(φ-φ0)] + kDihedral3 [1 - cos 3(φ-φ0)]. */
  kDihedral1: number;
  kDihedral3: number;
  /** Native contact: V = epsContact [5 (σ/r)^12 - 6 (σ/r)^10], σ = native distance. */
  epsContact: number;
  /** Non-native pairs (|i-j| >= 4, not a native contact): V = epsRepulsive (sigmaRepulsive/r)^12. */
  epsRepulsive: number;
  sigmaRepulsive: number;
  /** A native contact counts as formed when r < qCutoffFactor × its native distance. */
  qCutoffFactor: number;
  /** Largest force magnitude allowed on one bead per step, ε/Å. */
  forceCap: number;
}
