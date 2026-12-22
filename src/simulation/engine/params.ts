/**
 * Default force-field parameters for the Cα Gō model.
 * Farrel: you do not need to open this folder.
 *
 * Reduced units: length Å, energy ε, mass 1 per bead, k_B = 1,
 * time τ = Å·sqrt(mass/ε).
 */
import type { GoParams } from '../types';

export const DEFAULT_PARAMS: Readonly<GoParams> = Object.freeze({
  kBond: 100,
  kAngle: 20,
  kDihedral1: 1.0,
  kDihedral3: 0.5,
  epsContact: 1.0,
  epsRepulsive: 1.0,
  sigmaRepulsive: 4.0,
  qCutoffFactor: 1.2,
  /**
   * Safety net only. For T between 0.5 and 2 the largest per-bead force seen
   * in 100,000-step runs is 60-160 ε/Å (see GoEngine.test.ts, "the force cap
   * is never reached in normal operation"), so 500 does not alter normal
   * dynamics; it only limits how hard a bead can be kicked when something has
   * already gone wrong. GoEngine.capEvents counts how often it acted.
   */
  forceCap: 500,
});

/** Default cap on the magnitude of the user's pull spring force, ε/Å. */
export const DEFAULT_PULL_FORCE_CAP = 20;

/** Langevin friction in 1/τ used when the model's calibration gives none. */
export const DEFAULT_FRICTION = 1.0;

/** Temperature used when the model's calibration gives none. */
export const DEFAULT_TEMPERATURE = 0.5;

/**
 * Highest thermostat temperature the engine accepts, ε/k_B. Proteins here melt
 * near 1 and are fully unfolded by 1.5; 10 is far beyond anything meaningful
 * and still integrates without a single rollback at dt = 0.02 (measured, see
 * GoEngine.test.ts). Higher requests are lowered to this.
 */
export const MAX_TEMPERATURE = 10;

/**
 * Highest multiplier on a native contact's strength (global scale, per-contact
 * strength, and their product). Keeps energies finite and the contact wells
 * softer than the timestep can resolve.
 */
export const MAX_CONTACT_MULTIPLIER = 20;

/**
 * The non-native repulsion is cut off at this multiple of sigmaRepulsive
 * (see forces.ts for the smooth shifted form that is actually evaluated).
 */
export const REPULSIVE_CUTOFF_FACTOR = 2.0;

/** Fill in missing fields of a partial parameter set with the defaults. */
export function resolveParams(partial?: Partial<GoParams>): GoParams {
  return { ...DEFAULT_PARAMS, ...(partial ?? {}) };
}
