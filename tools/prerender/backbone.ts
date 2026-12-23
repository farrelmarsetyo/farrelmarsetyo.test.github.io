// The small drawing of the protein on the preview pictures: its backbone as
// a chain of beads, one bead per amino acid, joined by straight lines. That is
// exactly what the folding simulation works with, so the picture promises
// nothing the site does not show.
//
// The positions are the alpha-carbon coordinates of the model that ships with
// the site (src/simulation/data/<PDB id>.json). The chain is turned so that
// its broadest side faces the viewer and its longest direction stands
// upright; parts further away are drawn first, and a part passing in front of
// another leaves a small gap around itself.

/** Width of the gap left on each side of a line that passes in front of another, in picture units. */
const GAP = 4;

export interface BackboneModel {
  /** Number of residues. */
  n: number;
  /** x, y, z of every alpha carbon, in ångström: 3 * n numbers. */
  native: readonly number[];
}

export interface TraceBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TraceColours {
  /** The chain. */
  ink: string;
  /** The gap around a part that passes in front of another. */
  paper: string;
}

/** The three main directions of a cloud of points, longest spread first (rows of a 3 x 3 matrix). */
export function principalAxes(points: readonly number[], n: number): number[][] {
  const mean = [0, 0, 0];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) mean[k] += points[3 * i + k] / n;
  const a = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 0; i < n; i++) {
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) a[r][c] += (points[3 * i + r] - mean[r]) * (points[3 * i + c] - mean[c]);
  }
  // Jacobi rotations: enough sweeps for a 3 x 3 matrix to settle.
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (let sweep = 0; sweep < 32; sweep++) {
    for (const [p, q] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ] as const) {
      if (Math.abs(a[p][q]) < 1e-12) continue;
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1);
      const s = t * c;
      for (let k = 0; k < 3; k++) {
        const akp = a[k][p];
        const akq = a[k][q];
        a[k][p] = c * akp - s * akq;
        a[k][q] = s * akp + c * akq;
      }
      for (let k = 0; k < 3; k++) {
        const apk = a[p][k];
        const aqk = a[q][k];
        a[p][k] = c * apk - s * aqk;
        a[q][k] = s * apk + c * aqk;
      }
      for (let k = 0; k < 3; k++) {
        const vkp = v[k][p];
        const vkq = v[k][q];
        v[k][p] = c * vkp - s * vkq;
        v[k][q] = s * vkp + c * vkq;
      }
    }
  }
  const order = [0, 1, 2].sort((i, j) => a[j][j] - a[i][i]);
  const first = order.slice(0, 2).map((column) => [v[0][column], v[1][column], v[2][column]]);
  // The third is the cross product of the first two, so the picture is never a mirror image of the protein.
  const [e1, e2] = first;
  const e3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  return [e1, e2, e3];
}

/**
 * The chain as SVG, fitted into `box`. Returns '' when there is nothing to
 * draw (fewer than two residues, or a number that is not a number).
 */
export function backboneTrace(model: BackboneModel, box: TraceBox, colours: TraceColours): string {
  const { n, native } = model;
  if (!Number.isInteger(n) || n < 2 || native.length < 3 * n) return '';
  for (let i = 0; i < 3 * n; i++) if (!Number.isFinite(native[i])) return '';
  const [e1, e2, e3] = principalAxes(native, n);
  const dot = (i: number, e: number[]): number => native[3 * i] * e[0] + native[3 * i + 1] * e[1] + native[3 * i + 2] * e[2];
  // Upright: the longest direction runs down the page, the second across it. Turning the second
  // direction's sign keeps this a rotation of the molecule, not its mirror image.
  const flat = Array.from({ length: n }, (_, i) => ({ x: -dot(i, e2), y: dot(i, e1), depth: dot(i, e3) }));
  const xs = flat.map((p) => p.x);
  const ys = flat.map((p) => p.y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const line = Math.max(2, Math.min(6, Math.round(box.height / 110)));
  const bead = line * 1.5;
  const pad = bead + 2;
  const scale = Math.min((box.width - 2 * pad) / Math.max(maxX - minX, 1e-6), (box.height - 2 * pad) / Math.max(maxY - minY, 1e-6));
  const left = box.x + (box.width - (maxX - minX) * scale) / 2;
  const top = box.y + (box.height - (maxY - minY) * scale) / 2;
  const at = flat.map((p) => ({ x: left + (p.x - minX) * scale, y: top + (p.y - minY) * scale, depth: p.depth }));
  const f = (value: number): string => value.toFixed(1);

  // Painter's order: what is further away is drawn first.
  type Piece = { depth: number; svg: string };
  const pieces: Piece[] = [];
  for (let i = 0; i < n - 1; i++) {
    const [a, b] = [at[i], at[i + 1]];
    const d = `M${f(a.x)} ${f(a.y)}L${f(b.x)} ${f(b.y)}`;
    // The gap is cut around the middle of the line only, so it never bites into the line's own two beads.
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const keep = length > 0 ? Math.min(0.45, (bead + GAP) / length) : 0.5;
    const gap =
      keep >= 0.45
        ? ''
        : `<path d="M${f(a.x + (b.x - a.x) * keep)} ${f(a.y + (b.y - a.y) * keep)}L${f(b.x - (b.x - a.x) * keep)} ${f(b.y - (b.y - a.y) * keep)}" stroke="${colours.paper}" stroke-width="${line + 2 * GAP}" stroke-linecap="butt"/>`;
    pieces.push({ depth: (a.depth + b.depth) / 2, svg: `${gap}<path d="${d}" stroke="${colours.ink}" stroke-width="${line}" stroke-linecap="round"/>` });
  }
  for (const p of at) {
    pieces.push({ depth: p.depth, svg: `<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${f(bead)}" fill="${colours.ink}"/>` });
  }
  pieces.sort((a, b) => a.depth - b.depth);
  return `<g fill="none">${pieces.map((piece) => piece.svg).join('')}</g>`;
}
