/**
 * FoldInteraction: what the mouse, a finger, a pen and the keyboard do on the canvas.
 * Farrel: you do not need to open this folder.
 *
 *  - drag empty space: turn the protein (it coasts a little when let go)
 *  - drag a residue: pull it on a spring. The spring's free end follows the
 *    pointer on the plane through the residue that is parallel to the screen
 *    (the chain's centre stays in the middle of the picture meanwhile, see FoldStage)
 *  - wheel, trackpad pinch, or two fingers: zoom (two fingers also shift the picture a little)
 *  - moving the mouse over a residue reports it as hovered (and counts as the
 *    visitor doing something: the idle unfold waits)
 *  - keyboard, when the canvas has focus: arrows turn, + and − zoom,
 *    0 or Home resets the view, Escape lets go of a pulled residue
 *  - pulling without a pointer: [ and ] (or , and .) choose a residue (its label shows, as
 *    under a mouse), and Shift with an arrow key pulls it that way on the
 *    screen, a step further with each press; letting go of Shift lets go of
 *    the residue. It is the same spring as a drag: the keys only move the
 *    place a pointer would be at.
 *
 * Division of work: the camera's motion is in CameraRig.ts, the geometry in
 * maths.ts (both tested without a browser). This file listens to the browser's
 * events, keeps track of the pointers, and once per frame (update()) moves the
 * Three.js camera, sends the pull target and looks up the hovered residue.
 *
 * Honesty: this code never moves a bead. A pull is one spring in the
 * simulation; FoldStage passes the target on to it.
 *
 * Touch: listeners are on the canvas only, so a finger that lands on a button
 * or panel drawn over or next to the canvas is never seen here. The canvas
 * asks the browser for `touch-action: none` for fingers that land ON it,
 * except when it covers almost the whole screen of a page that scrolls: then
 * vertical swipes are left to the browser so the visitor can always scroll away.
 *
 * update() allocates nothing. Event handlers are created once.
 */
import type { Interaction, InteractionHost, StageFrame } from '../contracts';
import { CameraRig, ZOOM_MAX, ZOOM_MIN } from './CameraRig';
import { limitLead, pickResidue, pinchDistance, pinchZoom, projectToScreen, screenToPlane, touchActionFor, wheelZoomFactor } from './maths';
import type { PickReach } from './maths';
import { PULL_FREE, PULL_MAX } from '../pulling';

/**
 * A pointer on the ribbon as drawn picks the piece it is on (see pickResidue). Next to the ribbon: how near
 * the pointer must be to the chain's centre line to count as "on a residue" (see PickReach). The ribbon is
 * drawn up to 1.9 Å to either side of that line, so 2 Å is "just beside it" at any zoom; the pixel minimum
 * keeps a thin, far-away string easy to catch. A finger is blunter than a mouse.
 */
const REACH_MOUSE: PickReach = { minPx: 14, angstrom: 2, maxPx: 140 };
const REACH_TOUCH: PickReach = { minPx: 30, angstrom: 3, maxPx: 160 };

/** Seconds for the free end to slide from the residue to the pointer after grabbing (the grab is rarely dead on). */
const GRAB_SETTLE_SECONDS = 0.12;
/** The pull target is sent again only if it moved this far (Å). */
const PULL_RESEND = 1e-3;

/**
 * Under a mouse that is NOT moving, the chain still jiggles: the hovered residue changes only after another one
 * (or none) has been under the pointer for this long, so the label does not flicker. A moving mouse is followed at once.
 */
const HOVER_SWITCH_SECONDS = 0.12;
const HOVER_LOSE_SECONDS = 0.25;

/** One press of an arrow key turns by this (radians, 8°); + and − zoom by this factor. */
const KEY_TURN = 0.14;
const KEY_ZOOM = 1.18;
/**
 * One press of Shift + an arrow moves the place the residue is pulled towards by this share of the canvas's
 * shorter side (about 2 to 3 Å at the usual zoom). Four presses reach as far as a pull can lead (PULL_MAX).
 */
const KEY_PULL_STEP = 0.06;

/**
 * none: no pointer is down. orbit: one pointer turns the protein. pull: one pointer pulls a residue.
 * pinch: two fingers zoom. held: a pointer is still down but its pull was let go with Escape; it does nothing more.
 */
