/**
 * viewFrame.ts: the rigid motion between the simulation's ENGINE frame and the
 * drawn VIEW frame (see contracts.ts), and the helpers that convert between them.
 * Farrel: you do not need to open this folder.
 *
 *     view = Rv · (engine − o)          engine = Rvᵀ · view + o
 *
 * Pure arithmetic (no three, no DOM), so it is tested in Node.
 *
 * The chain tumbles in the engine frame, as a molecule in solution does (30 to
 * 40 degrees a second for the bundled proteins). A folded protein that swivels
 * like that cannot be read, so the view cancels the tumbling. Rv is kept as two
 * rotations, Rv = W · B:
 *
 *  - B (engine axes -> "buffer" frame) changes once per snapshot, in track().
 *    From one snapshot to the next it turns by exactly as much as the snapshot's
 *    best superposition on the native structure turned, so in the buffer frame a
 *    folded chain does not tumble AT ALL (not "follows with a lag": exactly).
 *    How much of that is applied rises with Q: nothing below 0.35 (an open chain
 *    has no orientation worth holding), all of it above 0.75. Each snapshot is
 *    rotated by its own B before the two latest are blended (snapshotBuffer.ts).
 *  - W (buffer frame -> view) changes once per frame, in update(). It eases
 *    towards the orientation in which the native structure is shown in its fixed
 *    pose (see setModel), and, while there is little structure and the chain is
 *    stretched, so that its end-to-end line lies along the long side of the
 *    canvas (at once when a new extended chain appears, gradually otherwise).
 *  - o is the centroid of each snapshot, so the engine's recentring never shows
 *    and a chain that is pulled along stays in the middle of the canvas.
 *  - hold(true), used while a residue is pulled, freezes B and W: the chain is
 *    then seen from fixed engine axes and turns visibly when the pull turns it.
 * Every one of these is the same rotation and shift for all beads: a camera
 * move. Distances inside the chain are untouched.
 */

/** Rv (row-major 3×3) and o (engine frame, Å). Read-only for everyone but ViewFrame. */
export interface ViewTransform {
  readonly rotation: Float32Array;
  readonly origin: Float32Array;
}

/** Engine point (x, y, z) -> view frame, written to out[offset .. offset+2]. */
export function engineToView(t: ViewTransform, x: number, y: number, z: number, out: Float32Array | number[], offset = 0): void {
  const r = t.rotation;
  const o = t.origin;
  const px = x - o[0];
  const py = y - o[1];
  const pz = z - o[2];
  out[offset] = r[0] * px + r[1] * py + r[2] * pz;
  out[offset + 1] = r[3] * px + r[4] * py + r[5] * pz;
  out[offset + 2] = r[6] * px + r[7] * py + r[8] * pz;
}

/** View point (x, y, z) -> engine frame, written to out[offset .. offset+2]. */
export function viewToEngine(t: ViewTransform, x: number, y: number, z: number, out: Float32Array | number[], offset = 0): void {
  const r = t.rotation;
  const o = t.origin;
  out[offset] = r[0] * x + r[3] * y + r[6] * z + o[0];
  out[offset + 1] = r[1] * x + r[4] * y + r[7] * z + o[1];
  out[offset + 2] = r[2] * x + r[5] * y + r[8] * z + o[2];
}

/**
 * Rotate n points that are already centred (engine axes, origin subtracted)
 * into the view frame: out = Rv · centred. `out` may not be `centred`.
 */
export function rotateCentred(rotation: Float32Array, centred: Float32Array, n: number, out: Float32Array): void {
  const r0 = rotation[0];
  const r1 = rotation[1];
  const r2 = rotation[2];
  const r3 = rotation[3];
  const r4 = rotation[4];
  const r5 = rotation[5];
  const r6 = rotation[6];
  const r7 = rotation[7];
  const r8 = rotation[8];
  for (let i = 0; i < 3 * n; i += 3) {
    const x = centred[i];
    const y = centred[i + 1];
    const z = centred[i + 2];
    out[i] = r0 * x + r1 * y + r2 * z;
    out[i + 1] = r3 * x + r4 * y + r5 * z;
    out[i + 2] = r6 * x + r7 * y + r8 * z;
  }
}

