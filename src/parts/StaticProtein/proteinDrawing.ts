/**
 * proteinDrawing: turns a protein's folded shape into the flat pieces that
 * StaticProtein draws as an SVG. No React, no browser, no Three.js.
 * Farrel: you do not need to open this file.
 *
 * The drawing is the same ribbon the live view shows, seen from the side the
 * live view starts on, so the still picture and the moving protein look like
 * one object:
 * 1. The Cα positions are turned into the live view's starting pose
 *    (src/protein/viewFrame.ts, nativePose).
 * 2. The live view's own shape code (src/protein/ribbon/ribbonShape.ts) lays
 *    the ribbon through them: a wide tape for helices, flat arrows for
 *    strands, a thin tube for loops.
 * 3. The ribbon is cut into short slices along the chain. Each slice is
 *    flattened onto the page: its outline is one small polygon.
 * 4. The slices are drawn from the back to the front. A slice that passes in
 *    front of another part of the chain first cuts a thin gap in the page
 *    colour around itself, which is how a pen drawing shows over and under.
 * 5. Each slice gets one of a few shades by how much it faces the light.
 *
 * Nothing here knows a colour: the pieces carry a tone (loop, helix, strand)
 * and a shade number, and StaticProtein.css turns those into the site's
 * colours.
 */
import { RibbonShape, SIDES, SUBDIVISIONS } from '../../protein/ribbon/ribbonShape';
import { centroid, nativePose } from '../../protein/viewFrame';
import type { GoModel } from '../../simulation/types';

/** What prepareProteinDrawing needs from a model. */
export type ProteinDrawingModel = Pick<GoModel, 'n' | 'native' | 'ss'>;

/** Which part of the protein a piece belongs to. */
export type DrawingTone = 'loop' | 'helix' | 'strand';

export interface DrawingPiece {
  /** The piece's outline: SVG path data, whole numbers in viewBox units. */
  d: string;
  /**
   * 'gap': not a piece of the protein but the gap that is cut around the next
   * one (drawn in the page colour, a little larger than the piece).
   */
  kind: DrawingTone | 'gap';
  /** How much the piece faces the light: 0 (turned away) .. DRAWING_SHADES - 1 (facing it). 0 for a gap. */
  shade: number;
}

export interface ProteinDrawing {
  /** viewBox is "0 0 width height". */
  width: number;
  height: number;
  /** In drawing order: farthest first. */
  pieces: DrawingPiece[];
}

/** Along which side of the picture the molecule's long side lies: 'x' for a wide area, 'y' for a tall one. */
export type DrawingLongSide = 'x' | 'y';

/** Number of shades a piece can have. StaticProtein.css has one rule per shade. */
export const DRAWING_SHADES = 8;

/** The longer side of the picture, viewBox units. */
const SIZE = 2000;
/** Empty space around the molecule, Å. */
const MARGIN = 1.2;
/** Rings of the ribbon's mesh per slice (the mesh has SUBDIVISIONS rings per residue). */
const STRIDE = 2;
/**
 * Slices closer than this along the chain are one continuous piece of ribbon: no gap is cut between
 * them. Half a residue: the front and the back of one turn of a helix are further apart than that.
 */
const SAME_PIECE = (0.5 * SUBDIVISIONS) / STRIDE;
/** After a gap is cut, the slices up to this many places away along the chain are drawn again over it. */
const MEND = 3;
/** How much room (viewBox units) the gap takes around a slice, for deciding which slices it touches. */
const GAP_REACH = 12;
/** Where the light comes from: the same direction as in the live view (x right, y up, z towards the eye). */
const LIGHT: readonly [number, number, number] = [-0.4, 0.7, 1];
/** A slice lit less than LIT_LOW gets shade 0, more than LIT_HIGH the top shade. */
const LIT_LOW = 0.3;
const LIT_HIGH = 0.82;

const EMPTY: ProteinDrawing = { width: SIZE, height: SIZE, pieces: [] };

