import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { engineToView, matrixFromQuat, viewToEngine } from '../viewFrame';
import type { ViewTransform } from '../viewFrame';
import {
  createPose,
  fitDistance,
  limitLead,
  orbitSpeed,
  pickResidue,
  pinchDistance,
  pinchZoom,
  poseFromOrbit,
  projectToScreen,
  quatAngleToIdentity,
  quatTowardsIdentity,
  quatTurnLocal,
  screenToPlane,
  softLimit,
  touchActionFor,
  wheelZoomFactor,
} from './maths';
import type { CameraPose, PickReach } from './maths';

const W = 900;
const H = 600;
const FOV = 28;

/** A camera that has been turned about, looking at a slightly shifted target from 80 Å. */
function turnedPose(): { pose: CameraPose; q: Float64Array } {
  const q = new Float64Array([0, 0, 0, 1]);
  quatTurnLocal(q, 0.7, -0.4);
  quatTurnLocal(q, -1.9, 1.1);
  const pose = createPose();
  pose.tanHalfFov = Math.tan((FOV * Math.PI) / 360);
  poseFromOrbit(q, 80, 3, -2, pose);
  return { pose, q };
}

function frontPose(distance = 80): CameraPose {
  const pose = createPose();
  pose.tanHalfFov = Math.tan((FOV * Math.PI) / 360);
  poseFromOrbit(new Float64Array([0, 0, 0, 1]), distance, 0, 0, pose);
  return pose;
}

const REACH: PickReach = { minPx: 14, angstrom: 2.2, maxPx: 30 };

describe('camera pose', () => {
  it('turning about the camera axes keeps an orthonormal, right-handed frame however far it goes', () => {
    const q = new Float64Array([0, 0, 0, 1]);
    const pose = createPose();
    for (let k = 0; k < 2000; k++) {
      // Straight up for a long time (through where a pole would be), then in circles.
      if (k < 700) quatTurnLocal(q, 0, 0.05);
      else quatTurnLocal(q, 0.04 * Math.cos(k / 9), 0.04 * Math.sin(k / 9));
      poseFromOrbit(q, 50, 0, 0, pose);
      const { right: r, up: u, forward: f } = pose;
      expect(Math.hypot(r[0], r[1], r[2])).toBeCloseTo(1, 9);
      expect(Math.hypot(u[0], u[1], u[2])).toBeCloseTo(1, 9);
      expect(r[0] * u[0] + r[1] * u[1] + r[2] * u[2]).toBeCloseTo(0, 9);
      // right × up = back = −forward
      expect(r[1] * u[2] - r[2] * u[1]).toBeCloseTo(-f[0], 9);
      expect(Math.hypot(pose.eye[0], pose.eye[1], pose.eye[2])).toBeCloseTo(50, 6);
    }
  });

  it('a drag always turns the picture the same way, also after going over the top', () => {
    // Pitch the camera by 100°, well past where an azimuth / polar camera locks.
    const q = new Float64Array([0, 0, 0, 1]);
    quatTurnLocal(q, 0, (-100 * Math.PI) / 180);
    const pose = frontPose();
    poseFromOrbit(q, 80, 0, 0, pose);
    const before = [0, 0, 0];
    const after = [0, 0, 0];
    // A point in front of the target, as the camera sees it.
    const p = [-pose.forward[0] * 5, -pose.forward[1] * 5, -pose.forward[2] * 5];
    projectToScreen(pose, W, H, p[0], p[1], p[2], before);
    quatTurnLocal(q, -0.1, 0); // what a drag to the right does
    poseFromOrbit(q, 80, 0, 0, pose);
    projectToScreen(pose, W, H, p[0], p[1], p[2], after);
    expect(after[0]).toBeGreaterThan(before[0] + 1);
    expect(after[1]).toBeCloseTo(before[1], 6);
  });

  it('agrees with the Three.js camera it is copied to', () => {
    const { pose, q } = turnedPose();
    const camera = new PerspectiveCamera(FOV, W / H, 1, 500);
    camera.position.set(pose.eye[0], pose.eye[1], pose.eye[2]);
    camera.quaternion.set(q[0], q[1], q[2], q[3]);
    camera.updateMatrixWorld();
    const out = [0, 0, 0];
    for (const p of [
      [0, 0, 0],
      [12, -7, 3],
      [-20, 15, -9],
    ]) {
      const v = new Vector3(p[0], p[1], p[2]).project(camera);
      expect(projectToScreen(pose, W, H, p[0], p[1], p[2], out)).toBe(true);
      expect(out[0]).toBeCloseTo((v.x * 0.5 + 0.5) * W, 3);
      expect(out[1]).toBeCloseTo((-v.y * 0.5 + 0.5) * H, 3);
    }
  });

  it('quatTowardsIdentity goes the short way and ends exactly there', () => {
    const q = new Float64Array([0, 0, 0, 1]);
    quatTurnLocal(q, 2.5, 0.3);
    q[0] = -q[0];
    q[1] = -q[1];
    q[2] = -q[2];
    q[3] = -q[3]; // the same rotation, written the other way
    const start = quatAngleToIdentity(q);
    quatTowardsIdentity(q, 0.5);
    expect(quatAngleToIdentity(q)).toBeCloseTo(start / 2, 9);
    quatTowardsIdentity(q, 1);
    expect(Array.from(q)).toEqual([0, 0, 0, 1]);
  });
});

