// Tests for the ribbon's arithmetic (no WebGL needed) and for the Three.js wrapper's buffers.
// Farrel: you do not need to open this file.
import { DynamicDrawUsage } from 'three';
import type { BufferAttribute, Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import type { LoadedModel, StageFrame, StageTheme } from '../contracts';
import model1L2Y from '../../simulation/data/1L2Y.json';
import model1PGB from '../../simulation/data/1PGB.json';
import model1UBQ from '../../simulation/data/1UBQ.json';
import model1YRF from '../../simulation/data/1YRF.json';
import { CartoonRibbon } from './CartoonRibbon';
import { CAP_RINGS, RibbonShape, SIDES, SIZES, SUBDIVISIONS, arrowShoulderStep, findSegments } from './ribbonShape';
import type { RibbonFrame } from './ribbonShape';

interface Chain {
  n: number;
  ss: string;
  positions: Float32Array;
}

const BUNDLED = [model1L2Y, model1YRF, model1PGB, model1UBQ];

function native(model: { n: number; ss: string; native: number[] }): Chain {
  return { n: model.n, ss: model.ss, positions: Float32Array.from(model.native) };
}

function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** A perfectly straight chain along x: every three neighbours are collinear. */
function straight(n: number, ss: string): Chain {
  const positions = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) positions[3 * i] = 3.8 * i;
  return { n, ss, positions };
}

/** A random walk with 3.8 Å steps. */
function coil(n: number, ss: string, seed: number): Chain {
  const next = random(seed);
  const positions = new Float32Array(3 * n);
  let x = 0;
  let y = 0;
  let z = 0;
  for (let i = 0; i < n; i++) {
    positions.set([x, y, z], 3 * i);
    const angle = 2 * Math.PI * next();
    const c = 2 * next() - 1;
    const s = Math.sqrt(1 - c * c);
    x += 3.8 * s * Math.cos(angle);
    y += 3.8 * s * Math.sin(angle);
    z += 3.8 * c;
  }
  return { n, ss, positions };
}

/** An ideal α-helix along z: radius 2.3 Å, 100° and 1.5 Å per residue. */
function helix(n: number): Chain {
  const positions = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    const angle = (i * 100 * Math.PI) / 180;
    positions.set([2.3 * Math.cos(angle), 2.3 * Math.sin(angle), 1.5 * i], 3 * i);
  }
  return { n, ss: 'H'.repeat(n), positions };
}

/** An ideal β-strand along x, zigzag in y. */
function strand(n: number): Chain {
  const positions = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) positions.set([3.3 * i, i % 2 === 0 ? 0.9 : -0.9, 0], 3 * i);
  return { n, ss: 'E'.repeat(n), positions };
}

function frameOf(chain: Chain, nativeness: number, discontinuity = true): RibbonFrame & { nativeness: Float32Array; highlight: Float32Array; positions: Float32Array } {
  return {
    n: chain.n,
    positions: Float32Array.from(chain.positions),
    nativeness: new Float32Array(chain.n).fill(nativeness),
    highlight: new Float32Array(chain.n),
    dt: 1 / 60,
    discontinuity,
  };
}

function build(chain: Chain, nativeness: number): RibbonShape {
  const shape = new RibbonShape();
  shape.setModel(chain.n, chain.ss);
  expect(shape.update(frameOf(chain, nativeness))).toBe(true);
  return shape;
}

function allFinite(values: ArrayLike<number>): boolean {
  for (let i = 0; i < values.length; i++) if (!Number.isFinite(values[i])) return false;
  return true;
}

function vertex(shape: RibbonShape, ring: number, side: number): [number, number, number] {
  const o = 3 * (ring * SIDES + side);
  return [shape.positions[o], shape.positions[o + 1], shape.positions[o + 2]];
}

