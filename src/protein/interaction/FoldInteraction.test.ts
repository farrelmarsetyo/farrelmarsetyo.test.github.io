import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { InteractionHost, StageFrame } from '../contracts';
import { FoldInteraction } from './FoldInteraction';

// The browser's part is played by small stand-ins: an EventTarget for the canvas and plain
// Events carrying the fields the code reads. The real thing is checked in Chromium (see the report).

const W = 900;
const H = 600;
const LEFT = 10;
const TOP = 20;
const DT = 1 / 60;
const RADIUS = 20;

class FakeCanvas extends EventTarget {
  style = { cursor: '', touchAction: '', userSelect: '' };
  captured = new Set<number>();
  focused = 0;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return { left: LEFT, top: TOP, width: W, height: H };
  }
  setPointerCapture(id: number): void {
    this.captured.add(id);
  }
  hasPointerCapture(id: number): boolean {
    return this.captured.has(id);
  }
  releasePointerCapture(id: number): void {
    this.captured.delete(id);
  }
  focus(): void {
    this.focused++;
  }
}

interface Rig {
  canvas: FakeCanvas;
  camera: PerspectiveCamera;
  frame: StageFrame;
  interaction: FoldInteraction;
  log: string[];
  targets: number[][];
  /** Screen position (client coordinates) of residue i as the camera sees it now. */
  screenOf(i: number): { x: number; y: number };
  /** Run frames. `chainMoves` false = the simulation is paused: the frame keeps its time. */
  frames(count: number, chainMoves?: boolean): void;
  /** How often the interaction code reported input. */
  activity: number;
}

/** Nine residues along x, 3.8 Å apart, in the middle of the view. */
function setup(n = 9): Rig {
  const canvas = new FakeCanvas();
  const camera = new PerspectiveCamera(28, W / H, 1, 1000);
  const positions = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) positions[3 * i] = (i - (n - 1) / 2) * 3.8;
  const frame: StageFrame = {
    n,
    positions,
    nativeness: new Float32Array(n),
    highlight: new Float32Array(n),
    halfWidth: new Float32Array(n),
    drawn: positions,
    contactBits: new Uint8Array(1),
    q: 1,
    dt: DT,
    time: 1,
    discontinuity: false,
  };
  const log: string[] = [];
  const targets: number[][] = [];
  const host: InteractionHost = {
    element: canvas as unknown as HTMLCanvasElement,
    camera,
    currentFrame: () => frame,
    pullStart: (i) => log.push(`start ${i}`),
    pullMove: (x, y, z) => {
      log.push('move');
      targets.push([x, y, z]);
    },
    pullEnd: () => log.push('end'),
    hover: (i) => log.push(`hover ${i}`),
    activity: () => {
      rig.activity++;
    },
    invalidate: () => undefined,
  };
  const interaction = new FoldInteraction(host);
  interaction.resize(W, H);
  const rig: Rig = {
    canvas,
    camera,
    frame,
    interaction,
    log,
    targets,
    screenOf(i) {
      const v = new Vector3(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]).project(camera);
      return { x: LEFT + (v.x * 0.5 + 0.5) * W, y: TOP + (-v.y * 0.5 + 0.5) * H };
    },
    frames(count, chainMoves = true) {
      for (let k = 0; k < count; k++) {
        // The stage gives every frame in which the chain changed a new time.
        if (chainMoves) frame.time += 1000 * DT;
        interaction.update(DT, RADIUS);
      }
    },
    activity: 0,
  };
  rig.frames(2);
  return rig;
}

interface Fields {
  pointerId?: number;
  pointerType?: string;
  button?: number;
  clientX?: number;
  clientY?: number;
  key?: string;
  deltaY?: number;
  deltaMode?: number;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
}

function fire(canvas: FakeCanvas, type: string, fields: Fields = {}): Event {
  const e = new Event(type, { cancelable: true });
  Object.assign(e, { pointerId: 1, pointerType: 'mouse', button: 0, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, deltaMode: 0 }, fields);
  canvas.dispatchEvent(e);
  return e;
}

function orientation(camera: PerspectiveCamera): number[] {
  return camera.quaternion.toArray();
}

