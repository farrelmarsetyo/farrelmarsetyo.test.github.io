/**
 * ribbonShape.ts: the arithmetic of the ribbon. No Three.js and no browser in
 * here: it only fills arrays of numbers, so it can be tested in Node.
 * Farrel: you do not need to open this folder.
 *
 * What it draws
 *   A smooth curve (Catmull-Rom spline) through the Cα positions, swept by a
 *   cross-section that changes along the chain:
 *     loop    thin round tube
 *     helix   wide flat tape with rounded edges, wrapped around the helix
 *     strand  flat band with crisp edges, ending in an arrowhead at its C-terminal end
 *   The helix / strand shape is multiplied by how much of the fold is there
 *   (per-residue nativeness, smoothed along the chain and over time), so an
 *   unfolded chain is a plain thin string.
 *
 * How
 *   - The mesh has a fixed layout made once per protein in setModel(): "rings"
 *     of SIDES vertices along the curve, SUBDIVISIONS per residue, three extra
 *     rings at each arrowhead's shoulder, CAP_RINGS + a pole vertex at each end.
 *     update() rewrites positions, normals and colours in place and allocates
 *     nothing.
 *   - One cross-section formula covers every shape: a rounded rectangle with
 *     half-width a, half-thickness b and corner radius r. a = b = r is a circle.
 *   - The flat side is turned by the chain's own geometry: the width direction
 *     at a residue is (p[i] − p[i−1]) × (p[i+1] − p[i]). In a helix that is the
 *     helix axis (the tape lies on the helix's cylinder); in a strand it lies in
 *     the sheet. Its sign alternates along a strand, so each one is flipped to
 *     agree with its neighbour, and it is eased over time, so the ribbon never
 *     shows a sudden half turn. Where the chain is straight the direction is
 *     simply carried along (parallel transport), which twists the least.
 *   - Normals include the slope of the changing cross-section and the twist of
 *     the ribbon about its length, so arrowhead shoulders, rounded ends and
 *     twisted strands are lit correctly.
 *
 * Nothing here moves the chain: the curve goes through the simulation's beads.
 * The one exception is the usual cartoon convention for strands, whose zigzag
 * is averaged out (the curve moves by about 1 Å, at most 1.4 Å at a sharp bend)
 * as the strand shape fades in.
 */

/** Curve pieces between two neighbouring residues. */
export const SUBDIVISIONS = 8;
/** Vertices around one ring (a multiple of 4: the same number in each corner). */
export const SIDES = 12;
/** Rings in each rounded end, not counting the pole vertex. */
export const CAP_RINGS = 2;

/** Sizes in Å. "Half" = from the centre line to the edge. */
export const SIZES = {
  /** Radius of the unfolded string. */
  open: 0.36,
  /** Radius of a loop in the folded protein. */
  loop: 0.3,
  helixHalfWidth: 1.3,
  helixHalfThickness: 0.24,
  helixCorner: 0.24,
  strandHalfWidth: 1.15,
  strandHalfThickness: 0.2,
  strandCorner: 0.07,
  arrowHalfWidth: 1.9,
  /** Added all round at a hovered or pulled residue. */
  highlightGrow: 0.14,
} as const;

/** Length of an arrowhead, in residues (shorter on very short strands). */
const ARROW_LENGTH = 1.25;
/** The arrowhead's shoulder is this long along the chain, in residues: steep, but not a zero-area face. */
const SHOULDER_GAP = 0.02;
/** Helix and strand shapes grow out of the tube over this many residues at each end. */
const RAMP = 0.5;
/** Shortest runs drawn as a helix / as a strand; anything shorter is a loop. */
const MIN_HELIX = 3;
const MIN_STRAND = 2;
/**
 * A strand of fewer residues than this ends in a plain point instead of a flared arrowhead: the head
 * would be most of the strand, and a band that widens and narrows within two residues reads as a
 * crumpled fin (ubiquitin's strand 48 to 50).
 */
const MIN_FLARED_STRAND = 4;

/** Smoothed nativeness below FADE_LO draws a plain string, above FADE_HI the full shape. */
const FADE_LO = 0.2;
const FADE_HI = 0.7;
/** Seconds for the shape to follow the nativeness, and for the flat side to follow the chain. */
const FADE_SECONDS = 0.22;
const TURN_SECONDS = 0.12;
/** sin of the bend at a residue: below LO the chain counts as straight there, above HI the bend fully sets the flat side. */
const BEND_LO = 0.12;
const BEND_HI = 0.4;
/** The ribbon's half-width is at most this fraction of the radius of the curve's sideways bend. */
const BEND_ROOM = 1;
/** A residue's flat side changes sign against its neighbour only when it disagrees by more than this (cos of the angle between them). */
const KEEP_SIGN = 0.4;

export interface Segment {
  kind: 'H' | 'E';
  /** First and last residue (inclusive). */
  start: number;
  end: number;
}

/** What update() reads: the same fields as a StageFrame. */
export interface RibbonFrame {
  n: number;
  positions: ArrayLike<number>;
  nativeness: ArrayLike<number>;
  highlight: ArrayLike<number>;
  dt: number;
  discontinuity: boolean;
}