function distance(a: readonly number[], b: readonly number[]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function middle(a: readonly number[], b: readonly number[]): [number, number, number] {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
}

/** Flat-to-flat size of a ring across its wide and its thin direction (a circle of radius R gives 2R·cos 15° for both). */
function ringSize(shape: RibbonShape, ring: number): { wide: number; thin: number } {
  const q = SIDES / 4;
  const wide = distance(middle(vertex(shape, ring, 0), vertex(shape, ring, SIDES - 1)), middle(vertex(shape, ring, 2 * q - 1), vertex(shape, ring, 2 * q)));
  const thin = distance(middle(vertex(shape, ring, q - 1), vertex(shape, ring, q)), middle(vertex(shape, ring, 3 * q - 1), vertex(shape, ring, 3 * q)));
  return { wide, thin };
}

/** Unit vector across the wide side of a ring. */
function ringAxis(shape: RibbonShape, ring: number): [number, number, number] {
  const q = SIDES / 4;
  const a = middle(vertex(shape, ring, 0), vertex(shape, ring, SIDES - 1));
  const b = middle(vertex(shape, ring, 2 * q - 1), vertex(shape, ring, 2 * q));
  const d = distance(a, b);
  return [(a[0] - b[0]) / d, (a[1] - b[1]) / d, (a[2] - b[2]) / d];
}

/** The main ring nearest to place u along the chain (in residues). */
function ringAt(shape: RibbonShape, u: number): number {
  let best = 0;
  for (let r = 1; r < shape.mainRings; r++) if (Math.abs(shape.ringU[r] - u) < Math.abs(shape.ringU[best] - u)) best = r;
  return best;
}

const COS15 = Math.cos(Math.PI / 12);
/** ringSize of a circle of this radius. */
const round = (radius: number): number => 2 * radius * COS15;

/** Smallest triangle area, and how many triangles face against their vertices' normals. */
function triangles(shape: RibbonShape): { smallestArea: number; insideOut: number; count: number } {
  const p = shape.positions;
  const nrm = shape.normals;
  let smallestArea = Infinity;
  let insideOut = 0;
  for (let t = 0; t < shape.index.length; t += 3) {
    const a = 3 * shape.index[t];
    const b = 3 * shape.index[t + 1];
    const c = 3 * shape.index[t + 2];
    const ux = p[b] - p[a];
    const uy = p[b + 1] - p[a + 1];
    const uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a];
    const vy = p[c + 1] - p[a + 1];
    const vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const area = 0.5 * Math.hypot(nx, ny, nz);
    if (area < smallestArea) smallestArea = area;
    const sx = nrm[a] + nrm[b] + nrm[c];
    const sy = nrm[a + 1] + nrm[b + 1] + nrm[c + 1];
    const sz = nrm[a + 2] + nrm[b + 2] + nrm[c + 2];
    if (nx * sx + ny * sy + nz * sz < 0) insideOut++;
  }
  return { smallestArea, insideOut, count: shape.index.length / 3 };
}

function normalsAreUnit(shape: RibbonShape): boolean {
  const nrm = shape.normals;
  for (let i = 0; i < nrm.length; i += 3) {
    const l = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]);
    if (!(Math.abs(l - 1) < 1e-3)) return false;
  }
  return true;
}

describe('findSegments', () => {
  it('finds the helices and strands of the bundled proteins', () => {
    expect(findSegments(model1L2Y.ss, model1L2Y.n)).toEqual([{ kind: 'H', start: 0, end: 14 }]);
    const pgb = findSegments(model1PGB.ss, model1PGB.n);
    expect(pgb.filter((s) => s.kind === 'E').length).toBe(4);
    expect(pgb.filter((s) => s.kind === 'H').length).toBe(1);
    const ubq = findSegments(model1UBQ.ss, model1UBQ.n);
    expect(ubq.filter((s) => s.kind === 'E').length).toBe(5);
    expect(ubq.filter((s) => s.kind === 'H').length).toBe(2);
  });

  it('treats runs that are too short, unknown letters and a short string as loop', () => {
    expect(findSegments('CHHCECCEEC', 10)).toEqual([{ kind: 'E', start: 7, end: 8 }]);
    expect(findSegments('xx??', 10)).toEqual([]);
    expect(findSegments('HHHHHHHHHHHH', 5)).toEqual([{ kind: 'H', start: 0, end: 4 }]);
  });
});

