/**
 * GoEngine: owns the state of one folding simulation.
 * Farrel: you do not need to open this folder.
 *
 * What it guarantees to the rest of the site:
 *   - The only forces are the Gō force field in forces.ts, the Langevin
 *     thermostat, and (when the visitor drags a bead) one pull spring. Nothing
 *     else moves the beads. In particular nothing steers the chain towards the
 *     native coordinates.
 *   - After every step() the positions and velocities are finite and inside a
 *     sane bounding radius. If a batch goes wrong (NaN, explosion, the chain
 *     dragged far away), the engine rolls back to the last good checkpoint,
 *     redraws velocities and counts it in `recoveries`.
 *   - If that keeps failing, the chain is replaced by a NEW EXTENDED chain
 *     (counted in `hardResets`). It is never put into the native structure:
 *     the only ways to get a native chain are setNative() and folding there.
 *   - Deterministic: same model, parameters, seed and sequence of control
 *     calls gives the same trajectory on the same JavaScript engine, however
 *     the steps are split over step() calls: step(100) twice is bit-identical
 *     to step(37), step(163). Different engines (Node, Chromium, Firefox)
 *     round Math.acos / exp / log differently in the last bit, so across them
 *     a seed only agrees for the first few thousand steps.
 *   - Inputs are clamped where they enter: temperature to MAX_TEMPERATURE,
 *     contact multipliers to MAX_CONTACT_MULTIPLIER, the timestep to
 *     MAX_STABLE_DT, the pull to what the timestep can resolve.
 *
 * Recentring (on by default, see `recenter` option): Langevin dynamics lets the
 * centre of mass diffuse freely, which over a long visit would carry the
 * protein out of view. At every checkpoint (every `checkInterval` steps counted
 * since the last reset, not per call), while no pull is active, the engine
 * rigidly translates the whole chain a fraction of the way back to the origin.
 * A rigid translation of every bead changes no internal distance, force or
 * energy; it is bookkeeping, not physics.
 */
import type { GoModel, GoParams } from '../types';
import { ForceField, TERM_ALL } from './forces';
import type { EnergyBreakdown, ForceFieldOptions } from './forces';
import { buildChain, centerOnOrigin } from './geometry';
import { LangevinIntegrator, MAX_STABLE_DT, RECOMMENDED_DT, drawVelocities, kineticEnergy } from './integrator';
import {
  NativenessMap,
  createSuperposition,
  fractionNativeContacts,
  radiusOfGyration,
  superpose,
} from './observables';
import type { Superposition } from './observables';
import { DEFAULT_FRICTION, DEFAULT_TEMPERATURE, MAX_CONTACT_MULTIPLIER, MAX_TEMPERATURE, resolveParams } from './params';
import { Rng } from './rng';

export interface GoEngineOptions {
  /** Force-field parameters; missing fields take the defaults in params.ts. */
  params?: Partial<GoParams>;
  /** Seed for the random number stream (default 1). */
  seed?: number;
  /** Timestep in τ. Default: model.calibration.dt if valid, else RECOMMENDED_DT. */
  dt?: number;
  /** Temperature in ε/k_B. Default: model.calibration.tNative if valid, else 0.5. */
  temperature?: number;
  /** Friction in 1/τ. Default: model.calibration.friction if valid, else 1. */
  friction?: number;
  /** Steps between sanity checks / checkpoints (default 100). */
  checkInterval?: number;
  /** Rigidly drift the centroid back to the origin while no pull is active (default true). */
  recenter?: boolean;
  /** Neighbour-list and cutoff options, mainly for tests and benchmarks. */
  forceField?: ForceFieldOptions;
}

/** Energies in ε. `potential` is the sum of the six terms, `total` adds the kinetic energy. */
export interface EngineEnergies extends EnergyBreakdown {
  kinetic: number;
  total: number;
}

const DEG = Math.PI / 180;
/** Fraction of the centroid offset removed at each check when recentring. */
const RECENTER_RATE = 0.1;
/** After this many failed batches in a row the engine gives up on the checkpoint and starts a new extended chain. */
const MAX_CONSECUTIVE_FAILURES = 3;
/** The pull spring alone may not oscillate faster than ω·dt = 0.5 (Verlet is unstable beyond 2). */
export const PULL_OMEGA_DT_MAX = 0.5;

