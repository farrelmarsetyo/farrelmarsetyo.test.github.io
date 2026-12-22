import { describe, expect, it } from 'vitest';
import { loadBundledModel } from '../simulation/data';
import { ViewFrame, centroid, engineToView, matrixFromQuat, nativePose, principalAxes, quatFromMatrix, rotateCentred, viewToEngine } from './viewFrame';
import type { ViewTransform } from './viewFrame';

function rotation(axis: [number, number, number], angle: number): Float32Array {
  const len = Math.hypot(...axis);
  const s = Math.sin(angle / 2) / len;
  const m = new Float32Array(9);
  matrixFromQuat([axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)], m);
  return m;
}

function apply(m: ArrayLike<number>, v: number[]): number[] {
  return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
}

/** A lumpy cloud: 12 Å along (1,1,0), 5 Å along (1,-1,0), 2 Å along z. */
function slab(n: number): Float32Array {
  const out = new Float32Array(3 * n);
  let seed = 7;
  const rnd = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647 - 0.5;
  };
  for (let i = 0; i < n; i++) {
    const a = 24 * rnd();
    const b = 10 * rnd();
    const c = 4 * rnd();
    out[3 * i] = (a + b) / Math.SQRT2 + 3;
    out[3 * i + 1] = (a - b) / Math.SQRT2 - 1;
    out[3 * i + 2] = c + 2;
  }
  return out;
}

function pairDistances(p: ArrayLike<number>, n: number): number[] {
  const d: number[] = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) d.push(Math.hypot(p[3 * i] - p[3 * j], p[3 * i + 1] - p[3 * j + 1], p[3 * i + 2] - p[3 * j + 2]));
  return d;
}

describe('frame conversion', () => {
  it('engineToView and viewToEngine are inverses', () => {
    const t: ViewTransform = { rotation: rotation([1, 2, 3], 1.1), origin: new Float32Array([4, -5, 6]) };
    const v = [0, 0, 0];
    const back = [0, 0, 0];
    for (const p of [
      [0, 0, 0],
      [10, -3, 2.5],
      [-40, 17, 80],
    ]) {
      engineToView(t, p[0], p[1], p[2], v);
      viewToEngine(t, v[0], v[1], v[2], back);
      for (let k = 0; k < 3; k++) expect(back[k]).toBeCloseTo(p[k], 4);
    }
    // The origin maps to the centre of the view.
    engineToView(t, 4, -5, 6, v);
    expect(Math.hypot(v[0], v[1], v[2])).toBeLessThan(1e-5);
  });

  it('view = Rv · (engine − o), with a row-major Rv', () => {
    const t: ViewTransform = { rotation: rotation([0, 0, 1], Math.PI / 2), origin: new Float32Array([1, 0, 0]) };
    const v = [0, 0, 0];
    engineToView(t, 2, 0, 0, v); // (1,0,0) turned a quarter turn about z -> (0,1,0)
    expect(v[0]).toBeCloseTo(0, 6);
    expect(v[1]).toBeCloseTo(1, 6);
    expect(v[2]).toBeCloseTo(0, 6);
  });

  it('writes at an offset and rotates whole arrays the same way', () => {
    const t: ViewTransform = { rotation: rotation([1, 0, 1], 0.7), origin: new Float32Array(3) };
    const pts = new Float32Array([1, 2, 3, -4, 5, 6]);
    const all = new Float32Array(6);
    rotateCentred(t.rotation, pts, 2, all);
    const one = new Float32Array(6);
    engineToView(t, -4, 5, 6, one, 3);
    for (let k = 3; k < 6; k++) expect(one[k]).toBeCloseTo(all[k], 5);
  });

  it('quaternion and matrix round-trip for rotations of every size', () => {
    const q = new Float64Array(4);
    const m = new Float64Array(9);
    for (const angle of [0, 0.3, 1.5, 3.0, Math.PI, 4, 6]) {
      for (const axis of [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
        [1, -2, 0.5],
      ] as [number, number, number][]) {
        const r = rotation(axis, angle);
        quatFromMatrix(r, q);
        matrixFromQuat(q, m);
        for (let k = 0; k < 9; k++) expect(m[k]).toBeCloseTo(r[k], 5);
      }
    }
    quatFromMatrix([NaN, 0, 0, 0, 1, 0, 0, 0, 1], q);
    expect(Array.from(q)).toEqual([0, 0, 0, 1]);
  });
});