/** The helices and strands of a secondary-structure string ('H' | 'E' | anything else per residue). */
export function findSegments(ss: string, n: number): Segment[] {
  const segments: Segment[] = [];
  let i = 0;
  while (i < n) {
    const c = i < ss.length ? ss[i] : 'C';
    let j = i;
    while (j + 1 < n && (j + 1 < ss.length ? ss[j + 1] : 'C') === c) j++;
    const length = j - i + 1;
    if (c === 'H' && length >= MIN_HELIX) segments.push({ kind: 'H', start: i, end: j });
    else if (c === 'E' && length >= MIN_STRAND) segments.push({ kind: 'E', start: i, end: j });
    i = j + 1;
  }
  return segments;
}

/** Where a strand's arrowhead begins, as a ring number (multiples of 1 / SUBDIVISIONS residues). */
export function arrowShoulderStep(segment: Segment): number {
  const span = segment.end - segment.start;
  const length = Math.min(ARROW_LENGTH, 0.6 * span);
  const step = Math.round((segment.end - length) * SUBDIVISIONS);
  return Math.min(Math.max(step, segment.start * SUBDIVISIONS + 1), segment.end * SUBDIVISIONS - 1);
}

function smoothstep(x: number): number {
  const t = x <= 0 ? 0 : x >= 1 ? 1 : x;
  return t * t * (3 - 2 * t);
}

/** 1 between `start` and `end`, easing to 0 over RAMP residues outside them. */
function plateau(u: number, start: number, end: number): number {
  if (u < start) return smoothstep(1 - (start - u) / RAMP);
  if (u > end) return smoothstep(1 - (u - end) / RAMP);
  return 1;
}

const EMPTY = new Float32Array(0);
const EMPTY_INT = new Int32Array(0);

export class RibbonShape {
  /** Residues. 0 until setModel(). */
  n = 0;
  /** Rings along the chain (without the rounded ends), and all rings. */
  mainRings = 0;
  rings = 0;
  vertexCount = 0;
  /** Vertex data, 3 numbers per vertex: rings in order, then the two pole vertices. Rewritten by update(). */
  positions: Float32Array = EMPTY;
  normals: Float32Array = EMPTY;
  /** Linear RGB. */
  colours: Float32Array = EMPTY;
  /** Triangles. Made by setModel(), never changes afterwards. */
  index: Uint16Array | Uint32Array = new Uint16Array(0);
  /** Per main ring: its place along the chain in residues (2.5 = half way between residues 2 and 3). */
  ringU: Float32Array = EMPTY;
  segments: Segment[] = [];
  /** Counts updates that wrote the buffers (an update with unusable input leaves them alone). */
  version = 0;
  /**
   * Where each residue is DRAWN: the ribbon's centre line at that residue (3 numbers each; it is the
   * bead itself except in a strand, whose zigzag is evened out), and the ribbon's half-width around it,
   * Å (the widest it gets within half a residue). For picking and for lines that start at a residue.
   * Rewritten by update().
   */
  drawnCentre: Float32Array = EMPTY;
  drawnHalfWidth: Float32Array = EMPTY;
  /** Per residue: the main ring that sits at it. */
  private residueRing: Int32Array = EMPTY_INT;

  // ---- fixed per protein, per ring --------------------------------------------------
  private ringSeg: Int32Array = EMPTY_INT;
  private ringT: Float32Array = EMPTY;
  /** Catmull-Rom weights: 4 for the point, 4 for the derivative. */
  private spline: Float32Array = EMPTY;
  /** Cross-section when fully formed. */
  private fullA: Float32Array = EMPTY;
  private fullB: Float32Array = EMPTY;
  private fullR: Float32Array = EMPTY;
  /** How much of the helix / strand colour this ring takes. */
  private helixWeight: Float32Array = EMPTY;
  private strandWeight: Float32Array = EMPTY;
  /** The two rings whose difference gives the slope of the surface at this ring. */
  private slopeLo: Int32Array = EMPTY_INT;
  private slopeHi: Int32Array = EMPTY_INT;
  /** Cap rings: the end ring they hang on, and cos / signed sin of their angle round the end. */
  private capBase: Int32Array = EMPTY_INT;
  private capCos: Float32Array = EMPTY;
  private capSin: Float32Array = EMPTY;

  // ---- rewritten every frame, per ring ----------------------------------------------
  private centre: Float32Array = EMPTY;
  private tangent: Float32Array = EMPTY;
  private width: Float32Array = EMPTY;
  private thick: Float32Array = EMPTY;
  private ringA: Float32Array = EMPTY;
  private ringB: Float32Array = EMPTY;
  private ringR: Float32Array = EMPTY;
  private ringColour: Float32Array = EMPTY;

  // ---- per residue ------------------------------------------------------------------
  /** 1 for strand residues (their zigzag is averaged out), else 0. */
  private strandMask: Float32Array = EMPTY;
  /** Nativeness smoothed along the chain and over time (kept between frames). */
  private fade: Float32Array = EMPTY;
  /** fade turned into "how much shape", 0..1. */
  private shape: Float32Array = EMPTY;
  private control: Float32Array = EMPTY;
  /** Flat-side direction from the bend at each residue, eased over time (kept between frames). Length = confidence. */
  private bend: Float32Array = EMPTY;
  private residueTangent: Float32Array = EMPTY;
  /** Width direction per residue: made consistent along the chain, then smoothed along it. */
  private side: Float32Array = EMPTY;
  private sideSmooth: Float32Array = EMPTY;
  /** Per residue: +1 or −1, the sign that made its bend agree with the residue before it last frame (0 = not yet known). */
  private agrees: Int8Array = new Int8Array(0);
  private primed = false;