describe('screen ray -> plane point -> engine frame', () => {
  it('round trip: an engine point, drawn and then picked up again under the same pixel, is the same engine point', () => {
    const { pose } = turnedPose();
    const rotation = new Float32Array(9);
    const s = Math.sin(0.45) / Math.hypot(1, 2, -1);
    matrixFromQuat([1 * s, 2 * s, -1 * s, Math.cos(0.45)], rotation);
    const t: ViewTransform = { rotation, origin: new Float32Array([4, -5, 6]) };
    const view = [0, 0, 0];
    const screen = [0, 0, 0];
    const plane = [0, 0, 0];
    const back = [0, 0, 0];
    for (const engine of [
      [4, -5, 6],
      [10, 2, -3],
      [-8, 9, 14],
    ]) {
      engineToView(t, engine[0], engine[1], engine[2], view);
      expect(projectToScreen(pose, W, H, view[0], view[1], view[2], screen)).toBe(true);
      expect(screenToPlane(pose, W, H, screen[0], screen[1], view[0], view[1], view[2], plane)).toBe(true);
      viewToEngine(t, plane[0], plane[1], plane[2], back);
      for (let k = 0; k < 3; k++) expect(back[k]).toBeCloseTo(engine[k], 4);
    }
  });

  it('the plane point stays on the plane through the bead, parallel to the screen, and under the pointer', () => {
    const { pose } = turnedPose();
    const bead = [6, -4, 9];
    const out = [0, 0, 0];
    const screen = [0, 0, 0];
    for (const [sx, sy] of [
      [0, 0],
      [450, 300],
      [870, 40],
      [-200, 900], // the pointer may leave the canvas while it is captured
    ]) {
      expect(screenToPlane(pose, W, H, sx, sy, bead[0], bead[1], bead[2], out)).toBe(true);
      const off = (out[0] - bead[0]) * pose.forward[0] + (out[1] - bead[1]) * pose.forward[1] + (out[2] - bead[2]) * pose.forward[2];
      expect(off).toBeCloseTo(0, 6);
      projectToScreen(pose, W, H, out[0], out[1], out[2], screen);
      expect(screen[0]).toBeCloseTo(sx, 4);
      expect(screen[1]).toBeCloseTo(sy, 4);
    }
  });

  it('refuses a plane behind the camera and a pointer that is not a number', () => {
    const pose = frontPose(80);
    const out = [1, 2, 3];
    expect(screenToPlane(pose, W, H, 10, 10, 0, 0, 200, out)).toBe(false);
    expect(screenToPlane(pose, W, H, NaN, 10, 0, 0, 0, out)).toBe(false);
    expect(out).toEqual([1, 2, 3]);
    expect(projectToScreen(pose, W, H, 0, 0, 200, out)).toBe(false);
  });
});