describe('FoldInteraction: turning the view', () => {
  it('dragging empty space turns the camera and pulls nothing', () => {
    const r = setup();
    const before = orientation(r.camera);
    const distance = r.camera.position.length();
    fire(r.canvas, 'pointerdown', { clientX: LEFT + 100, clientY: TOP + 100 });
    expect(r.canvas.captured.has(1)).toBe(true);
    fire(r.canvas, 'pointermove', { clientX: LEFT + 220, clientY: TOP + 130 });
    r.frames(1);
    expect(r.canvas.style.cursor).toBe('grabbing');
    fire(r.canvas, 'pointerup', { clientX: LEFT + 220, clientY: TOP + 130 });
    r.frames(1);
    expect(orientation(r.camera)).not.toEqual(before);
    expect(r.camera.position.length()).toBeCloseTo(distance, 6);
    expect(r.log.filter((l) => l.startsWith('start'))).toEqual([]);
    expect(r.canvas.captured.size).toBe(0);
    expect(r.canvas.style.cursor).toBe('grab');
  });

  it('only the main mouse button does anything', () => {
    const r = setup();
    const before = orientation(r.camera);
    fire(r.canvas, 'pointerdown', { button: 2, clientX: LEFT + 100, clientY: TOP + 100 });
    fire(r.canvas, 'pointermove', { clientX: LEFT + 300, clientY: TOP + 100 });
    r.frames(1);
    expect(orientation(r.camera)).toEqual(before);
  });

  it('the wheel zooms and keeps the page from scrolling; a trackpad pinch counts for more', () => {
    const r = setup();
    const start = r.camera.position.length();
    const e = fire(r.canvas, 'wheel', { deltaY: -100 });
    expect(e.defaultPrevented).toBe(true);
    r.frames(60);
    const wheeled = r.camera.position.length();
    expect(wheeled).toBeLessThan(start * 0.9);
    fire(r.canvas, 'wheel', { deltaY: 10, ctrlKey: true });
    r.frames(60);
    expect(r.camera.position.length()).toBeGreaterThan(wheeled * 1.05);
  });

  it('keys: arrows turn, + and − zoom, 0 and Home reset; other keys are left alone', () => {
    const r = setup();
    const home = orientation(r.camera);
    const distance = r.camera.position.length();
    expect(fire(r.canvas, 'keydown', { key: 'ArrowLeft' }).defaultPrevented).toBe(true);
    r.frames(60);
    const turned = orientation(r.camera);
    expect(turned).not.toEqual(home);
    fire(r.canvas, 'keydown', { key: 'ArrowRight' });
    r.frames(60);
    for (let k = 0; k < 4; k++) expect(orientation(r.camera)[k]).toBeCloseTo(home[k], 4);

    fire(r.canvas, 'keydown', { key: 'ArrowUp' });
    fire(r.canvas, 'keydown', { key: '+' });
    r.frames(60);
    expect(r.camera.position.length()).toBeLessThan(distance * 0.9);
    fire(r.canvas, 'keydown', { key: '-' });
    fire(r.canvas, 'keydown', { key: '-' });
    r.frames(60);
    expect(r.camera.position.length()).toBeGreaterThan(distance * 1.1);

    for (const key of ['0', 'Home']) {
      fire(r.canvas, 'keydown', { key: 'ArrowDown' });
      r.frames(30);
      fire(r.canvas, 'keydown', { key });
      r.frames(240);
      for (let k = 0; k < 4; k++) expect(orientation(r.camera)[k]).toBeCloseTo(home[k], 6);
      expect(r.camera.position.length()).toBeCloseTo(distance, 3);
    }

    // Tab must leave the canvas, Escape belongs to the page unless something is held, shortcuts are the browser's.
    expect(fire(r.canvas, 'keydown', { key: 'Tab' }).defaultPrevented).toBe(false);
    expect(fire(r.canvas, 'keydown', { key: 'Escape' }).defaultPrevented).toBe(false);
    expect(fire(r.canvas, 'keydown', { key: '+', ctrlKey: true }).defaultPrevented).toBe(false);
  });
});