/** Centroid of n points into out[0..2]. */
export function centroid(positions: ArrayLike<number>, n: number, out: Float32Array | number[]): void {
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < 3 * n; i += 3) {
    cx += positions[i];
    cy += positions[i + 1];
    cz += positions[i + 2];
  }
  const inv = n > 0 ? 1 / n : 0;
  out[0] = cx * inv;
  out[1] = cy * inv;
  out[2] = cz * inv;
}

// ---- small quaternion kit: [x, y, z, w] -------------------------------------------

type Quat = Float64Array;

/** Row-major rotation matrix -> unit quaternion. */
export function quatFromMatrix(m: ArrayLike<number>, out: Quat): void {
  const m00 = m[0];
  const m11 = m[4];
  const m22 = m[8];
  const trace = m00 + m11 + m22;
  let x: number;
  let y: number;
  let z: number;
  let w: number;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    w = 0.25 / s;
    x = (m[7] - m[5]) * s;
    y = (m[2] - m[6]) * s;
    z = (m[3] - m[1]) * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    w = (m[7] - m[5]) / s;
    x = 0.25 * s;
    y = (m[1] + m[3]) / s;
    z = (m[2] + m[6]) / s;
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    w = (m[2] - m[6]) / s;
    x = (m[1] + m[3]) / s;
    y = 0.25 * s;
    z = (m[5] + m[7]) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    w = (m[3] - m[1]) / s;
    x = (m[2] + m[6]) / s;
    y = (m[5] + m[7]) / s;
    z = 0.25 * s;
  }
  const len = Math.hypot(x, y, z, w);
  if (!(len > 0) || !Number.isFinite(len)) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    out[3] = 1;
    return;
  }
  out[0] = x / len;
  out[1] = y / len;
  out[2] = z / len;
  out[3] = w / len;
}

/** Unit quaternion -> row-major rotation matrix. */
export function matrixFromQuat(q: ArrayLike<number>, out: Float32Array | Float64Array): void {
  const x = q[0];
  const y = q[1];
  const z = q[2];
  const w = q[3];
  out[0] = 1 - 2 * (y * y + z * z);
  out[1] = 2 * (x * y - z * w);
  out[2] = 2 * (x * z + y * w);
  out[3] = 2 * (x * y + z * w);
  out[4] = 1 - 2 * (x * x + z * z);
  out[5] = 2 * (y * z - x * w);
  out[6] = 2 * (x * z - y * w);
  out[7] = 2 * (y * z + x * w);
  out[8] = 1 - 2 * (x * x + y * y);
}

/** out = a ⊗ b (apply b first, then a). `out` may be a or b. */
function quatMultiply(a: ArrayLike<number>, b: ArrayLike<number>, out: Quat): void {
  const ax = a[0];
  const ay = a[1];
  const az = a[2];
  const aw = a[3];
  const bx = b[0];
  const by = b[1];
  const bz = b[2];
  const bw = b[3];
  out[0] = aw * bx + ax * bw + ay * bz - az * by;
  out[1] = aw * by - ax * bz + ay * bw + az * bx;
  out[2] = aw * bz + ax * by - ay * bx + az * bw;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
}

function quatNormalize(q: Quat): void {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (!(len > 0) || !Number.isFinite(len)) {
    q[0] = 0;
    q[1] = 0;
    q[2] = 0;
    q[3] = 1;
    return;
  }
  q[0] /= len;
  q[1] /= len;
  q[2] /= len;
  q[3] /= len;
}

