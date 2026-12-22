/**
 * Things we measure on a conformation: Q, per-residue nativeness, RMSD,
 * radius of gyration, and the best rigid superposition onto the native frame.
 * Farrel: you do not need to open this folder.
 *
 * All functions take flat coordinate arrays [x0,y0,z0,x1,...] and allocate
 * nothing (the superposition uses module-level scratch space, which is safe
 * because a worker or a Node process runs this code on a single thread).
 */

type Coords = ArrayLike<number>;

/**
 * Fraction of native contacts formed. Contact k (beads ci[k], cj[k], native
 * distance sigma[k]) is formed when r < qCutoffFactor × sigma[k].
 * If `formed` is given it receives one 0/1 flag per contact.
 * Returns 0 for a model without contacts. Non-finite distances count as broken.
 */
export function fractionNativeContacts(
  x: Coords,
  ci: ArrayLike<number>,
  cj: ArrayLike<number>,
  sigma: ArrayLike<number>,
  qCutoffFactor: number,
  formed?: Uint8Array,
): number {
  const nc = sigma.length;
  if (nc === 0) return 0;
  const q2 = qCutoffFactor * qCutoffFactor;
  let count = 0;
  for (let k = 0; k < nc; k++) {
    const i3 = 3 * ci[k];
    const j3 = 3 * cj[k];
    const dx = x[i3] - x[j3];
    const dy = x[i3 + 1] - x[j3 + 1];
    const dz = x[i3 + 2] - x[j3 + 2];
    const on = dx * dx + dy * dy + dz * dz < q2 * sigma[k] * sigma[k] ? 1 : 0;
    count += on;
    if (formed) formed[k] = on;
  }
  return count / nc;
}

/**
 * Precomputed bookkeeping for per-residue nativeness.
 *
 * nativeness[i] = (formed native contacts of residue i) / (native contacts of
 * residue i), in [0, 1]. A residue with no native contacts at all has no value
 * of its own; it takes the average of the nearest residue on each side along
 * the chain that does have contacts (or 0 if the model has no contacts).
 */
export class NativenessMap {
  readonly n: number;
  /** Number of native contacts each residue takes part in. */
  readonly degree: Int32Array;
  private readonly left: Int32Array;
  private readonly right: Int32Array;
  private readonly counts: Int32Array;

  constructor(
    n: number,
    private readonly ci: ArrayLike<number>,
    private readonly cj: ArrayLike<number>,
  ) {
    this.n = n;
    this.degree = new Int32Array(n);
    this.counts = new Int32Array(n);
    for (let k = 0; k < ci.length; k++) {
      this.degree[ci[k]]++;
      this.degree[cj[k]]++;
    }
    this.left = new Int32Array(n).fill(-1);
    this.right = new Int32Array(n).fill(-1);
    let last = -1;
    for (let i = 0; i < n; i++) {
      if (this.degree[i] > 0) last = i;
      this.left[i] = last;
    }
    last = -1;
    for (let i = n - 1; i >= 0; i--) {
      if (this.degree[i] > 0) last = i;
      this.right[i] = last;
    }
  }

  /** Fill out[0..n) from per-contact formed flags (as written by fractionNativeContacts). */
  compute(formed: ArrayLike<number>, out: Float32Array | Float64Array): void {
    const n = this.n;
    const counts = this.counts;
    const degree = this.degree;
    counts.fill(0);
    const ci = this.ci;
    const cj = this.cj;
    for (let k = 0; k < ci.length; k++) {
      if (formed[k]) {
        counts[ci[k]]++;
        counts[cj[k]]++;
      }
    }
    for (let i = 0; i < n; i++) {
      if (degree[i] > 0) {
        out[i] = counts[i] / degree[i];
        continue;
      }
      const l = this.left[i];
      const r = this.right[i];
      if (l >= 0 && r >= 0) out[i] = 0.5 * (counts[l] / degree[l] + counts[r] / degree[r]);
      else if (l >= 0) out[i] = counts[l] / degree[l];
      else if (r >= 0) out[i] = counts[r] / degree[r];
      else out[i] = 0;
    }
  }
}

