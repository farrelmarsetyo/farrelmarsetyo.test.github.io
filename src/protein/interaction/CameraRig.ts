/**
 * CameraRig: where the camera is, and how it gets there.
 * Farrel: you do not need to open this folder.
 *
 * The camera looks at the middle of the protein from a direction (a
 * quaternion, turned about the camera's own axes like a trackball, so there is
 * no pole to get stuck on), from a distance = zoom × the distance at which
 * the protein just fits.
 *
 *  - Dragging turns it at once, one to one. Letting go while moving lets it
 *    coast for a moment (not when the visitor asked for reduced motion).
 *  - Keys and the wheel move it in short eased steps.
 *  - The fit follows the size of the chain, but calmly: the size it is given
 *    wobbles all the time with the chain's thermal motion, so small changes
 *    are ignored and larger ones are followed smoothly (quickly when the chain
 *    grows, so it stays in view; slowly when it shrinks).
 *  - reset() eases back to the starting direction, zoom 1 and a fresh fit.
 *
 * Pure arithmetic (no three, no DOM): FoldInteraction copies `pose` and
 * `orientation` to the Three.js camera. Tested in Node (CameraRig.test.ts).
 * update() allocates nothing.
 */
import { createPose, fitDistance, orbitSpeed, poseFromOrbit, quatAngleToIdentity, quatTowardsIdentity, quatTurnLocal } from './maths';
import type { CameraPose } from './maths';

/** Zoom multiplies the camera distance: 0.3 = about three times closer, 2.5 = two and a half times further. */
export const ZOOM_MIN = 0.3;
export const ZOOM_MAX = 2.5;
/** The picture can be shifted sideways (two fingers) by at most this share of the fitted radius. */
export const PAN_MAX = 0.6;

/** The fitted radius may be this share off the chain's own before the camera follows: smaller changes are ignored. */
const FIT_BAND = 0.1;
/** Seconds for the fit to follow a chain that grows / shrinks. */
const FIT_GROW_SECONDS = 0.18;
const FIT_SHRINK_SECONDS = 0.45;
/** Seconds over which the ignored band slowly re-centres on the chain's size. */
const FIT_CENTRE_SECONDS = 2.5;
/** A new chain whose size is outside this range of the current fit is framed at once instead of eased to. */
const SNAP_BELOW = 0.8;
const SNAP_ABOVE = 1.25;
/**
 * A chain cannot grow this much between two frames by moving: it was replaced (reset to the stretched
 * chain), whether or not anyone said so. Framed at once, so it is never left hanging out of the picture.
 */
const SNAP_GROWTH = 1.3;
/** Until the size of the chain is known the camera stands back as for a protein of about this radius, Å. */
const DEFAULT_RADIUS = 25;

/** Seconds of easing for wheel / key zoom, key turns and the reset. */
const ZOOM_SECONDS = 0.08;
const NUDGE_SECONDS = 0.07;
const RESET_SECONDS = 0.14;

/** Coasting after a drag: how fast it dies away (s), the fastest it may start (rad/s) and where it stops (rad/s). */
const GLIDE_SECONDS = 0.18;
const GLIDE_MAX = 4;
const GLIDE_MIN = 0.04;
/** Seconds over which the drag speed is averaged. */
const SPEED_SECONDS = 0.06;

export class CameraRig {
  /** Camera orientation [x, y, z, w]. Identity = the starting direction (looking down −z). */
  readonly orientation = new Float64Array([0, 0, 0, 1]);
  /** Camera position and axes for the current frame. */
  readonly pose: CameraPose = createPose();
  /** Camera distance from its target, Å. */
  distance = 1;
  /** The radius that is fitted on screen right now, Å (0 = not known yet). */
  fitRadius = 0;
  /** Zoom as drawn. */
  zoom = 1;

  private zoomGoal = 1;
  /** Sideways shift of the target as a share of fitRadius, camera axes. */
  private panX = 0;
  private panY = 0;
  /** Middle of the ignored band, Å. */
  private held = 0;
  private recentre = false;
  /** The size given on the previous frame, Å (0 = none). */
  private lastRadius = 0;
  private snapNext = false;
  private width = 1;
  private height = 1;

  private dragging = false;
  /** Angle turned by the drag since the last update(). */
  private dragYaw = 0;
  private dragPitch = 0;
  /** Smoothed drag speed, rad/s. */
  private speedYaw = 0;
  private speedPitch = 0;
  private gliding = false;
  private glideYaw = 0;
  private glidePitch = 0;
  /** Turn asked for by the keys that is still to be made. */
  private nudgeYaw = 0;
  private nudgePitch = 0;
  private resetting = false;

  constructor() {
    this.place();
  }

  /** Vertical field of view of the camera, degrees. */
  setFieldOfView(degrees: number): void {
    const t = Math.tan((degrees * Math.PI) / 360);
    if (t > 0 && Number.isFinite(t)) this.pose.tanHalfFov = t;
    this.place();
  }

