/**
 * Small geometry helpers shared by the force field, the synthetic test models
 * and the extended-chain builder. Farrel: you do not need to open this folder.
 *
 * Coordinates are flat arrays [x0,y0,z0,x1,...] in Å.
 */

type Coords = ArrayLike<number>;

/** Distance between beads i and j. */
export function distance(x: Coords, i: number, j: number): number {
  const dx = x[3 * i] - x[3 * j];
  const dy = x[3 * i + 1] - x[3 * j + 1];
  const dz = x[3 * i + 2] - x[3 * j + 2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** Angle i-j-k at bead j, in radians, in [0, π]. */
export function bondAngle(x: Coords, i: number, j: number, k: number): number {
  const ax = x[3 * i] - x[3 * j];
  const ay = x[3 * i + 1] - x[3 * j + 1];
  const az = x[3 * i + 2] - x[3 * j + 2];
  const bx = x[3 * k] - x[3 * j];
  const by = x[3 * k + 1] - x[3 * j + 1];
  const bz = x[3 * k + 2] - x[3 * j + 2];
  const cx = ay * bz - az * by;
  const cy = az * bx - ax * bz;
  const cz = ax * by - ay * bx;
  return Math.atan2(Math.sqrt(cx * cx + cy * cy + cz * cz), ax * bx + ay * by + az * bz);
}

/**
 * Dihedral angle i-j-k-l in radians, in (-π, π], IUPAC sign convention
 * (a right-handed α-helix has Cα virtual dihedrals of about +50°).
 */
export function dihedralAngle(x: Coords, i: number, j: number, k: number, l: number): number {
  const b1x = x[3 * j] - x[3 * i];
  const b1y = x[3 * j + 1] - x[3 * i + 1];
  const b1z = x[3 * j + 2] - x[3 * i + 2];
  const b2x = x[3 * k] - x[3 * j];
  const b2y = x[3 * k + 1] - x[3 * j + 1];
  const b2z = x[3 * k + 2] - x[3 * j + 2];
  const b3x = x[3 * l] - x[3 * k];
  const b3y = x[3 * l + 1] - x[3 * k + 1];
  const b3z = x[3 * l + 2] - x[3 * k + 2];
  const n1x = b1y * b2z - b1z * b2y;
  const n1y = b1z * b2x - b1x * b2z;
  const n1z = b1x * b2y - b1y * b2x;
  const n2x = b2y * b3z - b2z * b3y;
  const n2y = b2z * b3x - b2x * b3z;
  const n2z = b2x * b3y - b2y * b3x;
  const g = Math.sqrt(b2x * b2x + b2y * b2y + b2z * b2z);
  const sinPart = g * (b1x * n2x + b1y * n2y + b1z * n2z);
  const cosPart = n1x * n2x + n1y * n2y + n1z * n2z;
  return Math.atan2(sinPart, cosPart);
}

/**
 * Build a chain from internal coordinates (the "NeRF" construction).
 *   bonds[i]     length of bond i–(i+1),            i = 0..n-2
 *   angles[i]    angle at bead i+1 (i, i+1, i+2),   i = 0..n-3, radians
 *   dihedrals[i] dihedral (i, i+1, i+2, i+3),       i = 0..n-4, radians
 * Writes 3n coordinates into out. Bead 0 sits at the origin, bead 1 on +x.
 */
export function buildChain(
  n: number,
  bonds: ArrayLike<number>,
  angles: ArrayLike<number>,
  dihedrals: ArrayLike<number>,
  out: Float64Array | number[],
): void {
  if (n <= 0) return;
  out[0] = 0;
  out[1] = 0;
  out[2] = 0;
  if (n === 1) return;
  out[3] = bonds[0];
  out[4] = 0;
  out[5] = 0;
  if (n === 2) return;
  const t0 = angles[0];
  out[6] = out[3] - bonds[1] * Math.cos(t0);
  out[7] = bonds[1] * Math.sin(t0);
  out[8] = 0;
  for (let d = 3; d < n; d++) {
    const a = 3 * (d - 3);
    const b = 3 * (d - 2);
    const c = 3 * (d - 1);
    const len = bonds[d - 1];
    const theta = angles[d - 2];
    const phi = dihedrals[d - 3];
    let bcx = out[c] - out[b];
    let bcy = out[c + 1] - out[b + 1];
    let bcz = out[c + 2] - out[b + 2];
    const bcn = 1 / Math.sqrt(bcx * bcx + bcy * bcy + bcz * bcz);
    bcx *= bcn;
    bcy *= bcn;
    bcz *= bcn;
    const abx = out[b] - out[a];
    const aby = out[b + 1] - out[a + 1];
    const abz = out[b + 2] - out[a + 2];
    let nx = aby * bcz - abz * bcy;
    let ny = abz * bcx - abx * bcz;
    let nz = abx * bcy - aby * bcx;
    const nn = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
    nx *= nn;
    ny *= nn;
    nz *= nn;
    const mx = ny * bcz - nz * bcy;
    const my = nz * bcx - nx * bcz;
    const mz = nx * bcy - ny * bcx;
    const ct = -len * Math.cos(theta);
    const sc = len * Math.sin(theta) * Math.cos(phi);
    const ss = len * Math.sin(theta) * Math.sin(phi);
    out[3 * d] = out[c] + ct * bcx + sc * mx + ss * nx;
    out[3 * d + 1] = out[c + 1] + ct * bcy + sc * my + ss * ny;
    out[3 * d + 2] = out[c + 2] + ct * bcz + sc * mz + ss * nz;
  }
}

/** Translate the chain so that its centroid is at the origin. */
export function centerOnOrigin(x: Float64Array | number[], n: number): void {
  if (n <= 0) return;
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
  for (let i = 0; i < n; i++) {
    x[3 * i] -= cx;
    x[3 * i + 1] -= cy;
    x[3 * i + 2] -= cz;
  }
}
