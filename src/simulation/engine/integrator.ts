/**
 * Langevin dynamics with the BAOAB splitting (Leimkuhler & Matthews 2013).
 * Farrel: you do not need to open this folder.
 *
 * One step of length dt, with unit masses:
 *   B  v += (dt/2) F(x)
 *   A  x += (dt/2) v
 *   O  v  = c1 v + c2 ξ,   c1 = exp(-γ dt),  c2 = sqrt(T (1 - c1²)),  ξ ~ N(0,1)
 *   A  x += (dt/2) v
 *   B  v += (dt/2) F(x)        (one new force evaluation per step)
 *
 * BAOAB samples positions with no O(dt²) error for harmonic degrees of freedom,
 * which is why it is preferred over Euler-type or BBK schemes. With γ = 0 the O
 * step is the identity and the scheme is exactly velocity Verlet (used for the
 * energy-conservation test).
 *
 * ---------------------------------------------------------------------------
 * Choosing the timestep
 * ---------------------------------------------------------------------------
 * The stiffest term is the bond, V = kBond (r - r0)² with kBond = 100 ε/Å², i.e.
 * a Hooke constant K = 2 kBond = 200. For a chain of unit masses joined by such
 * springs the fastest normal mode (neighbours moving in antiphase along a
 * straight chain) has ω_max = sqrt(4K/m) = sqrt(800) ≈ 28.3 /τ, a period of
 * 2π/ω_max ≈ 0.222 τ. Real conformations are bent, which lowers this a little;
 * an isolated bond (reduced mass ½) gives ω = sqrt(2K) = 20 /τ, period 0.314 τ.
 * Everything else is much softer: the 12-10 well has curvature 120 ε/σ² (≈ 7.5
 * at σ = 4 Å, less for longer contacts), the r⁻¹² wall at a thermal collision
 * (V ≈ 5 ε, r ≈ 3.5 Å) has curvature ≈ 64, and the angle term is equivalent to
 * a spring of 2 kAngle / r0² ≈ 2.8 across one bond.
 *
 * Velocity Verlet is linearly unstable for dt > 2/ω_max ≈ 0.071 τ. The usual
 * accuracy rule is 20-40 steps per fastest period, i.e. dt ≈ 0.0055-0.011 τ.
 *
 * Measured (integrator.test.ts, friction 0, 36-bead helix hairpin started from
 * a T = 0.5 equilibrium snapshot, 200 τ per run):
 *
 *        dt     rms energy error per bead    largest |E - E0| per bead
 *      0.0025          2.3e-5 ε                     1.2e-4 ε
 *      0.005           9.0e-5 ε                     4.7e-4 ε
 *      0.01            3.9e-4 ε                     1.9e-3 ε
 *      0.02            1.7e-3 ε                     8.4e-3 ε
 *      0.04            7.3e-3 ε                     4.5e-2 ε
 *
 * The error grows as dt² (×4 per doubling) with no systematic drift, as
 * expected for a symplectic second-order scheme, and at dt = 0.01 it is 0.05 %
 * of the thermal energy per bead (1.5 T = 0.75 ε). Scanning upwards, the runs
 * survive 100 τ at dt = 0.075 and blow up at dt = 0.08 (both the hairpin and a
 * 76-bead compact chain), i.e. just above the straight-chain estimate 0.071.
 *
 * RECOMMENDED_DT = 0.01 τ ≈ 1/22 of the fastest period (ω_max dt ≈ 0.28), a
 * factor ~7.5 below the measured instability. It is the fallback for a model
 * that carries no calibration.
 *
 * The bundled proteins (and estimateCalibration) use dt = 0.02 τ instead. That
 * was measured on the real proteins in calibration/timestep.ts:
 *   - Thermostat off, FOLDED state (T = 0.5): the energy error stays bounded
 *     with no drift, rms 1.2e-3 to 3.9e-3 ε per bead, and grows as dt² up to
 *     the 0.05 cap.
 *   - Thermostat off, hot UNFOLDED chain (T = 1.4): NOT conserved. Between
 *     jumps the error is as small as before, but the energy climbs in sudden
 *     steps that do not shrink with dt. In six runs of 4,000 τ (1PGB and 1UBQ,
 *     dt = 0.02) it ended 0.00 to 0.54 ε per bead higher, the largest single
 *     step being 0.28 ε per bead (16 ε) within 20 timesteps; an independent
 *     review measured up to 1.3 ε per bead with steps of up to 0.7. This is
 *     the dihedral singularity described below, not a timestep error.
 *   - Thermostat on (as the site runs): the mean potential energy and mean Q
 *     are the same at dt = 0.005 and 0.04 to within sampling noise (0.2 %).
 *     An independent review also found both configurational temperatures
 *     within about 2 % of the set value at tNative, tFold and tUnfold, and the
 *     heat the jumps inject (about 0.01 ε/τ) negligible next to what the
 *     thermostat exchanges (about 20 ε/τ).
 * 0.02 is 3.5 times below the instability and halves the cost. The one visible
 * effect is the usual BAOAB one: the kinetic temperature read from the
 * velocities is 1.2 to 1.8 % low at dt = 0.02 (the positions are unaffected).
 *
 * The dihedral singularity, which no timestep fixes: the dihedral force
 * diverges as 1/sin θ when a bond angle passes through 180° (the dihedral is
 * undefined for three collinear beads). Residues whose native angle is very
 * wide (>~145°) get there thermally in an unfolded chain; each passage changes
 * the energy by a few tenths of ε up to tens of ε. The thermostat absorbs it
 * and the force cap bounds it (see forces.ts); in thermostatted runs the cap is
 * not reached and nothing is rolled back. A true fix would change the force
 * field (for example scaling the dihedral term by sin² of the two bond
 * angles), which has not been done: the force field is the one in the brief.
 */