type Mode = 'none' | 'orbit' | 'pull' | 'pinch' | 'held';

/** Safari reports a trackpad pinch with its own events, which carry a scale. */
interface GestureLike extends Event {
  readonly scale?: number;
}

export class FoldInteraction implements Interaction {
  private readonly rig = new CameraRig();
  private readonly element: HTMLCanvasElement;
  private width = 1;
  private height = 1;
  private near = 0;
  private far = 0;

  private mode: Mode = 'none';
  /** Up to two pointers that are down (ids, positions in canvas CSS pixels). -1 = free. */
  private idA = -1;
  private idB = -1;
  private ax = 0;
  private ay = 0;
  private bx = 0;
  private by = 0;
  private touchA = false;
  private pinchStartDistance = 1;
  private pinchStartZoom = 1;
  private pinchMidX = 0;
  private pinchMidY = 0;
  private gestureStartZoom = 1;

  /** Last place a mouse or pen was seen over the canvas, for hovering. */
  private hoverInside = false;
  private hoverX = 0;
  private hoverY = 0;
  private hovered = -1;
  /** The mouse moved since the last frame. */
  private hoverMoved = false;
  /** StageFrame.time of the chain the hovered residue was last looked up in. */
  private hoverLookedAt = -1;
  /** What a still mouse is over now, if that is not `hovered`, and for how long (s). */
  private hoverCandidate = -1;
  private hoverCandidateFor = 0;

  private pullIndex = -1;
  private pullAge = 0;
  /** The residue chosen with [ and ], or -1. Its label is shown until a pointer takes over. */
  private chosen = -1;
  /** The pull that is going on was started with Shift + an arrow: (ax, ay) is moved by the keys, no pointer is down. */
  private keyPull = false;
  private readonly screenPoint = new Float64Array(3);
  /** Where the residue was when it was grabbed: the pull plane passes through here. */
  private readonly grab = new Float64Array(3);
  /** Pointer minus residue at the moment of grabbing, on the pull plane. */
  private readonly grabOffset = new Float64Array(3);
  private readonly target = new Float64Array(3);
  /** The pointer on the pull plane (the target before it is kept within reach of the residue). */
  private readonly hand = new Float64Array(3);
  private readonly sent = new Float64Array(6);

  private cursor = '';
  private touchAction = '';
  private reducedMotion = false;
  private readonly motionQuery: MediaQueryList | null = null;
  /** StageFrame.time of the last new chain that was framed. */
  private framedChainAt = -1;
  private readonly styleBefore: { cursor: string; touchAction: string; userSelect: string };

  constructor(private readonly host: InteractionHost) {
    const el = host.element;
    this.element = el;
    this.styleBefore = { cursor: el.style.cursor, touchAction: el.style.touchAction, userSelect: el.style.userSelect };
    // A drag that starts on the canvas must not select the text around it.
    el.style.userSelect = 'none';
    el.style.webkitUserSelect = 'none';
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('pointercancel', this.onPointerCancel);
    el.addEventListener('lostpointercapture', this.onPointerCancel);
    el.addEventListener('pointerleave', this.onPointerLeave);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    el.addEventListener('keydown', this.onKeyDown);
    el.addEventListener('keyup', this.onKeyUp);
    el.addEventListener('blur', this.onBlur);
    el.addEventListener('contextmenu', this.onContextMenu);
    el.addEventListener('gesturestart', this.onGestureStart);
    el.addEventListener('gesturechange', this.onGestureChange);
    if (typeof window !== 'undefined') {
      window.addEventListener('blur', this.onBlur);
      if (typeof window.matchMedia === 'function') {
        this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.reducedMotion = this.motionQuery.matches;
        this.motionQuery.addEventListener('change', this.onMotionPreference);
      }
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisibility);
    this.rig.setFieldOfView(host.camera.fov);
    this.applyCamera();
    this.setCursor('grab');
    this.refreshTouchAction();
  }