describe('FoldInteraction: hovering', () => {
  it('reports the residue under the mouse and clears it when the mouse leaves', () => {
    const r = setup();
    const s = r.screenOf(6);
    fire(r.canvas, 'pointermove', { clientX: s.x + 2, clientY: s.y + 3 });
    expect(r.log).toEqual([]); // looked up once per frame, not per event
    r.frames(1);
    expect(r.log).toEqual(['hover 6']);
    expect(r.canvas.style.cursor).toBe('pointer');
    r.frames(5);
    expect(r.log).toEqual(['hover 6']);
    fire(r.canvas, 'pointermove', { clientX: LEFT + 30, clientY: TOP + 30 });
    r.frames(1);
    expect(r.log).toEqual(['hover 6', 'hover -1']);
    expect(r.canvas.style.cursor).toBe('grab');

    fire(r.canvas, 'pointermove', { clientX: s.x, clientY: s.y });
    r.frames(1);
    fire(r.canvas, 'pointerleave', {});
    expect(r.log.at(-1)).toBe('hover -1');
  });

  it('follows the chain when it moves under a still mouse', () => {
    const r = setup();
    const s = r.screenOf(4);
    fire(r.canvas, 'pointermove', { clientX: s.x, clientY: s.y });
    r.frames(1);
    expect(r.log.at(-1)).toBe('hover 4');
    for (let i = 0; i < r.frame.n; i++) r.frame.positions[3 * i] += 3.8; // every residue moves one place along
    r.frames(12);
    expect(r.log.at(-1)).toBe('hover 3');
  });

  it('does not flicker when the chain only jiggles under a still mouse', () => {
    const r = setup();
    const s = r.screenOf(4);
    fire(r.canvas, 'pointermove', { clientX: s.x, clientY: s.y });
    r.frames(1);
    expect(r.log).toEqual(['hover 4']);
    // A few frames with the neighbour under the pointer, a few with nothing, then back: nothing is reported.
    for (let i = 0; i < r.frame.n; i++) r.frame.positions[3 * i] += 3.8;
    r.frames(4);
    for (let i = 0; i < r.frame.n; i++) r.frame.positions[3 * i + 1] += 30;
    r.frames(8);
    for (let i = 0; i < r.frame.n; i++) {
      r.frame.positions[3 * i] -= 3.8;
      r.frame.positions[3 * i + 1] -= 30;
    }
    r.frames(30);
    expect(r.log).toEqual(['hover 4']);
    // If it stays away, the label goes after a moment.
    for (let i = 0; i < r.frame.n; i++) r.frame.positions[3 * i + 1] += 30;
    r.frames(20);
    expect(r.log).toEqual(['hover 4', 'hover -1']);
    // A moving mouse is always followed at once.
    const t = r.screenOf(6);
    fire(r.canvas, 'pointermove', { clientX: t.x, clientY: t.y });
    r.frames(1);
    const u = r.screenOf(2);
    fire(r.canvas, 'pointermove', { clientX: u.x, clientY: u.y });
    r.frames(1);
    expect(r.log.slice(-2)).toEqual(['hover 6', 'hover 2']);
  });

  it('looking at one residue after another is input; a chain that moves under a still mouse is not', () => {
    const r = setup();
    const before = r.activity;
    for (const i of [2, 5, 7]) {
      const s = r.screenOf(i);
      fire(r.canvas, 'pointermove', { clientX: s.x, clientY: s.y });
      r.frames(1);
    }
    expect(r.log.slice(-3)).toEqual(['hover 2', 'hover 5', 'hover 7']);
    expect(r.activity - before).toBe(3);
    for (let i = 0; i < r.frame.n; i++) r.frame.positions[3 * i] += 3.8;
    r.frames(12);
    expect(r.log.at(-1)).toBe('hover 6');
    expect(r.activity - before).toBe(3);
  });

  it('nothing is looked up again while the pointer, the camera and the chain are where they were (paused)', () => {
    const r = setup();
    const s = r.screenOf(4);
    fire(r.canvas, 'pointermove', { clientX: s.x, clientY: s.y });
    r.frames(1);
    r.frames(10, false);
    expect(r.log).toEqual(['hover 4']);
    // The test moves the beads behind the stage's back: without a new frame time nobody looks.
    for (let i = 0; i < r.frame.n; i++) r.frame.positions[3 * i] += 3.8;
    r.frames(12, false);
    expect(r.log).toEqual(['hover 4']);
    // One new frame, then paused again: the residue that is now under the pointer still takes over after its wait.
    r.frames(1);
    r.frames(12, false);
    expect(r.log).toEqual(['hover 4', 'hover 3']);
  });

  it('picks the piece of ribbon the pointer is on, not a thin piece that passes just beside it nearer the eye', () => {
    const r = setup();
    const p = r.frame.positions;
    // Residues 0..3: a wide strand across the middle. Residues 5..8: a thin loop 8 Å nearer the camera, 1.4 Å above it.
    for (let i = 0; i < r.frame.n; i++) {
      p[3 * i] = (i < 4 ? i - 1.5 : i - 6.5) * 3.8;
      p[3 * i + 1] = i < 4 ? 0 : i === 4 ? 40 : 1.4;
      p[3 * i + 2] = i < 4 ? 0 : i === 4 ? 0 : 8;
    }
    // The pointer: on the strand, 0.9 Å above its centre line, which is 0.5 Å below the loop's.
    const centre = r.screenOf(1);
    const above = new Vector3(p[3], 0.9, 0).project(r.camera);
    const s = { x: centre.x, y: TOP + (-above.y * 0.5 + 0.5) * H };
    // Without drawn widths the nearer loop wins (it is within reach and in front).
    fire(r.canvas, 'pointermove', { clientX: s.x, clientY: s.y });
    r.frames(1);
    expect(r.log.at(-1)).toMatch(/hover [5-8]/);
    // With them: the pointer is on the strand (1.15 Å to either side) and off the loop (0.3 Å to either side).
    fire(r.canvas, 'pointermove', { clientX: LEFT + 5, clientY: TOP + 5 });
    r.frames(1);
    for (let i = 0; i < r.frame.n; i++) r.frame.halfWidth[i] = i < 4 ? 1.15 : 0.3;
    fire(r.canvas, 'pointermove', { clientX: s.x, clientY: s.y });
    r.frames(1);
    expect(r.log.at(-1)).toBe('hover 1');
    // Next to the ribbon, where nothing is drawn, the generous reach still applies.
    const far = r.screenOf(0);
    const below = new Vector3(p[0], -1.7, 0).project(r.camera);
    fire(r.canvas, 'pointermove', { clientX: far.x, clientY: TOP + (-below.y * 0.5 + 0.5) * H });
    r.frames(1);
    expect(r.log.at(-1)).toBe('hover 0');
  });

  it('a finger does not hover', () => {
    const r = setup();
    const s = r.screenOf(6);
    fire(r.canvas, 'pointermove', { pointerType: 'touch', clientX: s.x, clientY: s.y });
    r.frames(2);
    expect(r.log).toEqual([]);
  });
});

