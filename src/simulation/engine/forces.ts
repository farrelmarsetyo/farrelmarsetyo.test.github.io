/**
 * Energy and analytic forces of the Cα Gō model.
 * Farrel: you do not need to open this folder.
 *
 * Terms (reduced units, see types.ts):
 *   bond       kBond (r - r0)²
 *   angle      kAngle (θ - θ0)²
 *   dihedral   k1 [1 - cos(φ-φ0)] + k3 [1 - cos 3(φ-φ0)]
 *   contact    λ ε [5 (σ/r)¹² - 6 (σ/r)¹⁰]   (+ (1-λ)·repulsion when λ < 1)
 *   repulsive  ε_rep σ_rep¹² [r⁻¹² - rc⁻¹² + 6 rc⁻¹⁴ (r² - rc²)]  for r < rc, else 0
 *   pull       ½ k d² up to the pull-force cap, linear beyond it
 *
 * Three places where this deliberately differs from the bare textbook form:
 *
 * 1. Repulsion cutoff. The pure r⁻¹² wall is evaluated in a "shifted-force"
 *    form that goes to zero in value AND slope at rc = 2 σ_rep (8 Å by
 *    default), so energy is conserved across the cutoff. Inside the cutoff it
 *    lies below the bare ε (σ/r)¹² by (σ/rc)¹² [1 + 6 (1 - r²/rc²)], which is
 *    between 2.4e-4 ε and 1.7e-3 ε per pair (0.13 % at r = σ_rep), and its
 *    force is smaller by 12 (σ/rc)¹² r/rc² <= 3.7e-4 ε/Å per pair.
 *
 * 2. Contact strength λ = contactScale × contactStrength[k] (both default 1,
 *    which gives exactly the plain 12-10 potential; each factor and the
 *    product are limited to MAX_CONTACT_MULTIPLIER so the energy stays finite). For λ < 1 the missing
 *    fraction (1-λ) is replaced by the generic non-native repulsion, so that
 *    λ = 0 means "this pair is no longer a native contact" and not "these two
 *    beads may pass through each other". For λ > 1 the 12-10 term is scaled.
 *
 * 3. Numerical guards. Squared distances are clamped at R2_MIN, sin θ and the
 *    dihedral normals are clamped away from zero. These only act in
 *    configurations no healthy trajectory visits; they keep everything finite.
 *
 * The force caps (per-bead cap, pull cap) change forces but the pull cap is
 * still the gradient of the reported pull energy. The global per-bead cap is
 * NOT a gradient of anything; it is a safety net and `capCount` reports how
 * many beads it touched in the last evaluation.
 */
import type { GoModel, GoParams } from '../types';
import { bondAngle, dihedralAngle, distance } from './geometry';
import { DEFAULT_PULL_FORCE_CAP, MAX_CONTACT_MULTIPLIER, REPULSIVE_CUTOFF_FACTOR } from './params';

export const TERM_BOND = 1;
export const TERM_ANGLE = 2;
export const TERM_DIHEDRAL = 4;
export const TERM_CONTACT = 8;
export const TERM_REPULSIVE = 16;
export const TERM_PULL = 32;
export const TERM_ALL = 63;

/** Per-term potential energies of the last compute() call, in ε. */
export interface EnergyBreakdown {
  bond: number;
  angle: number;
  dihedral: number;
  contact: number;
  repulsive: number;
  pull: number;
  /** Sum of the above. */
  potential: number;
}

export interface ForceFieldOptions {
  /** Use a Verlet neighbour list for the non-native repulsion (default true). */
  neighborList?: boolean;
  /** Neighbour-list skin in Å (default 2). */
  skin?: number;
  /** Repulsion cutoff as a multiple of sigmaRepulsive (default 2). */
  repulsiveCutoffFactor?: number;
}

/** Squared distances below this (0.1 Å)² are clamped in the pair terms. */
const R2_MIN = 0.01;
const SIN_MIN = 1e-8;
const NORMAL2_MIN = 1e-10;