/** Radius of gyration (root-mean-square distance from the centroid), Å. */
export function radiusOfGyration(x: Coords, n: number): number {
  if (n <= 0) return 0;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    cx += x[3 * i];
    cy += x[3 * i + 1];
    cz += x[3 * i + 2];
  }
  cx /= n;
  cy /= n;
  cz /= n;
  let s = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[3 * i] - cx;
    const dy = x[3 * i + 1] - cy;
    const dz = x[3 * i + 2] - cz;
    s += dx * dx + dy * dy + dz * dz;
  }
  return Math.sqrt(s / n);
}

/**
 * A rigid motion that maps simulation coordinates onto the reference frame:
 *   aligned = rotation · p + translation
 * rotation is a proper rotation (determinant +1), stored row-major:
 *   aligned.x = R[0] p.x + R[1] p.y + R[2] p.z + t[0], and so on.
 */
export interface Superposition {
  rotation: Float64Array;
  translation: Float64Array;
  /** Cα RMSD after this superposition, Å. */
  rmsd: number;
}

export function createSuperposition(): Superposition {
  const rotation = new Float64Array(9);
  rotation[0] = 1;
  rotation[4] = 1;
  rotation[8] = 1;
  return { rotation, translation: new Float64Array(3), rmsd: 0 };
}

const jacA = new Float64Array(16);
const jacV = new Float64Array(16);

/**
 * Eigen-decomposition of the symmetric 4×4 matrix in jacA by cyclic Jacobi
 * rotations. On return jacA's diagonal holds the eigenvalues and the columns of
 * jacV the eigenvectors. Unconditionally stable, which matters more here than
 * speed (it runs once per frame, not once per step).
 */
function jacobi4(): void {
  const a = jacA;
  const v = jacV;
  v.fill(0);
  v[0] = 1;
  v[5] = 1;
  v[10] = 1;
  v[15] = 1;
  for (let sweep = 0; sweep < 40; sweep++) {
    let off = 0;
    let diag = 0;
    for (let p = 0; p < 4; p++) {
      diag += a[5 * p] * a[5 * p];
      for (let q = p + 1; q < 4; q++) off += a[4 * p + q] * a[4 * p + q];
    }
    if (off <= 1e-30 * (diag + off) || off === 0) break;
    for (let p = 0; p < 3; p++) {
      for (let q = p + 1; q < 4; q++) {
        const apq = a[4 * p + q];
        if (apq === 0) continue;
        const theta = (a[5 * q] - a[5 * p]) / (2 * apq);
        const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < 4; k++) {
          const akp = a[4 * k + p];
          const akq = a[4 * k + q];
          a[4 * k + p] = c * akp - s * akq;
          a[4 * k + q] = s * akp + c * akq;
        }
        for (let k = 0; k < 4; k++) {
          const apk = a[4 * p + k];
          const aqk = a[4 * q + k];
          a[4 * p + k] = c * apk - s * aqk;
          a[4 * q + k] = s * apk + c * aqk;
        }
        for (let k = 0; k < 4; k++) {
          const vkp = v[4 * k + p];
          const vkq = v[4 * k + q];
          v[4 * k + p] = c * vkp - s * vkq;
          v[4 * k + q] = s * vkp + c * vkq;
        }
      }
    }
  }
}

/**
 * Optimal rigid superposition of x onto ref (both n beads), by Horn's unit
 * quaternion method. Only proper rotations are considered, so a mirror image
 * is NOT mapped onto its original. Fills `out` and returns the RMSD.
 */