describe('RibbonShape: layout', () => {
  it('has a fixed number of vertices and triangles per protein, and every triangle uses real vertices', () => {
    for (const model of BUNDLED) {
      const chain = native(model);
      const shape = build(chain, 1);
      const strands = shape.segments.filter((s) => s.kind === 'E').length;
      const rings = (chain.n - 1) * SUBDIVISIONS + 1 + 3 * strands + 2 * CAP_RINGS;
      expect(shape.rings).toBe(rings);
      expect(shape.vertexCount).toBe(rings * SIDES + 2);
      expect(shape.positions.length).toBe(3 * shape.vertexCount);
      expect(shape.normals.length).toBe(3 * shape.vertexCount);
      expect(shape.colours.length).toBe(3 * shape.vertexCount);
      // Bands between rings (two triangles per side) and a fan at each pole. Rings at the same place are not joined.
      const bands = rings - 1 - 2 * strands;
      expect(shape.index.length).toBe(6 * SIDES * bands + 2 * 3 * SIDES);
      const used = new Uint8Array(shape.vertexCount);
      for (const v of shape.index) {
        expect(v).toBeLessThan(shape.vertexCount);
        used[v] = 1;
      }
      expect(used.every((x) => x === 1)).toBe(true);
    }
  });

  it('keeps the same arrays, and the same index, from frame to frame', () => {
    const chain = native(model1UBQ);
    const shape = build(chain, 1);
    const { positions, normals, colours, index } = shape;
    const indexBefore = Array.from(index);
    const next = random(3);
    const frame = frameOf(chain, 1, false);
    for (let k = 0; k < 50; k++) {
      for (let i = 0; i < frame.positions.length; i++) frame.positions[i] += 0.2 * (next() - 0.5);
      for (let i = 0; i < chain.n; i++) frame.nativeness[i] = next();
      expect(shape.update(frame)).toBe(true);
    }
    expect(shape.positions).toBe(positions);
    expect(shape.normals).toBe(normals);
    expect(shape.colours).toBe(colours);
    expect(shape.index).toBe(index);
    expect(Array.from(shape.index)).toEqual(indexBefore);
    expect(shape.version).toBe(51);
  });

  it('works for 10 residues and for 120', () => {
    for (const n of [2, 3, 10, 120]) {
      const ss = n === 120 ? ('C'.repeat(4) + 'E'.repeat(8) + 'C'.repeat(4) + 'H'.repeat(14)).repeat(4) : 'CEEEECHHHH'.slice(0, n);
      for (const chain of [coil(n, ss, 11), straight(n, ss)]) {
        for (const nativeness of [0, 1]) {
          const shape = build(chain, nativeness);
          expect(allFinite(shape.positions)).toBe(true);
          expect(allFinite(shape.normals)).toBe(true);
          expect(normalsAreUnit(shape)).toBe(true);
          expect(shape.vertexCount).toBeLessThan(65536);
        }
      }
    }
  });

  it('draws nothing, and does not fail, for fewer than two residues or a frame of the wrong size', () => {
    const shape = new RibbonShape();
    shape.setModel(1, 'C');
    expect(shape.vertexCount).toBe(0);
    expect(shape.update(frameOf(straight(1, 'C'), 1))).toBe(false);
    shape.setModel(10, 'CCCCCCCCCC');
    expect(shape.update(frameOf(straight(9, 'CCCCCCCCC'), 1))).toBe(false);
    expect(shape.version).toBe(0);
  });
});

describe('RibbonShape: every number is finite and the surface is sound', () => {
  it('native structures: unit normals facing outwards, no zero-area triangles', () => {
    for (const model of BUNDLED) {
      for (const nativeness of [0, 0.45, 1]) {
        const shape = build(native(model), nativeness);
        expect(allFinite(shape.positions)).toBe(true);
        expect(allFinite(shape.colours)).toBe(true);
        expect(normalsAreUnit(shape)).toBe(true);
        const t = triangles(shape);
        expect(t.smallestArea).toBeGreaterThan(1e-6);
        // A sharply bent flat ribbon may pinch a few triangles on the inside of the bend; nothing more than that.
        expect(t.insideOut / t.count).toBeLessThan(0.01);
      }
    }
  });

  it('a perfectly straight chain (every three beads collinear) is a clean tube', () => {
    const chain = straight(40, 'CCEEEEEEEECCCCHHHHHHHHHHHHCCCCEEEEEECCCC');
    for (const nativeness of [0, 1]) {
      const shape = build(chain, nativeness);
      expect(allFinite(shape.positions)).toBe(true);
      expect(normalsAreUnit(shape)).toBe(true);
      const t = triangles(shape);
      expect(t.smallestArea).toBeGreaterThan(1e-6);
      expect(t.insideOut).toBe(0);
    }
    // Unfolded: every vertex of every ring along the chain sits exactly one string radius from the axis.
    const shape = build(chain, 0);
    for (let r = 0; r < shape.mainRings; r++) {
      for (let j = 0; j < SIDES; j++) {
        const v = vertex(shape, r, j);
        expect(Math.hypot(v[1], v[2])).toBeCloseTo(SIZES.open, 4);
      }
    }
  });

  it('random coils', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const chain = coil(76, model1UBQ.ss, seed);
      for (const nativeness of [0, 0.5, 1]) {
        const shape = build(chain, nativeness);
        expect(allFinite(shape.positions)).toBe(true);
        expect(normalsAreUnit(shape)).toBe(true);
      }
    }
  });

  it('beads on top of each other give finite numbers and unit normals', () => {
    const n = 20;
    const ss = 'CEEEEEECCHHHHHHHHHCC';
    const allTogether: Chain = { n, ss, positions: new Float32Array(3 * n).fill(1.5) };
    const pairs = straight(n, ss);
    for (let i = 1; i < n; i += 2) pairs.positions.copyWithin(3 * i, 3 * (i - 1), 3 * i);
    const backAndForth = straight(n, ss);
    for (let i = 0; i < n; i++) backAndForth.positions[3 * i] = i % 2 === 0 ? 0 : 3.8;
    const startTogether = coil(n, ss, 5);
    startTogether.positions.fill(0, 0, 12);
    for (const chain of [allTogether, pairs, backAndForth, startTogether]) {
      for (const nativeness of [0, 1]) {
        const shape = build(chain, nativeness);
        expect(allFinite(shape.positions)).toBe(true);
        expect(allFinite(shape.normals)).toBe(true);
        expect(allFinite(shape.colours)).toBe(true);
        expect(normalsAreUnit(shape)).toBe(true);
      }
    }
  });

  it('refuses a frame with a broken number and keeps the last good shape', () => {
    const chain = native(model1YRF);
    const shape = build(chain, 1);
    const before = Float32Array.from(shape.positions);
    for (const field of ['positions', 'nativeness', 'highlight'] as const) {
      for (const bad of [NaN, Infinity]) {
        const frame = frameOf(chain, 1, false);
        frame[field][7] = bad;
        expect(shape.update(frame)).toBe(false);
        expect(shape.positions).toEqual(before);
      }
    }
    expect(shape.update(frameOf(chain, 1, false))).toBe(true);
    expect(allFinite(shape.positions)).toBe(true);
  });

  it('stays close to the chain', () => {
    for (const model of BUNDLED) {
      const chain = native(model);
      const shape = build(chain, 1);
      // Between two beads the curve is at most half a bond away; the widest part (an arrowhead) adds its half-width.
      const reach = 1.9 + SIZES.arrowHalfWidth + 0.5;
      let worst = 0;
      for (let v = 0; v < shape.vertexCount; v++) {
        let nearest = Infinity;
        for (let i = 0; i < chain.n; i++) {
          const d = Math.hypot(
            shape.positions[3 * v] - chain.positions[3 * i],
            shape.positions[3 * v + 1] - chain.positions[3 * i + 1],
            shape.positions[3 * v + 2] - chain.positions[3 * i + 2],
          );
          if (d < nearest) nearest = d;
        }
        if (nearest > worst) worst = nearest;
      }
      expect(worst).toBeLessThan(reach);
      expect(worst).toBeGreaterThan(SIZES.loop);
    }
  });

  it('goes through the beads outside strands, and within 1.5 Å of them inside', () => {
    const chain = native(model1PGB);
    const shape = build(chain, 1);
    for (let i = 0; i < chain.n; i++) {
      const r = ringAt(shape, i);
      let cx = 0;
      let cy = 0;
      let cz = 0;
      for (let j = 0; j < SIDES; j++) {
        const v = vertex(shape, r, j);
        cx += v[0] / SIDES;
        cy += v[1] / SIDES;
        cz += v[2] / SIDES;
      }
      const off = Math.hypot(cx - chain.positions[3 * i], cy - chain.positions[3 * i + 1], cz - chain.positions[3 * i + 2]);
      if (chain.ss[i] === 'E') expect(off).toBeLessThan(1.5);
      else expect(off).toBeLessThan(1e-3);
    }
  });
});