function validPositive(v: number | undefined): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

export class GoEngine {
  readonly model: GoModel;
  readonly n: number;
  readonly params: GoParams;
  /** The force field (contact tables, reference geometry, pull state). */
  readonly forceField: ForceField;

  private readonly x: Float64Array;
  private readonly v: Float64Array;
  /** Native Cα coordinates, same layout. */
  readonly native: Float64Array;

  /** Number of times a bad batch was rolled back to the checkpoint. */
  recoveries = 0;
  /** Number of times a recovery released the pull because the pull was to blame. */
  pullReleases = 0;
  /** Number of times repeated failures forced a restart from a new extended chain. */
  hardResets = 0;

  private stepCountValue = 0;
  /** Simulated time is timeAnchor + (steps since stepsAnchor) × dt, so it does not depend on how calls are split. */
  private timeAnchor = 0;
  private stepsAnchor = 0;
  /** Accepted steps since the last checkpoint, carried across step() calls. */
  private sinceCheckpoint = 0;
  private checkpointSteps = 0;

  private readonly forces: Float64Array;
  private readonly scratchForces: Float64Array;
  private readonly checkpointX: Float64Array;
  private readonly checkpointV: Float64Array;
  private readonly rng: Rng;
  private readonly integrator: LangevinIntegrator;
  private readonly checkInterval: number;
  private readonly recenterOn: boolean;
  private readonly boundingRadius: number;
  /** Pull targets are kept within this distance of the origin (contour length + 50 Å). */
  readonly pullTargetRadius: number;
  private consecutiveFailures = 0;
  private requestedPullStiffness = 0;

  private readonly formed: Uint8Array;
  private readonly nativeness: Float32Array;
  private readonly nativenessMap: NativenessMap;
  private readonly superposition: Superposition = createSuperposition();

  constructor(model: GoModel, options: GoEngineOptions = {}) {
    this.model = model;
    this.n = model.n;
    this.params = resolveParams(options.params);
    this.forceField = new ForceField(model, this.params, options.forceField);
    const n = this.n;
    this.x = new Float64Array(3 * n);
    this.v = new Float64Array(3 * n);
    this.native = Float64Array.from(model.native);
    this.forces = new Float64Array(3 * n);
    this.scratchForces = new Float64Array(3 * n);
    this.checkpointX = new Float64Array(3 * n);
    this.checkpointV = new Float64Array(3 * n);
    this.rng = new Rng(options.seed ?? 1);

    const cal = model.calibration as Partial<GoModel['calibration']> | undefined;
    let dt = validPositive(options.dt) ? options.dt : validPositive(cal?.dt) ? cal.dt : RECOMMENDED_DT;
    if (dt > MAX_STABLE_DT) dt = MAX_STABLE_DT;
    let temperature = validPositive(options.temperature)
      ? options.temperature
      : validPositive(cal?.tNative)
        ? cal.tNative
        : DEFAULT_TEMPERATURE;
    if (temperature > MAX_TEMPERATURE) temperature = MAX_TEMPERATURE;
    const friction =
      typeof options.friction === 'number' && Number.isFinite(options.friction) && options.friction >= 0
        ? options.friction
        : validPositive(cal?.friction)
          ? cal.friction
          : DEFAULT_FRICTION;
    this.integrator = new LangevinIntegrator(this.forceField, this.rng, dt, temperature, friction);
    this.checkInterval = Math.max(1, Math.floor(options.checkInterval ?? 100));
    this.recenterOn = options.recenter ?? true;

    // A chain with intact bonds cannot reach further than its contour length
    // from its own centroid; twice that plus a margin is "something is broken
    // or the chain has been dragged away".
    let contour = 0;
    for (let i = 0; i < n - 1; i++) contour += this.forceField.r0[i];
    this.boundingRadius = 2 * contour + 50;
    this.pullTargetRadius = contour + 50;

    const ff = this.forceField;
    this.formed = new Uint8Array(ff.nContacts);
    this.nativeness = new Float32Array(n);
    this.nativenessMap = new NativenessMap(n, ff.contactI, ff.contactJ);

    this.setNative();
  }