import type { ForceField } from './forces';
import type { Rng } from './rng';

/** Recommended integration timestep in τ. See the derivation above. */
export const RECOMMENDED_DT = 0.01;

/** Largest timestep the engine will accept: just under the linear stability limit 2/ω_max. */
export const MAX_STABLE_DT = 0.05;

/** Fastest vibrational angular frequency (1/τ) of a chain of unit masses with bonds kBond (r-r0)². */
export function fastestBondFrequency(kBond: number): number {
  return Math.sqrt(8 * kBond);
}

export class LangevinIntegrator {
  private dtValue: number;
  private temperatureValue: number;
  private frictionValue: number;
  private c1 = 1;
  private c2 = 0;

  constructor(
    private readonly ff: ForceField,
    private readonly rng: Rng,
    dt: number,
    temperature: number,
    friction: number,
  ) {
    this.dtValue = dt;
    this.temperatureValue = temperature;
    this.frictionValue = friction;
    this.update();
  }

  get dt(): number {
    return this.dtValue;
  }
  get temperature(): number {
    return this.temperatureValue;
  }
  get friction(): number {
    return this.frictionValue;
  }

  setTimestep(dt: number): void {
    this.dtValue = dt;
    this.update();
  }
  setTemperature(temperature: number): void {
    this.temperatureValue = temperature;
    this.update();
  }
  setFriction(friction: number): void {
    this.frictionValue = friction;
    this.update();
  }

  private update(): void {
    this.c1 = Math.exp(-this.frictionValue * this.dtValue);
    this.c2 = Math.sqrt(Math.max(0, this.temperatureValue * (1 - this.c1 * this.c1)));
  }

  /**
   * Advance nSteps. On entry f must hold the forces at x; on exit it holds the
   * forces at the new x. Allocates nothing.
   */
  run(x: Float64Array, v: Float64Array, f: Float64Array, nSteps: number): void {
    const ff = this.ff;
    const rng = this.rng;
    const n3 = 3 * ff.n;
    const h = 0.5 * this.dtValue;
    const c1 = this.c1;
    const c2 = this.c2;
    const thermostat = this.frictionValue > 0;
    for (let s = 0; s < nSteps; s++) {
      if (thermostat) {
        for (let k = 0; k < n3; k++) {
          let vk = v[k] + h * f[k];
          x[k] += h * vk;
          vk = c1 * vk + c2 * rng.gaussian();
          v[k] = vk;
          x[k] += h * vk;
        }
      } else {
        for (let k = 0; k < n3; k++) {
          const vk = v[k] + h * f[k];
          v[k] = vk;
          x[k] += 2 * h * vk;
        }
      }
      ff.compute(x, f);
      for (let k = 0; k < n3; k++) v[k] += h * f[k];
    }
  }
}

/** Draw Maxwell-Boltzmann velocities (unit masses) at the given temperature. */
export function drawVelocities(v: Float64Array, n: number, temperature: number, rng: Rng): void {
  const sigma = Math.sqrt(Math.max(0, temperature));
  for (let k = 0; k < 3 * n; k++) v[k] = sigma * rng.gaussian();
}

/** Kinetic energy ½ Σ v² (unit masses). */
export function kineticEnergy(v: Float64Array, n: number): number {
  let s = 0;
  for (let k = 0; k < 3 * n; k++) s += v[k] * v[k];
  return 0.5 * s;
}