/** Move q a fraction f (0..1) of the way to `target` along the shorter arc. Returns the angle moved, radians. */
function quatApproach(q: Quat, target: ArrayLike<number>, f: number): number {
  let dot = q[0] * target[0] + q[1] * target[1] + q[2] * target[2] + q[3] * target[3];
  const sign = dot < 0 ? -1 : 1;
  dot = Math.min(1, Math.abs(dot));
  const angle = 2 * Math.acos(dot);
  if (angle < 1e-6 || f <= 0) return 0;
  const half = angle / 2;
  const sinHalf = Math.sin(half);
  let a: number;
  let b: number;
  if (sinHalf < 1e-6) {
    a = 1 - f;
    b = f;
  } else {
    a = Math.sin((1 - f) * half) / sinHalf;
    b = Math.sin(f * half) / sinHalf;
  }
  q[0] = a * q[0] + sign * b * target[0];
  q[1] = a * q[1] + sign * b * target[1];
  q[2] = a * q[2] + sign * b * target[2];
  q[3] = a * q[3] + sign * b * target[3];
  quatNormalize(q);
  return angle * f;
}

function smoothstep(lo: number, hi: number, v: number): number {
  const t = v <= lo ? 0 : v >= hi ? 1 : (v - lo) / (hi - lo);
  return t * t * (3 - 2 * t);
}

/**
 * Principal axes of a set of points (rows of `out`, row-major 3×3, longest
 * spread first, right-handed). Jacobi iteration on the 3×3 covariance matrix.
 */
export function principalAxes(positions: ArrayLike<number>, n: number, out: Float64Array): void {
  const c = [0, 0, 0];
  centroid(positions, n, c);
  // Symmetric covariance, upper triangle.
  const a = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 3 * n; i += 3) {
    const x = positions[i] - c[0];
    const y = positions[i + 1] - c[1];
    const z = positions[i + 2] - c[2];
    a[0] += x * x;
    a[1] += x * y;
    a[2] += x * z;
    a[4] += y * y;
    a[5] += y * z;
    a[8] += z * z;
  }
  a[3] = a[1];
  a[6] = a[2];
  a[7] = a[5];
  // v: columns become the eigenvectors.
  const v = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  for (let sweep = 0; sweep < 24; sweep++) {
    const off = Math.abs(a[1]) + Math.abs(a[2]) + Math.abs(a[5]);
    if (off < 1e-12 * (Math.abs(a[0]) + Math.abs(a[4]) + Math.abs(a[8]) + 1e-30)) break;
    for (let p = 0; p < 2; p++) {
      for (let q = p + 1; q < 3; q++) {
        const apq = a[3 * p + q];
        if (Math.abs(apq) < 1e-300) continue;
        const theta = (a[3 * q + q] - a[3 * p + p]) / (2 * apq);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const cs = 1 / Math.sqrt(t * t + 1);
        const sn = t * cs;
        for (let k = 0; k < 3; k++) {
          const akp = a[3 * k + p];
          const akq = a[3 * k + q];
          a[3 * k + p] = cs * akp - sn * akq;
          a[3 * k + q] = sn * akp + cs * akq;
        }
        for (let k = 0; k < 3; k++) {
          const apk = a[3 * p + k];
          const aqk = a[3 * q + k];
          a[3 * p + k] = cs * apk - sn * aqk;
          a[3 * q + k] = sn * apk + cs * aqk;
        }
        for (let k = 0; k < 3; k++) {
          const vkp = v[3 * k + p];
          const vkq = v[3 * k + q];
          v[3 * k + p] = cs * vkp - sn * vkq;
          v[3 * k + q] = sn * vkp + cs * vkq;
        }
      }
    }
  }
  const order = [0, 1, 2].sort((i, j) => a[4 * j] - a[4 * i]);
  for (let row = 0; row < 2; row++) {
    const col = order[row];
    out[3 * row] = v[col];
    out[3 * row + 1] = v[3 + col];
    out[3 * row + 2] = v[6 + col];
  }
  // Third axis = first × second, so the set is right-handed whatever signs Jacobi produced.
  out[6] = out[1] * out[5] - out[2] * out[4];
  out[7] = out[2] * out[3] - out[0] * out[5];
  out[8] = out[0] * out[4] - out[1] * out[3];
  let ok = true;
  for (let k = 0; k < 9; k++) ok = ok && Number.isFinite(out[k]);
  if (!ok) {
    out.fill(0);
    out[0] = 1;
    out[4] = 1;
    out[8] = 1;
  }
}