  // ---- constants --------------------------------------------------------------------
  private readonly cos = new Float32Array(SIDES);
  private readonly sin = new Float32Array(SIDES);
  private readonly signX = new Float32Array(SIDES);
  private readonly signY = new Float32Array(SIDES);
  /** Linear RGB: open string, loop, helix, strand, highlight. */
  private readonly palette = new Float32Array(15);

  constructor() {
    for (let j = 0; j < SIDES; j++) {
      const angle = ((j + 0.5) * 2 * Math.PI) / SIDES;
      this.cos[j] = Math.cos(angle);
      this.sin[j] = Math.sin(angle);
      this.signX[j] = this.cos[j] >= 0 ? 1 : -1;
      this.signY[j] = this.sin[j] >= 0 ? 1 : -1;
    }
    this.palette.fill(0.5);
  }

  /** Colours in linear RGB (three numbers each). Takes effect at the next update(). */
  setPalette(open: ArrayLike<number>, loop: ArrayLike<number>, helix: ArrayLike<number>, strand: ArrayLike<number>, highlight: ArrayLike<number>): void {
    const p = this.palette;
    for (let k = 0; k < 3; k++) {
      p[k] = open[k];
      p[3 + k] = loop[k];
      p[6 + k] = helix[k];
      p[9 + k] = strand[k];
      p[12 + k] = highlight[k];
    }
  }