  resize(width: number, height: number): void {
    this.width = width > 1 ? width : 1;
    this.height = height > 1 ? height : 1;
    this.place();
  }

  // ---- turning --------------------------------------------------------------------

  /** A drag begins: whatever the camera was doing by itself stops. */
  beginDrag(): void {
    this.stop();
    this.dragging = true;
    this.dragYaw = 0;
    this.dragPitch = 0;
    this.speedYaw = 0;
    this.speedPitch = 0;
  }

  /** The pointer moved by (dx, dy) CSS pixels while dragging: the protein turns with it. */
  dragBy(dx: number, dy: number): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    const s = orbitSpeed(this.width, this.height);
    // The picture follows the hand, so the camera goes the other way.
    const yaw = -dx * s;
    const pitch = -dy * s;
    quatTurnLocal(this.orientation, yaw, pitch);
    this.dragYaw += yaw;
    this.dragPitch += pitch;
    this.resetting = false;
  }

  /** The drag ended. With `coast` the camera keeps turning for a moment at the speed it had. */
  endDrag(coast: boolean): void {
    if (!this.dragging) return;
    this.dragging = false;
    const speed = Math.hypot(this.speedYaw, this.speedPitch);
    if (coast && speed > GLIDE_MIN * 4) {
      const k = speed > GLIDE_MAX ? GLIDE_MAX / speed : 1;
      this.glideYaw = this.speedYaw * k;
      this.glidePitch = this.speedPitch * k;
      this.gliding = true;
    }
  }

  /** Turn by a fixed angle (keys). Eased unless `immediate`. */
  nudge(yaw: number, pitch: number, immediate: boolean): void {
    this.gliding = false;
    this.resetting = false;
    if (immediate) {
      quatTurnLocal(this.orientation, yaw, pitch);
      return;
    }
    this.nudgeYaw += yaw;
    this.nudgePitch += pitch;
  }

  /** Stop coasting, easing turns and the reset where they are. */
  stop(): void {
    this.gliding = false;
    this.resetting = false;
    this.nudgeYaw = 0;
    this.nudgePitch = 0;
  }

  // ---- zoom and pan ---------------------------------------------------------------

  /** Multiply the zoom (wheel, keys). Eased in update(). */
  zoomBy(factor: number): void {
    if (!(factor > 0) || !Number.isFinite(factor)) return;
    const z = this.zoomGoal * factor;
    this.zoomGoal = z < ZOOM_MIN ? ZOOM_MIN : z > ZOOM_MAX ? ZOOM_MAX : z;
  }

  /** Set the zoom at once (two fingers: the picture must stay under them). */
  setZoom(zoom: number): void {
    if (!Number.isFinite(zoom)) return;
    const z = zoom < ZOOM_MIN ? ZOOM_MIN : zoom > ZOOM_MAX ? ZOOM_MAX : zoom;
    this.zoom = z;
    this.zoomGoal = z;
  }

  get zoomTarget(): number {
    return this.zoomGoal;
  }

  /** Shift the picture by (dx, dy) CSS pixels, within PAN_MAX. */
  panBy(dx: number, dy: number): void {
    if (!(this.fitRadius > 0) || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
    const perPixel = (this.distance * this.pose.tanHalfFov) / (0.5 * this.height) / this.fitRadius;
    let x = this.panX - dx * perPixel;
    let y = this.panY + dy * perPixel;
    const len = Math.hypot(x, y);
    if (len > PAN_MAX) {
      x *= PAN_MAX / len;
      y *= PAN_MAX / len;
    }
    this.panX = x;
    this.panY = y;
    this.resetting = false;
  }

  /** Back to the starting direction and zoom, and frame the chain afresh. `immediate` = without the easing. */
  reset(immediate: boolean): void {
    this.stop();
    this.zoomGoal = 1;
    this.recentre = true;
    if (immediate) {
      this.orientation[0] = 0;
      this.orientation[1] = 0;
      this.orientation[2] = 0;
      this.orientation[3] = 1;
      this.zoom = 1;
      this.panX = 0;
      this.panY = 0;
      this.snapNext = true;
    } else {
      this.resetting = true;
    }
  }

  /** The size of the chain is unknown again (a protein is loading): frame the next one at once. */
  forgetFit(): void {
    this.held = 0;
    this.lastRadius = 0;
  }

  // ---- every frame ----------------------------------------------------------------

  /**
   * Advance by dt seconds. `contentRadius` = the radius (Å) that should fit, 0 if unknown.
   * `hold` = keep the fit as it is (a residue is being pulled). `newChain` = a new chain
   * appeared this frame. `reduced` = the visitor asked for reduced motion.
   * Returns true while the camera is still moving by itself.
   */
  update(dt: number, contentRadius: number, hold: boolean, newChain: boolean, reduced: boolean): boolean {
    const step = dt > 0 && Number.isFinite(dt) ? (dt > 0.1 ? 0.1 : dt) : 0;
    let moving = false;

    // Fit.
    const radius = contentRadius > 0 && Number.isFinite(contentRadius) ? contentRadius : 0;
    if (radius > 0) {
      const jump = newChain && (radius < SNAP_BELOW * this.fitRadius || radius > SNAP_ABOVE * this.fitRadius);
      const replaced = !hold && this.lastRadius > 0 && radius > SNAP_GROWTH * this.lastRadius;
      this.lastRadius = radius;
      if (this.held === 0 || this.snapNext || jump || replaced) {
        this.held = radius;
        this.fitRadius = radius;
        this.snapNext = false;
        this.recentre = false;
      } else if (!hold && reduced) {
        // Reduced motion: the camera never zooms by itself over time. The
        // picture stays as it is while the chain keeps roughly its size, and
        // is framed anew in one step when it does not (or when a new chain,
        // such as another protein, appears).
        const lowest = radius / (1 + FIT_BAND);
        const highest = radius / (1 - FIT_BAND);
        if (newChain || this.recentre || this.held < lowest || this.held > highest) this.held = radius;
        this.recentre = false;
        this.fitRadius = this.held;
      } else if (!hold) {
        if (this.recentre) {
          this.held = radius;
          this.recentre = false;
        }
        let held = this.held + (radius - this.held) * (1 - Math.exp(-step / FIT_CENTRE_SECONDS));
        const lowest = radius / (1 + FIT_BAND);
        const highest = radius / (1 - FIT_BAND);
        held = held < lowest ? lowest : held > highest ? highest : held;
        this.held = held;
        const goal = held;
        const d = goal - this.fitRadius;
        if (d > 1e-4 * goal || d < -1e-4 * goal) {
          this.fitRadius += d * (1 - Math.exp(-step / (d > 0 ? FIT_GROW_SECONDS : FIT_SHRINK_SECONDS)));
          // Less than a thousandth is under a pixel: not worth a new frame by itself (a paused picture comes to rest).
          if (d > 1e-3 * goal || d < -1e-3 * goal) moving = true;
        } else {
          this.fitRadius = goal;
        }
      }
    }

    // Zoom, eased on a ratio scale so that zooming in and out feel the same.
    if (this.zoom !== this.zoomGoal) {
      const r = Math.log(this.zoomGoal / this.zoom);
      if (reduced || (r < 1e-4 && r > -1e-4) || !Number.isFinite(r)) {
        this.zoom = this.zoomGoal;
      } else {
        this.zoom *= Math.exp(r * (1 - Math.exp(-step / ZOOM_SECONDS)));
        moving = true;
      }
    }

    // Direction.
    if (this.dragging) {
      // Average the speed of the hand, frame by frame, for the coast after letting go.
      if (step > 0) {
        const a = 1 - Math.exp(-step / SPEED_SECONDS);
        this.speedYaw += (this.dragYaw / step - this.speedYaw) * a;
        this.speedPitch += (this.dragPitch / step - this.speedPitch) * a;
      }
      this.dragYaw = 0;
      this.dragPitch = 0;
    }
    if (this.resetting) {
      const f = 1 - Math.exp(-step / RESET_SECONDS);
      quatTowardsIdentity(this.orientation, f);
      this.panX -= this.panX * f;
      this.panY -= this.panY * f;
      if (quatAngleToIdentity(this.orientation) < 2e-3 && Math.hypot(this.panX, this.panY) < 1e-3) {
        this.orientation[0] = 0;
        this.orientation[1] = 0;
        this.orientation[2] = 0;
        this.orientation[3] = 1;
        this.panX = 0;
        this.panY = 0;
        this.resetting = false;
      }
      moving = true;
    } else {
      if (this.nudgeYaw !== 0 || this.nudgePitch !== 0) {
        let f = 1 - Math.exp(-step / NUDGE_SECONDS);
        if (Math.hypot(this.nudgeYaw, this.nudgePitch) < 1e-3) f = 1;
        quatTurnLocal(this.orientation, this.nudgeYaw * f, this.nudgePitch * f);
        this.nudgeYaw -= this.nudgeYaw * f;
        this.nudgePitch -= this.nudgePitch * f;
        moving = true;
      }
      if (this.gliding) {
        if (reduced) {
          this.gliding = false;
        } else {
          quatTurnLocal(this.orientation, this.glideYaw * step, this.glidePitch * step);
          const k = Math.exp(-step / GLIDE_SECONDS);
          this.glideYaw *= k;
          this.glidePitch *= k;
          if (Math.hypot(this.glideYaw, this.glidePitch) < GLIDE_MIN) this.gliding = false;
          moving = true;
        }
      }
    }

    this.place();
    return moving;
  }

  private place(): void {
    const radius = this.fitRadius > 0 ? this.fitRadius : DEFAULT_RADIUS;
    this.distance = fitDistance(radius, this.pose.tanHalfFov, this.width, this.height) * this.zoom;
    poseFromOrbit(this.orientation, this.distance, this.panX * radius, this.panY * radius, this.pose);
  }
}
