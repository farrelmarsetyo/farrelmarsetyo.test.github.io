import { describe, expect, it } from 'vitest';
import { CameraRig, PAN_MAX, ZOOM_MAX, ZOOM_MIN } from './CameraRig';
import { quatAngleToIdentity } from './maths';

const DT = 1 / 60;

function rig(): CameraRig {
  const r = new CameraRig();
  r.setFieldOfView(28);
  r.resize(900, 600);
  r.update(DT, 20, false, false, false);
  return r;
}

/** Run frames until the rig says it is still (at most `seconds`). Returns the seconds it took. */
function settle(r: CameraRig, radius: number, reduced = false, seconds = 10): number {
  let t = 0;
  while (t < seconds) {
    t += DT;
    if (!r.update(DT, radius, false, false, reduced)) return t;
  }
  return t;
}

function angle(r: CameraRig): number {
  return quatAngleToIdentity(r.orientation);
}

describe('CameraRig: fit', () => {
  it('under reduced motion the camera never zooms by itself: it stays, or frames the chain anew in one step', () => {
    const r = rig();
    settle(r, 20, true);
    // Another protein of a similar size (within what would not make a normal camera jump).
    expect(r.update(DT, 17, false, true, true)).toBe(false);
    expect(r.fitRadius).toBe(17);
    const distance = r.distance;
    // From here on every frame is the same picture.
    for (let k = 0; k < 600; k++) {
      expect(r.update(DT, 17, false, false, true)).toBe(false);
      expect(r.distance).toBe(distance);
    }
    // A chain whose size only wobbles does not move the camera at all.
    for (let k = 0; k < 600; k++) {
      r.update(DT, 17 * (1 + 0.04 * Math.sin(k * 0.37)), false, false, true);
      expect(r.distance).toBe(distance);
    }
    // A chain that grows well out of the frame (the visitor pressed "Play folding" and it unfolds) is
    // reframed in steps, never by a glide: between two steps consecutive frames are identical.
    let steps = 0;
    let last = r.distance;
    for (let k = 1; k <= 120; k++) {
      expect(r.update(DT, 17 + (20 * k) / 120, false, false, true)).toBe(false);
      if (r.distance !== last) steps++;
      last = r.distance;
    }
    expect(steps).toBeGreaterThan(0);
    expect(steps).toBeLessThan(12);
    expect(r.fitRadius).toBeGreaterThan(0.9 * 37);
  });

  it('frames the first size it is given at once, with the whole radius in view', () => {
    const r = rig();
    expect(r.fitRadius).toBe(20);
    // The fitted sphere just touches the edge of the shorter side of the view.
    expect(r.distance * Math.sin((14 * Math.PI) / 180)).toBeCloseTo(r.fitRadius, 9);
    expect(Math.hypot(r.pose.eye[0], r.pose.eye[1], r.pose.eye[2])).toBeCloseTo(r.distance, 9);
  });

  it('does not move at all while the size only wobbles', () => {
    const r = rig();
    settle(r, 20);
    const distance = r.distance;
    let moved = 0;
    for (let k = 0; k < 600; k++) {
      // ±4 % at a few Hz: the thermal wobble of a chain's radius of gyration.
      const radius = 20 * (1 + 0.04 * Math.sin(k * 0.37) * Math.cos(k * 0.11));
      r.update(DT, radius, false, false, false);
      moved = Math.max(moved, Math.abs(r.distance / distance - 1));
    }
    // Only the slow re-centring is left: far below what the eye can see as jitter.
    expect(moved).toBeLessThan(0.004);
  });

  it('follows a chain that grows quickly enough to keep it in view, and one that shrinks more slowly', () => {
    const r = rig();
    settle(r, 20);
    // Grows 20 → 60 Å over one second.
    for (let k = 1; k <= 60; k++) r.update(DT, 20 + (40 * k) / 60, false, false, false);
    expect(r.fitRadius).toBeGreaterThan(0.8 * 60);
    for (let k = 0; k < 30; k++) r.update(DT, 60, false, false, false);
    expect(r.fitRadius).toBeGreaterThan(0.9 * 60);

    const grown = r.fitRadius;
    for (let k = 0; k < 6; k++) r.update(DT, 20, false, false, false);
    expect(r.fitRadius).toBeGreaterThan(0.8 * grown); // no lurch
    settle(r, 20);
    expect(r.fitRadius).toBeGreaterThan(20 * 0.999);
    expect(r.fitRadius).toBeLessThan(20 * 1.08);
    // Left alone, it ends up exactly on the size it was given.
    for (let k = 0; k < 1200; k++) r.update(DT, 20, false, false, false);
    expect(r.fitRadius).toBeCloseTo(20, 2);
  });

  it('never lets the fitted radius jump from one frame to the next', () => {
    const r = rig();
    let previous = r.fitRadius;
    let radius = 20;
    for (let k = 0; k < 900; k++) {
      radius *= 1 + 0.02 * Math.sin(k * 0.05); // drifts up and down by a factor of about two
      r.update(DT, radius, false, false, false);
      expect(Math.abs(r.fitRadius / previous - 1)).toBeLessThan(0.03);
      previous = r.fitRadius;
    }
  });

  it('a chain that is suddenly much larger was replaced: it is framed at once, flagged or not', () => {
    const r = rig();
    settle(r, 20);
    r.update(DT, 53, false, false, false);
    expect(r.fitRadius).toBe(53);
    // ... but not while a residue is pulled (the camera holds still under the hand).
    r.update(DT, 90, true, false, false);
    expect(r.fitRadius).toBe(53);
  });

  it('stands back at a sensible distance before it knows the size of the chain', () => {
    const r = new CameraRig();
    r.setFieldOfView(28);
    r.resize(900, 600);
    expect(r.distance).toBeGreaterThan(60);
    expect(r.distance).toBeLessThan(200);
    r.update(DT, 0, false, false, false);
    expect(r.distance).toBeGreaterThan(60);
  });

  it('holds the fit while a residue is pulled', () => {
    const r = rig();
    settle(r, 20);
    const before = r.fitRadius;
    for (let k = 0; k < 120; k++) r.update(DT, 45, true, false, false);
    expect(r.fitRadius).toBe(before);
  });

  it('frames a new chain of a very different size at once, and one of about the same size without a jump', () => {
    const r = rig();
    settle(r, 20);
    r.update(DT, 90, false, true, false);
    expect(r.fitRadius).toBe(90);
    settle(r, 90);
    const before = r.fitRadius;
    r.update(DT, 92, false, true, false);
    expect(Math.abs(r.fitRadius / before - 1)).toBeLessThan(0.01);
    // After the size was unknown for a while (a protein loading), the next one is framed at once too.
    r.update(DT, 0, false, false, false);
    r.forgetFit();
    r.update(DT, 15, false, false, false);
    expect(r.fitRadius).toBe(15);
  });

  it('ignores sizes that are not numbers', () => {
    const r = rig();
    const before = r.fitRadius;
    for (const bad of [NaN, Infinity, -5, 0]) {
      r.update(DT, bad, false, false, false);
      expect(r.fitRadius).toBe(before);
      expect(Number.isFinite(r.distance)).toBe(true);
    }
    r.update(NaN, 20, false, false, false);
    expect(Number.isFinite(r.pose.eye[0] + r.pose.eye[1] + r.pose.eye[2])).toBe(true);
  });
});

