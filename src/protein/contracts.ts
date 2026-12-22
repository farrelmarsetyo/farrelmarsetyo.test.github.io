/**
 * contracts.ts: the interfaces between the parts of Fold mode.
 * Farrel: you do not need to open this folder. It draws the folding protein.
 *
 * FoldStage (FoldStage.ts) owns the renderer, the camera, the simulation client
 * and the frame loop, and composes four sub-systems. Each lives in its own
 * folder and is created by one factory function; FoldStage only ever talks to
 * the interfaces below, so the inside of a folder can be rewritten freely.
 *
 *   ribbon/       createRibbon(theme)       -> Ribbon        the chain itself
 *   interaction/  createInteraction(host)   -> Interaction   camera, picking, pulling, keyboard, touch
 *   director/     createDirector(host)      -> Director      what the simulation should be doing
 *   overlays/     createOverlays(theme)     -> Overlays      spring line, challenge guide lines
 *
 * ---------------------------------------------------------------------------
 * COORDINATE FRAMES
 *
 * ENGINE frame: what the simulation uses. Snapshot.positions and the target of
 *   SimClient.pull() are in it. The chain tumbles freely in this frame, and the
 *   engine recentres it on the origin now and then (never while it is pulled).
 *
 * VIEW frame: what is drawn. It is the Three.js world space of the scene, in Å,
 *   with the chain kept near the origin. Everything a sub-system receives
 *   (StageFrame.positions, PullState.target) and everything Interaction reports
 *   (pullMove) is in the VIEW frame.
 *
 *       view = Rv · (engine − o)          engine = Rvᵀ · view + o
 *
 *   Rv (a rotation) and o (a point of the engine frame) are kept by ViewFrame
 *   (viewFrame.ts). It is a rigid motion, the same for every bead, so it is
 *   exactly a camera move: it never changes the shape of the chain.
 *     - o is the chain's centroid, always (so the engine's recentring is
 *       invisible, and a chain that is pulled along stays in the middle).
 *     - Rv cancels the chain's tumbling exactly, snapshot by snapshot, the more
 *       fully the more of the fold exists (Q), and eases towards a fixed pose of
 *       the native structure: a folded protein holds still. While the chain is
 *       open and stretched it is laid along the long side of the canvas instead.
 *     - While a residue is being pulled Rv is FROZEN, so the direction from the
 *       chain's centre to the point under the cursor is fixed in the engine frame.
 *   Convert with engineToView() / viewToEngine() from viewFrame.ts and the
 *   stage's current transform. Only FoldStage calls SimClient.pull(), and it
 *   sends the target again with every snapshot (o moves with the chain).
 *
 * The camera orbits the VIEW-frame origin. Orbiting moves the camera, never
 * the chain.
 *
 * ---------------------------------------------------------------------------
 * RULES FOR EVERY SUB-SYSTEM
 *
 * - update() runs every frame: allocate nothing in it (no arrays, vectors,
 *   geometries, materials or closures). Allocate in the factory and in
 *   setModel(), which runs once per protein. Write into buffers in place.
 * - Colours come only from the StageTheme passed in (the site's CSS
 *   variables). setTheme() is called again whenever the theme changes.
 * - No user-visible text here: strings come from src/content/foldWording.ts.
 * - Everything in a StageFrame is finite. Keep it that way in what you draw.
 * - Only files under src/protein/ may import 'three'.
 */
import type { Object3D, PerspectiveCamera } from 'three';
import type { ProteinCommands, ProteinState } from '../state/proteinStore';
import type { LoadedModel, SimClient, Snapshot } from '../simulation/worker';

export type { LoadedModel, Snapshot };

// ---- shared data ------------------------------------------------------------------

/** One colour: red, green, blue in sRGB, each 0..1. */
export type Rgb = readonly [number, number, number];

/** The site's colours, read from the CSS variables on :root. */
export interface StageTheme {
  /** --bg: the page behind the canvas (the canvas itself is transparent). */
  bg: Rgb;
  /** --text */
  text: Rgb;
  /** --muted */
  muted: Rgb;
  /** --line */
  line: Rgb;
  /** --accent: the one accent colour. */
  accent: Rgb;
}

/**
 * What is drawn this frame. One object for the life of the stage; its arrays
 * are replaced only when a protein loads (then setModel() is called first) and
 * are otherwise written in place. Do not keep copies, do not write to it.
 */