describe('FoldInteraction: pulling', () => {
  it('a press on a residue starts a pull; the target is sent at most once per frame', () => {
    const r = setup();
    const s = r.screenOf(2);
    const before = orientation(r.camera);
    fire(r.canvas, 'pointerdown', { clientX: s.x, clientY: s.y });
    expect(r.log).toEqual(['hover 2', 'start 2']);
    for (let k = 1; k <= 12; k++) fire(r.canvas, 'pointermove', { clientX: s.x + 3 * k, clientY: s.y - 2 * k });
    expect(r.log.filter((l) => l === 'move')).toEqual([]);
    r.frames(1);
    expect(r.log.filter((l) => l === 'move').length).toBe(1);
    r.frames(1);
    expect(r.log.filter((l) => l === 'move').length).toBeLessThanOrEqual(2);
    expect(orientation(r.camera)).toEqual(before);
    expect(r.canvas.style.cursor).toBe('grabbing');
    fire(r.canvas, 'pointerup', {});
    expect(r.log.filter((l) => l === 'end')).toEqual(['end']);
    // Nothing more is sent after the release.
    const sent = r.targets.length;
    r.frames(3);
    expect(r.targets.length).toBe(sent);
  });

  it('the target is under the pointer, at the depth of the residue, once the grab has settled', () => {
    const r = setup();
    const s = r.screenOf(2);
    const bead = [r.frame.positions[6], r.frame.positions[7], r.frame.positions[8]];
    fire(r.canvas, 'pointerdown', { clientX: s.x + 4, clientY: s.y - 3 });
    r.frames(1);
    // The grab missed by a few pixels: the first target is still very near the residue (no jerk).
    expect(Math.hypot(r.targets[0][0] - bead[0], r.targets[0][1] - bead[1], r.targets[0][2] - bead[2])).toBeLessThan(0.1);
    fire(r.canvas, 'pointermove', { clientX: s.x + 40, clientY: s.y - 30 });
    r.frames(60);
    const t = r.targets.at(-1) ?? [NaN, NaN, NaN];
    const v = new Vector3(t[0], t[1], t[2]).project(r.camera);
    expect(LEFT + (v.x * 0.5 + 0.5) * W).toBeCloseTo(s.x + 40, 1);
    expect(TOP + (-v.y * 0.5 + 0.5) * H).toBeCloseTo(s.y - 30, 1);
    // Same distance in front of the camera as the residue (this camera looks straight down −z).
    expect(t[2]).toBeCloseTo(bead[2], 6);
  });

  it('the target never gets more than 9 Å ahead of the residue, and follows it when it moves', () => {
    const r = setup();
    const s = r.screenOf(2);
    const p = r.frame.positions;
    fire(r.canvas, 'pointerdown', { clientX: s.x, clientY: s.y });
    fire(r.canvas, 'pointermove', { clientX: s.x + 400, clientY: s.y });
    r.frames(30);
    let t = r.targets.at(-1) ?? [NaN, NaN, NaN];
    const lead = Math.hypot(t[0] - p[6], t[1] - p[7], t[2] - p[8]);
    expect(lead).toBeGreaterThan(8);
    expect(lead).toBeLessThanOrEqual(9);
    // The simulation moves the residue towards the target: the target moves on, still within the limit.
    const count = r.targets.length;
    p[6] += 5;
    r.frames(1);
    expect(r.targets.length).toBe(count + 1);
    t = r.targets.at(-1) ?? [NaN, NaN, NaN];
    expect(Math.hypot(t[0] - p[6], t[1] - p[7], t[2] - p[8])).toBeLessThanOrEqual(9);
    expect(t.every(Number.isFinite)).toBe(true);
  });

  it.each(['pointercancel', 'lostpointercapture', 'blur'])('%s lets go of the residue, once', (type) => {
    const r = setup();
    const s = r.screenOf(5);
    fire(r.canvas, 'pointerdown', { clientX: s.x, clientY: s.y });
    r.frames(2);
    fire(r.canvas, type, {});
    expect(r.log.filter((l) => l === 'end')).toEqual(['end']);
    fire(r.canvas, 'pointerup', {});
    fire(r.canvas, 'lostpointercapture', {});
    expect(r.log.filter((l) => l === 'end')).toEqual(['end']);
    expect(r.canvas.captured.size).toBe(0);
    r.frames(1);
    expect(r.canvas.style.cursor).not.toBe('grabbing');
  });

  it('Escape lets go; the pointer that is still down then does nothing', () => {
    const r = setup();
    const s = r.screenOf(5);
    fire(r.canvas, 'pointerdown', { clientX: s.x, clientY: s.y });
    r.frames(2);
    expect(fire(r.canvas, 'keydown', { key: 'Escape' }).defaultPrevented).toBe(true);
    expect(r.log.filter((l) => l === 'end')).toEqual(['end']);
    const before = orientation(r.camera);
    const sent = r.targets.length;
    fire(r.canvas, 'pointermove', { clientX: s.x + 200, clientY: s.y + 50 });
    r.frames(2);
    expect(r.targets.length).toBe(sent);
    expect(orientation(r.camera)).toEqual(before);
    fire(r.canvas, 'pointerup', {});
    expect(r.log.filter((l) => l === 'end')).toEqual(['end']);
    // The next press works as usual.
    fire(r.canvas, 'pointerdown', { clientX: s.x, clientY: s.y });
    expect(r.log.at(-1)).toBe('start 5');
  });

  it('lets go if the protein is changed under the pull', () => {
    const r = setup();
    const s = r.screenOf(8);
    fire(r.canvas, 'pointerdown', { clientX: s.x, clientY: s.y });
    r.frames(1);
    r.frame.n = 4; // a shorter protein was loaded
    r.frames(1);
    expect(r.log.filter((l) => l === 'end')).toEqual(['end']);
  });

  it('non-finite positions never reach the host', () => {
    const r = setup();
    const s = r.screenOf(2);
    fire(r.canvas, 'pointerdown', { clientX: s.x, clientY: s.y });
    fire(r.canvas, 'pointermove', { clientX: NaN, clientY: s.y });
    r.frames(2);
    r.frame.positions[6] = NaN;
    fire(r.canvas, 'pointermove', { clientX: s.x + 50, clientY: s.y });
    r.frames(2);
    for (const t of r.targets) expect(t.every(Number.isFinite)).toBe(true);
  });
});