/** Along which screen direction the long side of the molecule is laid. */
export type LongAxis = 'x' | 'y';

/** Q below which the native superposition is ignored, and above which it is followed fully. */
const FOLLOW_Q_LOW = 0.35;
const FOLLOW_Q_HIGH = 0.75;
/** Time constants, seconds. */
const FOLLOW_SECONDS = 0.6;
const LAY_OUT_SECONDS = 1.6;
/**
 * The superposition of two consecutive snapshots differing by more than this (radians, 17°) is not
 * tumbling (that is about 1° per snapshot) but a different best fit, or a gap in time: it is not
 * cancelled at once but eased to, like any other change of orientation.
 */
const MAX_CANCEL_ANGLE = 0.3;
/** Cα–Cα distance along the chain, Å (for "how stretched is the chain"). */
const BOND = 3.8;
/** A protein with at least this many strand residues is shown with its sheet facing the camera. */
const MIN_SHEET_RESIDUES = 8;

/**
 * The pose a native structure is shown in: rows of `out` (row-major 3×3, right-handed) are the
 * directions, in the structure's own frame, that become screen x (right), screen y (up) and z
 * (towards the camera) when the canvas is wider than tall.
 *
 *  - With a β-sheet (ss has 'E'): the camera looks straight at the sheet, from the side on which the
 *    rest of the protein (the helix packed against it) is BEHIND it, so every strand and its arrowhead
 *    is seen. The normal of the sheet is the direction in which its strand residues are spread least.
 *  - Without: the flattest side faces the camera.
 * In both cases the long side of what is then seen lies along x.
 * (Principal axes alone are not enough: protein G is nearly as thick as it is wide, 4.8 against
 * 4.9 Å, so "flattest side" is a coin toss there and showed the sheet edge-on.)
 */
export function nativePose(native: ArrayLike<number>, n: number, ss: string | undefined, out: Float64Array): void {
  principalAxes(native, n, out);
  if (ss === undefined || ss.length !== n) return;
  let strands = 0;
  for (let i = 0; i < n; i++) if (ss[i] === 'E') strands++;
  if (strands < MIN_SHEET_RESIDUES || strands === n) return;
  const sheet = new Float64Array(3 * strands);
  const sheetCentre = [0, 0, 0];
  const restCentre = [0, 0, 0];
  let k = 0;
  for (let i = 0; i < n; i++) {
    const into = ss[i] === 'E' ? sheetCentre : restCentre;
    for (let a = 0; a < 3; a++) into[a] += native[3 * i + a];
    if (ss[i] === 'E') {
      sheet[k++] = native[3 * i];
      sheet[k++] = native[3 * i + 1];
      sheet[k++] = native[3 * i + 2];
    }
  }
  const axes = new Float64Array(9);
  principalAxes(sheet, strands, axes);
  // z: the sheet's normal, pointing from the rest of the protein to the sheet (so the sheet is in front).
  let zx = axes[6];
  let zy = axes[7];
  let zz = axes[8];
  const side =
    (sheetCentre[0] / strands - restCentre[0] / (n - strands)) * zx +
    (sheetCentre[1] / strands - restCentre[1] / (n - strands)) * zy +
    (sheetCentre[2] / strands - restCentre[2] / (n - strands)) * zz;
  if (side < 0) {
    zx = -zx;
    zy = -zy;
    zz = -zz;
  }
  // Any two directions across the view, then the one along which the whole protein is longest.
  let ux = axes[0] - (axes[0] * zx + axes[1] * zy + axes[2] * zz) * zx;
  let uy = axes[1] - (axes[0] * zx + axes[1] * zy + axes[2] * zz) * zy;
  let uz = axes[2] - (axes[0] * zx + axes[1] * zy + axes[2] * zz) * zz;
  const ul = Math.hypot(ux, uy, uz);
  if (!(ul > 1e-6)) return;
  ux /= ul;
  uy /= ul;
  uz /= ul;
  const vx = zy * uz - zz * uy;
  const vy = zz * ux - zx * uz;
  const vz = zx * uy - zy * ux;
  const c = [0, 0, 0];
  centroid(native, n, c);
  let cuu = 0;
  let cuv = 0;
  let cvv = 0;
  for (let i = 0; i < 3 * n; i += 3) {
    const dx = native[i] - c[0];
    const dy = native[i + 1] - c[1];
    const dz = native[i + 2] - c[2];
    const pu = dx * ux + dy * uy + dz * uz;
    const pv = dx * vx + dy * vy + dz * vz;
    cuu += pu * pu;
    cuv += pu * pv;
    cvv += pv * pv;
  }
  const theta = 0.5 * Math.atan2(2 * cuv, cuu - cvv);
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const xx = cos * ux + sin * vx;
  const xy = cos * uy + sin * vy;
  const xz = cos * uz + sin * vz;
  const result = [xx, xy, xz, zy * xz - zz * xy, zz * xx - zx * xz, zx * xy - zy * xx, zx, zy, zz];
  if (!result.every(Number.isFinite)) return;
  out.set(result);
}