describe('CameraRig: turning', () => {
  it('a drag turns the camera at once, by the same angle whatever came before', () => {
    const r = rig();
    r.beginDrag();
    r.dragBy(100, 0);
    const first = angle(r);
    expect(first).toBeGreaterThan(0.5);
    r.dragBy(-100, 0);
    expect(angle(r)).toBeCloseTo(0, 9);
    r.endDrag(false);
  });

  it('coasts briefly after a moving release and comes to rest', () => {
    const r = rig();
    r.beginDrag();
    for (let k = 0; k < 20; k++) {
      r.dragBy(6, 0);
      r.update(DT, 20, false, false, false);
    }
    const atRelease = angle(r);
    r.endDrag(true);
    const seconds = settle(r, 20);
    const coasted = angle(r) - atRelease;
    expect(coasted).toBeGreaterThan(0.1);
    expect(coasted).toBeLessThan(1.2); // light: well under a quarter turn
    expect(seconds).toBeLessThan(1.5);
  });

  it('does not coast when the hand had stopped before letting go', () => {
    const r = rig();
    r.beginDrag();
    for (let k = 0; k < 20; k++) {
      r.dragBy(6, 0);
      r.update(DT, 20, false, false, false);
    }
    for (let k = 0; k < 30; k++) r.update(DT, 20, false, false, false);
    const atRelease = angle(r);
    r.endDrag(true);
    settle(r, 20);
    expect(angle(r)).toBeCloseTo(atRelease, 6);
  });

  it('does not coast under reduced motion', () => {
    const r = rig();
    r.beginDrag();
    for (let k = 0; k < 20; k++) {
      r.dragBy(6, 0);
      r.update(DT, 20, false, false, true);
    }
    const atRelease = angle(r);
    r.endDrag(false);
    expect(r.update(DT, 20, false, false, true)).toBe(false);
    expect(angle(r)).toBe(atRelease);
  });

  it('a new press stops the coasting', () => {
    const r = rig();
    r.beginDrag();
    for (let k = 0; k < 20; k++) {
      r.dragBy(8, 3);
      r.update(DT, 20, false, false, false);
    }
    r.endDrag(true);
    r.update(DT, 20, false, false, false);
    r.stop();
    const held = angle(r);
    expect(r.update(DT, 20, false, false, false)).toBe(false);
    expect(angle(r)).toBe(held);
  });

  it('keys turn by exactly the step: eased normally, at once under reduced motion', () => {
    const eased = rig();
    eased.nudge(0.14, 0, false);
    expect(angle(eased)).toBe(0);
    expect(settle(eased, 20)).toBeLessThan(1);
    expect(angle(eased)).toBeCloseTo(0.14, 5);

    const direct = rig();
    direct.nudge(0.14, 0, true);
    expect(angle(direct)).toBeCloseTo(0.14, 9);
    expect(direct.update(DT, 20, false, false, true)).toBe(false);
  });
});