  dispose(): void {
    this.cancelAll();
    const el = this.element;
    el.removeEventListener('pointerdown', this.onPointerDown);
    el.removeEventListener('pointermove', this.onPointerMove);
    el.removeEventListener('pointerup', this.onPointerUp);
    el.removeEventListener('pointercancel', this.onPointerCancel);
    el.removeEventListener('lostpointercapture', this.onPointerCancel);
    el.removeEventListener('pointerleave', this.onPointerLeave);
    el.removeEventListener('wheel', this.onWheel);
    el.removeEventListener('keydown', this.onKeyDown);
    el.removeEventListener('keyup', this.onKeyUp);
    el.removeEventListener('blur', this.onBlur);
    el.removeEventListener('contextmenu', this.onContextMenu);
    el.removeEventListener('gesturestart', this.onGestureStart);
    el.removeEventListener('gesturechange', this.onGestureChange);
    if (typeof window !== 'undefined') window.removeEventListener('blur', this.onBlur);
    this.motionQuery?.removeEventListener('change', this.onMotionPreference);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility);
    el.style.cursor = this.styleBefore.cursor;
    el.style.touchAction = this.styleBefore.touchAction;
    el.style.userSelect = this.styleBefore.userSelect;
    el.style.webkitUserSelect = this.styleBefore.userSelect;
  }

  // ---- Interaction ------------------------------------------------------------------

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.rig.setFieldOfView(this.host.camera.fov);
    this.rig.resize(this.width, this.height);
    this.applyCamera();
    this.refreshTouchAction();
  }

  resetView(): void {
    this.rig.reset(this.reducedMotion);
    this.host.invalidate();
  }

  releasePull(): void {
    if (this.mode !== 'pull') return;
    this.stopPull(true);
    this.host.invalidate();
  }

  update(dt: number, contentRadius: number): boolean {
    const frame = this.host.currentFrame();
    const rig = this.rig;

    // A new chain (another protein, or a reset to the stretched chain) is framed at once, not eased to.
    let newChain = false;
    if (frame !== null && frame.discontinuity && frame.time !== this.framedChainAt) {
      newChain = true;
      this.framedChainAt = frame.time;
    }
    if (!(contentRadius > 0)) rig.forgetFit();
    // No frame: a protein is loading and FoldStage has already cleared the hovered residue on its side.
    if (frame === null) this.hovered = -1;
    // The protein was changed under a pull: FoldStage already let go, so do the same here.
    if (this.mode === 'pull' && (frame === null || this.pullIndex >= frame.n)) this.stopPull(true);
    if (frame === null || this.chosen >= frame.n) this.chosen = -1;

    let moving = rig.update(dt, contentRadius, this.mode === 'pull', newChain, this.reducedMotion);
    this.applyCamera();

    if (frame !== null) {
      if (this.mode === 'pull') {
        this.updatePull(dt, frame);
        moving = true;
      } else if (this.mode === 'none' && this.chosen >= 0) {
        // A residue chosen with the keys keeps its label until a pointer moves or the keyboard leaves.
        this.setHovered(this.chosen);
      } else if (this.mode === 'none') {
        // Nothing to look up again while the pointer, the camera and the chain are all where they were.
        // (A residue that is waiting to become the hovered one is still looked at: its wait is counted in frames.)
        if (this.hoverMoved || moving || frame.time !== this.hoverLookedAt || !this.hoverInside || this.hoverCandidate !== this.hovered) {
          this.updateHover(dt, frame);
        }
        this.hoverLookedAt = frame.time;
      }
    }
    this.hoverMoved = false;
    this.setCursor(this.mode === 'none' ? (this.hovered >= 0 ? 'pointer' : 'grab') : this.mode === 'held' ? 'default' : 'grabbing');
    return moving;
  }

  // ---- camera -----------------------------------------------------------------------

  /** Copy the rig's pose to the Three.js camera. */
  private applyCamera(): void {
    const camera = this.host.camera;
    const rig = this.rig;
    const eye = rig.pose.eye;
    const q = rig.orientation;
    camera.position.set(eye[0], eye[1], eye[2]);
    camera.quaternion.set(q[0], q[1], q[2], q[3]);
    const near = Math.max(0.5, rig.distance * 0.05);
    // Far enough for a chain several times the fitted radius, at any zoom.
    const far = rig.distance * 1.5 + 200;
    if (near !== this.near || far !== this.far) {
      this.near = near;
      this.far = far;
      camera.near = near;
      camera.far = far;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
  }

  // ---- picking, hovering, cursor ----------------------------------------------------

  private pick(frame: StageFrame, x: number, y: number, reach: PickReach): number {
    const widths = frame.halfWidth.length >= frame.n ? frame.halfWidth : null;
    const index = pickResidue(frame.positions, frame.n, this.rig.pose, this.width, this.height, x, y, reach, this.hovered, this.rig.fitRadius, widths);
    return index >= 0 && index < frame.n ? index : -1;
  }

  private setHovered(index: number): void {
    this.hoverCandidate = index;
    this.hoverCandidateFor = 0;
    if (index === this.hovered) return;
    this.hovered = index;
    this.host.hover(index);
  }

  /** Once per frame while no pointer is down: which residue is the mouse over? */
  private updateHover(dt: number, frame: StageFrame): void {
    const picked = this.hoverInside ? this.pick(frame, this.hoverX, this.hoverY, REACH_MOUSE) : -1;
    // A mouse that is moved onto another residue is someone looking at the chain: that is input.
    if (this.hoverMoved && picked >= 0 && picked !== this.hovered) this.host.activity();
    if (picked === this.hovered || this.hoverMoved || this.hovered < 0 || !this.hoverInside) {
      this.setHovered(picked);
      return;
    }
    // The mouse is still and the chain moved under it: wait and see whether it stays that way.
    if (picked !== this.hoverCandidate) {
      this.hoverCandidate = picked;
      this.hoverCandidateFor = 0;
    }
    this.hoverCandidateFor += dt;
    if (this.hoverCandidateFor >= (picked < 0 ? HOVER_LOSE_SECONDS : HOVER_SWITCH_SECONDS)) this.setHovered(picked);
  }

  private setCursor(cursor: string): void {
    if (cursor === this.cursor) return;
    this.cursor = cursor;
    this.element.style.cursor = cursor;
  }

  // ---- pulling ----------------------------------------------------------------------

  private startPull(index: number, frame: StageFrame, x: number, y: number): void {
    const p = frame.positions;
    const g = this.grab;
    g[0] = p[3 * index];
    g[1] = p[3 * index + 1];
    g[2] = p[3 * index + 2];
    const o = this.grabOffset;
    if (screenToPlane(this.rig.pose, this.width, this.height, x, y, g[0], g[1], g[2], o)) {
      o[0] -= g[0];
      o[1] -= g[1];
      o[2] -= g[2];
    } else {
      o[0] = 0;
      o[1] = 0;
      o[2] = 0;
    }
    this.sent.set(g);
    this.sent.set(g, 3);
    this.pullIndex = index;
    this.pullAge = 0;
    this.mode = 'pull';
    this.setHovered(index);
    this.host.pullStart(index);
  }

  /** Once per frame while pulling: where the spring's free end is now. */
  private updatePull(dt: number, frame: StageFrame): void {
    const t = this.target;
    const g = this.grab;
    if (!screenToPlane(this.rig.pose, this.width, this.height, this.ax, this.ay, g[0], g[1], g[2], t)) return;
    // Slide from the residue to the pointer instead of jumping the distance by which the grab missed.
    this.pullAge += dt;
    const k = Math.exp(-this.pullAge / GRAB_SETTLE_SECONDS);
    if (k > 1e-3) {
      const o = this.grabOffset;
      t[0] -= o[0] * k;
      t[1] -= o[1] * k;
      t[2] -= o[2] * k;
    }
    const h = this.hand;
    h[0] = t[0];
    h[1] = t[1];
    h[2] = t[2];
    const p = frame.positions;
    const i = this.pullIndex;
    limitLead(t, p[3 * i], p[3 * i + 1], p[3 * i + 2], PULL_FREE, PULL_MAX);
    if (!Number.isFinite(t[0]) || !Number.isFinite(t[1]) || !Number.isFinite(t[2])) return;
    const s = this.sent;
    let moved = false;
    for (let k = 0; k < 3; k++) if (Math.abs(t[k] - s[k]) >= PULL_RESEND || Math.abs(h[k] - s[3 + k]) >= PULL_RESEND) moved = true;
    if (!moved) return;
    s[0] = t[0];
    s[1] = t[1];
    s[2] = t[2];
    s[3] = h[0];
    s[4] = h[1];
    s[5] = h[2];
    this.host.pullMove(t[0], t[1], t[2], h[0], h[1], h[2]);
  }

  /** Let go of the residue. `clearHover` when the pointer is no longer a reason to show its label. */
  private stopPull(clearHover: boolean): void {
    if (this.mode !== 'pull') return;
    this.mode = this.idA === -1 ? 'none' : 'held';
    this.pullIndex = -1;
    this.keyPull = false;
    this.host.pullEnd();
    if (clearHover) this.setHovered(-1);
  }

  // ---- pointers ---------------------------------------------------------------------

  private localX(e: MouseEvent): number {
    const r = this.element.getBoundingClientRect();
    return r.width > 0 ? ((e.clientX - r.left) * this.width) / r.width : e.clientX - r.left;
  }

  private localY(e: MouseEvent): number {
    const r = this.element.getBoundingClientRect();
    return r.height > 0 ? ((e.clientY - r.top) * this.height) / r.height : e.clientY - r.top;
  }

  private capture(id: number): void {
    try {
      this.element.setPointerCapture(id);
    } catch {
      // The pointer is already gone: its pointerup or pointercancel follows.
    }
  }

  private uncapture(id: number): void {
    try {
      if (this.element.hasPointerCapture(id)) this.element.releasePointerCapture(id);
    } catch {
      // Nothing to release.
    }
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.pointerId === this.idA || e.pointerId === this.idB) return;
    const x = this.localX(e);
    const y = this.localY(e);
    const touch = e.pointerType === 'touch';
    // A pointer takes over from the keys.
    if (this.keyPull) this.stopPull(true);
    this.chosen = -1;

    if (this.idA === -1) {
      this.idA = e.pointerId;
      this.ax = x;
      this.ay = y;
      this.touchA = touch;
      this.capture(e.pointerId);
      if (!touch) {
        this.hoverInside = true;
        this.hoverX = x;
        this.hoverY = y;
      }
      // (No preventDefault here: the press must still give the canvas the keyboard focus, the browser's own way,
      // so that a mouse press does not draw the keyboard's focus ring.)
      this.rig.stop();
      const frame = this.host.currentFrame();
      const index = frame ? this.pick(frame, x, y, touch ? REACH_TOUCH : REACH_MOUSE) : -1;
      if (frame && index >= 0) {
        this.startPull(index, frame, x, y);
      } else {
        this.mode = 'orbit';
        this.setHovered(-1);
        this.rig.beginDrag();
      }
    } else if (this.idB === -1 && touch && this.touchA) {
      // A second finger: whatever the first one was doing stops, and the two zoom.
      this.idB = e.pointerId;
      this.bx = x;
      this.by = y;
      this.capture(e.pointerId);
      if (this.mode === 'pull') this.stopPull(true);
      this.rig.endDrag(false);
      this.mode = 'pinch';
      this.startPinch();
    } else {
      return;
    }
    this.host.activity();
    this.host.invalidate();
  };

  private startPinch(): void {
    this.pinchStartDistance = pinchDistance(this.ax, this.ay, this.bx, this.by);
    this.pinchStartZoom = this.rig.zoomTarget;
    this.pinchMidX = 0.5 * (this.ax + this.bx);
    this.pinchMidY = 0.5 * (this.ay + this.by);
  }

  private readonly onPointerMove = (e: PointerEvent): void => {
    const isA = e.pointerId === this.idA;
    const isB = e.pointerId === this.idB;
    if (!isA && !isB) {
      // A mouse or pen passing over: remember where, update() looks up the residue under it.
      if (e.pointerType !== 'touch' && this.mode === 'none') {
        this.chosen = -1;
        this.hoverInside = true;
        this.hoverMoved = true;
        this.hoverX = this.localX(e);
        this.hoverY = this.localY(e);
      }
      return;
    }
    const x = this.localX(e);
    const y = this.localY(e);
    if (isA) {
      const dx = x - this.ax;
      const dy = y - this.ay;
      this.ax = x;
      this.ay = y;
      if (!this.touchA) {
        this.hoverMoved = true;
        this.hoverX = x;
        this.hoverY = y;
      }
      if (this.mode === 'orbit') this.rig.dragBy(dx, dy);
      // In 'pull' the new position is picked up by update(), once per frame.
    } else {
      this.bx = x;
      this.by = y;
    }
    if (this.mode === 'pinch') {
      const rig = this.rig;
      rig.setZoom(pinchZoom(this.pinchStartZoom, this.pinchStartDistance, pinchDistance(this.ax, this.ay, this.bx, this.by), ZOOM_MIN, ZOOM_MAX));
      const midX = 0.5 * (this.ax + this.bx);
      const midY = 0.5 * (this.ay + this.by);
      rig.panBy(midX - this.pinchMidX, midY - this.pinchMidY);
      this.pinchMidX = midX;
      this.pinchMidY = midY;
    }
    if (this.mode !== 'held') {
      this.host.activity();
      this.host.invalidate();
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    this.endPointer(e.pointerId, true);
  };

  /** pointercancel (the browser took the gesture, e.g. to scroll) and lostpointercapture: let go without coasting. */
  private readonly onPointerCancel = (e: PointerEvent): void => {
    this.endPointer(e.pointerId, false);
  };

  private endPointer(id: number, coast: boolean): void {
    const isA = id === this.idA;
    const isB = id === this.idB;
    if (!isA && !isB) return;
    const wasTouch = this.touchA;
    if (isA) {
      // The other finger, if there is one, takes its place.
      this.idA = this.idB;
      this.ax = this.bx;
      this.ay = this.by;
    }
    this.idB = -1;
    this.uncapture(id);

    if (this.mode === 'pull') {
      this.stopPull(wasTouch);
    } else if (this.mode === 'orbit') {
      this.rig.endDrag(coast && !this.reducedMotion);
    }
    if (this.idA === -1) {
      this.mode = 'none';
      if (wasTouch) this.hoverInside = false;
      // Between gestures is the moment to look again at whether the page scrolls (it only counts for the next touch).
      this.refreshTouchAction();
    } else {
      // One finger of two is left: it turns the protein from where it is.
      this.mode = 'orbit';
      this.rig.beginDrag();
    }
    this.host.invalidate();
  }

  /** Let go of everything: the page lost the pointer (other window, other tab, focus moved away). */
  private cancelAll(): void {
    const a = this.idA;
    const b = this.idB;
    if (this.mode === 'pull') this.stopPull(true);
    this.rig.endDrag(false);
    this.idA = -1;
    this.idB = -1;
    this.mode = 'none';
    if (a !== -1) this.uncapture(a);
    if (b !== -1) this.uncapture(b);
  }

  private readonly onPointerLeave = (e: PointerEvent): void => {
    if (e.pointerId === this.idA || e.pointerId === this.idB) return;
    this.hoverInside = false;
    if (this.mode === 'none') this.setHovered(-1);
  };

  private readonly onBlur = (): void => {
    this.cancelAll();
    this.chosen = -1;
    this.hoverInside = false;
    this.setHovered(-1);
    this.host.invalidate();
  };

  private readonly onVisibility = (): void => {
    if (document.hidden) this.onBlur();
  };

  private readonly onMotionPreference = (e: MediaQueryListEvent): void => {
    this.reducedMotion = e.matches;
  };

  /** A long press with a finger must not open the browser's menu in the middle of a drag. */
  private readonly onContextMenu = (e: Event): void => {
    if (this.mode !== 'none') e.preventDefault();
  };

  // ---- wheel and trackpad -----------------------------------------------------------

  private readonly onWheel = (e: WheelEvent): void => {
    // Also stops the browser from zooming the whole page on a trackpad pinch over the canvas.
    e.preventDefault();
    this.rig.zoomBy(wheelZoomFactor(e.deltaY, e.deltaMode, e.ctrlKey));
    this.host.activity();
    this.host.invalidate();
  };

  private readonly onGestureStart = (e: Event): void => {
    if (this.idA !== -1) return;
    e.preventDefault();
    this.gestureStartZoom = this.rig.zoomTarget;
  };

  private readonly onGestureChange = (e: Event): void => {
    if (this.idA !== -1) return;
    e.preventDefault();
    const scale = (e as GestureLike).scale;
    if (typeof scale !== 'number' || !(scale > 0)) return;
    this.rig.setZoom(this.gestureStartZoom / scale);
    this.host.activity();
    this.host.invalidate();
  };

  // ---- keyboard ---------------------------------------------------------------------

  /** [ and ]: the residue before or after the chosen one (the first press chooses the middle of the chain). */
  private choose(step: number): boolean {
    const frame = this.host.currentFrame();
    if (frame === null || frame.n < 1 || this.mode !== 'none') return false;
    const from = this.chosen >= 0 ? this.chosen : this.hovered;
    this.chosen = from < 0 ? frame.n >> 1 : Math.max(0, Math.min(frame.n - 1, from + step));
    this.setHovered(this.chosen);
    return true;
  }

  /**
   * Shift + an arrow: pull the chosen residue (dx, dy) steps across the screen. The first press takes hold
   * of it where it is drawn; every press moves the place a pointer would be at. False if there is nothing to pull.
   */
  private keyPullBy(dx: number, dy: number): boolean {
    const frame = this.host.currentFrame();
    if (frame === null || frame.n < 1) return false;
    if (this.mode === 'none') {
      if (this.chosen < 0) this.chosen = this.hovered >= 0 ? this.hovered : frame.n >> 1;
      const i = this.chosen;
      const p = frame.positions;
      const at = this.screenPoint;
      if (!projectToScreen(this.rig.pose, this.width, this.height, p[3 * i], p[3 * i + 1], p[3 * i + 2], at)) return false;
      this.rig.stop();
      this.ax = at[0];
      this.ay = at[1];
      this.startPull(i, frame, at[0], at[1]);
      this.keyPull = true;
    }
    if (!this.keyPull) return false;
    const step = KEY_PULL_STEP * Math.min(this.width, this.height);
    this.ax = Math.max(0, Math.min(this.width, this.ax + dx * step));
    this.ay = Math.max(0, Math.min(this.height, this.ay + dy * step));
    return true;
  }

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    // Letting go of Shift lets go of the residue, as lifting the finger does.
    if (e.key !== 'Shift' || !this.keyPull) return;
    this.stopPull(false);
    this.host.invalidate();
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    // [ and ] (also , and . for keyboards on which the brackets are hard to reach). Many keyboards type the
    // brackets with AltGr or Option held, which arrives as Alt, or as Ctrl and Alt together: those count.
    // Ctrl or Cmd with a bracket is the browser's own (back and forward on a Mac).
    const chooser = e.key === '[' || e.key === ',' ? -1 : e.key === ']' || e.key === '.' ? 1 : 0;
    if (chooser !== 0 && !e.metaKey && (!e.ctrlKey || e.altKey)) {
      if (!this.choose(chooser)) return;
      e.preventDefault();
      this.host.activity();
      this.host.invalidate();
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const rig = this.rig;
    const now = this.reducedMotion;
    if (e.shiftKey && e.key.startsWith('Arrow')) {
      const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
      const dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
      if ((dx === 0 && dy === 0) || !this.keyPullBy(dx, dy)) return;
      e.preventDefault();
      this.host.activity();
      this.host.invalidate();
      return;
    }
    switch (e.key) {
      // The protein turns the way the arrow points, as it does when dragged that way.
      case 'ArrowLeft':
        rig.nudge(KEY_TURN, 0, now);
        break;
      case 'ArrowRight':
        rig.nudge(-KEY_TURN, 0, now);
        break;
      case 'ArrowUp':
        rig.nudge(0, KEY_TURN, now);
        break;
      case 'ArrowDown':
        rig.nudge(0, -KEY_TURN, now);
        break;
      case '+':
      case '=':
        rig.zoomBy(1 / KEY_ZOOM);
        break;
      case '-':
      case '_':
        rig.zoomBy(KEY_ZOOM);
        break;
      case '0':
      case 'Home':
        rig.reset(now);
        break;
      case 'Escape':
        // Only ours while something is held; otherwise Escape belongs to the page (closing a panel, say).
        if (this.mode !== 'pull') return;
        this.stopPull(this.touchA);
        break;
      default:
        return;
    }
    e.preventDefault();
    this.host.activity();
    this.host.invalidate();
  };

  // ---- touch behaviour ----------------------------------------------------------------

  /** Decide what the browser may do with a finger that lands on the canvas (see maths.touchActionFor). */
  private refreshTouchAction(): void {
    let action = 'none';
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const page = document.scrollingElement;
      const scrolls = page !== null && page.scrollHeight > page.clientHeight + 1;
      action = touchActionFor(this.width, this.height, window.innerWidth, window.innerHeight, scrolls);
    }
    if (action === this.touchAction) return;
    this.touchAction = action;
    this.element.style.touchAction = action;
  }
}