describe('RibbonShape: shape follows secondary structure and nativeness', () => {
  it('unfolded, every residue is the same thin tube', () => {
    for (const model of BUNDLED) {
      const shape = build(native(model), 0);
      for (let r = 0; r < shape.mainRings; r++) {
        const size = ringSize(shape, r);
        expect(size.wide).toBeCloseTo(round(SIZES.open), 4);
        expect(size.thin).toBeCloseTo(round(SIZES.open), 4);
      }
    }
  });

  it('folded: helices are wide tapes, strands flat bands, loops thin tubes', () => {
    const chain = native(model1UBQ);
    const shape = build(chain, 1);
    for (const s of shape.segments) {
      const mid = ringAt(shape, s.kind === 'E' ? s.start + 0.25 * (s.end - s.start) : (s.start + s.end) / 2);
      const size = ringSize(shape, mid);
      if (s.kind === 'H') {
        expect(size.wide).toBeGreaterThan(2 * SIZES.helixHalfWidth - 0.1);
        expect(size.wide).toBeLessThan(2 * SIZES.helixHalfWidth + 0.01);
        expect(size.thin).toBeLessThan(2 * SIZES.helixHalfThickness + 0.01);
      } else {
        expect(size.wide).toBeGreaterThan(2 * SIZES.strandHalfWidth - 0.1);
        expect(size.wide).toBeLessThan(2 * SIZES.strandHalfWidth + 0.01);
        expect(size.thin).toBeLessThan(2 * SIZES.strandHalfThickness + 0.01);
      }
    }
    // Residues 17..20 of ubiquitin are a loop (CCCCC at 17..21).
    const loop = ringSize(shape, ringAt(shape, 19));
    expect(loop.wide).toBeCloseTo(round(SIZES.loop), 3);
    expect(loop.thin).toBeCloseTo(round(SIZES.loop), 3);
  });

  it('every strand ends in an arrowhead at its C-terminal end (a plain point on a strand of fewer than four residues), and nowhere else', () => {
    let short = 0;
    for (const model of [model1PGB, model1UBQ]) {
      const shape = build(native(model), 1);
      const strands = shape.segments.filter((s) => s.kind === 'E');
      expect(strands.length).toBeGreaterThan(3);
      const wider = new Set<number>();
      const helices = shape.segments.filter((s) => s.kind === 'H');
      for (let r = 0; r < shape.mainRings; r++) {
        const u = shape.ringU[r];
        if (helices.some((h) => u > h.start - 0.5 && u < h.end + 0.5)) continue;
        if (ringSize(shape, r).wide > 2 * SIZES.strandHalfWidth + 0.2) wider.add(r);
      }
      for (const s of strands) {
        const shoulder = arrowShoulderStep(s) / SUBDIVISIONS;
        expect(shoulder).toBeGreaterThan(s.start);
        expect(shoulder).toBeLessThan(s.end);
        expect(s.end - shoulder).toBeLessThanOrEqual(1.3);
        // Just before the shoulder: the strand's own width. Just after: the widest place. At the last residue: a point.
        const before = ringSize(shape, ringAt(shape, shoulder - 1 / SUBDIVISIONS)).wide;
        const after = ringSize(shape, ringAt(shape, shoulder + 1 / SUBDIVISIONS)).wide;
        const tip = ringSize(shape, ringAt(shape, s.end)).wide;
        expect(before).toBeLessThan(2 * SIZES.strandHalfWidth + 0.01);
        if (s.end - s.start + 1 < 4) {
          // Too short for a flared head (it would be most of the strand): it simply narrows to its point.
          short++;
          expect(after).toBeLessThanOrEqual(before + 0.01);
        } else {
          expect(after).toBeGreaterThan(1.3 * before);
        }
        expect(after).toBeLessThan(2 * SIZES.arrowHalfWidth + 0.01);
        expect(tip).toBeLessThan(2 * SIZES.loop + 0.01);
        // The head narrows steadily from the shoulder to the tip.
        let last = Infinity;
        for (let r = 0; r < shape.mainRings; r++) {
          const u = shape.ringU[r];
          if (u <= shoulder || u > s.end) continue;
          const wide = ringSize(shape, r).wide;
          expect(wide).toBeLessThanOrEqual(last);
          last = wide;
          wider.delete(r);
        }
      }
      // Outside the helices, nothing but the arrowheads is wider than a strand.
      expect(wider.size).toBe(0);
    }
    // Ubiquitin has one such strand (residues 48 to 49 in the bundled model's numbering).
    expect(short).toBeGreaterThan(0);
  });

  it('says where each residue is drawn and how wide, for picking and for lines that start at the ribbon', () => {
    const shape = build(native(model1PGB), 1);
    const n = shape.n;
    expect(shape.drawnCentre.length).toBe(3 * n);
    expect(shape.drawnHalfWidth.length).toBe(n);
    const p = native(model1PGB).positions;
    let strandShift = 0;
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(shape.drawnCentre[3 * i] - p[3 * i], shape.drawnCentre[3 * i + 1] - p[3 * i + 1], shape.drawnCentre[3 * i + 2] - p[3 * i + 2]);
      // The curve goes through the beads, except in strands, whose zigzag is evened out (by at most about 1.4 Å).
      if (model1PGB.ss[i] === 'E') strandShift = Math.max(strandShift, d);
      else if (model1PGB.ss[i - 1] !== 'E' && model1PGB.ss[i + 1] !== 'E') expect(d).toBeLessThan(0.05);
      expect(d).toBeLessThan(1.6);
      expect(shape.drawnHalfWidth[i]).toBeGreaterThanOrEqual(SIZES.loop - 1e-6);
      expect(shape.drawnHalfWidth[i]).toBeLessThanOrEqual(SIZES.arrowHalfWidth + SIZES.highlightGrow + 1e-6);
    }
    expect(strandShift).toBeGreaterThan(0.3);
    const helix = shape.segments.find((s) => s.kind === 'H');
    if (!helix) throw new Error('protein G has a helix');
    const middle = Math.round((helix.start + helix.end) / 2);
    expect(shape.drawnHalfWidth[middle]).toBeGreaterThan(0.8 * SIZES.helixHalfWidth);
  });

  it('the arrowhead points towards the end of the chain', () => {
    const chain = strand(12);
    const shape = build(chain, 1);
    const s = shape.segments[0];
    expect(s).toEqual({ kind: 'E', start: 0, end: 11 });
    const shoulder = arrowShoulderStep(s) / SUBDIVISIONS;
    // The zigzag is averaged out, so the centre line runs along x and "wide" is across it.
    let widest = 0;
    let widestX = 0;
    for (let r = 0; r < shape.mainRings; r++) {
      const wide = ringSize(shape, r).wide;
      if (wide > widest) {
        widest = wide;
        widestX = vertex(shape, r, 0)[0];
      }
    }
    expect(widestX).toBeGreaterThan(3.3 * shoulder - 0.2);
    expect(widestX).toBeLessThan(3.3 * shoulder + 0.5);
    expect(ringSize(shape, ringAt(shape, 11)).wide).toBeLessThan(widest / 3);
    expect(ringSize(shape, ringAt(shape, 1)).wide).toBeCloseTo(2 * SIZES.strandHalfWidth - 2 * SIZES.strandCorner * (1 - COS15), 2);
  });

  it('widths grow with nativeness', () => {
    const chain = native(model1YRF);
    const r = 5 * SUBDIVISIONS; // residue 5: inside the first helix
    let last = 0;
    for (const nativeness of [0, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 1]) {
      const wide = ringSize(build(chain, nativeness), r).wide;
      expect(wide).toBeGreaterThanOrEqual(last - 1e-6);
      last = wide;
    }
    expect(ringSize(build(chain, 0.2), r).wide).toBeCloseTo(round(SIZES.open), 4);
    expect(ringSize(build(chain, 0.45), r).wide).toBeGreaterThan(1.2);
    expect(ringSize(build(chain, 0.45), r).wide).toBeLessThan(2);
    expect(ringSize(build(chain, 0.7), r).wide).toBeGreaterThan(2.5);
  });

  it('a change of nativeness is eased over time, and one flickering residue hardly shows', () => {
    const chain = native(model1YRF);
    const shape = build(chain, 0);
    const r = 5 * SUBDIVISIONS;
    const frame = frameOf(chain, 1, false);
    shape.update(frame);
    const afterOneFrame = ringSize(shape, r).wide;
    expect(afterOneFrame).toBeLessThan(round(SIZES.open) + 0.05);
    for (let k = 0; k < 15; k++) shape.update(frame);
    const afterQuarterSecond = ringSize(shape, r).wide;
    expect(afterQuarterSecond).toBeGreaterThan(1.2);
    expect(afterQuarterSecond).toBeLessThan(2.6);
    for (let k = 0; k < 120; k++) shape.update(frame);
    const settled = ringSize(shape, r).wide;
    expect(settled).toBeGreaterThan(2 * SIZES.helixHalfWidth - 0.1);
    // One residue dropping out for a frame: barely visible.
    frame.nativeness[5] = 0;
    shape.update(frame);
    expect(ringSize(shape, r).wide).toBeGreaterThan(settled - 0.02);
    // A new chain (discontinuity) is not eased.
    frame.nativeness.fill(0);
    frame.discontinuity = true;
    shape.update(frame);
    expect(ringSize(shape, r).wide).toBeCloseTo(round(SIZES.open), 4);
  });

  it('a helix tape lies on the helix cylinder; a strand lies flat in the plane across its zigzag', () => {
    const h = build(helix(16), 1);
    for (let i = 2; i <= 13; i++) {
      const axis = ringAxis(h, ringAt(h, i));
      // Mostly along the helix axis (z), with no part pointing in or out of the cylinder.
      const angle = (i * 100 * Math.PI) / 180;
      expect(Math.abs(axis[2])).toBeGreaterThan(0.8);
      expect(Math.abs(axis[0] * Math.cos(angle) + axis[1] * Math.sin(angle))).toBeLessThan(0.02);
    }
    const s = build(strand(12), 1);
    for (let i = 1; i <= 8; i++) {
      const axis = ringAxis(s, ringAt(s, i));
      expect(Math.abs(axis[2])).toBeGreaterThan(0.99);
    }
  });
});