describe('CameraRig: zoom, pan and reset', () => {
  it('zoom eases to its target and stays within its limits', () => {
    const r = rig();
    const start = r.distance;
    r.zoomBy(0.5);
    expect(r.distance).toBe(start);
    settle(r, 20);
    expect(r.distance / start).toBeCloseTo(0.5, 3);
    for (let k = 0; k < 40; k++) r.zoomBy(0.5);
    settle(r, 20);
    expect(r.zoom).toBe(ZOOM_MIN);
    for (let k = 0; k < 40; k++) r.zoomBy(3);
    settle(r, 20);
    expect(r.zoom).toBe(ZOOM_MAX);
    r.zoomBy(NaN);
    r.zoomBy(-1);
    expect(r.zoomTarget).toBe(ZOOM_MAX);
    r.setZoom(1e9);
    expect(r.zoom).toBe(ZOOM_MAX);
  });

  it('the picture can be shifted only a little', () => {
    const r = rig();
    r.panBy(-1e5, 0);
    r.update(DT, 20, false, false, false);
    const { eye, forward } = r.pose;
    // Where the camera looks: the point `distance` in front of it.
    const target = [eye[0] + forward[0] * r.distance, eye[1] + forward[1] * r.distance, eye[2] + forward[2] * r.distance];
    expect(Math.hypot(target[0], target[1], target[2])).toBeCloseTo(PAN_MAX * r.fitRadius, 6);
    // Dragging the picture left moves the camera's target right.
    expect(target[0]).toBeGreaterThan(0);
  });

  it('reset eases back to the start: direction, zoom, shift and a fresh fit', () => {
    const r = rig();
    settle(r, 20);
    const home = r.distance;
    r.beginDrag();
    r.dragBy(250, -90);
    r.endDrag(false);
    r.zoomBy(0.4);
    r.panBy(40, 25);
    settle(r, 20);
    expect(angle(r)).toBeGreaterThan(1);

    r.reset(false);
    const before = angle(r);
    r.update(DT, 20, false, false, false);
    expect(angle(r)).toBeLessThan(before);
    expect(angle(r)).toBeGreaterThan(0.5 * before); // not in one jump
    expect(settle(r, 20)).toBeLessThan(2.5);
    expect(Array.from(r.orientation)).toEqual([0, 0, 0, 1]);
    expect(r.zoom).toBe(1);
    expect(r.distance).toBeCloseTo(home, 3);
    expect(r.pose.eye[0]).toBeCloseTo(0, 6);
    expect(r.pose.eye[1]).toBeCloseTo(0, 6);
  });

  it('reset is immediate under reduced motion', () => {
    const r = rig();
    r.beginDrag();
    r.dragBy(250, -90);
    r.endDrag(false);
    r.setZoom(0.5);
    r.reset(true);
    expect(Array.from(r.orientation)).toEqual([0, 0, 0, 1]);
    expect(r.update(DT, 20, false, false, true)).toBe(false);
    expect(r.zoom).toBe(1);
  });

  it('a drag interrupts a reset', () => {
    const r = rig();
    r.beginDrag();
    r.dragBy(300, 0);
    r.endDrag(false);
    r.reset(false);
    r.update(DT, 20, false, false, false);
    r.beginDrag();
    const held = angle(r);
    r.update(DT, 20, false, false, false);
    expect(angle(r)).toBe(held);
  });
});
