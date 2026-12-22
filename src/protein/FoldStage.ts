/**
 * FoldStage: the live 3D view of the folding protein. No React in here.
 * Farrel: you do not need to open this folder.
 *
 * It owns the WebGL renderer, the scene, the camera, the simulation worker
 * (SimClient) and the frame loop, and puts four sub-systems together (see
 * contracts.ts): the ribbon, the interaction code, the director and the
 * overlays. It registers itself with the store (src/state/proteinStore.ts), so
 * every button and the command palette reach the director through
 * proteinCommands.
 *
 *   const stage = new FoldStage({ label, residueLabel });
 *   stage.mount(container, describedBy);   // can be called again with another container: the canvas moves, nothing restarts
 *   stage.unmount();             // taken off the page for now: rendering and the simulation hold
 *   stage.dispose();             // for good
 *
 * Frame loop, in order: a new canvas size, if any; blend the two latest
 * snapshots; rotate into the VIEW frame; camera, pull and hover; ribbon;
 * overlays; draw. It runs on requestAnimationFrame, stops while the page is
 * hidden or the stage is unmounted, and skips the drawing when nothing has
 * changed (paused simulation, still camera). The simulation does not start
 * stepping until the stage is first mounted.
 *
 * Pulling: the spring's free end is a point of the VIEW frame, whose origin is
 * the chain's centre. The stage sends it to the simulation again with every
 * snapshot, so the chain is stretched from where it is on screen instead of
 * being towed to a fixed point in space. While a residue is held the
 * simulation's friction is raised (Director.pullFriction; why is in
 * pulling.ts); it goes back to the calibrated value on release.
 *
 * Honesty: positions come only from the simulation's snapshots, blended between
 * two consecutive ones and moved rigidly as a whole (viewFrame.ts). Nothing
 * here moves beads relative to each other.
 */