export interface StageFrame {
  /** Number of residues. */
  n: number;
  /** Cα positions, VIEW frame, Å, flat [x0, y0, z0, ...], length 3n. Interpolated between snapshots. Finite. */
  positions: Float32Array;
  /** Per residue: fraction of its native contacts that are formed, 0..1, length n. Interpolated. */
  nativeness: Float32Array;
  /** Per residue: 0 = normal .. 1 = hovered or pulled, eased over about 0.1 s, length n. */
  highlight: Float32Array;
  /**
   * Per residue: half the width the ribbon was last drawn with there, Å, length n (0 = not drawn yet),
   * and where its centre line was drawn (VIEW frame, Å, length 3n: the Cα position except in a strand,
   * whose zigzag the ribbon evens out). The ribbon's own arrays, one frame old when the interaction
   * code reads them. For picking and for lines that must start at the drawn ribbon.
   */
  halfWidth: Float32Array;
  drawn: Float32Array;
  /** One bit per native contact, 1 = formed (see contactFormed in simulation/worker). Latest snapshot. */
  contactBits: Uint8Array;
  /** Fraction of native contacts formed, 0..1. Latest snapshot. */
  q: number;
  /** Seconds since the previous frame (at most 0.1). */
  dt: number;
  /** performance.now() of this frame, ms. */
  time: number;
  /** True on the first frame after a new chain appeared (protein change, reset): do not smooth across it. */
  discontinuity: boolean;
}

/** The residue being pulled and where its spring is anchored. */
export interface PullState {
  /** Residue index, or -1 when nothing is pulled. */
  index: number;
  /**
   * Free end of the spring in the simulation, VIEW frame, Å, length 3: on the line from the residue to
   * the pointer, never further from the residue than the interaction code allows (PULL_MAX).
   */
  target: Float32Array;
  /** Where the visitor's pointer is, on the plane through the residue that faces the screen: VIEW frame, Å, length 3. The line is drawn to here. */
  pointer: Float32Array;
}

/** Native contacts to hint at with a faint line (challenge). Written in place by the director. */
export interface GuideList {
  /** Contact indices (into LoadedModel.contacts pairs); only the first `count` are valid. */
  contacts: Uint16Array;
  count: number;
}

/** Most guide lines ever shown at once. */
export const MAX_GUIDES = 8;

// ---- ribbon -----------------------------------------------------------------------

/**
 * The chain. Goal (specialist): a smooth ribbon through the Cα positions, wide
 * for helices, flat arrows for strands, thin tube for loops, with the helix /
 * strand shape faded in by `nativeness` so an open chain is a loose string.
 */
export interface Ribbon {
  /** Added to the scene once by FoldStage. Keep the same object for the ribbon's whole life. */
  readonly object: Object3D;
  /** As drawn by the last update(): see StageFrame.halfWidth and StageFrame.drawn. New arrays after setModel(). */
  readonly halfWidth: Float32Array;
  readonly drawn: Float32Array;
  /** A protein was loaded: (re)build buffers for model.n residues and model.ss ('H' | 'E' | 'C' per residue). */
  setModel(model: LoadedModel): void;
  /** Every drawn frame: write the new shape into the existing buffers. No allocation. */
  update(frame: StageFrame): void;
  setTheme(theme: StageTheme): void;
  dispose(): void;
}
export type CreateRibbon = (theme: StageTheme) => Ribbon;

// ---- overlays ---------------------------------------------------------------------

/** Lines drawn in the scene: the pull spring and the challenge's guide lines. */
export interface Overlays {
  readonly object: Object3D;
  setModel(model: LoadedModel): void;
  /** Every drawn frame. `pull.index` is -1 when nothing is pulled; `guides.count` is 0 outside the challenge. */
  update(frame: StageFrame, pull: Readonly<PullState>, guides: Readonly<GuideList>): void;
  setTheme(theme: StageTheme): void;
  dispose(): void;
}
export type CreateOverlays = (theme: StageTheme) => Overlays;

// ---- interaction ------------------------------------------------------------------

/** What FoldStage gives the interaction code. */
export interface InteractionHost {
  /** The canvas. Attach pointer, wheel and key listeners here (it is focusable). */
  readonly element: HTMLCanvasElement;
  /** The interaction code owns this camera's position and orientation; FoldStage owns aspect and renders with it. */
  readonly camera: PerspectiveCamera;
  /** The frame on screen (positions in the VIEW frame) for picking, or null before the first one. */
  currentFrame(): StageFrame | null;
  /** Start pulling residue `index`. Follow with pullMove() and finish with pullEnd(). */
  pullStart(index: number): void;
  /**
   * Move the free end of the spring to (x, y, z), a point in the VIEW frame, Å (FoldStage converts it to
   * the engine frame), and say where the pointer itself is (px, py, pz): further along the same line.
   */
  pullMove(x: number, y: number, z: number, px: number, py: number, pz: number): void;
  pullEnd(): void;
  /** The residue under the pointer, or -1. FoldStage shows its name and number. */
  hover(index: number): void;
  /** The visitor did something on purpose (drag, wheel, key): restarts the idle timer. */
  activity(): void;
  /** Ask for a new frame to be drawn (the camera moved while the simulation is paused). */
  invalidate(): void;
}