export class ForceField {
  readonly n: number;
  readonly params: GoParams;

  /** Native bond lengths, length n-1. */
  readonly r0: Float64Array;
  /** Native bond angles, length n-2 (angle at bead i+1). */
  readonly theta0: Float64Array;
  /** Native dihedrals, length n-3. */
  readonly phi0: Float64Array;
  private readonly cosPhi0: Float64Array;
  private readonly sinPhi0: Float64Array;

  readonly nContacts: number;
  readonly contactI: Int32Array;
  readonly contactJ: Int32Array;
  /** Native Cα–Cα distance of each contact (the σ of its 12-10 well). */
  readonly contactSigma: Float64Array;
  private readonly contactSigma2: Float64Array;
  /** Per-contact strength multiplier, default 1. Write through setContactStrength or directly. */
  readonly contactStrength: Float64Array;
  /** Global multiplier applied on top of contactStrength. */
  contactScale = 1;

  /** Per-bead force cap in ε/Å; Infinity or <= 0 disables it. */
  forceCap: number;
  /** Number of beads whose force was rescaled by the cap in the last compute(). */
  capCount = 0;
  /** Number of compute() calls so far in which the cap rescaled at least one bead. */
  capEvents = 0;
  /** Largest per-bead force magnitude before capping in the last compute() (valid when the cap or trackMaxForce is on). */
  maxForce = 0;
  /** Set true to record maxForce even when the cap is disabled. */
  trackMaxForce = false;

  /** Pulled bead index, or -1 when no pull is active. */
  pullIndex = -1;
  pullX = 0;
  pullY = 0;
  pullZ = 0;
  /** Pull spring stiffness k in ε/Å² (V = ½ k d²). */
  pullStiffness = 0;
  /** Cap on the pull force magnitude, ε/Å; Infinity disables it. */
  pullForceCap = DEFAULT_PULL_FORCE_CAP;

  readonly energy: EnergyBreakdown = {
    bond: 0,
    angle: 0,
    dihedral: 0,
    contact: 0,
    repulsive: 0,
    pull: 0,
    potential: 0,
  };

  // Non-native pairs (|i-j| >= 4, not a native contact) in row form.
  private readonly pairStart: Int32Array;
  private readonly pairJ3: Int32Array;
  // Verlet neighbour list over those pairs.
  private readonly useList: boolean;
  private readonly nbrStart: Int32Array;
  private readonly nbrJ3: Int32Array;
  private readonly listRef: Float64Array;
  private listValid = false;
  private readonly halfSkin2: number;
  private readonly listCut2: number;
  /** How many times the neighbour list has been rebuilt (diagnostic). */
  listBuilds = 0;

  private readonly repCut2: number;
  /** rc⁻¹² and rc⁻¹⁴ (the code works in u = r², so these are u_c⁻⁶ and u_c⁻⁷). */
  private readonly repInvCut6: number;
  private readonly repInvCut7: number;
  private readonly repPrefactor: number;