describe('picking', () => {
  /** Beads along x, 3.8 Å apart, centred, at z = 0. */
  function line(n: number): Float32Array {
    const p = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) p[3 * i] = (i - (n - 1) / 2) * 3.8;
    return p;
  }
  function screenOf(pose: CameraPose, p: ArrayLike<number>, i: number): number[] {
    const out = [0, 0, 0];
    projectToScreen(pose, W, H, p[3 * i], p[3 * i + 1], p[3 * i + 2], out);
    return out;
  }

  it('finds the residue under the pointer', () => {
    const pose = frontPose();
    const p = line(9);
    for (const i of [0, 4, 8]) {
      const s = screenOf(pose, p, i);
      expect(pickResidue(p, 9, pose, W, H, s[0] + 3, s[1] - 4, REACH, -1, 20)).toBe(i);
    }
  });

  it('finds nothing in empty space', () => {
    const pose = frontPose();
    const p = line(9);
    const s = screenOf(pose, p, 4);
    expect(pickResidue(p, 9, pose, W, H, s[0], s[1] + REACH.maxPx + 2, REACH, -1, 20)).toBe(-1);
    expect(pickResidue(p, 9, pose, W, H, 5, 5, REACH, -1, 20)).toBe(-1);
    expect(pickResidue(p, 9, pose, W, H, NaN, 5, REACH, -1, 20)).toBe(-1);
    expect(pickResidue(p, 0, pose, W, H, 5, 5, REACH, -1, 20)).toBe(-1);
  });

  it('between two beads that are far apart on screen, picks the nearer one', () => {
    const pose = frontPose(30); // close: beads are many pixels apart
    const p = line(5);
    const a = screenOf(pose, p, 1);
    const b = screenOf(pose, p, 2);
    expect(b[0] - a[0]).toBeGreaterThan(2 * REACH.maxPx); // the beads' own circles do not meet
    expect(pickResidue(p, 5, pose, W, H, a[0] + 0.3 * (b[0] - a[0]), a[1], REACH, -1, 20)).toBe(1);
    expect(pickResidue(p, 5, pose, W, H, a[0] + 0.7 * (b[0] - a[0]), a[1], REACH, -1, 20)).toBe(2);
  });

  it('of two stretches on top of each other, picks the one in front', () => {
    const pose = frontPose();
    // Residues 0..2 pass behind (z = −8), residues 3..5 in front (z = +8), same place on screen; a far-away link between.
    const p = new Float32Array([-4, 0, -8, 0, 0, -8, 4, 0, -8, 4, 60, 8, 0, 0, 8, -4, 0, 8]);
    p[9] = 4;
    p[10] = 0;
    const s = [0, 0, 0];
    projectToScreen(pose, W, H, 0, 0, 0, s);
    expect(pickResidue(p, 6, pose, W, H, s[0], s[1], REACH, -1, 20)).toBe(4);
    // Seen from behind, it is the other one.
    const q = new Float64Array([0, 0, 0, 1]);
    quatTurnLocal(q, Math.PI, 0);
    poseFromOrbit(q, 80, 0, 0, pose);
    expect(pickResidue(p, 6, pose, W, H, s[0], s[1], REACH, -1, 20)).toBe(1);
  });

  it('ignores beads behind the camera', () => {
    const pose = frontPose(10);
    const p = new Float32Array([0, 0, 30, 0, 0, 40]); // both behind a camera at z = 10
    expect(pickResidue(p, 2, pose, W, H, W / 2, H / 2, REACH, -1, 20)).toBe(-1);
  });

  it('the hovered residue holds on a little: no flicker at the halfway point', () => {
    const pose = frontPose(30);
    const p = line(5);
    const a = screenOf(pose, p, 1);
    const b = screenOf(pose, p, 2);
    const x = a[0] + 0.52 * (b[0] - a[0]); // just past halfway towards residue 2
    expect(pickResidue(p, 5, pose, W, H, x, a[1], REACH, -1, 20)).toBe(2);
    // Both ends of this piece are equally "under" the pointer here, so neither is ever dropped for the other.
    expect(pickResidue(p, 5, pose, W, H, x, a[1], REACH, 2, 20)).toBe(2);
    // Beyond the normal reach, the hovered residue is still held ...
    const y = a[1] + REACH.maxPx * 1.2;
    expect(pickResidue(p, 5, pose, W, H, a[0], y, REACH, -1, 20)).toBe(-1);
    expect(pickResidue(p, 5, pose, W, H, a[0], y, REACH, 1, 20)).toBe(1);
    // ... but not for ever.
    expect(pickResidue(p, 5, pose, W, H, a[0], a[1] + REACH.maxPx * 1.4, REACH, 1, 20)).toBe(-1);
  });

  it('the reach grows with the picture but stays between its limits', () => {
    const p = line(3);
    // Far away (small picture): the minimum reach in pixels applies.
    const far = frontPose(400);
    const s = screenOf(far, p, 1);
    expect(pickResidue(p, 3, far, W, H, s[0], s[1] + REACH.minPx - 1, REACH, -1, 20)).toBe(1);
    expect(pickResidue(p, 3, far, W, H, s[0], s[1] + REACH.minPx + 1, REACH, -1, 20)).toBe(-1);
    // Very close: capped at the maximum.
    const near = frontPose(20);
    const t = screenOf(near, p, 1);
    expect(pickResidue(p, 3, near, W, H, t[0], t[1] + REACH.maxPx - 1, REACH, -1, 20)).toBe(1);
    expect(pickResidue(p, 3, near, W, H, t[0], t[1] + REACH.maxPx + 1, REACH, -1, 20)).toBe(-1);
  });
});

