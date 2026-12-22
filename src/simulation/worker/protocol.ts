/**
 * Messages between the page and the simulation worker.
 * Farrel: you do not need to open this folder.
 *
 * The page sends SimCommand objects; the worker answers with SimEvent objects.
 * Everything is plain data (structured-clone friendly). The big arrays in a
 * snapshot are transferred, not copied.
 *
 * Coordinates: every position in these messages (snapshot beads, pull target)
 * is in the ENGINE FRAME, in Å. The engine keeps the chain's centroid at the
 * origin while nobody is pulling, so a renderer can draw the positions as they
 * are. The chain is free to tumble, as a molecule in solution does. A snapshot
 * also carries the rigid transform that best lays it over the native structure
 * (`rotation`, `translation`), for a renderer that prefers a steady view.
 */
import type { Calibration, GoModel, ModelSource } from '../types';

/**
 * Where a fold run is (see schedule.ts): 'folding' while the chain is hot
 * (first attempt, or warmed / melted again after a failed check), 'settled'
 * once it has been cooled to tNative. A settled chain is first checked for
 * 10,000 steps; Snapshot.foldConfirmed says whether it has passed.
 */
export type FoldPhase = 'idle' | 'folding' | 'settled';

export type SimCommand =
  /**
   * Load a protein: a bundled PDB id ("1YRF") or a complete Gō model. Starts in
   * the native structure at tNative, running unless the page has paused.
   */
  | { type: 'load'; requestId: number; model: string | GoModel; seed?: number }
  /** Thermostat temperature in ε/k_B (values above 10 are lowered to 10). Cancels a fold schedule in progress. */
  | { type: 'setTemperature'; temperature: number }
  /** Langevin friction in 1/τ. */
  | { type: 'setFriction'; friction: number }
  /** Stop stepping. Remembered across loads: a protein loaded while paused stays paused until `resume` or `fold`. */
  | { type: 'pause' }
  | { type: 'resume' }
  /** New extended chain (re-seeded if seed is given); temperature is left as it is. */
  | { type: 'resetExtended'; seed?: number }
  /** Back to the native structure; temperature is left as it is. */
  | { type: 'resetNative' }
  /**
   * The fold run the site shows: extended chain at tFold, cooled to tNative
   * when Q > 0.9, then checked; warmed or melted and tried again if the check
   * fails (see schedule.ts). Also resumes a paused simulation.
   *
   * With `fromCurrent: true` no new extended chain is made: the same schedule
   * starts from the chain as it is (what the schedule itself does after a
   * melt). For refolding a chain that the visitor heated or pulled apart; the
   * seed is ignored.
   */
  | { type: 'fold'; seed?: number; fromCurrent?: boolean }
  /** Attach a spring between bead `index` and the point (x, y, z), engine frame, Å. Call again to move the point. */
  | { type: 'pull'; index: number; x: number; y: number; z: number; stiffness?: number }
  | { type: 'release' }
  /** Multiplier on the strength of every native contact (1 = normal, 0 = no attraction; limited to 0..20). */
  | { type: 'setContactScale'; scale: number }
  /** Multiplier on one native contact; `contact` indexes the pairs of model.contacts. */
  | { type: 'setContactStrength'; contact: number; strength: number }
  /** All per-contact multipliers at once (length nContacts). */
  | { type: 'setContactStrengths'; strengths: ArrayLike<number> }
  /** Every contact multiplier and the global scale back to 1. */
  | { type: 'resetContacts' }
  /** Target simulation speed in steps per second. Infinity (or 0) = as fast as the time budget allows. */
  | { type: 'setSpeed'; stepsPerSecond: number }
  /**
   * Most milliseconds of stepping per tick. The worker does fewer steps rather
   * than exceed it. Never more than the snapshot interval minus 5 ms is used
   * (11.7 ms at 60 snapshots per second), so the snapshot rate holds.
   */
  | { type: 'setTickBudget'; milliseconds: number }
  /** Snapshots per second (clamped to 1..120). */
  | { type: 'setSnapshotRate'; hz: number }
  /** Ask for one snapshot now (useful while paused). */
  | { type: 'requestSnapshot' }
  | { type: 'dispose' };