  /** Lay out the mesh for a chain of n residues with this secondary structure. Allocates; call once per protein. */
  setModel(n: number, ss: string): void {
    this.primed = false;
    this.version = 0;
    if (!(n >= 2)) {
      this.n = 0;
      this.mainRings = 0;
      this.rings = 0;
      this.vertexCount = 0;
      this.positions = EMPTY;
      this.normals = EMPTY;
      this.colours = EMPTY;
      this.index = new Uint16Array(0);
      this.ringU = EMPTY;
      this.segments = [];
      this.drawnCentre = EMPTY;
      this.drawnHalfWidth = EMPTY;
      this.residueRing = EMPTY_INT;
      return;
    }
    this.n = n;
    const segments = findSegments(ss, n);
    this.segments = segments;
    const shoulders = new Map<number, Segment>();
    for (const s of segments) if (s.kind === 'E') shoulders.set(arrowShoulderStep(s), s);

    // The rings along the chain, in order. `join` says whether a ring is joined to the next one by triangles
    // (two rings at the same place are not: there is nothing between them). `lo` and `hi` are the two rings
    // whose difference gives the slope of the surface: the neighbours on both sides, except at a crease,
    // where a ring only looks at its own side (that is what keeps the shoulder's edges crisp).
    const us: number[] = [];
    const join: boolean[] = [];
    const lo: number[] = [];
    const hi: number[] = [];
    const steps = (n - 1) * SUBDIVISIONS;
    for (let k = 0; k <= steps; k++) {
      const u = k / SUBDIVISIONS;
      const r = us.length;
      if (shoulders.has(k)) {
        // End of the strand's body; the shoulder (two rings a hair apart); start of the arrowhead.
        us.push(u, u, u + SHOULDER_GAP, u + SHOULDER_GAP);
        join.push(false, true, false, true);
        lo.push(r - 1, r + 1, r + 1, r + 3);
        hi.push(r, r + 2, r + 2, r + 4);
      } else {
        us.push(u);
        join.push(k < steps);
        lo.push(r - 1);
        hi.push(r + 1);
      }
    }
    const main = us.length;
    lo[0] = 0;
    hi[main - 1] = main - 1;
    const rings = main + 2 * CAP_RINGS;
    const vertexCount = rings * SIDES + 2;
    this.mainRings = main;
    this.rings = rings;
    this.vertexCount = vertexCount;

    this.ringU = new Float32Array(main);
    this.ringSeg = new Int32Array(main);
    this.ringT = new Float32Array(main);
    this.spline = new Float32Array(8 * main);
    this.fullA = new Float32Array(main);
    this.fullB = new Float32Array(main);
    this.fullR = new Float32Array(main);
    this.helixWeight = new Float32Array(main);
    this.strandWeight = new Float32Array(main);
    this.slopeLo = Int32Array.from(lo);
    this.slopeHi = Int32Array.from(hi);
    this.drawnCentre = new Float32Array(3 * n);
    this.drawnHalfWidth = new Float32Array(n);
    this.residueRing = new Int32Array(n);
    for (let r = main - 1; r >= 0; r--) {
      const i = Math.round(us[r]);
      // The first ring at exactly this residue (a shoulder puts several rings at one place).
      if (Math.abs(us[r] - i) < 1e-6 && i >= 0 && i < n) this.residueRing[i] = r;
    }
    for (let r = 0; r < main; r++) {
      const u = us[r];
      const seg = Math.min(Math.floor(u), n - 2);
      const t = u - seg;
      this.ringU[r] = u;
      this.ringSeg[r] = seg;
      this.ringT[r] = t;
      const t2 = t * t;
      const t3 = t2 * t;
      const o = 8 * r;
      this.spline[o] = -0.5 * t3 + t2 - 0.5 * t;
      this.spline[o + 1] = 1.5 * t3 - 2.5 * t2 + 1;
      this.spline[o + 2] = -1.5 * t3 + 2 * t2 + 0.5 * t;
      this.spline[o + 3] = 0.5 * t3 - 0.5 * t2;
      this.spline[o + 4] = -1.5 * t2 + 2 * t - 0.5;
      this.spline[o + 5] = 4.5 * t2 - 5 * t;
      this.spline[o + 6] = -4.5 * t2 + 4 * t + 0.5;
      this.spline[o + 7] = 1.5 * t2 - t;

      // The fully formed cross-section here.
      let helix = 0;
      let strand = 0;
      let strandHalf: number = SIZES.loop;
      for (const s of segments) {
        const w = plateau(u, s.start, s.end);
        if (s.kind === 'H') {
          if (w > helix) helix = w;
        } else if (w > strand) {
          strand = w;
          const shoulder = arrowShoulderStep(s) / SUBDIVISIONS;
          if (u <= shoulder) strandHalf = SIZES.strandHalfWidth;
          else if (u < s.end) {
            const head = s.end - s.start + 1 < MIN_FLARED_STRAND ? SIZES.strandHalfWidth : SIZES.arrowHalfWidth;
            strandHalf = head + ((u - shoulder) / (s.end - shoulder)) * (SIZES.loop - head);
          }
          else strandHalf = SIZES.loop;
        }
      }
      const total = helix + strand;
      if (total > 1) {
        helix /= total;
        strand /= total;
      }
      this.helixWeight[r] = helix;
      this.strandWeight[r] = strand;
      this.fullA[r] = SIZES.loop + helix * (SIZES.helixHalfWidth - SIZES.loop) + strand * (strandHalf - SIZES.loop);
      this.fullB[r] = SIZES.loop + helix * (SIZES.helixHalfThickness - SIZES.loop) + strand * (SIZES.strandHalfThickness - SIZES.loop);
      this.fullR[r] = SIZES.loop + helix * (SIZES.helixCorner - SIZES.loop) + strand * (SIZES.strandCorner - SIZES.loop);
    }

    // Rounded ends: cap rings main .. main+CAP_RINGS-1 at the start, then the same number at the end.
    this.capBase = new Int32Array(rings).fill(-1);
    this.capCos = new Float32Array(rings).fill(1);
    this.capSin = new Float32Array(rings);
    for (let k = 0; k < CAP_RINGS; k++) {
      const angle = ((k + 1) * Math.PI) / (2 * (CAP_RINGS + 1));
      const a = main + k;
      const b = main + CAP_RINGS + k;
      this.capBase[a] = 0;
      this.capBase[b] = main - 1;
      this.capCos[a] = this.capCos[b] = Math.cos(angle);
      this.capSin[a] = -Math.sin(angle);
      this.capSin[b] = Math.sin(angle);
    }

    // Triangles. A band joins a ring to the one ahead of it along the chain.
    let bands = 2 * CAP_RINGS;
    for (let r = 0; r < main; r++) if (join[r]) bands++;
    const index = vertexCount > 65535 ? new Uint32Array(6 * SIDES * (bands + 1)) : new Uint16Array(6 * SIDES * (bands + 1));
    let w = 0;
    const band = (behind: number, ahead: number): void => {
      for (let j = 0; j < SIDES; j++) {
        const a = behind * SIDES + j;
        const b = behind * SIDES + ((j + 1) % SIDES);
        const c = ahead * SIDES + j;
        const d = ahead * SIDES + ((j + 1) % SIDES);
        index[w++] = a;
        index[w++] = b;
        index[w++] = d;
        index[w++] = a;
        index[w++] = d;
        index[w++] = c;
      }
    };
    const startPole = rings * SIDES;
    const endPole = startPole + 1;
    const firstCap = main;
    const lastCap = main + CAP_RINGS;
    for (let j = 0; j < SIDES; j++) {
      index[w++] = startPole;
      index[w++] = (firstCap + CAP_RINGS - 1) * SIDES + ((j + 1) % SIDES);
      index[w++] = (firstCap + CAP_RINGS - 1) * SIDES + j;
    }
    for (let k = CAP_RINGS - 1; k > 0; k--) band(firstCap + k, firstCap + k - 1);
    band(firstCap, 0);
    for (let r = 0; r < main; r++) if (join[r]) band(r, r + 1);
    band(main - 1, lastCap);
    for (let k = 0; k + 1 < CAP_RINGS; k++) band(lastCap + k, lastCap + k + 1);
    for (let j = 0; j < SIDES; j++) {
      index[w++] = (lastCap + CAP_RINGS - 1) * SIDES + j;
      index[w++] = (lastCap + CAP_RINGS - 1) * SIDES + ((j + 1) % SIDES);
      index[w++] = endPole;
    }
    this.index = index;

    this.positions = new Float32Array(3 * vertexCount);
    this.normals = new Float32Array(3 * vertexCount);
    this.colours = new Float32Array(3 * vertexCount);
    this.centre = new Float32Array(3 * rings);
    this.tangent = new Float32Array(3 * rings);
    this.width = new Float32Array(3 * rings);
    this.thick = new Float32Array(3 * rings);
    this.ringA = new Float32Array(rings);
    this.ringB = new Float32Array(rings);
    this.ringR = new Float32Array(rings);
    this.ringColour = new Float32Array(3 * rings);

    this.strandMask = new Float32Array(n);
    for (const s of segments) if (s.kind === 'E') for (let i = s.start; i <= s.end; i++) this.strandMask[i] = 1;
    this.fade = new Float32Array(n);
    this.shape = new Float32Array(n);
    this.control = new Float32Array(3 * n);
    this.bend = new Float32Array(3 * n);
    this.residueTangent = new Float32Array(3 * n);
    this.side = new Float32Array(3 * n);
    this.sideSmooth = new Float32Array(3 * n);
    this.agrees = new Int8Array(n);
  }

