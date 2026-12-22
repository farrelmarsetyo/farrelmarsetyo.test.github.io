/**
 * staticProteinPicture: turns a protein's folded shape into the few SVG paths
 * that StaticProtein draws. No React, no browser, no Three.js: the same
 * function can run in a build step to precompute the picture.
 * Farrel: you do not need to open this file.
 *
 * How the drawing is made:
 * 1. The Cα positions are turned so the broadest side faces the viewer (the
 *    same pose the live view starts in).
 * 2. As in any cartoon of a protein, helices are drawn along their axis and the
 *    zig-zag of strands is evened out; loops pass through their Cα positions.
 * 3. A smooth curve is laid through the points and cut into runs by depth
 *    (drawn far to near) and by thickness (helix, strand, loop).
 * 4. A run that passes in front of another part of the chain gets a gap
 *    ("halo") around it, so over and under can be told apart. Everything is
 *    one colour, like a line drawing.
 */
import type { GoModel } from '../../simulation/types';

/** What prepareStaticProtein needs from a model. */
export type StaticProteinModel = Pick<GoModel, 'n' | 'native' | 'ss'>;

export interface StaticProteinStroke {
  /** SVG path data, whole numbers in viewBox units. */
  d: string;
  /** Stroke width, viewBox units. */
  w: number;
  /** Draw a background-coloured gap around this stroke (it passes in front of something). */
  halo: boolean;
}

export interface StaticProteinPicture {
  /** viewBox is "0 0 width height". */
  width: number;
  height: number;
  /** Extra width of the gap around a stroke with halo: true, viewBox units. */
  haloWidth: number;
  /** In drawing order: farthest first. */
  strokes: StaticProteinStroke[];
}

/** Depth is cut into this many layers; a layer further back is drawn first. */
const LAYERS = 8;

/** The longer side of the picture, viewBox units. */
const SIZE = 1000;
/** Thickness in Å by secondary structure. */
const WIDTH_HELIX = 2;
const WIDTH_STRAND = 1.4;
const WIDTH_LOOP = 0.6;
const HALO = 1.3;
/** Empty space around the molecule, Å. */
const MARGIN = 1.2;
/** Points sampled along each residue-to-residue piece when looking for crossings. */
const SAMPLES = 4;

const EMPTY: StaticProteinPicture = { width: SIZE, height: SIZE, haloWidth: 0, strokes: [] };

/** Rows = principal axes of the points, longest spread first, right-handed (Jacobi on the 3×3 covariance). */
function principalAxes(p: readonly number[], n: number): number[] {
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    cx += p[3 * i];
    cy += p[3 * i + 1];
    cz += p[3 * i + 2];
  }
  cx /= n;
  cy /= n;
  cz /= n;
  const a = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const x = p[3 * i] - cx;
    const y = p[3 * i + 1] - cy;
    const z = p[3 * i + 2] - cz;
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
  const v = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  for (let sweep = 0; sweep < 24; sweep++) {
    const off = Math.abs(a[1]) + Math.abs(a[2]) + Math.abs(a[5]);
    if (off < 1e-12 * (Math.abs(a[0]) + Math.abs(a[4]) + Math.abs(a[8]) + 1e-30)) break;
    for (let i = 0; i < 2; i++) {
      for (let j = i + 1; j < 3; j++) {
        const aij = a[3 * i + j];
        if (Math.abs(aij) < 1e-300) continue;
        const theta = (a[4 * j] - a[4 * i]) / (2 * aij);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < 3; k++) {
          const aki = a[3 * k + i];
          const akj = a[3 * k + j];
          a[3 * k + i] = c * aki - s * akj;
          a[3 * k + j] = s * aki + c * akj;
        }
        for (let k = 0; k < 3; k++) {
          const aik = a[3 * i + k];
          const ajk = a[3 * j + k];
          a[3 * i + k] = c * aik - s * ajk;
          a[3 * j + k] = s * aik + c * ajk;
        }
        for (let k = 0; k < 3; k++) {
          const vki = v[3 * k + i];
          const vkj = v[3 * k + j];
          v[3 * k + i] = c * vki - s * vkj;
          v[3 * k + j] = s * vki + c * vkj;
        }
      }
    }
  }
  const order = [0, 1, 2].sort((i, j) => a[4 * j] - a[4 * i]);
  const out = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let row = 0; row < 2; row++) {
    const col = order[row];
    out[3 * row] = v[col];
    out[3 * row + 1] = v[3 + col];
    out[3 * row + 2] = v[6 + col];
  }
  out[6] = out[1] * out[5] - out[2] * out[4];
  out[7] = out[2] * out[3] - out[0] * out[5];
  out[8] = out[0] * out[4] - out[1] * out[3];
  return out.every(Number.isFinite) ? out : [1, 0, 0, 0, 1, 0, 0, 0, 1];
}