/** What the page needs to know about a loaded model (sent once, after `load`). */
export interface LoadedModel {
  id: string;
  name: string;
  n: number;
  sequence: string[];
  resSeq: number[];
  ss: string;
  /** Native Cα positions, flat, Å, length 3n. */
  native: Float32Array;
  /** Native contact pairs, flat [i0, j0, i1, j1, ...]. */
  contacts: Uint16Array;
  nContacts: number;
  calibration: Calibration;
  /** Where the structure came from (PDB entry, citation as the entry gives it). Shown in "About this simulation". */
  source: ModelSource;
  /** Recommended default for setSpeed: the median fold then takes about TARGET_FOLD_SECONDS. */
  recommendedStepsPerSecond: number;
}

export interface Snapshot {
  type: 'snapshot';
  /** Counts loads: snapshots of a previous protein can be told apart and dropped. */
  generation: number;
  /** Snapshot counter within this worker. */
  sequence: number;
  modelId: string;
  n: number;
  nContacts: number;
  /** Bead positions, flat [x0, y0, z0, ...], engine frame, Å, length 3n. Transferred. */
  positions: Float32Array;
  /** Per-residue fraction of its native contacts that are formed, 0..1, length n. Transferred. */
  nativeness: Float32Array;
  /** One bit per native contact, 1 = formed: contact k is bit (k & 7) of byte (k >> 3). Transferred. */
  contactBits: Uint8Array;
  /** Row-major 3×3 proper rotation R and translation t with aligned = R·p + t laying the snapshot over the native structure. Transferred. */
  rotation: Float32Array;
  translation: Float32Array;
  /** Fraction of native contacts formed, 0..1. */
  q: number;
  /** Cα RMSD to native after the superposition above, Å. */
  rmsd: number;
  /** Radius of gyration, Å. */
  rg: number;
  /** Potential energy, ε. */
  potentialEnergy: number;
  /** Simulation time in τ (not real time) and the number of steps behind it. */
  time: number;
  steps: number;
  temperature: number;
  friction: number;
  dt: number;
  /** Accepted steps per second actually achieved lately, and the target (Infinity = unlimited). */
  stepsPerSecond: number;
  targetStepsPerSecond: number;
  running: boolean;
  /** Bead currently being pulled, or -1. */
  pullIndex: number;
  contactScale: number;
  /** How often the engine had to roll back a bad batch. Stays 0 in normal use. */
  recoveries: number;
  /**
   * How often the engine gave up on a broken chain and started a NEW EXTENDED
   * one (never the native structure). Stays 0 in normal use. Counts as a reset
   * for stepsSinceReset; a fold run in progress starts over.
   */
  hardResets: number;
  foldPhase: FoldPhase;
  /** The cooled chain passed its check (mean Q >= 0.96 over 10,000 steps): the fold run is over. */
  foldConfirmed: boolean;
  /** Checks failed so far in this fold run (each sent the chain back to be warmed or melted). */
  foldReheats: number;
  /** Steps from the start of the fold run to the latest cooling (0 before the first). The fold time once foldConfirmed. */
  foldSettleSteps: number;
  /** Steps taken since the last reset (extended, native or fold). */
  stepsSinceReset: number;
}

export type SimEvent =
  | { type: 'ready' }
  | { type: 'loaded'; requestId: number; generation: number; model: LoadedModel }
  | Snapshot
  | { type: 'error'; requestId?: number; message: string };

/** Is contact k formed in this snapshot? */
export function contactFormed(contactBits: Uint8Array, k: number): boolean {
  return ((contactBits[k >> 3] >> (k & 7)) & 1) === 1;
}