describe('RibbonShape: no sudden turns', () => {
  it('the flat side turns smoothly along folded proteins', () => {
    for (const model of BUNDLED) {
      const shape = build(native(model), 1);
      let worst = 1;
      for (let r = 0; r + 1 < shape.mainRings; r++) {
        const size = ringSize(shape, r);
        if (size.wide < 1.5 * size.thin) continue; // round: no flat side to speak of
        const a = ringAxis(shape, r);
        const b = ringAxis(shape, r + 1);
        const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        if (dot < worst) worst = dot;
      }
      // Never more than about 25° from one ring to the next (a half turn would be −1).
      expect(worst).toBeGreaterThan(0.9);
    }
  });

  it('the flat side does not jump while the folded chain jiggles', () => {
    for (const model of [model1PGB, model1UBQ]) {
      const chain = native(model);
      const shape = build(chain, 1);
      const next = random(9);
      const frame = frameOf(chain, 1, false);
      let previous: [number, number, number][] = [];
      for (let k = 0; k < 120; k++) {
        for (let i = 0; i < frame.positions.length; i++) frame.positions[i] = chain.positions[i] + 0.5 * (next() - 0.5);
        shape.update(frame);
        const axes: [number, number, number][] = [];
        for (let r = 0; r < shape.mainRings; r++) axes.push(ringAxis(shape, r));
        if (k > 0) {
          for (let r = 0; r < shape.mainRings; r++) {
            const size = ringSize(shape, r);
            if (size.wide < 3 * size.thin) continue;
            const a = axes[r];
            const b = previous[r];
            // The ribbon looks the same turned half round, so only the line matters, not its sign.
            expect(Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2])).toBeGreaterThan(0.9);
          }
        }
        previous = axes;
      }
    }
  });

  it('a straight open chain does not twist at all (parallel transport)', () => {
    const chain = straight(30, 'C'.repeat(30));
    const shape = build(chain, 0);
    const first = vertex(shape, 0, 0);
    for (let r = 1; r < shape.mainRings; r++) {
      const v = vertex(shape, r, 0);
      expect(v[1]).toBeCloseTo(first[1], 4);
      expect(v[2]).toBeCloseTo(first[2], 4);
    }
  });
});

