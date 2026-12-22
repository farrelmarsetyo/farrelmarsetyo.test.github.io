/**
 * maths.ts: the arithmetic behind the camera, picking and pulling.
 * Farrel: you do not need to open this folder.
 *
 * Pure functions (no three, no DOM), so they are tested in Node (maths.test.ts).
 * Nothing here allocates: results are written into arrays the caller owns.
 *
 * Conventions
 *  - Points are in the VIEW frame (Three.js world space, Å). See ../contracts.ts.
 *  - Screen points are CSS pixels from the canvas's top-left corner, y down.
 *  - A quaternion is [x, y, z, w]. The camera's orientation q turns camera axes
 *    into world axes: right = q·(1,0,0), up = q·(0,1,0), and the camera looks
 *    along −q·(0,0,1).
 */

/** Where the camera is and how it looks, in the form the picking and pulling maths needs. */
export interface CameraPose {
  /** Camera position. */
  readonly eye: Float64Array;
  /** Unit vectors of the camera, world space. `forward` points from the camera into the scene. */
  readonly right: Float64Array;
  readonly up: Float64Array;
  readonly forward: Float64Array;
  /** tan(vertical field of view / 2). */
  tanHalfFov: number;
}

export function createPose(): CameraPose {
  return {
    eye: new Float64Array([0, 0, 1]),
    right: new Float64Array([1, 0, 0]),
    up: new Float64Array([0, 1, 0]),
    forward: new Float64Array([0, 0, -1]),
    tanHalfFov: Math.tan((28 * Math.PI) / 360),
  };
}

// ---- quaternions ------------------------------------------------------------------

type Quat = Float64Array;

export function quatNormalise(q: Quat): void {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (!(len > 0) || !Number.isFinite(len)) {
    q[0] = 0;
    q[1] = 0;
    q[2] = 0;
    q[3] = 1;
    return;
  }
  const inv = 1 / len;
  q[0] *= inv;
  q[1] *= inv;
  q[2] *= inv;
  q[3] *= inv;
}

/**
 * Turn the camera about its OWN axes: `yaw` about its up axis, then `pitch`
 * about its right axis (radians). q ← q · Ry(yaw) · Rx(pitch).
 * Because the axes travel with the camera there is no pole and no gimbal lock:
 * the same drag always turns the picture the same way.
 */
export function quatTurnLocal(q: Quat, yaw: number, pitch: number): void {
  if (!Number.isFinite(yaw) || !Number.isFinite(pitch)) return;
  const sa = Math.sin(yaw / 2);
  const ca = Math.cos(yaw / 2);
  const sb = Math.sin(pitch / 2);
  const cb = Math.cos(pitch / 2);
  // r = Ry(yaw) · Rx(pitch)
  const rx = ca * sb;
  const ry = sa * cb;
  const rz = -sa * sb;
  const rw = ca * cb;
  const x = q[0];
  const y = q[1];
  const z = q[2];
  const w = q[3];
  q[0] = w * rx + x * rw + y * rz - z * ry;
  q[1] = w * ry - x * rz + y * rw + z * rx;
  q[2] = w * rz + x * ry - y * rx + z * rw;
  q[3] = w * rw - x * rx - y * ry - z * rz;
  quatNormalise(q);
}

/** Angle (radians, 0..π) of the rotation that separates q from the identity. */
export function quatAngleToIdentity(q: Quat): number {
  const w = Math.abs(q[3]);
  return 2 * Math.acos(w > 1 ? 1 : w);
}

/** Move q a fraction t (0..1) of the way to the identity, the short way round. */
export function quatTowardsIdentity(q: Quat, t: number): void {
  // slerp(q, identity, t) = q^(1 − t): same axis, angle scaled by (1 − t).
  const sign = q[3] < 0 ? -1 : 1;
  const w = sign * q[3];
  const s = Math.hypot(q[0], q[1], q[2]);
  if (s < 1e-9) {
    q[0] = 0;
    q[1] = 0;
    q[2] = 0;
    q[3] = 1;
    return;
  }
  const half = Math.atan2(s, w) * (1 - (t < 0 ? 0 : t > 1 ? 1 : t));
  const k = (sign * Math.sin(half)) / s;
  // "+ 0" turns a −0 into 0.
  q[0] = q[0] * k + 0;
  q[1] = q[1] * k + 0;
  q[2] = q[2] * k + 0;
  q[3] = Math.cos(half);
}

/**
 * Fill in the pose of a camera with orientation q that looks at `target`
 * from `distance` away. target = right·offsetX + up·offsetY (a small sideways
 * shift of the picture; 0, 0 = the camera looks at the origin).
 */