  constructor(model: GoModel, params: GoParams, options: ForceFieldOptions = {}) {
    const n = model.n;
    if (!Number.isInteger(n) || n < 2) throw new Error(`GoModel.n must be an integer >= 2, got ${n}`);
    if (model.native.length !== 3 * n) throw new Error('GoModel.native must have length 3n');
    if (model.contacts.length % 2 !== 0) throw new Error('GoModel.contacts must hold index pairs');
    for (let k = 0; k < 3 * n; k++) {
      if (!Number.isFinite(model.native[k])) throw new Error('GoModel.native contains a non-finite value');
    }
    this.n = n;
    this.params = { ...params };
    this.forceCap = params.forceCap;
    const nat = model.native;

    this.r0 = new Float64Array(n - 1);
    for (let i = 0; i < n - 1; i++) this.r0[i] = distance(nat, i, i + 1);
    this.theta0 = new Float64Array(Math.max(0, n - 2));
    for (let i = 0; i < n - 2; i++) this.theta0[i] = bondAngle(nat, i, i + 1, i + 2);
    const nd = Math.max(0, n - 3);
    this.phi0 = new Float64Array(nd);
    this.cosPhi0 = new Float64Array(nd);
    this.sinPhi0 = new Float64Array(nd);
    for (let i = 0; i < nd; i++) {
      const p = dihedralAngle(nat, i, i + 1, i + 2, i + 3);
      this.phi0[i] = p;
      this.cosPhi0[i] = Math.cos(p);
      this.sinPhi0[i] = Math.sin(p);
    }

    const nc = model.contacts.length / 2;
    this.nContacts = nc;
    this.contactI = new Int32Array(nc);
    this.contactJ = new Int32Array(nc);
    this.contactSigma = new Float64Array(nc);
    this.contactSigma2 = new Float64Array(nc);
    this.contactStrength = new Float64Array(nc).fill(1);
    const isContact = new Uint8Array(n * n);
    for (let k = 0; k < nc; k++) {
      let i = model.contacts[2 * k];
      let j = model.contacts[2 * k + 1];
      if (i > j) {
        const t = i;
        i = j;
        j = t;
      }
      if (!Number.isInteger(i) || !Number.isInteger(j) || i < 0 || j >= n || j - i < 4) {
        throw new Error(`GoModel.contacts[${k}] = (${i}, ${j}) is not a valid pair with j - i >= 4`);
      }
      if (isContact[i * n + j]) throw new Error(`GoModel.contacts lists the pair (${i}, ${j}) twice`);
      isContact[i * n + j] = 1;
      this.contactI[k] = i;
      this.contactJ[k] = j;
      const s = distance(nat, i, j);
      this.contactSigma[k] = s;
      this.contactSigma2[k] = s * s;
    }

    let nPairs = 0;
    for (let i = 0; i < n; i++) {
      for (let j = i + 4; j < n; j++) if (!isContact[i * n + j]) nPairs++;
    }
    this.pairStart = new Int32Array(n + 1);
    this.pairJ3 = new Int32Array(nPairs);
    let p = 0;
    for (let i = 0; i < n; i++) {
      this.pairStart[i] = p;
      for (let j = i + 4; j < n; j++) if (!isContact[i * n + j]) this.pairJ3[p++] = 3 * j;
    }
    this.pairStart[n] = p;

    const cutFactor = options.repulsiveCutoffFactor ?? REPULSIVE_CUTOFF_FACTOR;
    const rc = cutFactor * params.sigmaRepulsive;
    this.repCut2 = rc * rc;
    const cut6 = this.repCut2 * this.repCut2 * this.repCut2; // rc^6
    this.repInvCut6 = 1 / (cut6 * cut6); // rc^-12
    this.repInvCut7 = this.repInvCut6 / this.repCut2;
    this.repPrefactor = params.epsRepulsive * Math.pow(params.sigmaRepulsive, 12);

    this.useList = options.neighborList ?? true;
    const skin = options.skin ?? 2;
    this.halfSkin2 = 0.25 * skin * skin;
    this.listCut2 = (rc + skin) * (rc + skin);
    this.nbrStart = new Int32Array(n + 1);
    this.nbrJ3 = new Int32Array(this.useList ? nPairs : 0);
    this.listRef = new Float64Array(this.useList ? 3 * n : 0);
  }

  /** Number of non-native pairs that feel the generic repulsion. */
  get nRepulsivePairs(): number {
    return this.pairJ3.length;
  }