export class ViewFrame {
  /** Rv = W · B and o for the latest snapshot. Its arrays are updated in place. */
  readonly transform: ViewTransform = { rotation: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]), origin: new Float32Array(3) };
  /** B for the latest snapshot: rotate its (centred) positions by this before they are blended. */
  readonly bufferRotation = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  /** W: rotate the blended positions by this to draw them. */
  readonly viewRotation = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);

  private readonly b = new Float64Array([0, 0, 0, 1]);
  private readonly w = new Float64Array([0, 0, 0, 1]);
  private readonly poseQ = new Float64Array([0, 0, 0, 1]);
  /** The superposition of the previous snapshot (engine -> native frame). */
  private readonly lastR = new Float64Array([0, 0, 0, 1]);
  private hasLast = false;
  /** Where W is eased to: pose · R · Bᵀ for the latest snapshot. */
  private readonly wTarget = new Float64Array([0, 0, 0, 1]);
  private readonly axes = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  private readonly scratchQ = new Float64Array(4);
  private readonly scratchR = new Float64Array(4);
  private readonly scratchM = new Float64Array(9);
  private readonly scratchC = new Float32Array(3);
  private longAxis: LongAxis = 'x';
  private held = false;
  private n = 0;

  /** A protein was loaded: work out the pose its native structure is shown in (`ss`: 'H' | 'E' | 'C' per residue). */
  setModel(native: ArrayLike<number>, n: number, ss?: string): void {
    this.n = n;
    nativePose(native, n, ss, this.axes);
    this.updatePose();
    this.held = false;
    this.hasLast = false;
    this.b.set([0, 0, 0, 1]);
    this.w.set(this.poseQ);
    this.wTarget.set(this.poseQ);
    this.writeMatrices();
  }

  /** Lay the long side of the molecule along the wider side of the canvas. */
  setLongAxis(axis: LongAxis): void {
    if (axis === this.longAxis) return;
    this.longAxis = axis;
    this.updatePose();
    this.updateTarget();
  }

  private updatePose(): void {
    const a = this.axes;
    const m = this.scratchM;
    if (this.longAxis === 'x') {
      m.set(a);
    } else {
      // rows (−a2, a1, a3): longest axis -> screen y, still right-handed.
      m[0] = -a[3];
      m[1] = -a[4];
      m[2] = -a[5];
      m[3] = a[0];
      m[4] = a[1];
      m[5] = a[2];
      m[6] = a[6];
      m[7] = a[7];
      m[8] = a[8];
    }
    quatFromMatrix(m, this.poseQ);
  }

  /** wTarget = pose · R · Bᵀ, for the superposition R of the latest snapshot. */
  private updateTarget(): void {
    if (!this.hasLast) {
      this.wTarget.set(this.poseQ);
      return;
    }
    const t = this.wTarget;
    quatMultiply(this.poseQ, this.lastR, t);
    const c = this.scratchQ;
    c[0] = -this.b[0];
    c[1] = -this.b[1];
    c[2] = -this.b[2];
    c[3] = this.b[3];
    quatMultiply(t, c, t);
    quatNormalize(t);
  }

  /**
   * Freeze (true) or release (false) the rotation. Frozen while a residue is pulled, so that a point
   * under the cursor is a fixed direction from the chain's centre in the engine frame.
   */
  hold(on: boolean): void {
    this.held = on;
  }

  get isHeld(): boolean {
    return this.held;
  }

  /**
   * The origin o for one snapshot, written to out[0..2] and to transform.origin: its centroid.
   * Broken data leaves the transform alone and gives NaN (the snapshot buffer then refuses the snapshot).
   */
  originFor(positions: ArrayLike<number>, n: number, out: Float32Array): void {
    const c = this.scratchC;
    centroid(positions, n, c);
    if (!Number.isFinite(c[0]) || !Number.isFinite(c[1]) || !Number.isFinite(c[2])) {
      out[0] = NaN;
      out[1] = NaN;
      out[2] = NaN;
      return;
    }
    const o = this.transform.origin;
    o[0] = c[0];
    o[1] = c[1];
    o[2] = c[2];
    out[0] = c[0];
    out[1] = c[1];
    out[2] = c[2];
  }

  /**
   * Once per snapshot, before it is given to the snapshot buffer: B for this snapshot (bufferRotation).
   * `snapshotRotation` is the snapshot's best superposition on the native structure, `q` its fraction
   * of native contacts, `fresh` true for a new chain (nothing to compare it with).
   */
  track(snapshotRotation: ArrayLike<number>, q: number, fresh: boolean): void {
    for (let k = 0; k < 9; k++) if (!Number.isFinite(snapshotRotation[k])) return;
    const r = this.scratchR;
    quatFromMatrix(snapshotRotation, r);
    const follow = smoothstep(FOLLOW_Q_LOW, FOLLOW_Q_HIGH, q);
    if (this.hasLast && !fresh && !this.held && follow > 0) {
      // d = R_prevᵀ · R: how the chain turned in the engine frame since the previous snapshot. B ← B · d^follow.
      const d = this.scratchQ;
      const l = this.lastR;
      d[0] = -l[0];
      d[1] = -l[1];
      d[2] = -l[2];
      d[3] = l[3];
      quatMultiply(d, r, d);
      if (d[3] < 0) {
        d[0] = -d[0];
        d[1] = -d[1];
        d[2] = -d[2];
        d[3] = -d[3];
      }
      const sinHalf = Math.hypot(d[0], d[1], d[2]);
      const angle = 2 * Math.atan2(sinHalf, d[3]);
      if (angle > 1e-9 && angle < MAX_CANCEL_ANGLE) {
        const half = 0.5 * angle * follow;
        const s = Math.sin(half) / sinHalf;
        d[0] *= s;
        d[1] *= s;
        d[2] *= s;
        d[3] = Math.cos(half);
        quatMultiply(this.b, d, this.b);
        quatNormalize(this.b);
      }
    }
    this.lastR.set(r);
    this.hasLast = true;
    this.updateTarget();
    this.writeMatrices();
  }

  /** Jump straight to the target orientation (first snapshot of a protein). Call after track(). */
  snap(q: number): void {
    if (smoothstep(FOLLOW_Q_LOW, FOLLOW_Q_HIGH, q) > 0.5) this.w.set(this.wTarget);
    this.writeMatrices();
  }

  /**
   * Once per frame. `blended` are the interpolated positions in the buffer frame (origin subtracted,
   * rotated by B). Returns the angle W turned, radians (0 when held or settled), so the stage knows
   * whether the picture changed.
   */
  update(dt: number, q: number, blended: Float32Array): number {
    if (this.held || !(dt > 0)) return 0;
    let moved = 0;
    const follow = smoothstep(FOLLOW_Q_LOW, FOLLOW_Q_HIGH, q);
    if (follow > 0) moved += quatApproach(this.w, this.wTarget, 1 - Math.exp((-dt * follow) / FOLLOW_SECONDS));
    if (follow < 1) moved += this.layOut(blended, (1 - follow) * (1 - Math.exp(-dt / LAY_OUT_SECONDS)));
    if (moved > 0) this.writeMatrices();
    return moved;
  }

  /**
   * A new, stretched chain has just appeared (start of a fold run): lay it
   * along the long side of the canvas at once, rather than easing there.
   */
  layOutNow(blended: Float32Array): void {
    if (this.held) return;
    if (this.layOut(blended, 1) > 0) this.writeMatrices();
  }

  /**
   * Turn W by `fraction` (0..1) of the smallest rotation that lays the chain's
   * end-to-end line along the long axis, weighted by how stretched the chain
   * is (nothing below 30 % of its full length). Returns the angle turned.
   */
  private layOut(blended: Float32Array, fraction: number): number {
    const n = this.n;
    if (n < 2 || !(fraction > 0)) return 0;
    const last = 3 * (n - 1);
    const ex = blended[last] - blended[0];
    const ey = blended[last + 1] - blended[1];
    const ez = blended[last + 2] - blended[2];
    const len = Math.hypot(ex, ey, ez);
    const stretched = smoothstep(0.3, 0.7, len / ((n - 1) * BOND));
    if (!(stretched > 0) || !(len > 1e-6)) return 0;
    // End-to-end direction in the view frame, with W as it is now.
    matrixFromQuat(this.w, this.scratchM);
    const m = this.scratchM;
    let ux = (m[0] * ex + m[1] * ey + m[2] * ez) / len;
    let uy = (m[3] * ex + m[4] * ey + m[5] * ez) / len;
    let uz = (m[6] * ex + m[7] * ey + m[8] * ez) / len;
    if ((this.longAxis === 'x' ? ux : uy) < 0) {
      ux = -ux;
      uy = -uy;
      uz = -uz;
    }
    // Smallest rotation taking u to the long axis A: about u × A, by the angle between them.
    let kx: number;
    let ky: number;
    let kz: number;
    let cos: number;
    if (this.longAxis === 'x') {
      kx = 0;
      ky = uz;
      kz = -uy;
      cos = ux;
    } else {
      kx = -uz;
      ky = 0;
      kz = ux;
      cos = uy;
    }
    const sin = Math.hypot(kx, ky, kz);
    if (!(sin > 1e-6)) return 0;
    const angle = Math.atan2(sin, cos) * stretched * (fraction > 1 ? 1 : fraction);
    const s = Math.sin(angle / 2) / sin;
    const step = this.scratchQ;
    step[0] = kx * s;
    step[1] = ky * s;
    step[2] = kz * s;
    step[3] = Math.cos(angle / 2);
    quatMultiply(step, this.w, this.w);
    quatNormalize(this.w);
    return angle;
  }

  private writeMatrices(): void {
    matrixFromQuat(this.b, this.bufferRotation);
    matrixFromQuat(this.w, this.viewRotation);
    quatMultiply(this.w, this.b, this.scratchQ);
    quatNormalize(this.scratchQ);
    matrixFromQuat(this.scratchQ, this.transform.rotation);
  }
}