export function poseFromOrbit(q: Quat, distance: number, offsetX: number, offsetY: number, pose: CameraPose): void {
  const x = q[0];
  const y = q[1];
  const z = q[2];
  const w = q[3];
  const r = pose.right;
  const u = pose.up;
  const f = pose.forward;
  r[0] = 1 - 2 * (y * y + z * z);
  r[1] = 2 * (x * y + z * w);
  r[2] = 2 * (x * z - y * w);
  u[0] = 2 * (x * y - z * w);
  u[1] = 1 - 2 * (x * x + z * z);
  u[2] = 2 * (y * z + x * w);
  const bx = 2 * (x * z + y * w);
  const by = 2 * (y * z - x * w);
  const bz = 1 - 2 * (x * x + y * y);
  f[0] = -bx;
  f[1] = -by;
  f[2] = -bz;
  const e = pose.eye;
  e[0] = r[0] * offsetX + u[0] * offsetY + bx * distance;
  e[1] = r[1] * offsetX + u[1] * offsetY + by * distance;
  e[2] = r[2] * offsetX + u[2] * offsetY + bz * distance;
}

// ---- screen <-> world -------------------------------------------------------------

/**
 * World point -> screen. out[0], out[1] = CSS pixels, out[2] = depth (Å in front of the camera).
 * Returns false (and leaves `out` alone) if the point is not in front of the camera.
 */
export function projectToScreen(
  pose: CameraPose,
  width: number,
  height: number,
  x: number,
  y: number,
  z: number,
  out: Float64Array | number[],
): boolean {
  const e = pose.eye;
  const dx = x - e[0];
  const dy = y - e[1];
  const dz = z - e[2];
  const depth = dx * pose.forward[0] + dy * pose.forward[1] + dz * pose.forward[2];
  if (!(depth > 1e-6)) return false;
  const focal = (0.5 * height) / pose.tanHalfFov / depth;
  out[0] = 0.5 * width + focal * (dx * pose.right[0] + dy * pose.right[1] + dz * pose.right[2]);
  out[1] = 0.5 * height - focal * (dx * pose.up[0] + dy * pose.up[1] + dz * pose.up[2]);
  out[2] = depth;
  return true;
}

/**
 * The point under screen position (sx, sy) on the plane that passes through
 * (px, py, pz) and is parallel to the screen. Written to out[0..2].
 * Returns false if that plane is not in front of the camera.
 */
export function screenToPlane(
  pose: CameraPose,
  width: number,
  height: number,
  sx: number,
  sy: number,
  px: number,
  py: number,
  pz: number,
  out: Float64Array | number[],
): boolean {
  const e = pose.eye;
  const f = pose.forward;
  const depth = (px - e[0]) * f[0] + (py - e[1]) * f[1] + (pz - e[2]) * f[2];
  if (!(depth > 1e-6) || !Number.isFinite(sx) || !Number.isFinite(sy)) return false;
  const perPixel = (depth * pose.tanHalfFov) / (0.5 * height);
  const cx = (sx - 0.5 * width) * perPixel;
  const cy = -(sy - 0.5 * height) * perPixel;
  out[0] = e[0] + pose.right[0] * cx + pose.up[0] * cy + f[0] * depth;
  out[1] = e[1] + pose.right[1] * cx + pose.up[1] * cy + f[1] * depth;
  out[2] = e[2] + pose.right[2] * cx + pose.up[2] * cy + f[2] * depth;
  return true;
}

// ---- picking ----------------------------------------------------------------------

/** How generous picking is. One object per pointer type, made once. */
export interface PickReach {
  /** The pointer may be at least this far (CSS px) from the chain. */
  minPx: number;
  /** ... or this far in Å at the chain's depth, if that is more on screen (so it grows when zoomed in) ... */
  angstrom: number;
  /** ... but never more than this (CSS px). */
  maxPx: number;
}

/**
 * Within this share of the reach every candidate counts as "directly under the pointer" (with the
 * 2 Å reach used for the mouse that is 1 Å, most of a drawn helix's half-width): then the one in
 * front wins, as it is the one that is seen.
 */
const PICK_CORE = 0.5;
/** How much being in front counts: score per unit of depth, with depth measured in `depthScale`s. */
const PICK_DEPTH_WEIGHT = 0.25;
/** The residue that is already hovered keeps the pointer a little longer, so the label does not flicker between neighbours. */
const PICK_STICKY_REACH = 1.3;
const PICK_STICKY_BONUS = 0.15;
/** Pass over the drawn ribbon: the thinnest piece still counts as this wide to either side, CSS pixels. */
const PICK_DRAWN_MIN_PX = 3;
/** ... and the residue picked last time counts as this much nearer the eye, Å, so two pieces at one depth do not swap. */
const PICK_DRAWN_STICKY = 1;