  /**
   * Write the chain's shape for this frame into positions, normals and colours.
   * Allocates nothing. Returns false (and leaves the buffers alone) if the frame
   * does not fit the model or holds a number that is not finite.
   */
  update(frame: RibbonFrame): boolean {
    const n = this.n;
    if (n < 2 || frame.n !== n) return false;
    const p = frame.positions;
    const nat = frame.nativeness;
    const mark = frame.highlight;
    if (p.length < 3 * n || nat.length < n || mark.length < n) return false;
    // A broken number must never reach the screen: keep the last good shape instead.
    let check = 0;
    for (let i = 0; i < 3 * n; i++) check += p[i];
    for (let i = 0; i < n; i++) check += nat[i] + mark[i];
    if (!Number.isFinite(check)) return false;

    const snap = frame.discontinuity || !this.primed;
    this.primed = true;
    const dt = frame.dt > 0 ? frame.dt : 0;
    const fadeEase = snap ? 1 : 1 - Math.exp(-dt / FADE_SECONDS);
    const turnEase = snap ? 1 : 1 - Math.exp(-dt / TURN_SECONDS);

    const fade = this.fade;
    const shape = this.shape;
    const control = this.control;
    const bend = this.bend;
    const strandMask = this.strandMask;
    const last = n - 1;

    // ---- per residue: how much shape; where the curve goes; which way the flat side faces ----
    for (let i = 0; i < n; i++) {
      let sum = 3 * nat[i];
      let weight = 3;
      if (i > 0) {
        sum += 2 * nat[i - 1];
        weight += 2;
      }
      if (i > 1) {
        sum += nat[i - 2];
        weight += 1;
      }
      if (i < last) {
        sum += 2 * nat[i + 1];
        weight += 2;
      }
      if (i < last - 1) {
        sum += nat[i + 2];
        weight += 1;
      }
      let target = sum / weight;
      if (target < 0) target = 0;
      else if (target > 1) target = 1;
      const f = fade[i] + fadeEase * (target - fade[i]);
      fade[i] = f;
      let x = (f - FADE_LO) / (FADE_HI - FADE_LO);
      if (x < 0) x = 0;
      else if (x > 1) x = 1;
      shape[i] = x * x * (3 - 2 * x);
    }

    for (let i = 0; i < n; i++) {
      const o = 3 * i;
      if (i === 0 || i === last) {
        control[o] = p[o];
        control[o + 1] = p[o + 1];
        control[o + 2] = p[o + 2];
        continue;
      }
      const ax = p[o] - p[o - 3];
      const ay = p[o + 1] - p[o - 2];
      const az = p[o + 2] - p[o - 1];
      const bx = p[o + 3] - p[o];
      const by = p[o + 4] - p[o + 1];
      const bz = p[o + 5] - p[o + 2];
      // Strands: move towards the average of the neighbours, which removes the zigzag.
      const m = 0.25 * strandMask[i] * shape[i];
      control[o] = p[o] + m * (bx - ax);
      control[o + 1] = p[o + 1] + m * (by - ay);
      control[o + 2] = p[o + 2] + m * (bz - az);
      // The bend at this residue: a × b is at right angles to both neighbours' directions.
      let cx = ay * bz - az * by;
      let cy = az * bx - ax * bz;
      let cz = ax * by - ay * bx;
      const a2 = ax * ax + ay * ay + az * az;
      const b2 = bx * bx + by * by + bz * bz;
      const c2 = cx * cx + cy * cy + cz * cz;
      let confidence = 0;
      if (a2 > 1e-12 && b2 > 1e-12 && c2 > 1e-24) {
        const sinBend = Math.sqrt(c2 / (a2 * b2));
        let s = (sinBend - BEND_LO) / (BEND_HI - BEND_LO);
        if (s < 0) s = 0;
        else if (s > 1) s = 1;
        confidence = s * s * (3 - 2 * s);
      }
      if (confidence > 0) {
        // Either sign describes the same flat side: take the one nearer to what is kept from the frames before.
        let scale = confidence / Math.sqrt(c2);
        if (cx * bend[o] + cy * bend[o + 1] + cz * bend[o + 2] < 0) scale = -scale;
        cx *= scale;
        cy *= scale;
        cz *= scale;
      } else {
        cx = 0;
        cy = 0;
        cz = 0;
      }
      bend[o] += turnEase * (cx - bend[o]);
      bend[o + 1] += turnEase * (cy - bend[o + 1]);
      bend[o + 2] += turnEase * (cz - bend[o + 2]);
    }

    // ---- per residue: a width direction that agrees with the neighbour before it ----
    const rt = this.residueTangent;
    const side = this.side;
    const agrees = this.agrees;
    let carriedFlip = 1;
    let tx = 1;
    let ty = 0;
    let tz = 0;
    for (let i = 0; i < n; i++) {
      const o = 3 * i;
      const before = i > 0 ? o - 3 : o;
      const after = i < last ? o + 3 : o;
      const dx = control[after] - control[before];
      const dy = control[after + 1] - control[before + 1];
      const dz = control[after + 2] - control[before + 2];
      const dl = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dl > 1e-6) {
        tx = dx / dl;
        ty = dy / dl;
        tz = dz / dl;
      }
      rt[o] = tx;
      rt[o + 1] = ty;
      rt[o + 2] = tz;

      // Carried along: the previous residue's direction (for the first residue, its own from the frame before),
      // with the part along the chain removed.
      const from = i > 0 ? o - 3 : o;
      let qx = side[from];
      let qy = side[from + 1];
      let qz = side[from + 2];
      let along = qx * tx + qy * ty + qz * tz;
      qx -= along * tx;
      qy -= along * ty;
      qz -= along * tz;
      let ql = Math.sqrt(qx * qx + qy * qy + qz * qz);
      if (!(ql > 1e-4)) {
        // Nothing to carry: any direction across the chain.
        if (tx > -0.9 && tx < 0.9) {
          qx = 1 - tx * tx;
          qy = -tx * ty;
          qz = -tx * tz;
        } else {
          qx = -ty * tx;
          qy = 1 - ty * ty;
          qz = -ty * tz;
        }
        ql = Math.sqrt(qx * qx + qy * qy + qz * qz);
      }
      qx /= ql;
      qy /= ql;
      qz /= ql;

      // The bend's opinion, flipped to agree, counts for as much as it is sure.
      const bo = n >= 3 ? 3 * (i < 1 ? 1 : i > last - 1 ? last - 1 : i) : o;
      let ex = bend[bo];
      let ey = bend[bo + 1];
      let ez = bend[bo + 2];
      let sure = Math.sqrt(ex * ex + ey * ey + ez * ez);
      if (sure > 1) sure = 1;
      const agreement = ex * qx + ey * qy + ez * qz;
      let sign = agreement < 0 ? -1 : 1;
      if (!snap) {
        // Where the two are nearly at right angles either sign would do, and noise would make it flicker:
        // there, keep last frame's choice (turned over if the neighbour itself has just turned over).
        const expected = agrees[i] * carriedFlip;
        if (expected !== 0 && sign !== expected && agreement * sign < KEEP_SIGN * sure) sign = expected;
      }
      agrees[i] = sign;
      ex *= sign;
      ey *= sign;
      ez *= sign;
      let vx = ex + (1 - sure) * qx;
      let vy = ey + (1 - sure) * qy;
      let vz = ez + (1 - sure) * qz;
      along = vx * tx + vy * ty + vz * tz;
      vx -= along * tx;
      vy -= along * ty;
      vz -= along * tz;
      const vl = Math.sqrt(vx * vx + vy * vy + vz * vz);
      if (vl > 1e-4) {
        vx /= vl;
        vy /= vl;
        vz /= vl;
      } else {
        vx = qx;
        vy = qy;
        vz = qz;
      }
      carriedFlip = vx * side[o] + vy * side[o + 1] + vz * side[o + 2] < 0 ? -1 : 1;
      side[o] = vx;
      side[o + 1] = vy;
      side[o + 2] = vz;
    }