import { AmbientLight, DirectionalLight, Fog, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from 'three';
import { SimClient } from '../simulation/worker';
import {
  clearQHistory,
  loadBestTimes,
  proteinStore,
  pushQSample,
  recordChallengeTime,
  registerStage,
} from '../state/proteinStore';
import type { ProteinCommands, StageCapability } from '../state/proteinStore';
import type {
  Director,
  Interaction,
  InteractionHost,
  LoadedModel,
  Overlays,
  PullState,
  Ribbon,
  Snapshot,
  StageFrame,
  StageTheme,
} from './contracts';
import { createDirector } from './director';
import { createInteraction } from './interaction';
import { createOverlays } from './overlays';
import { PerfGovernor } from './perfGovernor';
import { createRibbon } from './ribbon';
import { SnapshotBuffer } from './snapshotBuffer';
import { readTheme, sameTheme } from './theme';
import { pullRange } from './pulling';
import { ViewFrame, centroid, principalAxes, rotateCentred, viewToEngine } from './viewFrame';

export interface FoldStageOptions {
  /** Accessible name of the canvas. */
  label: string;
  /** Text shown next to a hovered residue. */
  residueLabel(name: string, number: number): string;
  /** For tests: a ready SimClient instead of a real worker. */
  sim?: SimClient;
  /** For tests and the developer page: another wait before the idle unfold-and-refold, ms (default: DIRECTOR.idleMs). */
  idleMs?: number;
}

/** What the test page reads to check on the stage. */
export interface FoldStageStats {
  /** Frames drawn. */
  frames: number;
  /** Frames where nothing had changed, so nothing was drawn. */
  skipped: number;
  /** Smoothed main-thread time of one drawn frame (update + render calls), ms. */
  cpuMs: number;
  /** The slowest drawn frame so far, ms. */
  cpuMsMax: number;
  /** Snapshots refused because they held non-finite or misshapen data. */
  refusedSnapshots: number;
  /** PerfGovernor level, 0 = best. */
  perfLevel: number;
}

/** Class names styled in src/parts/ProteinStage/ProteinStage.css. */
const CANVAS_CLASS = 'protein-stage__canvas';
const LABEL_CLASS = 'protein-stage__label';
const LABEL_SHOWN_CLASS = 'protein-stage__label--shown';
const LABEL_LEFT_CLASS = 'protein-stage__label--left';
/** Closer than this to the right edge (CSS pixels) the residue label is put to the left of its residue. */
const LABEL_ROOM = 110;

/** Readouts (Q, RMSD, sparkline) are written to the store this often. */
const READOUT_MS = 100;
/** One sparkline sample this often: 256 samples = about a minute. */
const HISTORY_MS = 250;
/** Seconds for a highlight (hover, pull) to fade in or out. */
const HIGHLIGHT_SECONDS = 0.1;
/**
 * What the camera frames: this many times the chain's spread (root mean square distance from its
 * centre along one direction) to either side. A chain spread evenly
 * along a line ends at 1.73 spreads; 2.1 takes in a floppy tail and the width of the ribbon.
 */
const FIT_SPREAD = 2.1;
/**
 * That extent fills this share of the canvas (width or height, whichever is reached first): more on a
 * tall canvas (a phone), less on a wide one, in between for the shapes in between.
 */
const FIT_FILL_TALL = 0.76;
const FIT_FILL_WIDE = 0.6;
const FIT_TALL_ASPECT = 0.6;
const FIT_WIDE_ASPECT = 1.2;
/** The spread is never taken as less than this share of the native structure's smallest spread. */
const FIT_MIN_NATIVE = 1;
const FIELD_OF_VIEW = 28;
/** The fog that tells near from far starts and ends by this many radii of gyration of the chain. */
const FOG_RG = 2.3;

/** A WebGL 2 renderer on this canvas, or null if the browser or device cannot give one. */
function createRenderer(canvas: HTMLCanvasElement): WebGLRenderer | null {
  try {
    // Asked for directly first, so that a device without WebGL is a quiet "no" and not an error in the console.
    const context = canvas.getContext('webgl2', { antialias: true, alpha: true, depth: true, stencil: false, powerPreference: 'high-performance' });
    if (!context) return null;
    return new WebGLRenderer({ canvas, context, antialias: true, alpha: true });
  } catch {
    return null;
  }
}

export class FoldStage {
  readonly stats: FoldStageStats = { frames: 0, skipped: 0, cpuMs: 0, cpuMsMax: 0, refusedSnapshots: 0, perfLevel: 0 };

  private readonly canvas: HTMLCanvasElement;
  private readonly label: HTMLDivElement;
  private readonly renderer: WebGLRenderer | null;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 1, 2000);
  private readonly fog = new Fog(0xffffff, 1, 1000);
  private readonly sim: SimClient | null = null;
  private readonly ribbon: Ribbon | null = null;
  private readonly overlays: Overlays | null = null;
  private readonly interaction: Interaction | null = null;
  private readonly director: Director | null = null;
  private readonly buffer = new SnapshotBuffer();
  private readonly viewFrame = new ViewFrame();
  private readonly governor = new PerfGovernor();
  private readonly resizeObserver: ResizeObserver | null = null;
  private readonly themeObserver: MutationObserver | null = null;
  private readonly unregister: (() => void) | null = null;
  private readonly stopSnapshots: (() => void) | null = null;
  private readonly stopErrors: (() => void) | null = null;

  private theme: StageTheme;
  private container: HTMLElement | null = null;
  private model: LoadedModel | null = null;
  private latest: Snapshot | null = null;
  private readonly frame: StageFrame = {
    n: 0,
    positions: new Float32Array(0),
    nativeness: new Float32Array(0),
    highlight: new Float32Array(0),
    halfWidth: new Float32Array(0),
    drawn: new Float32Array(0),
    contactBits: new Uint8Array(0),
    q: 0,
    dt: 0,
    time: 0,
    discontinuity: false,
  };
  private frameReady = false;
  private readonly pull: PullState = { index: -1, target: new Float32Array(3), pointer: new Float32Array(3) };
  private readonly scratchOrigin = new Float32Array(3);
  private readonly scratchEngine = new Float32Array(3);
  private readonly scratchVector = new Vector3();
  /** Smallest spread the fit works with, Å (from the native structure). */
  private minSpread = 3;
  /** Furthest the chain's centre may be pulled from the engine's origin, Å. */
  private pullRange = 100;
  private contentRadius = 0;
  private fogRadius = 25;
  private hovered = -1;
  private pendingDiscontinuity = false;

  private raf = 0;
  private running = false;
  private disposed = false;
  private dirty = true;
  private lastFrameAt = NaN;
  private drawnVersion = -1;
  private lastReadoutAt = -Infinity;
  private lastHistoryAt = -Infinity;
  private width = 0;
  private height = 0;
  private pixelRatio = 1;
  /** The container's size or the screen's pixel density changed: applied at the start of the next frame. */
  private sizeDirty = false;
  /** hold() was called: the canvas is on the page but hidden, and nothing runs until mount(). */
  private held = false;
  /** window.devicePixelRatio as it was when the canvas was last sized. */
  private density = 0;
  private contextLost = false;
  private labelX = NaN;
  private labelY = NaN;
  /** The residue the label names now, or -1. */
  private labelled = -1;
  private labelLeft = false;

  /** 'webgl' if the live view works on this device, otherwise 'static' (no simulation is started). */
  readonly capability: StageCapability;

  constructor(private readonly options: FoldStageOptions) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = CANVAS_CLASS;
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role', 'application');
    this.canvas.setAttribute('aria-label', options.label);
    this.label = document.createElement('div');
    this.label.className = LABEL_CLASS;
    this.label.setAttribute('aria-hidden', 'true');
    this.theme = readTheme(document.documentElement);

    this.renderer = createRenderer(this.canvas);
    if (!this.renderer) {
      this.capability = 'static';
      proteinStore.setState({ capability: 'static' });
      return;
    }
    this.capability = 'webgl';
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.setClearColor(0x000000, 0);

    // Light travels with the camera, so the shading does not change while orbiting.
    const key = new DirectionalLight(0xffffff, 2.2);
    key.position.set(-0.4, 0.7, 1);
    this.camera.add(key, key.target);
    key.target.position.set(0, 0, -1);
    this.scene.add(this.camera, new AmbientLight(0xffffff, 1.3));
    this.scene.fog = this.fog;

    this.ribbon = createRibbon(this.theme);
    this.overlays = createOverlays(this.theme);
    this.scene.add(this.ribbon.object, this.overlays.object);
    this.applyTheme();

    this.sim = options.sim ?? new SimClient();
    this.stopSnapshots = this.sim.onSnapshot(this.onSnapshot);
    this.stopErrors = this.sim.onError(this.onSimError);
    this.interaction = createInteraction(this.interactionHost);
    this.director = createDirector(
      {
        sim: this.sim,
        now: () => performance.now(),
        getState: proteinStore.getState,
        publish: (patch) => {
          if (patch.phase !== 'error') {
            proteinStore.setState(patch);
            return;
          }
          // A protein that did not load: the numbers of the one before it mean nothing now.
          this.endPull();
          this.model = null;
          this.latest = null;
          this.frameReady = false;
          if (this.ribbon) this.ribbon.object.visible = false;
          if (this.overlays) this.overlays.object.visible = false;
          clearQHistory();
          proteinStore.setState({ ...patch, q: 0, rmsd: 0 });
          this.dirty = true;
        },
        modelLoaded: this.onModelLoaded,
        recordChallengeTime: (id, ms) => {
          recordChallengeTime(id, ms);
        },
      },
      options.idleMs !== undefined && options.idleMs > 0 ? { idleMs: options.idleMs } : undefined,
    );

    this.resizeObserver = new ResizeObserver(this.onResize);
    this.themeObserver = new MutationObserver(this.refreshTheme);
    this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
    document.addEventListener('visibilitychange', this.onVisibility);
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored);

    loadBestTimes();
    this.unregister = registerStage(this.commands);
    proteinStore.setState({ capability: 'webgl' });
    this.applyPerfLevel();
    // Nothing is simulated until the stage is on the page: mount() lets the simulation go.
    this.director.setSuspended(true);
    this.director.start();
  }

  // ---- mounting ---------------------------------------------------------------------

  /**
   * Put the canvas into `container` (it fills it). Calling it again moves the same canvas: nothing restarts.
   * `describedBy` = id of the element that describes the canvas for screen readers.
   * Without WebGL (capability 'static') nothing is put on the page: the part shows a picture instead.
   */
  mount(container: HTMLElement, describedBy?: string): void {
    if (this.disposed || !this.renderer) return;
    if (describedBy) this.canvas.setAttribute('aria-describedby', describedBy);
    else this.canvas.removeAttribute('aria-describedby');
    if (this.container !== container) {
      this.resizeObserver?.disconnect();
      this.container = container;
      container.append(this.canvas, this.label);
      this.resizeObserver?.observe(container);
    }
    this.held = false;
    this.refreshTheme();
    this.sizeDirty = true;
    this.applySize();
    this.director?.setSuspended(false);
    this.dirty = true;
    this.startLoop();
  }

  /**
   * The area the canvas sits in is hidden for now (the molecule viewer is shown in its place): stop
   * drawing and hold the simulation exactly where it is. The canvas stays where it is on the page.
   * mount() with the same container carries on.
   */
  hold(): void {
    this.held = true;
    this.stopLoop();
    this.director?.setSuspended(true);
  }

  /** Take the canvas off the page (the part that showed it is gone). The simulation and rendering hold until mount() is called again. */
  unmount(): void {
    this.stopLoop();
    this.resizeObserver?.disconnect();
    this.director?.setSuspended(true);
    this.canvas.remove();
    this.label.remove();
    this.container = null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.unmount();
    this.disposed = true;
    this.unregister?.();
    this.stopSnapshots?.();
    this.stopErrors?.();
    this.themeObserver?.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.interaction?.dispose();
    this.director?.dispose();
    this.ribbon?.dispose();
    this.overlays?.dispose();
    this.sim?.dispose();
    this.renderer?.dispose();
  }

  // ---- theme ------------------------------------------------------------------------

  /** Read the CSS variables again (called by itself when data-theme, class or style of <html> changes). */
  readonly refreshTheme = (): void => {
    const next = readTheme(this.container ?? document.documentElement);
    if (sameTheme(next, this.theme)) return;
    this.theme = next;
    this.applyTheme();
  };

  private applyTheme(): void {
    const t = this.theme;
    this.fog.color.setRGB(t.bg[0], t.bg[1], t.bg[2], SRGBColorSpace);
    this.ribbon?.setTheme(t);
    this.overlays?.setTheme(t);
    this.dirty = true;
  }

  // ---- size and quality -------------------------------------------------------------

  /**
   * The container changed size. Only noted here: giving the canvas a new size clears it, and the browser
   * calls this AFTER the frame's drawing and before it paints, so doing it now would show an empty
   * canvas for as long as the size keeps changing (a column being dragged wider). The new size is
   * applied at the start of the next frame, right before that frame is drawn.
   */
  private readonly onResize = (): void => {
    this.sizeDirty = true;
    this.dirty = true;
  };

  /** Give the canvas the container's size and the screen's pixel density. Returns true if either changed. */
  private applySize(): boolean {
    this.sizeDirty = false;
    const c = this.container;
    if (!c || !this.renderer) return false;
    const width = Math.max(1, Math.floor(c.clientWidth));
    const height = Math.max(1, Math.floor(c.clientHeight));
    this.density = window.devicePixelRatio || 1;
    const ratio = Math.min(this.density, this.governor.current.maxPixelRatio);
    if (width === this.width && height === this.height && ratio === this.pixelRatio) return false;
    this.width = width;
    this.height = height;
    this.pixelRatio = ratio;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.interaction?.resize(width, height);
    this.viewFrame.setLongAxis(width >= height ? 'x' : 'y');
    this.dirty = true;
    return true;
  }

  private applyPerfLevel(): void {
    const level = this.governor.current;
    this.stats.perfLevel = this.governor.level;
    this.sim?.setTickBudget(level.tickBudgetMs);
    this.sim?.setSnapshotRate(level.snapshotHz);
    this.onResize();
  }

  // ---- store commands ---------------------------------------------------------------

  private readonly commands: ProteinCommands = {
    setHeat: (heat) => this.director?.setHeat(heat),
    unfold: () => this.director?.unfold(),
    refold: () => this.director?.refold(),
    togglePause: () => this.director?.togglePause(),
    resetView: () => {
      this.interaction?.resetView();
      // Asking for the view back is input like any other: the idle unfold waits.
      this.director?.onActivity();
    },
    chooseProtein: (id) => {
      this.endPull();
      this.director?.chooseProtein(id);
    },
    startChallenge: () => this.director?.startChallenge(),
    stopChallenge: () => this.director?.stopChallenge(),
    playFolding: () => this.director?.playFolding(),
    loadCustom: (model) => {
      if (!this.director) return Promise.resolve(false);
      this.endPull();
      return this.director.loadCustom(model);
    },
  };

  // ---- simulation -> stage ----------------------------------------------------------

  private readonly onModelLoaded = (model: LoadedModel): void => {
    const n = model.n;
    this.model = model;
    this.latest = null;
    this.frameReady = false;
    this.endPull();
    this.setHovered(-1);
    this.refreshLabel();
    this.buffer.resize(n);
    this.frame.n = n;
    this.frame.positions = new Float32Array(3 * n);
    this.frame.nativeness = new Float32Array(n);
    this.frame.highlight = new Float32Array(n);
    this.frame.contactBits = new Uint8Array((model.nContacts + 7) >> 3);
    this.frame.q = 0;
    this.viewFrame.setModel(model.native, n, model.ss);
    // The native structure's smallest spread (its third principal axis): the fit never works with less.
    const axes = new Float64Array(9);
    const centre = [0, 0, 0];
    principalAxes(model.native, n, axes);
    centroid(model.native, n, centre);
    let thin = 0;
    for (let i = 0; i < 3 * n; i += 3) {
      const d = (model.native[i] - centre[0]) * axes[6] + (model.native[i + 1] - centre[1]) * axes[7] + (model.native[i + 2] - centre[2]) * axes[8];
      thin += d * d;
    }
    const spread = Math.sqrt(thin / n);
    this.minSpread = FIT_MIN_NATIVE * (Number.isFinite(spread) && spread > 1 ? spread : 3);
    this.pullRange = pullRange(n);
    this.contentRadius = 0;
    this.ribbon?.setModel(model);
    if (this.ribbon) this.ribbon.object.visible = true;
    if (this.overlays) this.overlays.object.visible = true;
    this.frame.halfWidth = this.ribbon ? this.ribbon.halfWidth : new Float32Array(n);
    this.frame.drawn = this.ribbon ? this.ribbon.drawn : new Float32Array(3 * n);
    this.overlays?.setModel(model);
    clearQHistory();
    proteinStore.setState({ q: 0, rmsd: 0 });
    this.lastReadoutAt = -Infinity;
    this.lastHistoryAt = -Infinity;
    this.dirty = true;
  };

  private readonly onSnapshot = (s: Snapshot): void => {
    const model = this.model;
    if (!model || s.modelId !== model.id || s.n !== model.n) return;
    if (this.director && !this.director.shows(s)) return;
    const previous = this.latest;
    const fresh = previous === null || s.stepsSinceReset < previous.stepsSinceReset || s.hardResets !== previous.hardResets;
    const now = performance.now();
    this.viewFrame.originFor(s.positions, s.n, this.scratchOrigin);
    // The snapshot's own rotation takes the chain's tumbling out before it is blended with the previous one.
    this.viewFrame.track(s.rotation, s.q, fresh);
    if (!this.buffer.push(s, this.scratchOrigin, now, fresh, this.viewFrame.bufferRotation)) {
      this.stats.refusedSnapshots = this.buffer.refused;
      return;
    }
    this.latest = s;
    if (previous === null) this.viewFrame.snap(s.q);
    // A stretched new chain is laid along the long side of the canvas at once (does nothing to a compact one).
    if (fresh) this.viewFrame.layOutNow(this.buffer.positions);
    if (fresh) this.pendingDiscontinuity = true;
    if (this.pull.index >= 0) {
      const o = this.scratchOrigin;
      // Pulled as far as the engine will follow: let go (the interaction code ends the pull through pullEnd).
      if (o[0] * o[0] + o[1] * o[1] + o[2] * o[2] > this.pullRange * this.pullRange) this.interaction?.releasePull();
      // The chain's centre has moved: the spring's free end, a point on screen, is somewhere else in the engine frame.
      // (Not in a game on a long chain, where the end is an anchor that stays put in the simulation: Director.pullFollows.)
      else if (this.director?.pullFollows !== false) this.sendPull();
    }
    if (s.contactBits.length === this.frame.contactBits.length) this.frame.contactBits.set(s.contactBits);
    this.frame.q = Number.isFinite(s.q) ? s.q : 0;
    this.director?.onSnapshot(s);

    if (now - this.lastReadoutAt >= READOUT_MS && Number.isFinite(s.q) && Number.isFinite(s.rmsd)) {
      this.lastReadoutAt = now;
      proteinStore.setState({ q: s.q, rmsd: s.rmsd });
    }
    if (now - this.lastHistoryAt >= HISTORY_MS && s.running) {
      this.lastHistoryAt = now;
      pushQSample(s.q);
    }
  };

  private readonly onSimError = (message: string): void => {
    // A failed load is reported by the director; anything else from the worker is kept for the developer.
    console.warn(`[fold] ${message}`);
  };

  // ---- interaction -> stage ---------------------------------------------------------

  private readonly interactionHost: InteractionHost = (() => {
    const stage = this;
    return {
      get element(): HTMLCanvasElement {
        return stage.canvas;
      },
      get camera(): PerspectiveCamera {
        return stage.camera;
      },
      currentFrame: () => (stage.frameReady ? stage.frame : null),
      pullStart: (index: number) => stage.startPull(index),
      pullMove: (x: number, y: number, z: number, px: number, py: number, pz: number) => stage.movePull(x, y, z, px, py, pz),
      pullEnd: () => stage.endPull(),
      hover: (index: number) => stage.setHovered(index),
      activity: () => stage.director?.onActivity(),
      invalidate: () => {
        stage.dirty = true;
      },
    };
  })();

  private startPull(index: number): void {
    if (!this.frameReady || index < 0 || index >= this.frame.n) return;
    this.pull.index = index;
    const p = this.frame.positions;
    for (let k = 0; k < 3; k++) {
      this.pull.target[k] = p[3 * index + k];
      this.pull.pointer[k] = p[3 * index + k];
    }
    // From here until the release the view does not turn: the chain is seen turning when the pull turns it.
    this.viewFrame.hold(true);
    this.director?.onPullStart(index);
    if (this.director) this.sim?.setFriction(this.director.pullFriction);
    this.sendPull();
    this.refreshLabel();
    this.dirty = true;
  }

  private movePull(x: number, y: number, z: number, px: number, py: number, pz: number): void {
    if (this.pull.index < 0 || !Number.isFinite(x + y + z + px + py + pz)) return;
    this.pull.target[0] = x;
    this.pull.target[1] = y;
    this.pull.target[2] = z;
    this.pull.pointer[0] = px;
    this.pull.pointer[1] = py;
    this.pull.pointer[2] = pz;
    this.sendPull();
    this.dirty = true;
  }

  private sendPull(): void {
    const t = this.pull.target;
    const e = this.scratchEngine;
    viewToEngine(this.viewFrame.transform, t[0], t[1], t[2], e);
    this.sim?.pull(this.pull.index, e[0], e[1], e[2], this.director?.pullStiffness);
  }

  private endPull(): void {
    if (this.pull.index < 0) return;
    this.pull.index = -1;
    this.viewFrame.hold(false);
    this.sim?.release();
    if (this.model) this.sim?.setFriction(this.model.calibration.friction);
    this.director?.onPullEnd();
    this.refreshLabel();
    this.dirty = true;
  }

  private setHovered(index: number): void {
    if (index === this.hovered) return;
    this.hovered = index;
    const model = this.model;
    if (index >= 0 && model && index < model.n) {
      proteinStore.setState({ hovered: { index, name: model.sequence[index], number: model.resSeq[index] } });
    } else {
      proteinStore.setState({ hovered: null });
    }
    this.refreshLabel();
    this.dirty = true;
  }

  /** The label names the residue that is being pulled, or else the one under the pointer. */
  private refreshLabel(): void {
    const model = this.model;
    let index = this.pull.index >= 0 ? this.pull.index : this.hovered;
    if (!model || index >= model.n) index = -1;
    if (index === this.labelled) return;
    this.labelled = index;
    if (index >= 0 && model) {
      this.label.textContent = this.options.residueLabel(model.sequence[index], model.resSeq[index]);
      this.label.classList.add(LABEL_SHOWN_CLASS);
      // Placed again on the next frame, wherever it was.
      this.labelX = NaN;
    } else {
      this.label.classList.remove(LABEL_SHOWN_CLASS);
    }
  }

  // ---- frame loop -------------------------------------------------------------------

  private readonly onVisibility = (): void => {
    if (document.hidden) this.stopLoop();
    else if (this.container) this.startLoop();
    // (startLoop() does nothing while the stage is held.)
  };

  private readonly onContextLost = (event: Event): void => {
    event.preventDefault();
    this.contextLost = true;
  };

  private readonly onContextRestored = (): void => {
    this.contextLost = false;
    this.dirty = true;
  };

  private startLoop(): void {
    if (this.running || this.held || this.disposed || !this.renderer || !this.container || document.hidden) return;
    this.running = true;
    this.lastFrameAt = NaN;
    this.governor.reset();
    this.sizeDirty = true;
    this.raf = requestAnimationFrame(this.tick);
  }

  private stopLoop(): void {
    this.running = false;
    if (this.raf !== 0) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private readonly tick = (now: number): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.tick);
    const interval = Number.isNaN(this.lastFrameAt) ? 1000 / 60 : now - this.lastFrameAt;
    this.lastFrameAt = now;
    if (this.governor.frame(interval)) this.applyPerfLevel();
    if (this.contextLost) return;
    // A new size clears the canvas: it is given here, in the same frame that draws into it again.
    // A window moved to a screen with another pixel density, or a zoomed page, changes no size and (in some
    // browsers) sends no event: one number is compared each frame instead.
    if (this.sizeDirty || (window.devicePixelRatio || 1) !== this.density) this.applySize();
    const started = performance.now();
    if (this.draw(started, Math.min(Math.max(interval, 0), 100) / 1000)) {
      const cost = performance.now() - started;
      const stats = this.stats;
      stats.frames++;
      stats.cpuMs = stats.frames === 1 ? cost : stats.cpuMs + 0.05 * (cost - stats.cpuMs);
      // The very first frames compile shaders; they are not what a frame costs.
      if (stats.frames > 10 && cost > stats.cpuMsMax) stats.cpuMsMax = cost;
    } else {
      this.stats.skipped++;
    }
  };

  /** One frame. Returns false if nothing had changed and nothing was drawn. */
  private draw(now: number, dt: number): boolean {
    const renderer = this.renderer;
    const interaction = this.interaction;
    if (!renderer || !interaction) return false;
    const frame = this.frame;
    const buffer = this.buffer;
    const latest = this.latest;
    const n = frame.n;
    const live = latest !== null && buffer.hasData && n > 0;

    let changed = this.dirty;
    this.dirty = false;

    // 1. The chain: blend the two latest snapshots and turn them into the VIEW frame.
    if (live) {
      if (buffer.version !== this.drawnVersion || !buffer.settled) changed = true;
      this.drawnVersion = buffer.version;
      buffer.sample(now);
      if (this.viewFrame.update(dt, frame.q, buffer.positions) > 1e-5) changed = true;

      // Highlights ease towards 1 at the hovered / pulled residue and 0 elsewhere.
      const hi = frame.highlight;
      const ease = 1 - Math.exp(-dt / HIGHLIGHT_SECONDS);
      const marked = this.pull.index >= 0 ? this.pull.index : this.hovered;
      for (let i = 0; i < n; i++) {
        const target = i === marked ? 1 : 0;
        const d = target - hi[i];
        if (d > 0.004 || d < -0.004) {
          hi[i] += d * ease;
          changed = true;
        } else {
          hi[i] = target;
        }
      }

      if (changed) {
        rotateCentred(this.viewFrame.viewRotation, buffer.positions, n, frame.positions);
        frame.nativeness.set(buffer.nativeness);
        frame.dt = dt;
        frame.time = now;
        frame.discontinuity = this.pendingDiscontinuity;
        this.pendingDiscontinuity = false;
        this.frameReady = true;

        // Not while a residue is pulled: the camera must hold still under the visitor's hand,
        // or the point under the cursor would slide away from where the spring was anchored.
        if (this.pull.index < 0) {
          const radius = this.fitRadius();
          if (Number.isFinite(radius) && radius > 0) this.contentRadius = radius;
        }
      }
    }

    // 2. The camera, the pull target and the hovered residue, for the chain as it is in this frame.
    const chainChanged = changed;
    if (interaction.update(dt, this.contentRadius)) changed = true;
    if (this.dirty) changed = true;
    this.dirty = false;
    if (!changed) return false;

    // 3. The ribbon follows the chain; the lines also follow the spring's free end.
    if (live && this.frameReady) {
      if (chainChanged) this.ribbon?.update(frame);
      this.overlays?.update(frame, this.pull, this.director ? this.director.guides : NO_GUIDES);
    }

    const distance = this.camera.position.length();
    this.fog.near = distance - 0.5 * this.fogRadius;
    this.fog.far = distance + 3.5 * this.fogRadius + 1;
    this.placeLabel();
    renderer.render(this.scene, this.camera);
    return true;
  }

  /**
   * How much room the chain needs, as the radius the camera is asked to fit (see Interaction.update).
   * The chain's spread is measured along the three axes of the VIEW frame, in which the folded protein
   * has a fixed pose and a stretched chain lies along the long side of the canvas: the largest spread
   * is fitted to the long side and the second to the short side. So a long molecule standing upright
   * on a phone is fitted to the height, not to a ball around it, and turning the view by hand does
   * not change the zoom.
   */
  private fitRadius(): number {
    const p = this.frame.positions;
    const n = this.frame.n;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (let i = 0; i < 3 * n; i += 3) {
      sx += p[i] * p[i];
      sy += p[i + 1] * p[i + 1];
      sz += p[i + 2] * p[i + 2];
    }
    // Depth cue (fog): by the chain's radius of gyration.
    const rg = Math.sqrt((sx + sy + sz) / n);
    if (Number.isFinite(rg)) this.fogRadius = FOG_RG * rg;
    const largest = sx > sy ? (sx > sz ? sx : sz) : sy > sz ? sy : sz;
    const smallest = sx < sy ? (sx < sz ? sx : sz) : sy < sz ? sy : sz;
    const min = this.minSpread;
    const long = FIT_SPREAD * Math.max(Math.sqrt(largest / n), min);
    const short = FIT_SPREAD * Math.max(Math.sqrt((sx + sy + sz - largest - smallest) / n), min);
    const aspect = this.camera.aspect;
    const tanV = Math.tan((this.camera.fov * Math.PI) / 360);
    const tanH = tanV * aspect;
    const wide = aspect >= 1;
    // A wide canvas has the columns' text beside it and looks crowded sooner than a phone's tall one.
    const t = (aspect - FIT_TALL_ASPECT) / (FIT_WIDE_ASPECT - FIT_TALL_ASPECT);
    const fill = FIT_FILL_TALL + (FIT_FILL_WIDE - FIT_FILL_TALL) * (t < 0 ? 0 : t > 1 ? 1 : t);
    const distance = Math.max((wide ? long : short) / tanH, (wide ? short : long) / tanV) / fill;
    // The interaction code turns a radius into a distance with radius / sin(narrower half angle): undo that.
    const narrow = Math.atan(tanH < tanV ? tanH : tanV);
    return distance * Math.sin(narrow);
  }

  /** Keep the residue label next to its residue. */
  private placeLabel(): void {
    const index = this.labelled;
    if (index < 0 || !this.frameReady || index >= this.frame.n) return;
    const p = this.frame.positions;
    const v = this.scratchVector.set(p[3 * index], p[3 * index + 1], p[3 * index + 2]).project(this.camera);
    const x = (v.x * 0.5 + 0.5) * this.width;
    const y = (-v.y * 0.5 + 0.5) * this.height;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    // The label sits to the right of its residue; to the left near the right edge, and, during a pull, on the
    // side away from the hand, so that it never covers the spring.
    let left = x > this.width - LABEL_ROOM;
    if (this.pull.index === index) {
      const hand = this.pull.pointer;
      const hx = (v.set(hand[0], hand[1], hand[2]).project(this.camera).x * 0.5 + 0.5) * this.width;
      if (Number.isFinite(hx) && Math.abs(hx - x) > 1) left = hx > x;
    }
    if (left !== this.labelLeft) {
      this.labelLeft = left;
      this.label.classList.toggle(LABEL_LEFT_CLASS, left);
    }
    // Only touch the page when the label really moves (a whole pixel).
    const lx = Math.round(x);
    const ly = Math.round(y);
    if (lx === this.labelX && ly === this.labelY) return;
    this.labelX = lx;
    this.labelY = ly;
    this.label.style.transform = `translate(${lx}px, ${ly}px)`;
  }
}

const NO_GUIDES = { contacts: new Uint16Array(0), count: 0 };