describe('the elastic limit of a pull', () => {
  it('softLimit follows exactly at first, then levels off below the maximum, always increasing', () => {
    expect(softLimit(0, 4, 9)).toBe(0);
    expect(softLimit(-1, 4, 9)).toBe(0);
    expect(softLimit(NaN, 4, 9)).toBe(0);
    expect(softLimit(2.5, 4, 9)).toBe(2.5);
    expect(softLimit(4, 4, 9)).toBe(4);
    let previous = 4;
    for (let d = 4.1; d < 60; d *= 1.3) {
      const v = softLimit(d, 4, 9);
      expect(v).toBeGreaterThan(previous);
      expect(v).toBeLessThan(9);
      expect(v).toBeLessThanOrEqual(d);
      previous = v;
    }
    expect(softLimit(1e6, 4, 9)).toBeCloseTo(9, 9);
    expect(softLimit(Infinity, 4, 9)).toBe(9);
    // No kink where the limit starts.
    expect(softLimit(4.001, 4, 9) - softLimit(4, 4, 9)).toBeCloseTo(0.001, 5);
  });

  it('limitLead keeps the direction and shortens only what is too long', () => {
    const near = [1, 2, 3];
    limitLead(near, 0, 2, 3, 4, 9);
    expect(near).toEqual([1, 2, 3]);

    const far = [10 + 300, 20 + 400, 30];
    limitLead(far, 10, 20, 30, 4, 9);
    const d = Math.hypot(far[0] - 10, far[1] - 20, far[2] - 30);
    expect(d).toBeGreaterThan(8.9);
    expect(d).toBeLessThanOrEqual(9);
    expect((far[0] - 10) / d).toBeCloseTo(0.6, 9);
    expect((far[1] - 20) / d).toBeCloseTo(0.8, 9);
    expect(far[2]).toBe(30);
  });
});