/**
 * The residue nearest to the pointer, or -1.
 *
 * The distance is measured on screen to the chain drawn as straight pieces
 * between consecutive Cα positions (not only to the beads, which can be far
 * apart on screen); the residue is the nearer end of the nearest piece. Among
 * pieces that are about equally near, the one closer to the camera wins.
 *
 * `sticky` is the residue picked last time (or -1). `depthScale` is a length in
 * Å that depth differences are compared with (the radius of what is in view).
 *
 * `halfWidth` (optional): per residue, half the width the chain is DRAWN with
 * there, Å (0 = not known). With it the pick is made in two passes: a pointer
 * that is on the drawn ribbon picks that piece, the one nearest the camera if
 * several are under it; only when nothing drawn is under the pointer does the
 * generous `reach` apply. Without it a thin loop passing in front would take
 * the pick from the wide strand the pointer is actually on.
 *
 * Allocates nothing.
 */
export function pickResidue(
  positions: ArrayLike<number>,
  n: number,
  pose: CameraPose,
  width: number,
  height: number,
  x: number,
  y: number,
  reach: Readonly<PickReach>,
  sticky: number,
  depthScale: number,
  halfWidth: ArrayLike<number> | null = null,
): number {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return -1;
  const ex = pose.eye[0];
  const ey = pose.eye[1];
  const ez = pose.eye[2];
  const rx = pose.right[0];
  const ry = pose.right[1];
  const rz = pose.right[2];
  const ux = pose.up[0];
  const uy = pose.up[1];
  const uz = pose.up[2];
  const fx = pose.forward[0];
  const fy = pose.forward[1];
  const fz = pose.forward[2];
  const focal = (0.5 * height) / pose.tanHalfFov;
  const halfW = 0.5 * width;
  const halfH = 0.5 * height;
  const depthWeight = PICK_DEPTH_WEIGHT / (depthScale > 1e-6 ? depthScale : 1);

  let best = -1;
  let bestScore = Infinity;
  let drawn = -1;
  let drawnDepth = Infinity;
  let prevOk = false;
  let prevX = 0;
  let prevY = 0;
  let prevDepth = 0;

  for (let i = 0; i < n; i++) {
    const dx = positions[3 * i] - ex;
    const dy = positions[3 * i + 1] - ey;
    const dz = positions[3 * i + 2] - ez;
    const depth = dx * fx + dy * fy + dz * fz;
    const ok = depth > 1e-3;
    let sx = 0;
    let sy = 0;
    if (ok) {
      const k = focal / depth;
      sx = halfW + k * (dx * rx + dy * ry + dz * rz);
      sy = halfH - k * (dx * ux + dy * uy + dz * uz);
    }
    if (ok) {
      // Nearest point of the piece (previous bead -> this bead); just this bead if the previous one is not usable.
      let t = 1;
      if (prevOk) {
        const vx = sx - prevX;
        const vy = sy - prevY;
        const len2 = vx * vx + vy * vy;
        t = len2 > 1e-9 ? ((x - prevX) * vx + (y - prevY) * vy) / len2 : 1;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
      }
      const cx = prevOk ? prevX + (sx - prevX) * t : sx;
      const cy = prevOk ? prevY + (sy - prevY) * t : sy;
      const cDepth = prevOk ? prevDepth + (depth - prevDepth) * t : depth;
      const index = t < 0.5 ? i - 1 : i;
      const d2 = (cx - x) * (cx - x) + (cy - y) * (cy - y);
      const scale = focal / cDepth;
      let allowed = reach.angstrom * scale;
      if (allowed < reach.minPx) allowed = reach.minPx;
      if (allowed > reach.maxPx) allowed = reach.maxPx;
      const isSticky = index === sticky;
      if (isSticky) allowed *= PICK_STICKY_REACH;
      if (halfWidth !== null && index >= 0 && halfWidth[index] > 0) {
        // On the ribbon as drawn? Then the piece nearest the eye is the one the visitor sees there.
        let on = halfWidth[index] * scale;
        if (on < PICK_DRAWN_MIN_PX) on = PICK_DRAWN_MIN_PX;
        const depthSeen = isSticky ? cDepth - PICK_DRAWN_STICKY : cDepth;
        if (d2 <= on * on && depthSeen < drawnDepth) {
          drawnDepth = depthSeen;
          drawn = index;
        }
      }
      if (d2 <= allowed * allowed) {
        const off = Math.sqrt(d2) / allowed - PICK_CORE;
        const score = (off > 0 ? off : 0) + depthWeight * cDepth - (isSticky ? PICK_STICKY_BONUS : 0);
        if (score < bestScore) {
          bestScore = score;
          best = index;
        }
      }
    }
    prevOk = ok;
    prevX = sx;
    prevY = sy;
    prevDepth = depth;
  }
  return drawn >= 0 ? drawn : best;
}