/** Weighted average of the points around i (weights for i-h .. i+h), skipping ends of the chain. */
function average(p: readonly number[], n: number, i: number, weights: readonly number[], out: number[]): void {
  const half = (weights.length - 1) / 2;
  let x = 0;
  let y = 0;
  let z = 0;
  let sum = 0;
  for (let k = 0; k < weights.length; k++) {
    const j = i + k - half;
    if (j < 0 || j >= n) continue;
    const w = weights[k];
    x += w * p[3 * j];
    y += w * p[3 * j + 1];
    z += w * p[3 * j + 2];
    sum += w;
  }
  out[3 * i] = x / sum;
  out[3 * i + 1] = y / sum;
  out[3 * i + 2] = z / sum;
}

// Five neighbours with these weights land on the axis of an α-helix (100° per residue).
const HELIX_WEIGHTS = [1, 2, 2, 2, 1];
const STRAND_WEIGHTS = [1, 2, 1];
const ONLY_ITSELF = [1];
/** A part of the chain counts as "behind" another only if it is this much further back, Å... */
const BEHIND = 1.5;
/** ...and at least this many residues away along the chain. */
const APART = 4;

function widthOf(ss: string): number {
  return ss === 'H' ? WIDTH_HELIX : ss === 'E' ? WIDTH_STRAND : WIDTH_LOOP;
}

/**
 * The picture of a folded protein, ready to draw. Pure: the same model always
 * gives the same picture. A model that cannot be drawn (fewer than two
 * residues, numbers that are not numbers) gives an empty picture, never an error.
 */