interface Slice {
  /** Outline as [x0, y0, x1, y1, ...], viewBox units. */
  outline: number[];
  d: string;
  kind: DrawingTone;
  shade: number;
  /** Average distance towards the eye, Å. */
  depth: number;
  /** Place along the chain (0 = first). */
  order: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** Outline (convex hull) of 2D points given as [x0, y0, x1, y1, ...]; returns the same layout, counter-clockwise. */
export function outlineOf(points: readonly number[]): number[] {
  const count = points.length >> 1;
  const index = Array.from({ length: count }, (_, i) => i);
  index.sort((a, b) => points[2 * a] - points[2 * b] || points[2 * a + 1] - points[2 * b + 1]);
  const turn = (o: number, a: number, b: number): number =>
    (points[2 * a] - points[2 * o]) * (points[2 * b + 1] - points[2 * o + 1]) - (points[2 * a + 1] - points[2 * o + 1]) * (points[2 * b] - points[2 * o]);
  const hull: number[] = [];
  for (const i of index) {
    while (hull.length >= 2 && turn(hull[hull.length - 2], hull[hull.length - 1], i) <= 0) hull.pop();
    hull.push(i);
  }
  const lower = hull.length + 1;
  for (let k = count - 2; k >= 0; k--) {
    const i = index[k];
    while (hull.length >= lower && turn(hull[hull.length - 2], hull[hull.length - 1], i) <= 0) hull.pop();
    hull.push(i);
  }
  hull.pop();
  const out: number[] = [];
  for (const i of hull) out.push(points[2 * i], points[2 * i + 1]);
  return out;
}

function pathOf(outline: readonly number[]): string {
  let d = '';
  for (let i = 0; i < outline.length; i += 2) d += `${i === 0 ? 'M' : 'L'}${outline[i]} ${outline[i + 1]}`;
  return `${d}Z`;
}

/**
 * The drawing of a folded protein. Pure: the same model always gives the same
 * drawing. A model that cannot be drawn (fewer than two residues, numbers
 * that are not numbers) gives an empty drawing, never an error.
 */
export function prepareProteinDrawing(model: ProteinDrawingModel, longSide: DrawingLongSide = 'x'): ProteinDrawing {
  const n = Math.min(model.n, Math.floor(model.native.length / 3));
  if (!(n >= 2)) return EMPTY;
  const native = model.native;
  for (let i = 0; i < 3 * n; i++) if (!Number.isFinite(native[i])) return EMPTY;
  const ss = typeof model.ss === 'string' && model.ss.length === n ? model.ss : 'C'.repeat(n);

  // 1. The pose the live view starts in. Rows of `axes`: screen x, screen y (up), towards the eye.
  const axes = new Float64Array(9);
  nativePose(native, n, ss, axes);
  if (longSide === 'y') {
    // The long side upright: (x, y) -> (-y, x), as the live view does on a tall canvas.
    for (let k = 0; k < 3; k++) {
      const x = axes[k];
      axes[k] = -axes[3 + k];
      axes[3 + k] = x;
    }
  }
  const middle = [0, 0, 0];
  centroid(native, n, middle);
  const posed = new Float32Array(3 * n);
  for (let i = 0; i < 3 * n; i += 3) {
    const x = native[i] - middle[0];
    const y = native[i + 1] - middle[1];
    const z = native[i + 2] - middle[2];
    posed[i] = axes[0] * x + axes[1] * y + axes[2] * z;
    posed[i + 1] = axes[3] * x + axes[4] * y + axes[5] * z;
    posed[i + 2] = axes[6] * x + axes[7] * y + axes[8] * z;
  }

  // 2. The live view's ribbon through those points, fully formed. The "colours" are used as labels:
  //    red = how much of a helix a ring is, green = how much of a strand.
  const shape = new RibbonShape();
  shape.setModel(n, ss);
  shape.setPalette([0, 0, 0], [0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 0]);
  const drawn = shape.update({ n, positions: posed, nativeness: new Float32Array(n).fill(1), highlight: new Float32Array(n), dt: 0, discontinuity: true });
  if (!drawn) return EMPTY;
  const vertices = shape.positions;
  const normals = shape.normals;
  const labels = shape.colours;
  const main = shape.mainRings;
  for (let i = 0; i < 3 * shape.vertexCount; i++) if (!Number.isFinite(vertices[i])) return EMPTY;

  // 3. Fit into the viewBox. SVG's y points down.
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let v = 0; v < shape.vertexCount; v++) {
    minX = Math.min(minX, vertices[3 * v]);
    maxX = Math.max(maxX, vertices[3 * v]);
    minY = Math.min(minY, -vertices[3 * v + 1]);
    maxY = Math.max(maxY, -vertices[3 * v + 1]);
  }
  const spanX = maxX - minX + 2 * MARGIN;
  const spanY = maxY - minY + 2 * MARGIN;
  const scale = SIZE / Math.max(spanX, spanY);
  const width = Math.max(1, Math.round(spanX * scale));
  const height = Math.max(1, Math.round(spanY * scale));
  const X = (x: number): number => Math.round((x - minX + MARGIN) * scale);
  const Y = (y: number): number => Math.round((-y - minY + MARGIN) * scale);