describe('FoldInteraction: touch', () => {
  it('one finger on empty space turns; one finger on a residue pulls, with a larger reach than the mouse', () => {
    const r = setup();
    const before = orientation(r.camera);
    fire(r.canvas, 'pointerdown', { pointerType: 'touch', pointerId: 7, clientX: LEFT + 80, clientY: TOP + 80 });
    fire(r.canvas, 'pointermove', { pointerType: 'touch', pointerId: 7, clientX: LEFT + 180, clientY: TOP + 80 });
    fire(r.canvas, 'pointerup', { pointerType: 'touch', pointerId: 7 });
    r.frames(1);
    expect(orientation(r.camera)).not.toEqual(before);
    expect(r.log).toEqual([]);

    const fresh = setup();
    const s = fresh.screenOf(3);
    // 38 px off the chain: out of the mouse's reach, within a finger's.
    fire(fresh.canvas, 'pointerdown', { clientX: s.x, clientY: s.y + 38 });
    fire(fresh.canvas, 'pointerup', {});
    expect(fresh.log.filter((l) => l.startsWith('start'))).toEqual([]);
    fire(fresh.canvas, 'pointerdown', { pointerType: 'touch', pointerId: 7, clientX: s.x, clientY: s.y + 38 });
    expect(fresh.log.filter((l) => l.startsWith('start'))).toEqual(['start 3']);
    fire(fresh.canvas, 'pointerup', { pointerType: 'touch', pointerId: 7 });
    // The label goes away with the finger.
    expect(fresh.log.at(-1)).toBe('hover -1');
  });

  it('a second finger ends a pull and the two zoom; spreading them brings the camera closer', () => {
    const r = setup();
    const s = r.screenOf(4);
    fire(r.canvas, 'pointerdown', { pointerType: 'touch', pointerId: 7, clientX: s.x, clientY: s.y });
    expect(r.log.filter((l) => l.startsWith('start'))).toEqual(['start 4']);
    fire(r.canvas, 'pointerdown', { pointerType: 'touch', pointerId: 8, clientX: s.x + 100, clientY: s.y });
    expect(r.log.filter((l) => l === 'end')).toEqual(['end']);
    const before = orientation(r.camera);
    const distance = r.camera.position.length();
    // Spread symmetrically from 100 px to 200 px apart.
    fire(r.canvas, 'pointermove', { pointerType: 'touch', pointerId: 7, clientX: s.x - 50, clientY: s.y });
    fire(r.canvas, 'pointermove', { pointerType: 'touch', pointerId: 8, clientX: s.x + 150, clientY: s.y });
    r.frames(1);
    expect(r.camera.position.length()).toBeCloseTo(distance / 2, 1);
    expect(orientation(r.camera)).toEqual(before);
    // A third finger is ignored.
    fire(r.canvas, 'pointerdown', { pointerType: 'touch', pointerId: 9, clientX: s.x, clientY: s.y + 100 });
    expect(r.canvas.captured.has(9)).toBe(false);
    // Lifting one finger leaves the other turning the protein; lifting both ends it.
    fire(r.canvas, 'pointerup', { pointerType: 'touch', pointerId: 7 });
    fire(r.canvas, 'pointermove', { pointerType: 'touch', pointerId: 8, clientX: s.x + 250, clientY: s.y });
    r.frames(1);
    expect(orientation(r.camera)).not.toEqual(before);
    fire(r.canvas, 'pointerup', { pointerType: 'touch', pointerId: 8 });
    expect(r.canvas.captured.size).toBe(0);
    expect(r.log.filter((l) => l === 'end')).toEqual(['end']);
  });

  it('asks the browser to leave touches on the canvas alone, and undoes that when disposed', () => {
    const r = setup();
    expect(r.canvas.style.touchAction).toBe('none');
    expect(r.canvas.style.cursor).toBe('grab');
    r.interaction.dispose();
    expect(r.canvas.style.touchAction).toBe('');
    expect(r.canvas.style.cursor).toBe('');
    // No listeners are left behind.
    const before = orientation(r.camera);
    fire(r.canvas, 'pointerdown', { clientX: LEFT + 100, clientY: TOP + 100 });
    fire(r.canvas, 'pointermove', { clientX: LEFT + 300, clientY: TOP + 100 });
    r.interaction.update(DT, RADIUS);
    expect(orientation(r.camera)).toEqual(before);
  });

  it('disposing in the middle of a pull lets go', () => {
    const r = setup();
    const s = r.screenOf(4);
    fire(r.canvas, 'pointerdown', { clientX: s.x, clientY: s.y });
    r.interaction.dispose();
    expect(r.log.filter((l) => l === 'end')).toEqual(['end']);
  });
});