export interface Interaction {
  /**
   * Every frame, before drawing: move the camera (easing, auto-fit).
   * `contentRadius` is the radius in Å, around the VIEW origin, that should fit on screen
   * (FoldStage keeps it constant while a residue is pulled, so the camera holds still).
   * Returns true while the camera is still moving (so FoldStage keeps drawing).
   */
  update(dt: number, contentRadius: number): boolean;
  /** The canvas changed size (CSS pixels). */
  resize(width: number, height: number): void;
  /** Camera back to the starting direction and zoom. */
  resetView(): void;
  /** Let go of the residue that is being pulled, if any (ends in host.pullEnd()). The pointer that held it does nothing more. */
  releasePull(): void;
  dispose(): void;
}
export type CreateInteraction = (host: InteractionHost) => Interaction;

// ---- director ---------------------------------------------------------------------

/** The part of SimClient the director may use. A test can pass a real SimClient on a LoopbackWorker, or a fake. */
export type DirectorSim = Pick<
  SimClient,
  | 'load'
  | 'fold'
  | 'setTemperature'
  | 'pause'
  | 'resume'
  | 'resetExtended'
  | 'resetNative'
  | 'setContactScale'
  | 'setContactStrength'
  | 'setContactStrengths'
  | 'resetContacts'
  | 'setSpeed'
  | 'requestSnapshot'
>;

/** The store fields the director writes. (FoldStage writes q, rmsd, the Q history, hovered and capability.) */
export type DirectorPatch = Partial<
  Pick<ProteinState, 'proteinId' | 'heat' | 'paused' | 'phase' | 'challenge' | 'source' | 'error' | 'proteins' | 'estimated' | 'foldStalled' | 'challengeOffered'>
>;

export interface DirectorHost {
  readonly sim: DirectorSim;
  /** A clock in milliseconds that only moves forward (performance.now in the browser). */
  now(): number;
  /** The shared state as it is now (heat, proteinId, reducedMotion, challenge.best ...). */
  getState(): ProteinState;
  /** Write to the shared state. */
  publish(patch: DirectorPatch): void;
  /** A protein finished loading: FoldStage rebuilds the ribbon and the buffers for it. */
  modelLoaded(model: LoadedModel): void;
  /** The challenge was won in `ms`: keep it if it is the best for that protein. */
  recordChallengeTime(proteinId: string, ms: number): void;
}

/**
 * Decides what the simulation does: folds on load, lets the folded protein
 * breathe, unfolds and refolds after a while without input, maps the heat
 * slider to a temperature, runs the challenge. It only ever uses the
 * simulation's own commands (temperature, contact strengths, resets): it must
 * never move beads or steer towards the native structure.
 * Pure logic: no DOM, no three, no timers of its own (it is driven by snapshots).
 */
export interface Director extends Omit<ProteinCommands, 'resetView'> {
  /** Load the protein named in the store and begin. Call once. */
  start(): void;
  /**
   * Asked for every snapshot before anything else is done with it: false = do not draw it and do not
   * read numbers from it (the native structure a protein is loaded in, while its first extended chain
   * is on the way).
   */
  shows(snapshot: Snapshot): boolean;
  /** Every shown snapshot of the current protein, in order (about 60 per second while running). */
  onSnapshot(snapshot: Snapshot): void;
  /** The visitor started / stopped pulling a residue. FoldStage sends the pull itself. */
  onPullStart(index: number): void;
  onPullEnd(): void;
  /** The visitor did something on purpose: restart the idle timer. */
  onActivity(): void;
  /** The stage is not being shown (hidden part, View mode): hold the simulation; false lets it go on. */
  setSuspended(suspended: boolean): void;
  /** Contacts to hint at, written in place (count 0 outside the challenge). */
  readonly guides: GuideList;
  /** Spring constant for a pull right now, ε/Å². */
  readonly pullStiffness: number;
  /** Langevin friction of the simulation while a residue is held, 1/τ (the calibrated value comes back on release). */
  readonly pullFriction: number;
  /**
   * true: the free end of the spring is a point of the PICTURE, so the stage sends it again with every
   * snapshot (the picture is centred on the chain, which the pull moves). false (a game on a long chain): it is an
   * anchor, a place in the simulation that stays put until the pointer moves, so that one bead can be
   * brought to another and held there.
   */
  readonly pullFollows: boolean;
  dispose(): void;
}
/** Numbers a test or the developer page may change. */
export interface DirectorOptions {
  /** Another wait before the idle unfold-and-refold, ms. */
  idleMs?: number;
}
export type CreateDirector = (host: DirectorHost, options?: DirectorOptions) => Director;