    // Smooth it along the chain (neighbours already agree in sign).
    const smooth = this.sideSmooth;
    for (let i = 0; i < n; i++) {
      const o = 3 * i;
      let vx = 2 * side[o];
      let vy = 2 * side[o + 1];
      let vz = 2 * side[o + 2];
      if (i > 0) {
        vx += side[o - 3];
        vy += side[o - 2];
        vz += side[o - 1];
      }
      if (i < last) {
        vx += side[o + 3];
        vy += side[o + 4];
        vz += side[o + 5];
      }
      const along = vx * rt[o] + vy * rt[o + 1] + vz * rt[o + 2];
      vx -= along * rt[o];
      vy -= along * rt[o + 1];
      vz -= along * rt[o + 2];
      const vl = Math.sqrt(vx * vx + vy * vy + vz * vz);
      if (vl > 1e-4) {
        smooth[o] = vx / vl;
        smooth[o + 1] = vy / vl;
        smooth[o + 2] = vz / vl;
      } else {
        smooth[o] = side[o];
        smooth[o + 1] = side[o + 1];
        smooth[o + 2] = side[o + 2];
      }
    }

    // ---- per ring: centre, frame, cross-section, colour ----
    const main = this.mainRings;
    const rings = this.rings;
    const centre = this.centre;
    const tangent = this.tangent;
    const width = this.width;
    const thick = this.thick;
    const ringA = this.ringA;
    const ringB = this.ringB;
    const ringR = this.ringR;
    const ringColour = this.ringColour;
    const spline = this.spline;
    const ringSeg = this.ringSeg;
    const ringT = this.ringT;
    const fullA = this.fullA;
    const fullB = this.fullB;
    const fullR = this.fullR;
    const helixWeight = this.helixWeight;
    const strandWeight = this.strandWeight;
    const pal = this.palette;
    const open = SIZES.open;
    const grow = SIZES.highlightGrow;