describe('FoldInteraction: framing', () => {
  it('fits the given radius in view and never hands the camera a non-finite number', () => {
    const r = setup();
    const distance = r.camera.position.length();
    expect(distance * Math.sin((14 * Math.PI) / 180)).toBeCloseTo(RADIUS, 6);
    expect(r.camera.near).toBeGreaterThan(0);
    expect(r.camera.far).toBeGreaterThan(distance + RADIUS);
    for (const bad of [NaN, Infinity, 0, -1]) {
      r.interaction.update(DT, bad);
      r.interaction.update(NaN, bad);
      expect(r.camera.position.toArray().every(Number.isFinite)).toBe(true);
      expect(Number.isFinite(r.camera.near) && Number.isFinite(r.camera.far)).toBe(true);
    }
  });

  it('frames a new, much larger chain at once', () => {
    const r = setup();
    r.frame.discontinuity = true;
    r.frame.time = 2;
    r.interaction.update(DT, 90);
    expect(r.camera.position.length() * Math.sin((14 * Math.PI) / 180)).toBeCloseTo(90, 5);
  });

  it('reset view returns to the starting direction', () => {
    const r = setup();
    const home = orientation(r.camera);
    fire(r.canvas, 'pointerdown', { clientX: LEFT + 100, clientY: TOP + 100 });
    fire(r.canvas, 'pointermove', { clientX: LEFT + 300, clientY: TOP + 180 });
    fire(r.canvas, 'pointercancel', {});
    r.frames(2);
    expect(orientation(r.camera)).not.toEqual(home);
    r.interaction.resetView();
    r.frames(240);
    expect(orientation(r.camera)).toEqual(home);
  });
});