describe('principalAxes', () => {
  it('finds the long, middle and short directions, right-handed', () => {
    const pts = slab(200);
    const axes = new Float64Array(9);
    principalAxes(pts, 200, axes);
    expect(Math.abs(axes[0] * Math.SQRT1_2 + axes[1] * Math.SQRT1_2)).toBeGreaterThan(0.98);
    expect(Math.abs(axes[3] * Math.SQRT1_2 - axes[4] * Math.SQRT1_2)).toBeGreaterThan(0.98);
    expect(Math.abs(axes[8])).toBeGreaterThan(0.98);
    // rows orthonormal, determinant +1
    const det =
      axes[0] * (axes[4] * axes[8] - axes[5] * axes[7]) - axes[1] * (axes[3] * axes[8] - axes[5] * axes[6]) + axes[2] * (axes[3] * axes[7] - axes[4] * axes[6]);
    expect(det).toBeCloseTo(1, 6);
  });

  it('copes with degenerate input', () => {
    const axes = new Float64Array(9);
    principalAxes(new Float32Array(9), 3, axes);
    for (const v of axes) expect(Number.isFinite(v)).toBe(true);
    principalAxes(new Float32Array([NaN, 0, 0, 1, 1, 1]), 2, axes);
    expect(Array.from(axes)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  });
});

describe('ViewFrame', () => {
  const n = 60;
  const native = slab(n);
  const c = [0, 0, 0];
  centroid(native, n, c);
  const centredNative = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) centredNative[3 * i + k] = native[3 * i + k] - c[k];
  const identity = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  const transpose = (m: ArrayLike<number>): Float32Array => new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
  const multiply = (a: ArrayLike<number>, b: ArrayLike<number>): Float32Array => {
    const out = new Float32Array(9);
    for (let r = 0; r < 3; r++) for (let col = 0; col < 3; col++) out[3 * r + col] = a[3 * r] * b[col] + a[3 * r + 1] * b[3 + col] + a[3 * r + 2] * b[6 + col];
    return out;
  };
  /** Angle between two rotations, degrees. */
  const angleBetween = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
    const m = multiply(a, transpose(b));
    return (Math.acos(Math.max(-1, Math.min(1, (m[0] + m[4] + m[8] - 1) / 2))) * 180) / Math.PI;
  };

  /**
   * What the stage does with one snapshot and the frames that follow it. `engine` = the chain's centred
   * positions in the engine frame, `R` = the snapshot's superposition on the native structure.
   * Returns what is drawn, and the angle the view turned in these frames.
   */
  function show(f: ViewFrame, engine: Float32Array, R: ArrayLike<number>, q: number, fresh = false, frames = 1): { drawn: Float32Array; turned: number } {
    const m = engine.length / 3;
    f.track(R, q, fresh);
    const buffered = new Float32Array(engine.length);
    rotateCentred(f.bufferRotation, engine, m, buffered);
    let turned = 0;
    for (let k = 0; k < frames; k++) turned += f.update(1 / 60, q, buffered);
    const drawn = new Float32Array(engine.length);
    rotateCentred(f.viewRotation, buffered, m, drawn);
    return { drawn, turned };
  }

  /** A frame that has been shown the native structure, folded, as its first snapshot. */
  function settled(): { f: ViewFrame; reference: Float32Array; pose: Float32Array } {
    const f = new ViewFrame();
    f.setModel(native, n);
    f.track(identity, 1, true);
    f.snap(1);
    const reference = new Float32Array(3 * n);
    rotateCentred(f.transform.rotation, centredNative, n, reference);
    return { f, reference, pose: Float32Array.from(f.transform.rotation) };
  }

  it('shows the native structure with its long side along x and its flat side to the camera', () => {
    const { f, reference: d } = settled();
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (let i = 0; i < n; i++) {
      sx += d[3 * i] ** 2;
      sy += d[3 * i + 1] ** 2;
      sz += d[3 * i + 2] ** 2;
    }
    expect(sx).toBeGreaterThan(sy);
    expect(sy).toBeGreaterThan(sz);
    f.setLongAxis('y');
    const e = show(f, centredNative, identity, 1, false, 600).drawn;
    sx = 0;
    sy = 0;
    for (let i = 0; i < n; i++) {
      sx += e[3 * i] ** 2;
      sy += e[3 * i + 1] ** 2;
    }
    expect(sy).toBeGreaterThan(sx);
  });

  it('a folded chain that tumbles at 40 degrees a second in the engine frame is drawn within 2 degrees of its pose', () => {
    const { f, pose } = settled();
    const tumbled = new Float32Array(3 * n);
    let worst = 0;
    let worstPoint = 0;
    const { reference } = settled();
    for (let k = 1; k <= 600; k++) {
      // The engine holds the chain turned by S (about a wandering axis); the snapshot's superposition is then Sᵀ.
      const t = k / 60;
      const S = rotation([Math.sin(0.7 * t), 1, Math.cos(0.4 * t)], (40 * Math.PI * t) / 180);
      rotateCentred(S, centredNative, n, tumbled);
      const { drawn } = show(f, tumbled, transpose(S), 1);
      // What is drawn is Rv · S · native: Rv · S must stay the pose.
      worst = Math.max(worst, angleBetween(multiply(f.transform.rotation, S), pose));
      for (let j = 0; j < drawn.length; j++) worstPoint = Math.max(worstPoint, Math.abs(drawn[j] - reference[j]));
    }
    expect(worst).toBeLessThan(2);
    // In ångströms: no bead of this 12 Å slab is drawn more than half an ångström from its place.
    expect(worstPoint).toBeLessThan(0.5);
  });

  it('thermal noise in the superposition is cancelled too, and is not mistaken for a new chain', () => {
    const { f, pose } = settled();
    let seed = 3;
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647 - 0.5;
    };
    const tumbled = new Float32Array(3 * n);
    let worst = 0;
    let S: Float32Array<ArrayBufferLike> = identity;
    for (let k = 0; k < 600; k++) {
      // A random kick of up to about 3 degrees per snapshot (peaks of 130 degrees a second were measured).
      S = multiply(rotation([rnd(), rnd(), rnd()], 0.1 * rnd()), S);
      rotateCentred(S, centredNative, n, tumbled);
      show(f, tumbled, transpose(S), 1);
      worst = Math.max(worst, angleBetween(multiply(f.transform.rotation, S), pose));
    }
    expect(worst).toBeLessThan(2);
  });

  it('a chain that folds in some other orientation is turned to the pose gradually, never in one frame', () => {
    const f = new ViewFrame();
    f.setModel(native, n);
    const { reference } = settled();
    const S = rotation([0.3, 1, -0.5], 2.2);
    const tumbled = new Float32Array(3 * n);
    rotateCentred(S, centredNative, n, tumbled);
    // Compact but unfolded (Q = 0.1): no orientation worth holding, nothing to lay out. Nothing moves.
    f.track(transpose(S), 0.1, true);
    f.snap(0.1);
    expect(show(f, tumbled, transpose(S), 0.1, false, 30).turned).toBe(0);
    // Folded now: the first frame turns a little ...
    const first = show(f, tumbled, transpose(S), 1).turned;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.15);
    // ... and after a few seconds the chain is drawn where the native structure is drawn.
    const { drawn } = show(f, tumbled, transpose(S), 1, false, 600);
    for (let k = 0; k < drawn.length; k++) expect(drawn[k]).toBeCloseTo(reference[k], 2);
    // Settled: no more motion is reported.
    expect(show(f, tumbled, transpose(S), 1).turned).toBeLessThan(1e-5);
  });

  it('the first snapshot of a folded protein is shown in the pose at once', () => {
    const { reference } = settled();
    const f = new ViewFrame();
    f.setModel(native, n);
    const S = rotation([1, 0.2, 0.4], 1.3);
    const tumbled = new Float32Array(3 * n);
    rotateCentred(S, centredNative, n, tumbled);
    f.track(transpose(S), 1, true);
    f.snap(1);
    const drawn = new Float32Array(3 * n);
    rotateCentred(f.transform.rotation, tumbled, n, drawn);
    for (let k = 0; k < drawn.length; k++) expect(drawn[k]).toBeCloseTo(reference[k], 3);
  });

  it('lays a stretched, unfolded chain along the long side of the canvas', () => {
    const m = 30;
    const chain = new Float32Array(3 * m);
    for (let i = 0; i < m; i++) {
      // A straight chain along (0, 0.6, 0.8), centred.
      chain[3 * i + 1] = 0.6 * 3.8 * (i - (m - 1) / 2);
      chain[3 * i + 2] = 0.8 * 3.8 * (i - (m - 1) / 2);
    }
    for (const axis of ['x', 'y'] as const) {
      // Eased there ...
      const f = new ViewFrame();
      f.setModel(slab(m), m);
      f.setLongAxis(axis);
      const d = show(f, chain, identity, 0, true, 900).drawn;
      const end = [d[3 * (m - 1)] - d[0], d[3 * (m - 1) + 1] - d[1], d[3 * (m - 1) + 2] - d[2]];
      expect(Math.abs(end[axis === 'x' ? 0 : 1]) / Math.hypot(...end)).toBeGreaterThan(0.999);
      // ... or at once, for a new chain.
      const g = new ViewFrame();
      g.setModel(slab(m), m);
      g.setLongAxis(axis);
      g.track(identity, 0, true);
      g.layOutNow(chain);
      const e = new Float32Array(3 * m);
      rotateCentred(g.transform.rotation, chain, m, e);
      const end2 = [e[3 * (m - 1)] - e[0], e[3 * (m - 1) + 1] - e[1], e[3 * (m - 1) + 2] - e[2]];
      expect(Math.abs(end2[axis === 'x' ? 0 : 1]) / Math.hypot(...end2)).toBeGreaterThan(0.999);
    }
  });

  it('never changes the shape: all pair distances are kept', () => {
    const f = new ViewFrame();
    f.setModel(native, n);
    const before = pairDistances(centredNative, n);
    let drawn: Float32Array<ArrayBufferLike> = centredNative;
    for (let k = 0; k < 50; k++) drawn = show(f, centredNative, rotation([1, 1, 0], 0.02 * k), 0.6, k === 0).drawn;
    const after = pairDistances(drawn, n);
    for (let k = 0; k < before.length; k++) expect(after[k]).toBeCloseTo(before[k], 3);
    // transform.rotation is the product of the two rotations that were applied.
    const direct = new Float32Array(3 * n);
    rotateCentred(f.transform.rotation, centredNative, n, direct);
    for (let k = 0; k < direct.length; k++) expect(direct[k]).toBeCloseTo(drawn[k], 3);
  });

  it('the origin is the centroid of each snapshot, so neither the engine recentring nor a pull moves the picture', () => {
    const f = new ViewFrame();
    f.setModel(native, n);
    const o = new Float32Array(3);
    const shifted = Float32Array.from(native, (v, k) => v + [10, 20, 30][k % 3]);
    f.originFor(shifted, n, o);
    expect(o[0]).toBeCloseTo(c[0] + 10, 4);
    expect(o[1]).toBeCloseTo(c[1] + 20, 4);
    expect(f.transform.origin[2]).toBeCloseTo(c[2] + 30, 4);
    f.hold(true);
    f.originFor(native, n, o);
    expect(o[2]).toBeCloseTo(c[2], 4);
    expect(f.transform.origin[0]).toBeCloseTo(c[0], 4);
  });

  it('while held (pulling) the rotation is frozen: a point of the picture keeps its direction from the chain centre', () => {
    const { f } = settled();
    const o = new Float32Array(3);
    f.originFor(native, n, o);
    const frozen = Array.from(f.transform.rotation);
    f.hold(true);
    expect(f.isHeld).toBe(true);
    const before = [0, 0, 0];
    viewToEngine(f.transform, 5, 6, 7, before);
    // The pull drags the chain 30 Å away and turns it; the view must not turn with it.
    const dragged = Float32Array.from(native, (v, k) => v + (k % 3 === 0 ? 30 : 0));
    f.originFor(dragged, n, o);
    const S = rotation([0, 1, 0], 0.2);
    const turned = new Float32Array(3 * n);
    rotateCentred(S, centredNative, n, turned);
    expect(show(f, turned, transpose(S), 1, false, 30).turned).toBe(0);
    expect(Array.from(f.transform.rotation)).toEqual(frozen);
    const after = [0, 0, 0];
    viewToEngine(f.transform, 5, 6, 7, after);
    // The same point of the picture is now 30 Å further along x in the engine frame, and nowhere else.
    expect(after[0] - before[0]).toBeCloseTo(30, 3);
    expect(after[1]).toBeCloseTo(before[1], 4);
    expect(after[2]).toBeCloseTo(before[2], 4);

    // Released: the turn that happened under the hand is taken out gradually, not in a jump.
    f.hold(false);
    const first = show(f, turned, transpose(S), 1).turned;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.05);
  });

  it('broken data leaves the transform alone and is reported as NaN', () => {
    const { f } = settled();
    const o = new Float32Array(3);
    f.originFor(native, n, o);
    const origin = Array.from(f.transform.origin);
    const rotationBefore = Array.from(f.transform.rotation);
    const bad = Float32Array.from(native);
    bad[10] = NaN;
    f.originFor(bad, n, o);
    expect(Number.isNaN(o[0])).toBe(true);
    expect(Array.from(f.transform.origin)).toEqual(origin);
    f.track(new Float32Array(9).fill(NaN), 1, false);
    f.update(NaN, 1, centredNative);
    f.update(1 / 60, NaN, centredNative);
    expect(Array.from(f.transform.rotation)).toEqual(rotationBefore);
    for (const v of f.bufferRotation) expect(Number.isFinite(v)).toBe(true);
    expect(apply(f.transform.rotation, [1, 0, 0]).every(Number.isFinite)).toBe(true);
  });
});