    tx = rt[0];
    ty = rt[1];
    tz = rt[2];
    let wx = smooth[0];
    let wy = smooth[1];
    let wz = smooth[2];
    for (let r = 0; r < main; r++) {
      const seg = ringSeg[r];
      const t = ringT[r];
      const i1 = 3 * seg;
      const i0 = seg > 0 ? i1 - 3 : i1;
      const i2 = i1 + 3;
      const i3 = seg + 2 < n ? i2 + 3 : i2;
      const s = 8 * r;
      const o = 3 * r;
      centre[o] = spline[s] * control[i0] + spline[s + 1] * control[i1] + spline[s + 2] * control[i2] + spline[s + 3] * control[i3];
      centre[o + 1] = spline[s] * control[i0 + 1] + spline[s + 1] * control[i1 + 1] + spline[s + 2] * control[i2 + 1] + spline[s + 3] * control[i3 + 1];
      centre[o + 2] = spline[s] * control[i0 + 2] + spline[s + 1] * control[i1 + 2] + spline[s + 2] * control[i2 + 2] + spline[s + 3] * control[i3 + 2];
      let dx = spline[s + 4] * control[i0] + spline[s + 5] * control[i1] + spline[s + 6] * control[i2] + spline[s + 7] * control[i3];
      let dy = spline[s + 4] * control[i0 + 1] + spline[s + 5] * control[i1 + 1] + spline[s + 6] * control[i2 + 1] + spline[s + 7] * control[i3 + 1];
      let dz = spline[s + 4] * control[i0 + 2] + spline[s + 5] * control[i1 + 2] + spline[s + 6] * control[i2 + 2] + spline[s + 7] * control[i3 + 2];
      let dl = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (!(dl > 1e-6)) {
        // Beads on top of each other: fall back to the straight line between the two, then to the ring before.
        dx = control[i2] - control[i1];
        dy = control[i2 + 1] - control[i1 + 1];
        dz = control[i2 + 2] - control[i1 + 2];
        dl = Math.sqrt(dx * dx + dy * dy + dz * dz);
      }
      if (dl > 1e-6) {
        tx = dx / dl;
        ty = dy / dl;
        tz = dz / dl;
      }
      tangent[o] = tx;
      tangent[o + 1] = ty;
      tangent[o + 2] = tz;

      // Width direction: between the two residues' directions, at right angles to the curve.
      let vx = smooth[i1] + t * (smooth[i2] - smooth[i1]);
      let vy = smooth[i1 + 1] + t * (smooth[i2 + 1] - smooth[i1 + 1]);
      let vz = smooth[i1 + 2] + t * (smooth[i2 + 2] - smooth[i1 + 2]);
      let along = vx * tx + vy * ty + vz * tz;
      vx -= along * tx;
      vy -= along * ty;
      vz -= along * tz;
      let vl = Math.sqrt(vx * vx + vy * vy + vz * vz);
      if (!(vl > 1e-4)) {
        // Carry the ring before.
        along = wx * tx + wy * ty + wz * tz;
        vx = wx - along * tx;
        vy = wy - along * ty;
        vz = wz - along * tz;
        vl = Math.sqrt(vx * vx + vy * vy + vz * vz);
        if (!(vl > 1e-4)) {
          if (tx > -0.9 && tx < 0.9) {
            vx = 1 - tx * tx;
            vy = -tx * ty;
            vz = -tx * tz;
          } else {
            vx = -ty * tx;
            vy = 1 - ty * ty;
            vz = -ty * tz;
          }
          vl = Math.sqrt(vx * vx + vy * vy + vz * vz);
        }
      }
      wx = vx / vl;
      wy = vy / vl;
      wz = vz / vl;
      width[o] = wx;
      width[o + 1] = wy;
      width[o + 2] = wz;
      thick[o] = ty * wz - tz * wy;
      thick[o + 1] = tz * wx - tx * wz;
      thick[o + 2] = tx * wy - ty * wx;

      const formed = shape[seg] + t * (shape[seg + 1] - shape[seg]);
      let marked = mark[seg] + t * (mark[seg + 1] - mark[seg]);
      if (marked < 0) marked = 0;
      else if (marked > 1) marked = 1;
      const extra = grow * marked;
      ringA[r] = open + formed * (fullA[r] - open) + extra;
      ringB[r] = open + formed * (fullB[r] - open) + extra;
      ringR[r] = open + formed * (fullR[r] - open) + extra;

      const hw = helixWeight[r];
      const sw = strandWeight[r];
      for (let k = 0; k < 3; k++) {
        const loop = pal[3 + k];
        const full = loop + hw * (pal[6 + k] - loop) + sw * (pal[9 + k] - loop);
        const c = pal[k] + formed * (full - pal[k]);
        ringColour[o + k] = c + marked * (pal[12 + k] - c);
      }
    }

    // Where the curve bends sideways (towards one edge of the ribbon) more tightly than the ribbon is wide,
    // the inner edge would fold over itself. Narrow the ribbon there so that it cannot.
    const slopeLo = this.slopeLo;
    const slopeHi = this.slopeHi;
    for (let r = 0; r < main; r++) {
      const o = 3 * r;
      const lo = 3 * slopeLo[r];
      const hi = 3 * slopeHi[r];
      const ex = centre[hi] - centre[lo];
      const ey = centre[hi + 1] - centre[lo + 1];
      const ez = centre[hi + 2] - centre[lo + 2];
      const turn = (tangent[hi] - tangent[lo]) * width[o] + (tangent[hi + 1] - tangent[lo + 1]) * width[o + 1] + (tangent[hi + 2] - tangent[lo + 2]) * width[o + 2];
      const most = (BEND_ROOM * Math.sqrt(ex * ex + ey * ey + ez * ez)) / (turn < 0 ? -turn : turn);
      // (Straight: most is Infinity, or NaN where beads coincide; neither passes the test.)
      if (most < ringA[r]) ringA[r] = most > ringB[r] ? most : ringB[r];
    }