describe('FoldInteraction: pulling with the keyboard', () => {
  it('[ and ] choose a residue and show its label, starting in the middle of the chain', () => {
    const r = setup();
    expect(fire(r.canvas, 'keydown', { key: ']' }).defaultPrevented).toBe(true);
    expect(r.log).toContain('hover 4');
    fire(r.canvas, 'keydown', { key: ']' });
    fire(r.canvas, 'keydown', { key: ']' });
    expect(r.log.at(-1)).toBe('hover 6');
    for (let k = 0; k < 20; k++) fire(r.canvas, 'keydown', { key: '[' });
    expect(r.log.at(-1)).toBe('hover 0');
    // The label stays while frames pass with no mouse over the canvas.
    r.frames(30);
    expect(r.log.at(-1)).toBe('hover 0');
    expect(r.log).not.toContain('start 0');
  });

  it('takes the brackets however the keyboard types them, and , and . as well, but leaves Ctrl and Cmd to the browser', () => {
    const r = setup();
    fire(r.canvas, 'keydown', { key: ']' });
    // AltGr + 9 on a German keyboard arrives as "]" with Ctrl and Alt; Option + 6 on a Mac as "]" with Alt.
    expect(fire(r.canvas, 'keydown', { key: ']', ctrlKey: true, altKey: true }).defaultPrevented).toBe(true);
    expect(r.log.at(-1)).toBe('hover 5');
    expect(fire(r.canvas, 'keydown', { key: ']', altKey: true }).defaultPrevented).toBe(true);
    expect(r.log.at(-1)).toBe('hover 6');
    fire(r.canvas, 'keydown', { key: '.' });
    expect(r.log.at(-1)).toBe('hover 7');
    fire(r.canvas, 'keydown', { key: ',' });
    expect(r.log.at(-1)).toBe('hover 6');
    // Cmd + [ is "back" on a Mac, Ctrl + [ belongs to the browser too.
    expect(fire(r.canvas, 'keydown', { key: '[', metaKey: true }).defaultPrevented).toBe(false);
    expect(fire(r.canvas, 'keydown', { key: '[', ctrlKey: true }).defaultPrevented).toBe(false);
    expect(r.log.at(-1)).toBe('hover 6');
  });

  it('Shift + an arrow pulls the chosen residue that way with the same spring as a drag, and letting go of Shift lets go', () => {
    const r = setup();
    fire(r.canvas, 'keydown', { key: ']' });
    const before = orientation(r.camera);
    expect(fire(r.canvas, 'keydown', { key: 'ArrowRight', shiftKey: true }).defaultPrevented).toBe(true);
    expect(r.log).toContain('start 4');
    r.frames(30);
    const first = r.targets.at(-1)!;
    // Residue 4 is at the origin: the target is to its right on the screen (+x here), in the plane of the screen.
    expect(first[0]).toBeGreaterThan(1);
    expect(Math.abs(first[1])).toBeLessThan(0.05);
    expect(Math.abs(first[2])).toBeLessThan(0.05);
    // The view did not turn: with Shift the arrows pull.
    expect(orientation(r.camera)).toEqual(before);

    fire(r.canvas, 'keydown', { key: 'ArrowRight', shiftKey: true });
    fire(r.canvas, 'keydown', { key: 'ArrowUp', shiftKey: true });
    r.frames(30);
    const second = r.targets.at(-1)!;
    expect(second[0]).toBeGreaterThan(first[0]);
    expect(second[1]).toBeGreaterThan(1);
    expect(r.log.filter((line) => line.startsWith('start'))).toHaveLength(1);

    // However often the key is pressed, the spring's free end stays within reach of the residue (PULL_MAX = 9 Å).
    for (let k = 0; k < 40; k++) fire(r.canvas, 'keydown', { key: 'ArrowRight', shiftKey: true });
    r.frames(30);
    const far = r.targets.at(-1)!;
    expect(Math.hypot(far[0], far[1], far[2])).toBeLessThanOrEqual(9 + 1e-6);

    fire(r.canvas, 'keyup', { key: 'Shift' });
    expect(r.log.at(-1)).toBe('end');
    // The residue stays the chosen one, so the next Shift + arrow pulls it again.
    r.frames(5);
    fire(r.canvas, 'keydown', { key: 'ArrowDown', shiftKey: true });
    expect(r.log.at(-1)).toBe('start 4');
    expect(fire(r.canvas, 'keydown', { key: 'Escape' }).defaultPrevented).toBe(true);
    expect(r.log).toContain('end');
    expect(r.log.filter((line) => line === 'end')).toHaveLength(2);
  });

  it('Shift + an arrow with nothing chosen pulls the middle residue; a pointer or leaving the canvas takes over', () => {
    const r = setup();
    fire(r.canvas, 'keydown', { key: 'ArrowUp', shiftKey: true });
    expect(r.log).toContain('start 4');
    r.canvas.dispatchEvent(new Event('blur'));
    expect(r.log.at(-2)).toBe('end');
    expect(r.log.at(-1)).toBe('hover -1');

    fire(r.canvas, 'keydown', { key: 'ArrowUp', shiftKey: true });
    const starts = r.log.filter((line) => line.startsWith('start')).length;
    // A mouse press on empty space: the key pull ends and the mouse turns the view.
    fire(r.canvas, 'pointerdown', { clientX: LEFT + 30, clientY: TOP + 30 });
    expect(r.log.filter((line) => line === 'end')).toHaveLength(2);
    expect(r.log.filter((line) => line.startsWith('start'))).toHaveLength(starts);
    fire(r.canvas, 'pointerup', { clientX: LEFT + 30, clientY: TOP + 30 });
    // A key that is let go without a pull going on does nothing.
    const length = r.log.length;
    fire(r.canvas, 'keyup', { key: 'Shift' });
    expect(r.log).toHaveLength(length);
  });
});