export function prepareStaticProtein(model: StaticProteinModel): StaticProteinPicture {
  const n = Math.min(model.n, Math.floor(model.native.length / 3));
  if (!(n >= 2)) return EMPTY;
  const native = model.native;
  for (let i = 0; i < 3 * n; i++) if (!Number.isFinite(native[i])) return EMPTY;
  const ss = model.ss;

  // 1. Cartoon points in the molecule's own frame.
  const rough = new Array<number>(3 * n);
  const cartoon = new Array<number>(3 * n);
  for (let i = 0; i < n; i++) {
    const kind = ss[i];
    average(native, n, i, kind === 'H' ? HELIX_WEIGHTS : kind === 'E' ? STRAND_WEIGHTS : ONLY_ITSELF, rough);
  }
  // A second, light pass straightens what is left of the helices' wobble.
  for (let i = 0; i < n; i++) average(rough, n, i, ss[i] === 'H' ? STRAND_WEIGHTS : ONLY_ITSELF, cartoon);

  // 2. Turn: x = longest side, y = second, z = towards the viewer. SVG's y points down.
  const axes = principalAxes(native, n);
  const px = new Array<number>(n);
  const py = new Array<number>(n);
  const pz = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const x = cartoon[3 * i];
    const y = cartoon[3 * i + 1];
    const z = cartoon[3 * i + 2];
    px[i] = axes[0] * x + axes[1] * y + axes[2] * z;
    py[i] = -(axes[3] * x + axes[4] * y + axes[5] * z);
    pz[i] = axes[6] * x + axes[7] * y + axes[8] * z;
  }

  // 3. Fit into the viewBox.
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, px[i]);
    maxX = Math.max(maxX, px[i]);
    minY = Math.min(minY, py[i]);
    maxY = Math.max(maxY, py[i]);
    minZ = Math.min(minZ, pz[i]);
    maxZ = Math.max(maxZ, pz[i]);
  }
  const pad = MARGIN + WIDTH_HELIX / 2 + HALO / 2;
  const spanX = maxX - minX + 2 * pad;
  const spanY = maxY - minY + 2 * pad;
  const scale = SIZE / Math.max(spanX, spanY);
  const width = Math.max(1, Math.round(spanX * scale));
  const height = Math.max(1, Math.round(spanY * scale));
  const X = (x: number): number => Math.round((x - minX + pad) * scale);
  const Y = (y: number): number => Math.round((y - minY + pad) * scale);

  // 4. One curved piece per pair of neighbours (Catmull-Rom written as a cubic Bézier).
  const pieces = n - 1;
  const at = (v: readonly number[], i: number): number => v[i < 0 ? 0 : i >= n ? n - 1 : i];
  const control = (v: readonly number[], k: number, which: 1 | 2): number =>
    which === 1 ? v[k] + (at(v, k + 1) - at(v, k - 1)) / 6 : v[k + 1] - (at(v, k + 2) - v[k]) / 6;
  const zRange = maxZ - minZ || 1;
  const layer = new Array<number>(pieces);
  const thick = new Array<number>(pieces);
  const depth = new Array<number>(pieces);
  // Sample points of each piece, for the crossing test: [x, y] × SAMPLES, viewBox units.
  const samples = new Array<number>(pieces * SAMPLES * 2);
  for (let k = 0; k < pieces; k++) {
    depth[k] = (pz[k] + pz[k + 1]) / 2;
    layer[k] = Math.min(LAYERS - 1, Math.floor(((depth[k] - minZ) / zRange) * LAYERS));
    // Between a helix and a loop the piece is of middle thickness: a short neck, not a sudden stop.
    thick[k] = Math.max(1, Math.round(((widthOf(ss[k]) + widthOf(ss[k + 1])) / 2) * scale));
    const x1 = control(px, k, 1);
    const y1 = control(py, k, 1);
    const x2 = control(px, k, 2);
    const y2 = control(py, k, 2);
    for (let s = 0; s < SAMPLES; s++) {
      const u = (s + 0.5) / SAMPLES;
      const a = (1 - u) ** 3;
      const b = 3 * (1 - u) ** 2 * u;
      const c = 3 * (1 - u) * u ** 2;
      const e = u ** 3;
      samples[2 * (k * SAMPLES + s)] = X(a * px[k] + b * x1 + c * x2 + e * px[k + 1]);
      samples[2 * (k * SAMPLES + s) + 1] = Y(a * py[k] + b * y1 + c * y2 + e * py[k + 1]);
    }
  }

  // 5. Which pieces pass in front of another part of the chain?
  const haloWidth = Math.round(HALO * scale);
  const crosses = (k: number): boolean => {
    for (let j = 0; j < pieces; j++) {
      // Only parts of the chain that are clearly behind, and not this piece's own neighbours.
      // (Neighbours in a tight turn overlap in the picture without one being "in front".)
      if (Math.abs(j - k) < APART || depth[j] > depth[k] - BEHIND) continue;
      const reach = (thick[k] + thick[j]) / 2 + haloWidth / 2;
      for (let s = 0; s < SAMPLES; s++) {
        const x = samples[2 * (k * SAMPLES + s)];
        const y = samples[2 * (k * SAMPLES + s) + 1];
        for (let r = 0; r < SAMPLES; r++) {
          const dx = x - samples[2 * (j * SAMPLES + r)];
          const dy = y - samples[2 * (j * SAMPLES + r) + 1];
          if (dx * dx + dy * dy < reach * reach) return true;
        }
      }
    }
    return false;
  };

  const crossing = new Array<boolean>(pieces);
  for (let k = 0; k < pieces; k++) crossing[k] = crosses(k);
  // The gap starts one piece before the crossing and ends one piece after it, so it never stops halfway across.
  const halo = new Array<boolean>(pieces);
  for (let k = 0; k < pieces; k++) {
    const near = crossing[k] || (k > 0 && crossing[k - 1]) || (k < pieces - 1 && crossing[k + 1]);
    // Not on a neck next to a thicker piece: the gap would cut a notch into that piece's rounded end.
    const neck = (k > 0 && thick[k - 1] > thick[k]) || (k < pieces - 1 && thick[k + 1] > thick[k]);
    halo[k] = near && !neck;
  }

  // 6. Runs: neighbouring pieces in the same layer, equally thick and alike in halo, become one path.
  interface Run {
    from: number;
    to: number;
    depth: number;
  }
  const runs: Run[] = [];
  for (let k = 0; k < pieces; k++) {
    const last = runs[runs.length - 1];
    if (last && layer[last.from] === layer[k] && thick[last.from] === thick[k] && halo[last.from] === halo[k]) {
      last.to = k;
      last.depth += depth[k];
    } else {
      runs.push({ from: k, to: k, depth: depth[k] });
    }
  }
  for (const run of runs) run.depth /= run.to - run.from + 1;
  runs.sort((a, b) => layer[a.from] - layer[b.from] || a.depth - b.depth || a.from - b.from);

  const strokes: StaticProteinStroke[] = runs.map((run) => {
    let d = `M${X(px[run.from])} ${Y(py[run.from])}`;
    for (let k = run.from; k <= run.to; k++) {
      const end = `${X(control(px, k, 2))} ${Y(control(py, k, 2))} ${X(px[k + 1])} ${Y(py[k + 1])}`;
      // After the first piece the incoming control point mirrors the previous one: SVG's short form "S".
      d += k === run.from ? `C${X(control(px, k, 1))} ${Y(control(py, k, 1))} ${end}` : `S${end}`;
    }
    return { d, w: thick[run.from], halo: halo[run.from] };
  });

  return { width, height, haloWidth, strokes };
}