export function superpose(x: Coords, ref: Coords, n: number, out: Superposition): number {
  const R = out.rotation;
  const t = out.translation;
  if (n <= 0) {
    R.fill(0);
    R[0] = 1;
    R[4] = 1;
    R[8] = 1;
    t.fill(0);
    out.rmsd = 0;
    return 0;
  }
  let pcx = 0;
  let pcy = 0;
  let pcz = 0;
  let qcx = 0;
  let qcy = 0;
  let qcz = 0;
  for (let i = 0; i < n; i++) {
    pcx += x[3 * i];
    pcy += x[3 * i + 1];
    pcz += x[3 * i + 2];
    qcx += ref[3 * i];
    qcy += ref[3 * i + 1];
    qcz += ref[3 * i + 2];
  }
  pcx /= n;
  pcy /= n;
  pcz /= n;
  qcx /= n;
  qcy /= n;
  qcz /= n;
  let sxx = 0;
  let sxy = 0;
  let sxz = 0;
  let syx = 0;
  let syy = 0;
  let syz = 0;
  let szx = 0;
  let szy = 0;
  let szz = 0;
  let pp = 0;
  let qq = 0;
  for (let i = 0; i < n; i++) {
    const px = x[3 * i] - pcx;
    const py = x[3 * i + 1] - pcy;
    const pz = x[3 * i + 2] - pcz;
    const qx = ref[3 * i] - qcx;
    const qy = ref[3 * i + 1] - qcy;
    const qz = ref[3 * i + 2] - qcz;
    pp += px * px + py * py + pz * pz;
    qq += qx * qx + qy * qy + qz * qz;
    sxx += px * qx;
    sxy += px * qy;
    sxz += px * qz;
    syx += py * qx;
    syy += py * qy;
    syz += py * qz;
    szx += pz * qx;
    szy += pz * qy;
    szz += pz * qz;
  }
  // Horn's symmetric 4×4 matrix; its top eigenvector is the rotation quaternion.
  const a = jacA;
  a[0] = sxx + syy + szz;
  a[1] = a[4] = syz - szy;
  a[2] = a[8] = szx - sxz;
  a[3] = a[12] = sxy - syx;
  a[5] = sxx - syy - szz;
  a[6] = a[9] = sxy + syx;
  a[7] = a[13] = szx + sxz;
  a[10] = -sxx + syy - szz;
  a[11] = a[14] = syz + szy;
  a[15] = -sxx - syy + szz;
  jacobi4();
  let best = 0;
  for (let k = 1; k < 4; k++) if (a[5 * k] > a[5 * best]) best = k;
  const lambda = a[5 * best];
  let q0 = jacV[best];
  let q1 = jacV[4 + best];
  let q2 = jacV[8 + best];
  let q3 = jacV[12 + best];
  const qn = Math.sqrt(q0 * q0 + q1 * q1 + q2 * q2 + q3 * q3);
  if (qn > 0 && Number.isFinite(qn)) {
    q0 /= qn;
    q1 /= qn;
    q2 /= qn;
    q3 /= qn;
  } else {
    q0 = 1;
    q1 = 0;
    q2 = 0;
    q3 = 0;
  }
  R[0] = q0 * q0 + q1 * q1 - q2 * q2 - q3 * q3;
  R[1] = 2 * (q1 * q2 - q0 * q3);
  R[2] = 2 * (q1 * q3 + q0 * q2);
  R[3] = 2 * (q1 * q2 + q0 * q3);
  R[4] = q0 * q0 - q1 * q1 + q2 * q2 - q3 * q3;
  R[5] = 2 * (q2 * q3 - q0 * q1);
  R[6] = 2 * (q1 * q3 - q0 * q2);
  R[7] = 2 * (q2 * q3 + q0 * q1);
  R[8] = q0 * q0 - q1 * q1 - q2 * q2 + q3 * q3;
  t[0] = qcx - (R[0] * pcx + R[1] * pcy + R[2] * pcz);
  t[1] = qcy - (R[3] * pcx + R[4] * pcy + R[5] * pcz);
  t[2] = qcz - (R[6] * pcx + R[7] * pcy + R[8] * pcz);
  const msd = Math.max(0, (pp + qq - 2 * lambda) / n);
  const rmsd = Math.sqrt(msd);
  out.rmsd = Number.isFinite(rmsd) ? rmsd : 0;
  return out.rmsd;
}

/** Apply a superposition to n beads: out = R·x + t. `out` may be the same array as x. */
export function applySuperposition(
  x: Coords,
  n: number,
  sup: Superposition,
  out: Float64Array | Float32Array | number[],
): void {
  const R = sup.rotation;
  const t = sup.translation;
  for (let i = 0; i < n; i++) {
    const px = x[3 * i];
    const py = x[3 * i + 1];
    const pz = x[3 * i + 2];
    out[3 * i] = R[0] * px + R[1] * py + R[2] * pz + t[0];
    out[3 * i + 1] = R[3] * px + R[4] * py + R[5] * pz + t[1];
    out[3 * i + 2] = R[6] * px + R[7] * py + R[8] * pz + t[2];
  }
}

const scratchSup = createSuperposition();

/** Cα RMSD after optimal proper-rotation superposition (convenience wrapper). */
export function rmsdAfterSuperposition(x: Coords, ref: Coords, n: number): number {
  return superpose(x, ref, n, scratchSup);
}