  /**
   * Bead positions, flat [x0,y0,z0,...], length 3n, in Å. This is the engine's
   * live buffer (always the same array), so copy it if you need a snapshot.
   * Reading this property first verifies the state, so what you get is finite.
   */
  get positions(): Float64Array {
    this.ensureSane();
    return this.x;
  }

  /** Bead velocities, same layout, in Å/τ. Live buffer, verified on access like `positions`. */
  get velocities(): Float64Array {
    this.ensureSane();
    return this.v;
  }

  // ---- state setup -----------------------------------------------------------

  /** Put the chain in its native structure with fresh Maxwell-Boltzmann velocities. */
  setNative(): void {
    this.x.set(this.native);
    this.afterReset();
  }

  /**
   * Put the chain in a genuinely extended conformation: native bond lengths,
   * wide bond angles (140° ± 6°) and near-trans dihedrals (180° ± 15°), with
   * the noise drawn from the random stream. Nothing here is derived from the
   * native angles or dihedrals. Velocities are Maxwell-Boltzmann at the current
   * temperature.
   *
   * If `seed` is given the engine's random stream is re-seeded with it first,
   * so the starting conformation AND the following trajectory are reproducible
   * from that seed. Without it the current stream simply continues.
   */
  setExtended(seed?: number): void {
    if (seed !== undefined) this.rng.seed(seed);
    this.placeExtended();
    this.afterReset();
  }

  private placeExtended(): void {
    const n = this.n;
    const rng = this.rng;
    const angles = new Float64Array(Math.max(0, n - 2));
    const dihedrals = new Float64Array(Math.max(0, n - 3));
    for (let i = 0; i < angles.length; i++) angles[i] = (140 + rng.uniform(-6, 6)) * DEG;
    for (let i = 0; i < dihedrals.length; i++) dihedrals[i] = (180 + rng.uniform(-15, 15)) * DEG;
    buildChain(n, this.forceField.r0, angles, dihedrals, this.x);
    centerOnOrigin(this.x, n);
  }

  /**
   * Copy a conformation in (length 3n, finite). Velocities are redrawn.
   * Returns false and changes nothing if the input is unusable.
   */
  setPositions(x: ArrayLike<number>): boolean {
    if (x.length !== 3 * this.n) return false;
    for (let k = 0; k < x.length; k++) if (!Number.isFinite(x[k])) return false;
    this.x.set(x);
    if (!this.stateIsSane()) {
      this.x.set(this.checkpointX);
      return false;
    }
    this.afterReset();
    return true;
  }

  private afterReset(): void {
    this.forceField.invalidateNeighborList();
    drawVelocities(this.v, this.n, this.integrator.temperature, this.rng);
    this.consecutiveFailures = 0;
    this.saveCheckpoint();
  }

  // ---- stepping --------------------------------------------------------------

  /**
   * Advance the simulation by nSteps timesteps.
   *
   * Every `checkInterval` accepted steps (counted since the last reset, across
   * calls) is a checkpoint: the chain is recentred and the state saved. The
   * state is verified after every piece of work; a bad piece is rolled back to
   * the last checkpoint, and the steps since then are discarded (they no
   * longer count in `time` or `stepCount`).
   *
   * Because checkpoints fall on fixed step counts, the trajectory does not
   * depend on how the caller splits its step() calls.
   */
  step(nSteps: number): void {
    let remaining = Number.isFinite(nSteps) ? Math.floor(nSteps) : 0;
    if (remaining <= 0) return;
    const ff = this.forceField;
    const x = this.x;
    const v = this.v;
    const f = this.forces;
    // The caller may have written to the position buffer since the last call.
    if (!this.stateIsSane()) this.recover();
    // Forces are evaluated afresh at the start of every call, because the
    // caller may have moved the pull or changed contact strengths. At
    // unchanged positions and settings this reproduces, bit for bit, the forces
    // the previous call ended with.
    let forcesValid = false;
    while (remaining > 0) {
      const toCheckpoint = this.checkInterval - this.sinceCheckpoint;
      const m = remaining < toCheckpoint ? remaining : toCheckpoint;
      remaining -= m;
      if (!forcesValid) {
        ff.compute(x, f, TERM_ALL);
        forcesValid = true;
      }
      this.integrator.run(x, v, f, m);
      if (!this.stateIsSane()) {
        this.recover();
        forcesValid = false;
        continue;
      }
      this.stepCountValue += m;
      this.sinceCheckpoint += m;
      if (this.sinceCheckpoint >= this.checkInterval) {
        this.consecutiveFailures = 0;
        if (this.recenterOn && ff.pullIndex < 0) {
          // Forces are translation invariant, but only up to rounding, so they
          // are recomputed after the shift.
          this.driftTowardsOrigin();
          forcesValid = false;
        }
        this.saveCheckpoint();
      }
    }
  }