// ---- pulling ----------------------------------------------------------------------

/**
 * A length that follows `d` exactly up to `free` and then levels off towards
 * `max`: smooth, always increasing, never more than `max`.
 */
export function softLimit(d: number, free: number, max: number): number {
  if (!(d > 0)) return 0;
  if (d <= free || !(max > free)) return d < max ? d : max;
  const room = max - free;
  return free + room * (1 - Math.exp(-(d - free) / room));
}

/**
 * Keep the spring's free end from running far ahead of the bead it pulls:
 * `target` (length 3, changed in place) is moved along the line to the bead
 * (bx, by, bz) so that its distance is softLimit(distance, free, max).
 * The pull then feels like elastic: the further the pointer, the harder it
 * pulls, up to a limit, and never a sudden yank.
 */
export function limitLead(target: Float64Array | number[], bx: number, by: number, bz: number, free: number, max: number): void {
  const dx = target[0] - bx;
  const dy = target[1] - by;
  const dz = target[2] - bz;
  const d = Math.hypot(dx, dy, dz);
  if (!(d > free)) return;
  const k = softLimit(d, free, max) / d;
  target[0] = bx + dx * k;
  target[1] = by + dy * k;
  target[2] = bz + dz * k;
}

// ---- zooming ----------------------------------------------------------------------

/** Distance between two fingers, CSS px (never less than 1, so it can be divided by). */
export function pinchDistance(ax: number, ay: number, bx: number, by: number): number {
  const d = Math.hypot(ax - bx, ay - by);
  return d > 1 ? d : 1;
}

/**
 * Zoom while pinching. Zoom is a multiplier on the camera distance (smaller =
 * closer), so spreading the fingers to twice their starting distance halves it:
 * what was between the fingers stays between them.
 */
export function pinchZoom(startZoom: number, startDistance: number, distance: number, min: number, max: number): number {
  const z = (startZoom * (startDistance > 1 ? startDistance : 1)) / (distance > 1 ? distance : 1);
  if (!Number.isFinite(z)) return min > 1 ? min : max < 1 ? max : 1;
  return z < min ? min : z > max ? max : z;
}

/**
 * Factor to multiply the zoom by for one wheel event.
 * `deltaMode` 0 = pixels, 1 = lines, 2 = pages. `pinch` = the browser's way of
 * reporting a trackpad pinch (a wheel event with ctrlKey): small deltas that
 * should count for more. One event never zooms by more than about 1.4×.
 */
export function wheelZoomFactor(deltaY: number, deltaMode: number, pinch: boolean): number {
  if (!Number.isFinite(deltaY)) return 1;
  let d = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 240 : deltaY;
  d *= pinch ? 0.01 : 0.0015;
  d = d < -0.35 ? -0.35 : d > 0.35 ? 0.35 : d;
  return Math.exp(d);
}

/** Camera distance at which a sphere of `radius` around the target just fits in a view of this shape. */
export function fitDistance(radius: number, tanHalfFov: number, width: number, height: number): number {
  const halfV = Math.atan(tanHalfFov);
  const halfH = Math.atan((tanHalfFov * width) / (height > 0 ? height : 1));
  return radius / Math.sin(halfV < halfH ? halfV : halfH);
}

/**
 * Radians of orbit per pixel dragged: a drag across the short side of the canvas turns the
 * protein about 300°, within limits so that a phone is not twitchy and a huge screen not sluggish.
 */
export function orbitSpeed(width: number, height: number): number {
  const s = 5.2 / (width < height ? width : height);
  return s < 0.004 ? 0.004 : s > 0.01 ? 0.01 : s;
}

// ---- touch ------------------------------------------------------------------------

export type TouchAction = 'none' | 'pan-y';

/**
 * What the canvas lets the browser do with a finger that lands on it.
 *
 * Normally 'none': one finger turns or pulls, two fingers zoom, and the rest of
 * the page (which is not under the finger) scrolls as usual. But if the canvas
 * covers nearly the whole screen of a page that scrolls, a visitor would have
 * nowhere to put a finger to scroll away. Then vertical swipes are left to the
 * browser ('pan-y'): they scroll the page, and sideways drags still turn the protein.
 */
export function touchActionFor(
  canvasWidth: number,
  canvasHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  pageScrolls: boolean,
): TouchAction {
  if (!pageScrolls) return 'none';
  return canvasWidth >= 0.85 * viewportWidth && canvasHeight >= 0.85 * viewportHeight ? 'pan-y' : 'none';
}