describe('nativePose', () => {
  it('protein G and ubiquitin are seen looking straight at the sheet, with the helix behind it', async () => {
    for (const id of ['1PGB', '1UBQ']) {
      const model = await loadBundledModel(id);
      const pose = new Float64Array(9);
      nativePose(model.native, model.n, model.ss, pose);
      const centre = [0, 0, 0];
      centroid(model.native, model.n, centre);
      const strands: number[][] = [];
      const helix: number[][] = [];
      for (let i = 0; i < model.n; i++) {
        const v = apply(pose, [model.native[3 * i] - centre[0], model.native[3 * i + 1] - centre[1], model.native[3 * i + 2] - centre[2]]);
        if (model.ss[i] === 'E') strands.push(v);
        else if (model.ss[i] === 'H') helix.push(v);
      }
      const mean = (points: number[][], k: number): number => points.reduce((sum, p) => sum + p[k], 0) / points.length;
      const spread = (points: number[][], k: number): number => {
        const m = mean(points, k);
        return Math.sqrt(points.reduce((sum, p) => sum + (p[k] - m) ** 2, 0) / points.length);
      };
      // The sheet lies across the screen: far thinner in depth than it is wide or tall.
      // (Sheets are twisted, ubiquitin's strongly, so "thin" is relative: about 3 Å deep against 6 to 9 Å across.)
      expect(spread(strands, 2)).toBeLessThan(0.65 * Math.min(spread(strands, 0), spread(strands, 1)));
      // The helix is further from the eye than the sheet (z points at the camera).
      expect(mean(helix, 2)).toBeLessThan(mean(strands, 2) - 3);
      // A proper rotation.
      const det = pose[0] * (pose[4] * pose[8] - pose[5] * pose[7]) - pose[1] * (pose[3] * pose[8] - pose[5] * pose[6]) + pose[2] * (pose[3] * pose[7] - pose[4] * pose[6]);
      expect(det).toBeCloseTo(1, 6);
    }
  });

  it('without strands (or without a secondary structure) it is the principal axes: flattest side to the camera', async () => {
    const model = await loadBundledModel('1YRF');
    const pose = new Float64Array(9);
    const axes = new Float64Array(9);
    nativePose(model.native, model.n, model.ss, pose);
    principalAxes(model.native, model.n, axes);
    expect(Array.from(pose)).toEqual(Array.from(axes));
    nativePose(model.native, model.n, undefined, pose);
    expect(Array.from(pose)).toEqual(Array.from(axes));
  });
});