  private saveCheckpoint(): void {
    this.checkpointX.set(this.x);
    this.checkpointV.set(this.v);
    this.checkpointSteps = this.stepCountValue;
    this.sinceCheckpoint = 0;
  }

  /** All coordinates and velocities finite, every bead inside the bounding radius. */
  private stateIsSane(): boolean {
    const x = this.x;
    const v = this.v;
    const n3 = 3 * this.n;
    const r2max = this.boundingRadius * this.boundingRadius;
    for (let a = 0; a < n3; a += 3) {
      const r2 = x[a] * x[a] + x[a + 1] * x[a + 1] + x[a + 2] * x[a + 2];
      // Written so that NaN fails the test.
      if (!(r2 < r2max)) return false;
      const v2 = v[a] * v[a] + v[a + 1] * v[a + 1] + v[a + 2] * v[a + 2];
      if (!(v2 < Infinity)) return false;
    }
    return true;
  }

  /** Rigid translation of the whole chain a fraction of the way to the origin. */
  private driftTowardsOrigin(): void {
    const x = this.x;
    const n = this.n;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let a = 0; a < 3 * n; a += 3) {
      cx += x[a];
      cy += x[a + 1];
      cz += x[a + 2];
    }
    const sx = (RECENTER_RATE * cx) / n;
    const sy = (RECENTER_RATE * cy) / n;
    const sz = (RECENTER_RATE * cz) / n;
    for (let a = 0; a < 3 * n; a += 3) {
      x[a] -= sx;
      x[a + 1] -= sy;
      x[a + 2] -= sz;
    }
  }

  /**
   * Was the pull spring responsible for a failed batch? There is no way to
   * know for certain, so the rule is: blame it when it is active and either
   * (a) it was already saturated at its force cap in the last good state, i.e.
   * it was pulling as hard as it is allowed to, or (b) this is a repeated
   * failure. A gentle, unsaturated pull survives a single unrelated failure.
   */
  private pullIsToBlame(): boolean {
    const ff = this.forceField;
    const i = ff.pullIndex;
    if (i < 0) return false;
    if (this.consecutiveFailures > 0) return true;
    const cx = this.checkpointX;
    const dx = ff.pullX - cx[3 * i];
    const dy = ff.pullY - cx[3 * i + 1];
    const dz = ff.pullZ - cx[3 * i + 2];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    return !(ff.pullStiffness * d < ff.pullForceCap);
  }

  private recover(): void {
    this.recoveries++;
    const ff = this.forceField;
    if (this.pullIsToBlame()) {
      ff.clearPull();
      this.pullReleases++;
    }
    this.consecutiveFailures++;
    let t = this.integrator.temperature;
    if (!Number.isFinite(t) || t < 0) {
      t = DEFAULT_TEMPERATURE;
      this.integrator.setTemperature(t);
    }
    this.x.set(this.checkpointX);
    // The steps since the checkpoint never happened.
    this.stepCountValue = this.checkpointSteps;
    if (this.stepsAnchor > this.stepCountValue) this.stepsAnchor = this.stepCountValue;
    drawVelocities(this.v, this.n, t, this.rng);
    if (this.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES || !this.stateIsSane()) {
      // The checkpoint itself keeps leading to failure (or is unusable). Start
      // again from a new extended chain. Deliberately NOT the native structure:
      // a broken run must never look like a folded one.
      this.hardResets++;
      if (ff.pullIndex >= 0) {
        ff.clearPull();
        this.pullReleases++;
      }
      this.placeExtended();
      this.consecutiveFailures = 0;
    }
    ff.invalidateNeighborList();
    this.saveCheckpoint();
  }

  /** Make sure the public getters never read a non-finite state. */
  private ensureSane(): void {
    if (!this.stateIsSane()) this.recover();
  }

  // ---- controls --------------------------------------------------------------

  /**
   * Change the thermostat temperature (ε/k_B). Takes effect on the next step.
   * Non-finite or negative values are ignored; values above MAX_TEMPERATURE
   * (far beyond any protein's unfolding temperature) are lowered to it.
   */
  setTemperature(temperature: number): void {
    if (Number.isFinite(temperature) && temperature >= 0) {
      this.integrator.setTemperature(temperature > MAX_TEMPERATURE ? MAX_TEMPERATURE : temperature);
    }
  }

  /** Change the Langevin friction (1/τ); 0 gives plain energy-conserving dynamics. Invalid values are ignored. */
  setFriction(friction: number): void {
    if (Number.isFinite(friction) && friction >= 0) this.integrator.setFriction(friction);
  }

  /** Change the timestep (τ). Clamped to (0, MAX_STABLE_DT]; invalid values are ignored. */
  setTimestep(dt: number): void {
    if (!validPositive(dt)) return;
    this.timeAnchor = this.time;
    this.stepsAnchor = this.stepCountValue;
    this.integrator.setTimestep(dt > MAX_STABLE_DT ? MAX_STABLE_DT : dt);
    if (this.forceField.pullIndex >= 0) {
      this.forceField.pullStiffness = this.clampStiffness(this.requestedPullStiffness);
    }
  }

  get temperature(): number {
    return this.integrator.temperature;
  }
  get friction(): number {
    return this.integrator.friction;
  }
  get dt(): number {
    return this.integrator.dt;
  }
  /** Simulated time in τ (sum of accepted steps × dt). */
  get time(): number {
    return this.timeAnchor + (this.stepCountValue - this.stepsAnchor) * this.integrator.dt;
  }
  /** Number of accepted integration steps since construction (steps of a rolled-back piece are taken off again). */
  get stepCount(): number {
    return this.stepCountValue;
  }

  /**
   * Attach a harmonic spring V = ½ k d² between bead `index` and the point
   * (x, y, z). Two limits keep it from destabilising the integrator:
   *   - the spring force is capped at pullForceCap (default 20 ε/Å, or the
   *     optional last argument);
   *   - the stiffness is clamped to PULL_OMEGA_DT_MAX² / dt², the stiffest
   *     spring the timestep can resolve (2500 ε/Å² at dt = 0.01, 625 at 0.02).
   *   - a target further from the origin than pullTargetRadius (the chain's
   *     contour length + 50 Å) is moved radially onto that sphere. The pull
   *     direction is unchanged; the chain just cannot be towed away for ever.
   * Invalid arguments (bad index, non-finite numbers, stiffness <= 0) clear
   * the pull instead.
   */
  setPull(index: number, x: number, y: number, z: number, stiffness: number, forceCap?: number): void {
    this.requestedPullStiffness = stiffness;
    let tx = x;
    let ty = y;
    let tz = z;
    // Divide by the largest component first so that huge coordinates cannot overflow the length.
    const big = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
    if (big > 0) {
      const ux = x / big;
      const uy = y / big;
      const uz = z / big;
      const len = Math.sqrt(ux * ux + uy * uy + uz * uz);
      if (big * len > this.pullTargetRadius) {
        const sc = this.pullTargetRadius / len;
        tx = ux * sc;
        ty = uy * sc;
        tz = uz * sc;
      }
    }
    this.forceField.setPull(index, tx, ty, tz, this.clampStiffness(stiffness), forceCap);
  }

  private clampStiffness(stiffness: number): number {
    const dt = this.integrator.dt;
    const kMax = (PULL_OMEGA_DT_MAX * PULL_OMEGA_DT_MAX) / (dt * dt);
    return stiffness > kMax ? kMax : stiffness;
  }

  /** Number of force evaluations so far in which the per-bead force cap had to rescale a bead. Zero in healthy runs. */
  get capEvents(): number {
    return this.forceField.capEvents;
  }

  clearPull(): void {
    this.forceField.clearPull();
  }

  /** Index of the pulled bead, or -1. */
  get pullIndex(): number {
    return this.forceField.pullIndex;
  }

  get nContacts(): number {
    return this.forceField.nContacts;
  }

  /** Global multiplier on every native contact's strength (default 1, clamped to 0..MAX_CONTACT_MULTIPLIER). */
  setContactScale(scale: number): void {
    if (Number.isFinite(scale)) this.forceField.contactScale = scale > 0 ? Math.min(scale, MAX_CONTACT_MULTIPLIER) : 0;
  }
  getContactScale(): number {
    return this.forceField.contactScale;
  }

  /**
   * Strength multiplier of native contact k (default 1, clamped to 0..MAX_CONTACT_MULTIPLIER).
   * k indexes model.contacts pairs. The product with the global scale is also
   * limited to MAX_CONTACT_MULTIPLIER (in forces.ts).
   */
  setContactStrength(k: number, strength: number): void {
    if (Number.isInteger(k) && k >= 0 && k < this.forceField.nContacts && Number.isFinite(strength)) {
      this.forceField.contactStrength[k] = strength > 0 ? Math.min(strength, MAX_CONTACT_MULTIPLIER) : 0;
    }
  }
  getContactStrength(k: number): number {
    return this.forceField.contactStrength[k] ?? 0;
  }
  /** Live per-contact strength array (length nContacts). */
  get contactStrengths(): Float64Array {
    return this.forceField.contactStrength;
  }
  /** Set every per-contact strength back to 1 and the global scale to 1. */
  resetContactStrengths(): void {
    this.forceField.contactStrength.fill(1);
    this.forceField.contactScale = 1;
  }

  // ---- observables -----------------------------------------------------------

  /** Fraction of native contacts currently formed, in [0, 1]. */
  getQ(): number {
    this.ensureSane();
    const ff = this.forceField;
    return fractionNativeContacts(
      this.x,
      ff.contactI,
      ff.contactJ,
      ff.contactSigma,
      this.params.qCutoffFactor,
      this.formed,
    );
  }

  /** Per-contact formed flags (0/1), length nContacts. The returned array is reused between calls. */
  getContactsFormed(): Uint8Array {
    this.getQ();
    return this.formed;
  }

  /** Per-residue nativeness in [0, 1], length n. The returned array is reused between calls. */
  getNativeness(): Float32Array {
    this.getQ();
    this.nativenessMap.compute(this.formed, this.nativeness);
    return this.nativeness;
  }

  /** Cα RMSD to the native structure after optimal superposition (rotation + translation, no reflection), Å. */
  getRmsd(): number {
    this.ensureSane();
    return superpose(this.x, this.native, this.n, this.superposition);
  }

  /**
   * Rotation and translation that best map the current positions onto the
   * native frame: aligned = R·p + t (R row-major, proper rotation). The
   * returned object is reused between calls.
   */
  getSuperposition(): Superposition {
    this.getRmsd();
    return this.superposition;
  }

  /** Radius of gyration, Å. */
  getRg(): number {
    this.ensureSane();
    return radiusOfGyration(this.x, this.n);
  }

  /** Per-term potential energies, kinetic energy and their sum, evaluated now. */
  energies(): EngineEnergies {
    this.ensureSane();
    const ff = this.forceField;
    const savedCount = ff.capCount;
    const savedEvents = ff.capEvents;
    ff.compute(this.x, this.scratchForces, TERM_ALL);
    ff.capCount = savedCount;
    ff.capEvents = savedEvents;
    const e = ff.energy;
    const kinetic = kineticEnergy(this.v, this.n);
    return {
      bond: e.bond,
      angle: e.angle,
      dihedral: e.dihedral,
      contact: e.contact,
      repulsive: e.repulsive,
      pull: e.pull,
      potential: e.potential,
      kinetic,
      total: e.potential + kinetic,
    };
  }

  /** Instantaneous kinetic temperature 2 KE / (3n). */
  kineticTemperature(): number {
    this.ensureSane();
    return (2 * kineticEnergy(this.v, this.n)) / (3 * this.n);
  }
}