describe('RibbonShape: ends and colours', () => {
  it('both ends are closed by a rounded cap', () => {
    const chain = straight(12, 'C'.repeat(12));
    const shape = build(chain, 0);
    const startPole = shape.rings * SIDES;
    const endPole = startPole + 1;
    expect(shape.positions[3 * startPole]).toBeCloseTo(-SIZES.open, 4);
    expect(shape.positions[3 * endPole]).toBeCloseTo(3.8 * 11 + SIZES.open, 4);
    expect(shape.normals[3 * startPole]).toBeCloseTo(-1, 5);
    expect(shape.normals[3 * endPole]).toBeCloseTo(1, 5);
    // Cap vertices lie on the sphere round the end bead, and their normals point away from it.
    for (let r = shape.mainRings; r < shape.rings; r++) {
      const centreX = r < shape.mainRings + CAP_RINGS ? 0 : 3.8 * 11;
      for (let j = 0; j < SIDES; j++) {
        const v = vertex(shape, r, j);
        const o = 3 * (r * SIDES + j);
        const d = [v[0] - centreX, v[1], v[2]];
        expect(Math.hypot(d[0], d[1], d[2])).toBeCloseTo(SIZES.open, 4);
        expect((d[0] * shape.normals[o] + d[1] * shape.normals[o + 1] + d[2] * shape.normals[o + 2]) / SIZES.open).toBeCloseTo(1, 4);
      }
    }
    // Every edge is shared by exactly two triangles: the surface has no hole.
    const edges = new Map<number, number>();
    for (let t = 0; t < shape.index.length; t += 3) {
      for (let e = 0; e < 3; e++) {
        const a = shape.index[t + e];
        const b = shape.index[t + ((e + 1) % 3)];
        const key = a < b ? a * shape.vertexCount + b : b * shape.vertexCount + a;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    for (const count of edges.values()) expect(count).toBe(2);
  });

  it('colours: string when open; loop, helix and strand tones when folded; the highlight colour at a marked residue', () => {
    const chain = native(model1PGB);
    const shape = new RibbonShape();
    shape.setModel(chain.n, chain.ss);
    const open = [0.1, 0.1, 0.1];
    const loop = [0.2, 0.2, 0.2];
    const helixTone = [0.3, 0.3, 0.3];
    const strandTone = [0.4, 0.4, 0.4];
    const accent = [0, 0.9, 0];
    shape.setPalette(open, loop, helixTone, strandTone, accent);
    const colourAt = (u: number): number[] => {
      const o = 3 * ringAt(shape, u) * SIDES;
      return [shape.colours[o], shape.colours[o + 1], shape.colours[o + 2]];
    };
    const frame = frameOf(chain, 0);
    shape.update(frame);
    for (const u of [4, 10, 28, 39]) expect(colourAt(u)[0]).toBeCloseTo(0.1, 5);
    frame.nativeness.fill(1);
    shape.update(frame);
    expect(colourAt(4)[0]).toBeCloseTo(0.4, 5); // strand 0..8
    expect(colourAt(28)[0]).toBeCloseTo(0.3, 5); // helix 22..35
    expect(colourAt(38.5)[0]).toBeCloseTo(0.2, 5); // loop 36..40
    const plain = ringSize(shape, ringAt(shape, 28)).wide;
    frame.highlight[28] = 1;
    shape.update(frame);
    expect(colourAt(28)).toEqual([0, expect.closeTo(0.9, 5), 0]);
    expect(colourAt(26)[0]).toBeCloseTo(0.3, 5);
    expect(ringSize(shape, ringAt(shape, 28)).wide).toBeCloseTo(plain + 2 * SIZES.highlightGrow * COS15, 4);
    // All vertices of a ring share one colour.
    for (let r = 0; r < shape.rings; r++) {
      for (let j = 1; j < SIDES; j++) expect(shape.colours[3 * (r * SIDES + j)]).toBe(shape.colours[3 * r * SIDES]);
    }
  });
});

describe('RibbonShape: the per-frame path does not allocate', () => {
  it('thousands of updates leave the heap where it was', () => {
    const chain = coil(120, ('C'.repeat(4) + 'E'.repeat(8) + 'C'.repeat(4) + 'H'.repeat(14)).repeat(4), 2);
    const shape = build(chain, 1);
    // Eight slightly different frames made beforehand, so that the loop below does nothing but call update().
    const next = random(4);
    const frames = Array.from({ length: 8 }, () => {
      const frame = frameOf(chain, 0.5, false);
      for (let i = 0; i < frame.positions.length; i++) frame.positions[i] += 0.3 * (next() - 0.5);
      for (let i = 0; i < chain.n; i++) frame.nativeness[i] = next();
      return frame;
    });
    for (let k = 0; k < 2000; k++) shape.update(frames[k & 7]); // let the engine finish compiling update()
    const before = process.memoryUsage().heapUsed;
    for (let k = 0; k < 4000; k++) shape.update(frames[k & 7]);
    const grown = process.memoryUsage().heapUsed - before;
    // One small array per update would be several hundred kB here. (A collection in between only makes it negative.)
    expect(grown).toBeLessThan(200_000);
  });
});

describe('CartoonRibbon (Three.js buffers, no WebGL)', () => {
  const theme: StageTheme = { bg: [1, 1, 1], text: [0.09, 0.09, 0.11], muted: [0.42, 0.44, 0.48], line: [0.9, 0.9, 0.9], accent: [0.04, 0.43, 0.41] };
  const loaded = (model: { n: number; ss: string; native: number[]; contacts: number[] }): LoadedModel =>
    ({ ...model, native: Float32Array.from(model.native), contacts: Uint16Array.from(model.contacts), nContacts: model.contacts.length / 2 }) as unknown as LoadedModel;
  const stageFrame = (chain: Chain, nativeness: number): StageFrame => ({
    ...frameOf(chain, nativeness),
    halfWidth: new Float32Array(chain.n),
    drawn: new Float32Array(3 * chain.n),
    contactBits: new Uint8Array(0),
    q: nativeness,
    time: 0,
  });

  it('updates the same dynamic attributes in place and never touches the index', () => {
    const ribbon = new CartoonRibbon(theme);
    const mesh = ribbon.object.children[0] as Mesh;
    expect(mesh.visible).toBe(false);
    ribbon.setModel(loaded(model1UBQ));
    const geometry = mesh.geometry;
    const position = geometry.getAttribute('position') as BufferAttribute;
    const normal = geometry.getAttribute('normal') as BufferAttribute;
    const colour = geometry.getAttribute('color') as BufferAttribute;
    const index = geometry.getIndex();
    expect(position.usage).toBe(DynamicDrawUsage);
    expect(normal.usage).toBe(DynamicDrawUsage);
    expect(colour.usage).toBe(DynamicDrawUsage);
    expect(index).not.toBeNull();
    const versions = [position.version, normal.version, colour.version];
    const indexVersion = index ? index.version : -1;
    const chain = native(model1UBQ);
    for (let k = 1; k <= 3; k++) {
      ribbon.update(stageFrame(chain, 1));
      expect(mesh.geometry).toBe(geometry);
      expect(geometry.getAttribute('position')).toBe(position);
      expect(position.array).toBe(ribbon.shape.positions);
      expect(position.count).toBe(ribbon.shape.vertexCount);
      expect([position.version, normal.version, colour.version]).toEqual([versions[0] + k, versions[1] + k, versions[2] + k]);
      expect(index ? index.version : -1).toBe(indexVersion);
    }
    expect(mesh.visible).toBe(true);
    // Both meshes (the surface and the gap round it) share the one geometry.
    expect((ribbon.object.children[1] as Mesh).geometry).toBe(geometry);
    ribbon.dispose();
  });

  it('a broken frame is not uploaded; a new protein gets new buffers of its own size', () => {
    const ribbon = new CartoonRibbon(theme);
    ribbon.setModel(loaded(model1YRF));
    const chain = native(model1YRF);
    ribbon.update(stageFrame(chain, 1));
    const mesh = ribbon.object.children[0] as Mesh;
    const position = mesh.geometry.getAttribute('position') as BufferAttribute;
    const version = position.version;
    const bad = stageFrame(chain, 1);
    bad.positions[4] = NaN;
    ribbon.update(bad);
    expect(position.version).toBe(version);
    expect(allFinite(position.array)).toBe(true);
    ribbon.setModel(loaded(model1PGB));
    expect(mesh.visible).toBe(false);
    expect(mesh.geometry.getAttribute('position').count).toBe(ribbon.shape.vertexCount);
    expect(mesh.geometry.getAttribute('position')).not.toBe(position);
    // A frame of the previous protein's size is ignored.
    ribbon.update(stageFrame(chain, 1));
    expect(mesh.visible).toBe(false);
    ribbon.dispose();
  });

  it('takes its colours from the theme, in linear light', () => {
    const ribbon = new CartoonRibbon(theme);
    ribbon.setModel(loaded(model1YRF));
    const chain = native(model1YRF);
    const frame = stageFrame(chain, 0);
    ribbon.update(frame);
    const before = ribbon.shape.colours[0];
    // --muted 0.42 in sRGB is about 0.147 in linear light.
    expect(before).toBeCloseTo(0.147, 2);
    ribbon.setTheme({ ...theme, muted: [0.8, 0.8, 0.8] });
    ribbon.update(frame);
    expect(ribbon.shape.colours[0]).toBeGreaterThan(0.5);
    ribbon.dispose();
  });
});