  const lightLength = Math.hypot(LIGHT[0], LIGHT[1], LIGHT[2]);
  const slices: Slice[] = [];
  /** One slice from a set of mesh vertices. */
  const addSlice = (members: readonly number[], order: number): void => {
    const points: number[] = [];
    let depth = 0;
    let lit = 0;
    let facing = 0;
    let helix = 0;
    let strand = 0;
    for (const v of members) {
      points.push(X(vertices[3 * v]), Y(vertices[3 * v + 1]));
      depth += vertices[3 * v + 2];
      helix += labels[3 * v];
      strand += labels[3 * v + 1];
      // Only the side that is seen counts, each bit by how squarely it is seen.
      const nz = normals[3 * v + 2];
      if (nz > 0.05) {
        const towards = (normals[3 * v] * LIGHT[0] + normals[3 * v + 1] * LIGHT[1] + nz * LIGHT[2]) / lightLength;
        lit += nz * Math.max(0, towards);
        facing += nz;
      }
    }
    const outline = outlineOf(points);
    if (outline.length < 6) return;
    const share = facing > 0 ? lit / facing : 0.5;
    const level = Math.round(((share - LIT_LOW) / (LIT_HIGH - LIT_LOW)) * (DRAWING_SHADES - 1));
    const slice: Slice = {
      outline,
      d: pathOf(outline),
      kind: helix / members.length > 0.5 ? 'helix' : strand / members.length > 0.5 ? 'strand' : 'loop',
      shade: Math.min(DRAWING_SHADES - 1, Math.max(0, level)),
      depth: depth / members.length,
      order,
      minX: Infinity,
      maxX: -Infinity,
      minY: Infinity,
      maxY: -Infinity,
    };
    for (let i = 0; i < outline.length; i += 2) {
      slice.minX = Math.min(slice.minX, outline[i]);
      slice.maxX = Math.max(slice.maxX, outline[i]);
      slice.minY = Math.min(slice.minY, outline[i + 1]);
      slice.maxY = Math.max(slice.maxY, outline[i + 1]);
    }
    slices.push(slice);
  };
  const ring = (r: number, into: number[]): number[] => {
    for (let j = 0; j < SIDES; j++) into.push(r * SIDES + j);
    return into;
  };

  // 4. The rounded ends: every vertex after the main rings belongs to the end it is nearer to.
  const ends: [number[], number[]] = [ring(0, []), ring(main - 1, [])];
  const first = 3 * 0;
  const last = 3 * (main - 1) * SIDES;
  for (let v = main * SIDES; v < shape.vertexCount; v++) {
    const toFirst = Math.hypot(vertices[3 * v] - vertices[first], vertices[3 * v + 1] - vertices[first + 1], vertices[3 * v + 2] - vertices[first + 2]);
    const toLast = Math.hypot(vertices[3 * v] - vertices[last], vertices[3 * v + 1] - vertices[last + 1], vertices[3 * v + 2] - vertices[last + 2]);
    ends[toFirst <= toLast ? 0 : 1].push(v);
  }

  // 5. Slices along the chain: STRIDE rings each. Two rings at the same place (the shoulder of an
  //    arrowhead) have nothing between them, so a slice never spans them: the shoulder stays crisp.
  const ringU = shape.ringU;
  const SAME_PLACE = 1e-6;
  let order = 0;
  addSlice(ends[0], order++);
  let start = 0;
  while (start < main - 1) {
    if (ringU[start + 1] - ringU[start] < SAME_PLACE) {
      start++;
      continue;
    }
    let end = start + 1;
    while (end < main - 1 && ringU[end + 1] - ringU[end] >= SAME_PLACE && ringU[end + 1] - ringU[start] <= STRIDE / SUBDIVISIONS + 1e-4) end++;
    const members: number[] = [];
    for (let r = start; r <= end; r++) ring(r, members);
    addSlice(members, order++);
    start = end;
  }
  addSlice(ends[1], order++);

  // 6. Back to front. A slice that lies over a part of the chain it is not joined to cuts a gap first;
  //    the gap also bites into the slice's own neighbours along the chain, which are then drawn again.
  const sorted = [...slices].sort((a, b) => a.depth - b.depth || a.order - b.order);
  const touches = (a: Slice, b: Slice): boolean =>
    a.minX - GAP_REACH <= b.maxX && a.maxX + GAP_REACH >= b.minX && a.minY - GAP_REACH <= b.maxY && a.maxY + GAP_REACH >= b.minY;
  const pieces: DrawingPiece[] = [];
  const done: Slice[] = [];
  for (const slice of sorted) {
    let crosses = false;
    for (const other of done) {
      if (Math.abs(other.order - slice.order) > SAME_PIECE && touches(slice, other)) {
        crosses = true;
        break;
      }
    }
    if (crosses) {
      pieces.push({ d: slice.d, kind: 'gap', shade: 0 });
      for (const other of done) {
        if (Math.abs(other.order - slice.order) <= MEND && touches(slice, other)) pieces.push({ d: other.d, kind: other.kind, shade: other.shade });
      }
    }
    pieces.push({ d: slice.d, kind: slice.kind, shade: slice.shade });
    done.push(slice);
  }

  return { width, height, pieces };
}