describe('zooming', () => {
  it('pinchDistance is the distance between the fingers, never zero', () => {
    expect(pinchDistance(0, 0, 30, 40)).toBe(50);
    expect(pinchDistance(100, 100, 100, 100)).toBe(1);
  });

  it('spreading the fingers to twice the distance halves the zoom; limits hold', () => {
    expect(pinchZoom(1, 100, 200, 0.3, 2.5)).toBeCloseTo(0.5, 9);
    expect(pinchZoom(1, 200, 100, 0.3, 2.5)).toBeCloseTo(2, 9);
    expect(pinchZoom(0.8, 150, 150, 0.3, 2.5)).toBeCloseTo(0.8, 9);
    expect(pinchZoom(1, 100, 2000, 0.3, 2.5)).toBe(0.3);
    expect(pinchZoom(1, 100, 0, 0.3, 2.5)).toBe(2.5);
    expect(pinchZoom(NaN, 100, 100, 0.3, 2.5)).toBe(1);
  });

  it('the wheel zooms in for negative deltas, out for positive, by a bounded amount', () => {
    expect(wheelZoomFactor(0, 0, false)).toBe(1);
    expect(wheelZoomFactor(-100, 0, false)).toBeLessThan(1);
    expect(wheelZoomFactor(100, 0, false)).toBeGreaterThan(1);
    expect(wheelZoomFactor(100, 0, false) * wheelZoomFactor(-100, 0, false)).toBeCloseTo(1, 9);
    // Three lines of a line-based wheel is about one notch of a pixel-based one.
    expect(wheelZoomFactor(3, 1, false)).toBeCloseTo(wheelZoomFactor(48, 0, false), 9);
    // A trackpad pinch sends small deltas that count for more.
    expect(wheelZoomFactor(5, 0, true)).toBeGreaterThan(wheelZoomFactor(5, 0, false));
    expect(wheelZoomFactor(1e9, 0, false)).toBeLessThan(1.45);
    expect(wheelZoomFactor(-1e9, 2, true)).toBeGreaterThan(0.69);
    expect(wheelZoomFactor(NaN, 0, false)).toBe(1);
  });

  it('fitDistance puts a sphere exactly inside the narrower side of the view', () => {
    const tan = Math.tan((FOV * Math.PI) / 360);
    const wide = fitDistance(20, tan, 900, 600);
    expect(wide * Math.sin((FOV * Math.PI) / 360)).toBeCloseTo(20, 9);
    const tall = fitDistance(20, tan, 390, 600);
    expect(tall).toBeGreaterThan(wide);
    expect(tall * Math.sin(Math.atan((tan * 390) / 600))).toBeCloseTo(20, 9);
  });

  it('orbitSpeed stays within sensible limits on any canvas', () => {
    expect(orbitSpeed(800, 700)).toBeCloseTo(5.2 / 700, 9);
    expect(orbitSpeed(200, 200)).toBe(0.01);
    expect(orbitSpeed(4000, 3000)).toBe(0.004);
  });
});

describe('touch-action', () => {
  it("the canvas takes over touches unless that would leave no way to scroll the page", () => {
    // The page does not scroll: nothing to protect.
    expect(touchActionFor(390, 844, 390, 844, false)).toBe('none');
    // The page scrolls but the canvas leaves room for a finger.
    expect(touchActionFor(390, 500, 390, 844, true)).toBe('none');
    expect(touchActionFor(700, 844, 1100, 844, true)).toBe('none');
    // The canvas covers the screen of a scrolling page: vertical swipes go to the page.
    expect(touchActionFor(390, 800, 390, 844, true)).toBe('pan-y');
  });
});