  setPull(index: number, x: number, y: number, z: number, stiffness: number, forceCap?: number): void {
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= this.n ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(z) ||
      !Number.isFinite(stiffness) ||
      stiffness <= 0
    ) {
      this.clearPull();
      return;
    }
    this.pullIndex = index;
    this.pullX = x;
    this.pullY = y;
    this.pullZ = z;
    this.pullStiffness = stiffness;
    if (forceCap !== undefined && forceCap > 0) this.pullForceCap = forceCap;
  }

  clearPull(): void {
    this.pullIndex = -1;
    this.pullStiffness = 0;
  }

  /** Force the neighbour list to be rebuilt at the next compute(). */
  invalidateNeighborList(): void {
    this.listValid = false;
  }

  private buildNeighborList(x: Float64Array): void {
    const n = this.n;
    const pairStart = this.pairStart;
    const pairJ3 = this.pairJ3;
    const nbrStart = this.nbrStart;
    const nbrJ3 = this.nbrJ3;
    const cut2 = this.listCut2;
    let q = 0;
    for (let i = 0; i < n; i++) {
      nbrStart[i] = q;
      const xi = x[3 * i];
      const yi = x[3 * i + 1];
      const zi = x[3 * i + 2];
      const end = pairStart[i + 1];
      for (let p = pairStart[i]; p < end; p++) {
        const j3 = pairJ3[p];
        const dx = xi - x[j3];
        const dy = yi - x[j3 + 1];
        const dz = zi - x[j3 + 2];
        // The negated comparison also keeps pairs whose distance is NaN.
        if (!(dx * dx + dy * dy + dz * dz >= cut2)) nbrJ3[q++] = j3;
      }
    }
    nbrStart[n] = q;
    this.listRef.set(x.subarray(0, 3 * n));
    this.listValid = true;
    this.listBuilds++;
  }

  private listIsStale(x: Float64Array): boolean {
    if (!this.listValid) return true;
    const ref = this.listRef;
    const lim = this.halfSkin2;
    const n3 = 3 * this.n;
    for (let k = 0; k < n3; k += 3) {
      const dx = x[k] - ref[k];
      const dy = x[k + 1] - ref[k + 1];
      const dz = x[k + 2] - ref[k + 2];
      if (!(dx * dx + dy * dy + dz * dz < lim)) return true;
    }
    return false;
  }

  /**
   * Evaluate the selected terms at positions x. Overwrites f (length 3n) with
   * the forces and fills this.energy. Returns the potential energy.
   * Allocates nothing.
   */
  compute(x: Float64Array, f: Float64Array, terms: number = TERM_ALL): number {
    const n = this.n;
    const n3 = 3 * n;
    const prm = this.params;
    for (let k = 0; k < n3; k++) f[k] = 0;

    // ---- bonds -------------------------------------------------------------
    let eBond = 0;
    if (terms & TERM_BOND) {
      const r0 = this.r0;
      const kb = prm.kBond;
      for (let i = 0, a = 0; i < n - 1; i++, a += 3) {
        const dx = x[a + 3] - x[a];
        const dy = x[a + 4] - x[a + 1];
        const dz = x[a + 5] - x[a + 2];
        const r = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const d = r - r0[i];
        eBond += kb * d * d;
        // F on bead i = +2k (r - r0) r̂, with r̂ pointing from i to i+1.
        const g = r > 1e-12 ? (2 * kb * d) / r : 0;
        const gx = g * dx;
        const gy = g * dy;
        const gz = g * dz;
        f[a] += gx;
        f[a + 1] += gy;
        f[a + 2] += gz;
        f[a + 3] -= gx;
        f[a + 4] -= gy;
        f[a + 5] -= gz;
      }
    }

    // ---- angles ------------------------------------------------------------
    let eAngle = 0;
    if (terms & TERM_ANGLE) {
      const theta0 = this.theta0;
      const ka = prm.kAngle;
      for (let i = 0, a = 0; i < n - 2; i++, a += 3) {
        // a = r_i - r_j, b = r_k - r_j, with j = i+1, k = i+2.
        const ax = x[a] - x[a + 3];
        const ay = x[a + 1] - x[a + 4];
        const az = x[a + 2] - x[a + 5];
        const bx = x[a + 6] - x[a + 3];
        const by = x[a + 7] - x[a + 4];
        const bz = x[a + 8] - x[a + 5];
        const la2 = ax * ax + ay * ay + az * az;
        const lb2 = bx * bx + by * by + bz * bz;
        const inva = la2 > 1e-24 ? 1 / Math.sqrt(la2) : 0;
        const invb = lb2 > 1e-24 ? 1 / Math.sqrt(lb2) : 0;
        let c = (ax * bx + ay * by + az * bz) * inva * invb;
        if (c > 1) c = 1;
        else if (c < -1) c = -1;
        const theta = Math.acos(c);
        const d = theta - theta0[i];
        eAngle += ka * d * d;
        let s = Math.sqrt(1 - c * c);
        if (s < SIN_MIN) s = SIN_MIN;
        // F_i = (dV/dθ / sinθ) (b̂ - c â) / |a|, F_k likewise with a and b swapped.
        const pre = (2 * ka * d) / s;
        const ux = ax * inva;
        const uy = ay * inva;
        const uz = az * inva;
        const wx = bx * invb;
        const wy = by * invb;
        const wz = bz * invb;
        const pa = pre * inva;
        const pb = pre * invb;
        const fix = pa * (wx - c * ux);
        const fiy = pa * (wy - c * uy);
        const fiz = pa * (wz - c * uz);
        const fkx = pb * (ux - c * wx);
        const fky = pb * (uy - c * wy);
        const fkz = pb * (uz - c * wz);
        f[a] += fix;
        f[a + 1] += fiy;
        f[a + 2] += fiz;
        f[a + 3] -= fix + fkx;
        f[a + 4] -= fiy + fky;
        f[a + 5] -= fiz + fkz;
        f[a + 6] += fkx;
        f[a + 7] += fky;
        f[a + 8] += fkz;
      }
    }

    // ---- dihedrals ---------------------------------------------------------
    let eDih = 0;
    if (terms & TERM_DIHEDRAL) {
      const cosPhi0 = this.cosPhi0;
      const sinPhi0 = this.sinPhi0;
      const k1 = prm.kDihedral1;
      const k3 = prm.kDihedral3;
      for (let i = 0, a = 0; i < n - 3; i++, a += 3) {
        const b1x = x[a + 3] - x[a];
        const b1y = x[a + 4] - x[a + 1];
        const b1z = x[a + 5] - x[a + 2];
        const b2x = x[a + 6] - x[a + 3];
        const b2y = x[a + 7] - x[a + 4];
        const b2z = x[a + 8] - x[a + 5];
        const b3x = x[a + 9] - x[a + 6];
        const b3y = x[a + 10] - x[a + 7];
        const b3z = x[a + 11] - x[a + 8];
        const n1x = b1y * b2z - b1z * b2y;
        const n1y = b1z * b2x - b1x * b2z;
        const n1z = b1x * b2y - b1y * b2x;
        const n2x = b2y * b3z - b2z * b3y;
        const n2y = b2z * b3x - b2x * b3z;
        const n2z = b2x * b3y - b2y * b3x;
        let n1sq = n1x * n1x + n1y * n1y + n1z * n1z;
        let n2sq = n2x * n2x + n2y * n2y + n2z * n2z;
        if (n1sq < NORMAL2_MIN) n1sq = NORMAL2_MIN;
        if (n2sq < NORMAL2_MIN) n2sq = NORMAL2_MIN;
        let g2 = b2x * b2x + b2y * b2y + b2z * b2z;
        if (g2 < NORMAL2_MIN) g2 = NORMAL2_MIN;
        const g = Math.sqrt(g2);
        const invNN = 1 / Math.sqrt(n1sq * n2sq);
        const cosPhi = (n1x * n2x + n1y * n2y + n1z * n2z) * invNN;
        const sinPhi = g * (b1x * n2x + b1y * n2y + b1z * n2z) * invNN;
        // Δ = φ - φ0 through the angle-difference identities (no atan2 needed).
        const c = cosPhi * cosPhi0[i] + sinPhi * sinPhi0[i];
        const s = sinPhi * cosPhi0[i] - cosPhi * sinPhi0[i];
        const c3 = c * (4 * c * c - 3);
        const s3 = s * (3 - 4 * s * s);
        eDih += k1 * (1 - c) + k3 * (1 - c3);
        const dVdPhi = k1 * s + 3 * k3 * s3;
        // dφ/dr_i = -(|b2|/|n1|²) n1,  dφ/dr_l = +(|b2|/|n2|²) n2
        const ci = (-dVdPhi * -g) / n1sq;
        const cl = (-dVdPhi * g) / n2sq;
        const fix = ci * n1x;
        const fiy = ci * n1y;
        const fiz = ci * n1z;
        const flx = cl * n2x;
        const fly = cl * n2y;
        const flz = cl * n2z;
        const sA = (b1x * b2x + b1y * b2y + b1z * b2z) / g2;
        const tB = (b3x * b2x + b3y * b2y + b3z * b2z) / g2;
        // F_j = -F_i - sA F_i + tB F_l,  F_k = -F_l + sA F_i - tB F_l
        const fjx = -fix - sA * fix + tB * flx;
        const fjy = -fiy - sA * fiy + tB * fly;
        const fjz = -fiz - sA * fiz + tB * flz;
        f[a] += fix;
        f[a + 1] += fiy;
        f[a + 2] += fiz;
        f[a + 3] += fjx;
        f[a + 4] += fjy;
        f[a + 5] += fjz;
        f[a + 6] -= fix + fjx + flx;
        f[a + 7] -= fiy + fjy + fly;
        f[a + 8] -= fiz + fjz + flz;
        f[a + 9] += flx;
        f[a + 10] += fly;
        f[a + 11] += flz;
      }
    }

    // ---- native contacts ---------------------------------------------------
    const repCut2 = this.repCut2;
    const repInvCut6 = this.repInvCut6;
    const repInvCut7 = this.repInvCut7;
    const repA = this.repPrefactor;
    let eContact = 0;
    if (terms & TERM_CONTACT) {
      const ci = this.contactI;
      const cj = this.contactJ;
      const sig2 = this.contactSigma2;
      const strength = this.contactStrength;
      // Both multipliers and their product are limited (they are plain public
      // fields, so the limit is enforced here as well as in GoEngine's setters).
      const scale = this.contactScale > 0 ? (this.contactScale < MAX_CONTACT_MULTIPLIER ? this.contactScale : MAX_CONTACT_MULTIPLIER) : 0;
      const epsScale = prm.epsContact * scale;
      const epsC = prm.epsContact;
      const epsMax = prm.epsContact * MAX_CONTACT_MULTIPLIER;
      const nc = this.nContacts;
      for (let k = 0; k < nc; k++) {
        const i3 = 3 * ci[k];
        const j3 = 3 * cj[k];
        const dx = x[i3] - x[j3];
        const dy = x[i3 + 1] - x[j3 + 1];
        const dz = x[i3 + 2] - x[j3 + 2];
        let u = dx * dx + dy * dy + dz * dz;
        if (u < R2_MIN) u = R2_MIN;
        const inv = 1 / u;
        const s2 = sig2[k] * inv;
        const s4 = s2 * s2;
        const s10 = s4 * s4 * s2;
        const s12 = s10 * s2;
        let st = strength[k];
        if (!(st > 0)) st = 0;
        else if (st > MAX_CONTACT_MULTIPLIER) st = MAX_CONTACT_MULTIPLIER;
        let eps = epsScale * st;
        if (eps > epsMax) eps = epsMax;
        let e = eps * (5 * s12 - 6 * s10);
        let g = 60 * eps * (s12 - s10) * inv;
        if (eps < epsC && u < repCut2) {
          // Weakened contact: the missing fraction behaves like a non-native pair.
          const w = (1 - eps / epsC) * repA;
          const inv3 = inv * inv * inv;
          const inv6 = inv3 * inv3;
          e += w * (inv6 - repInvCut6 + 6 * repInvCut7 * (u - repCut2));
          g += 12 * w * (inv6 * inv - repInvCut7);
        }
        eContact += e;
        const gx = g * dx;
        const gy = g * dy;
        const gz = g * dz;
        f[i3] += gx;
        f[i3 + 1] += gy;
        f[i3 + 2] += gz;
        f[j3] -= gx;
        f[j3 + 1] -= gy;
        f[j3 + 2] -= gz;
      }
    }

    // ---- non-native repulsion ----------------------------------------------
    let eRep = 0;
    if (terms & TERM_REPULSIVE) {
      let start: Int32Array;
      let list: Int32Array;
      if (this.useList) {
        if (this.listIsStale(x)) this.buildNeighborList(x);
        start = this.nbrStart;
        list = this.nbrJ3;
      } else {
        start = this.pairStart;
        list = this.pairJ3;
      }
      const g12 = 12 * repA;
      let acc = 0;
      for (let i = 0, i3 = 0; i < n; i++, i3 += 3) {
        const end = start[i + 1];
        let p = start[i];
        if (p === end) continue;
        const xi = x[i3];
        const yi = x[i3 + 1];
        const zi = x[i3 + 2];
        let fx = 0;
        let fy = 0;
        let fz = 0;
        for (; p < end; p++) {
          const j3 = list[p];
          const dx = xi - x[j3];
          const dy = yi - x[j3 + 1];
          const dz = zi - x[j3 + 2];
          let u = dx * dx + dy * dy + dz * dz;
          if (u < repCut2) {
            if (u < R2_MIN) u = R2_MIN;
            const inv = 1 / u;
            const inv3 = inv * inv * inv;
            const inv6 = inv3 * inv3;
            acc += inv6 - repInvCut6 + 6 * repInvCut7 * (u - repCut2);
            const g = g12 * (inv6 * inv - repInvCut7);
            const gx = g * dx;
            const gy = g * dy;
            const gz = g * dz;
            fx += gx;
            fy += gy;
            fz += gz;
            f[j3] -= gx;
            f[j3 + 1] -= gy;
            f[j3 + 2] -= gz;
          }
        }
        f[i3] += fx;
        f[i3 + 1] += fy;
        f[i3 + 2] += fz;
      }
      eRep = repA * acc;
    }

    // ---- pull spring -------------------------------------------------------
    let ePull = 0;
    if (terms & TERM_PULL && this.pullIndex >= 0) {
      const a = 3 * this.pullIndex;
      const k = this.pullStiffness;
      const cap = this.pullForceCap;
      const dx = this.pullX - x[a];
      const dy = this.pullY - x[a + 1];
      const dz = this.pullZ - x[a + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (k * d <= cap) {
        ePull = 0.5 * k * d * d;
        f[a] += k * dx;
        f[a + 1] += k * dy;
        f[a + 2] += k * dz;
      } else {
        // Beyond d_c = cap/k the spring becomes a constant-force tether
        // (energy continues linearly, so it is still a proper potential).
        const dc = cap / k;
        ePull = 0.5 * k * dc * dc + cap * (d - dc);
        const g = cap / d;
        f[a] += g * dx;
        f[a + 1] += g * dy;
        f[a + 2] += g * dz;
      }
    }

    // ---- per-bead force cap --------------------------------------------------
    const cap = this.forceCap;
    const capOn = cap > 0 && cap < Infinity;
    let capCount = 0;
    if (capOn || this.trackMaxForce) {
      const cap2 = capOn ? cap * cap : Infinity;
      let mx = 0;
      for (let a = 0; a < n3; a += 3) {
        const m2 = f[a] * f[a] + f[a + 1] * f[a + 1] + f[a + 2] * f[a + 2];
        if (m2 > mx) mx = m2;
        if (m2 > cap2) {
          const sc = cap / Math.sqrt(m2);
          f[a] *= sc;
          f[a + 1] *= sc;
          f[a + 2] *= sc;
          capCount++;
        }
      }
      this.maxForce = Math.sqrt(mx);
    }
    this.capCount = capCount;
    if (capCount > 0) this.capEvents++;

    const en = this.energy;
    en.bond = eBond;
    en.angle = eAngle;
    en.dihedral = eDih;
    en.contact = eContact;
    en.repulsive = eRep;
    en.pull = ePull;
    const total = eBond + eAngle + eDih + eContact + eRep + ePull;
    en.potential = total;
    return total;
  }
}