    // Rounded ends: each cap ring is its end ring pushed out along the chain and drawn in by the same amount.
    const capBase = this.capBase;
    const capCos = this.capCos;
    const capSin = this.capSin;
    for (let r = main; r < rings; r++) {
      const base = capBase[r];
      const o = 3 * r;
      const b = 3 * base;
      const depth = ringB[base];
      const inset = depth * (1 - capCos[r]);
      const out = depth * capSin[r];
      ringA[r] = ringA[base] - inset;
      ringB[r] = ringB[base] - inset;
      // The corners shrink in proportion, so they stay rounded (never a point) all the way to the pole.
      ringR[r] = ringR[base] * capCos[r];
      for (let k = 0; k < 3; k++) {
        centre[o + k] = centre[b + k] + out * tangent[b + k];
        tangent[o + k] = tangent[b + k];
        width[o + k] = width[b + k];
        thick[o + k] = thick[b + k];
        ringColour[o + k] = ringColour[b + k];
      }
    }

    // ---- per vertex ----
    const pos = this.positions;
    const nor = this.normals;
    const col = this.colours;
    const cos = this.cos;
    const sin = this.sin;
    const signX = this.signX;
    const signY = this.signY;
    let v = 0;
    for (let r = 0; r < rings; r++) {
      const o = 3 * r;
      const cx = centre[o];
      const cy = centre[o + 1];
      const cz = centre[o + 2];
      const ax = width[o];
      const ay = width[o + 1];
      const az = width[o + 2];
      const bx = thick[o];
      const by = thick[o + 1];
      const bz = thick[o + 2];
      tx = tangent[o];
      ty = tangent[o + 1];
      tz = tangent[o + 2];
      const radius = ringR[r];
      const flatA = ringA[r] - radius;
      const flatB = ringB[r] - radius;
      const red = ringColour[o];
      const green = ringColour[o + 1];
      const blue = ringColour[o + 2];
      // Along the chain the surface normal leans by the slope of the cross-section (zero for a plain tube).
      // On a cap ring it leans by the ring's angle round the end.
      let run = capCos[r];
      let leanFlatA = 0;
      let leanFlatB = 0;
      let leanRadius = 0;
      let twist = 0;
      let lean = capSin[r];
      const isMain = r < main;
      if (isMain) {
        const lo = 3 * slopeLo[r];
        const hi = 3 * slopeHi[r];
        const ex = centre[hi] - centre[lo];
        const ey = centre[hi + 1] - centre[lo + 1];
        const ez = centre[hi + 2] - centre[lo + 2];
        run = Math.sqrt(ex * ex + ey * ey + ez * ez);
        leanRadius = ringR[slopeHi[r]] - ringR[slopeLo[r]];
        leanFlatA = ringA[slopeHi[r]] - ringA[slopeLo[r]] - leanRadius;
        leanFlatB = ringB[slopeHi[r]] - ringB[slopeLo[r]] - leanRadius;
        // A ribbon that turns about its own length is a propeller blade: its face leans more the further from the middle.
        twist = (width[hi] - width[lo]) * bx + (width[hi + 1] - width[lo + 1]) * by + (width[hi + 2] - width[lo + 2]) * bz;
      }
      for (let j = 0; j < SIDES; j++) {
        const c = cos[j];
        const s = sin[j];
        const x = signX[j] * flatA + radius * c;
        const y = signY[j] * flatB + radius * s;
        pos[v] = cx + x * ax + y * bx;
        pos[v + 1] = cy + x * ay + y * by;
        pos[v + 2] = cz + x * az + y * bz;
        if (isMain) lean = -(c * (signX[j] * leanFlatA + leanRadius * c - twist * y) + s * (signY[j] * leanFlatB + leanRadius * s + twist * x));
        let nx = run * (c * ax + s * bx) + lean * tx;
        let ny = run * (c * ay + s * by) + lean * ty;
        let nz = run * (c * az + s * bz) + lean * tz;
        const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
        if (nl > 1e-9) {
          nx /= nl;
          ny /= nl;
          nz /= nl;
        } else {
          nx = c * ax + s * bx;
          ny = c * ay + s * by;
          nz = c * az + s * bz;
        }
        nor[v] = nx;
        nor[v + 1] = ny;
        nor[v + 2] = nz;
        col[v] = red;
        col[v + 1] = green;
        col[v + 2] = blue;
        v += 3;
      }
    }

    // The two pole vertices close the ends.
    for (let e = 0; e < 2; e++) {
      const base = e === 0 ? 0 : main - 1;
      const direction = e === 0 ? -1 : 1;
      const o = 3 * base;
      const depth = ringB[base];
      for (let k = 0; k < 3; k++) {
        pos[v + k] = centre[o + k] + direction * depth * tangent[o + k];
        nor[v + k] = direction * tangent[o + k];
        col[v + k] = ringColour[o + k];
      }
      v += 3;
    }
    // Where each residue is drawn, and how wide the ribbon is there.
    const drawn = this.drawnCentre;
    const halfWidth = this.drawnHalfWidth;
    const residueRing = this.residueRing;
    const ringU = this.ringU;
    halfWidth.fill(0);
    for (let r = 0; r < this.mainRings; r++) {
      const i = Math.round(ringU[r]);
      if (i < n && ringA[r] > halfWidth[i]) halfWidth[i] = ringA[r];
    }
    for (let i = 0; i < n; i++) {
      const o = 3 * residueRing[i];
      drawn[3 * i] = centre[o];
      drawn[3 * i + 1] = centre[o + 1];
      drawn[3 * i + 2] = centre[o + 2];
    }
    this.version++;
    return true;
  }
}
