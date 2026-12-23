/**
 * MoleculeViewer: the molecule viewer of View mode, on top of Mol* (molstar).
 * Farrel: you do not need to open this folder.
 *
 * THIS IS THE ONLY FILE ON THE SITE THAT IMPORTS MOL*. It is about 0.85 MB
 * (compressed) of code, so it is never imported directly: the one way in is
 * `loadEngine()` in ../loadEngine.ts, which fetches it when View mode is first
 * opened. Everything else in src/viewer/ only uses the *types* from here.
 *
 * What it does with Mol*:
 *  - A "headless" plugin: no Mol* panels, buttons or stylesheet, only its
 *    canvas. The site draws its own controls and calls the methods below.
 *  - Mol* puts its own <canvas> into the host element and takes it out again
 *    in dispose(), so mounting twice (React StrictMode) is safe.
 *  - The deposited coordinates of the first model are shown (not a generated
 *    biological assembly), which is also what "Fold this one" would fold.
 *  - Chains (protein, DNA, RNA) are drawn in the chosen style; ligands, ions
 *    and sugars as balls and sticks; water is not drawn.
 *  - Clicking does nothing (Mol*'s select and focus behaviours are left out):
 *    drag turns, wheel or pinch zooms, right-drag or two fingers move.
 *  - Mol*'s own keyboard shortcuts are all switched off (W A S D to fly, I to
 *    spin, T to reset, Ctrl+Space to capture the mouse pointer...). They acted
 *    on plain letter keys whenever the pointer was over the canvas, behind the
 *    back of the site's own controls. The keyboard goes through nudge().
 *
 *  - The camera only moves when the visitor moves it, on load and on "reset
 *    view": Mol*'s own re-fitting is switched off, because it threw away the
 *    visitor's zoom whenever the drawing style changed.
 *  - A structure is first shown lying along its longest side (standing up on
 *    an upright canvas such as a phone), so the same entry always starts the
 *    same way.
 *  - It is fitted so that it stays clear of the text in the top left corner
 *    (setCoveredCorner, ../fit.ts), and fitted again when the 3D area changes
 *    size, as long as the visitor has not zoomed or moved it themselves.
 *  - Two fingers zoom by exactly as much as they move apart (../pinch.ts);
 *    Mol*'s own pinch zoom is switched off.
 *  - Every colour of the picture comes from the site's theme: the background,
 *    the highlight, and the colours of chains, of helices and strands and of
 *    the B-factor scale (setPalette; worked out in ../colour.ts). None is set
 *    here. The one exception is chemistry's own code for atoms drawn one by
 *    one (oxygen red, nitrogen blue); carbon takes the chain's colour.
 *
 * Every method that changes what is drawn returns a promise and they run one
 * after another, in the order they were called. Nothing is drawn while one of
 * them is working (see enqueue()).
 */
import { Camera } from 'molstar/lib/mol-canvas3d/camera';
import { DefaultTrackballBindings } from 'molstar/lib/mol-canvas3d/controls/trackball';
import { PluginBehaviors } from 'molstar/lib/mol-plugin/behavior';
import { PluginConfig } from 'molstar/lib/mol-plugin/config';
import { PluginContext } from 'molstar/lib/mol-plugin/context';
import type { PluginSpec } from 'molstar/lib/mol-plugin/spec';
import { createStructureRepresentationParams } from 'molstar/lib/mol-plugin-state/helpers/structure-representation-params';
import { ROTATION_MATRICES, changeCameraRotation, structureLayingTransform } from 'molstar/lib/mol-plugin-state/manager/focus-camera/orient-axes';
import { SecondaryStructureColors } from 'molstar/lib/mol-theme/color/secondary-structure';
import type { PluginStateObject } from 'molstar/lib/mol-plugin-state/objects';
import { Structure, StructureElement, StructureProperties, Unit } from 'molstar/lib/mol-model/structure';
import type { StateObjectRef, StateObjectSelector } from 'molstar/lib/mol-state';
import { Mat3, Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { Binding } from 'molstar/lib/mol-util/binding';
import { Color } from 'molstar/lib/mol-util/color';
import { samePalette } from '../colour';
import type { StructurePalette } from '../colour';
import { pullBackFor, pullBackForPoints, refitChoice } from '../fit';
import type { FittedView, Size } from '../fit';
import { pinchDistanceFactor } from '../pinch';
import type { Colouring, Detail, HoveredAtom, Representation, StructureFacts } from '../types';

/** Thrown by MoleculeViewer.create() when the browser cannot give a WebGL canvas. */
export class NoWebglError extends Error {
  constructor() {
    super('WebGL is not available.');
    this.name = 'NoWebglError';
  }
}

/** Thrown by load() when Mol* cannot read the text as a structure. */
export class UnreadableStructureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnreadableStructureError';
  }
}

export interface MoleculeViewerOptions {
  /** Canvas background, 0xRRGGBB. Default white. */
  background?: number;
  /** Colour of the residue under the pointer, 0xRRGGBB. Default: Mol*'s own. */
  highlight?: number;
  /**
   * The colours the structure is drawn in (see ../colour.ts, structurePalette).
   * Default: Mol*'s own colours, which have nothing to do with the site's.
   */
  palette?: StructurePalette;
  /** True for people who asked their device for less motion: the camera jumps instead of gliding. */
  reducedMotion?: boolean;
  /** Called when the pointer moves onto another residue, or off the molecule (null). */
  onHover?: (atom: HoveredAtom | null) => void;
}

export interface LoadOptions {
  /**
   * A structure with more atoms than this is drawn simplified (see Detail in
   * ../types.ts). Default: never. The result's facts.detail says which it was.
   */
  simplifyAbove?: number;
  representation?: Representation;
  colouring?: Colouring;
  /** Stop as soon as possible (a newer load has been asked for). load() then rejects with an AbortError. */
  signal?: AbortSignal;
}

type ReprRef = StateObjectSelector<PluginStateObject.Molecule.Structure.Representation3D>;
type DataRef = StateObjectRef<PluginStateObject.Data.String | PluginStateObject.Data.Binary>;

const MOLSTAR_REPRESENTATION = { cartoon: 'cartoon', surface: 'molecular-surface', 'ball-and-stick': 'ball-and-stick' } as const;
const MOLSTAR_COLOUR = { chain: 'chain-id', 'secondary-structure': 'secondary-structure', 'b-factor': 'uncertainty' } as const;

/** Parts of a structure that are not chains and are drawn as balls and sticks. */
const HETERO_COMPONENTS = ['ligand', 'ion', 'branched', 'lipid'] as const;

/** One turn in this many seconds when "spin" is on. */
const SPIN_SECONDS_PER_TURN = 14;
/** How long the camera takes to glide back on "reset view", ms (0 with reduced motion). */
const RESET_MS = 300;
/** Phones have 3 screen pixels per CSS pixel; drawing more than 2 costs battery and shows no difference. */
const MAX_PIXEL_RATIO = 2;
/** At most this many atoms are looked at when a structure is fitted beside the text in the corner (see ../fit.ts). */
const FIT_SAMPLES = 6000;
/** How far a drawing reaches beyond the centre of an atom (the width of a cartoon's ribbon, the skin of a surface), Å. */
const DRAWING_MARGIN = 3;
/** How strongly the residue under the pointer is tinted with the accent colour (0 to 1). */
const HIGHLIGHT_STRENGTH = 0.6;

/** The site's chain colours in the form Mol* takes a list of colours in. */
function chainList(palette: StructurePalette) {
  return { name: 'colors' as const, params: { list: { kind: 'set' as const, colors: palette.chains.map((rgb) => Color(rgb)) } } };
}

/** Atoms drawn one by one: carbon in its chain's colour (the other elements keep chemistry's usual colours). */
function carbonByChain(palette: StructurePalette) {
  return { name: 'chain-id' as const, params: { asymId: 'auth' as const, palette: chainList(palette) } };
}

/**
 * "By B-factor": the site's scale from still to mobile. Mol* reads the list of this colouring from the
 * high end down (its own list runs red-white-blue and it paints the most mobile parts red), so the
 * list is handed over turned round: the stillest parts get the first colour of the palette's scale.
 */
function scaleList(palette: StructurePalette) {
  return { kind: 'interpolate' as const, colors: [...palette.scale].reverse().map((rgb) => Color(rgb)) };
}

function abortError(): Error {
  return new DOMException('The load was cancelled.', 'AbortError');
}

export class MoleculeViewer {
  private readonly plugin: PluginContext;
  private readonly options: MoleculeViewerOptions;
  private structure: Structure | null = null;
  private mainReprs: ReprRef[] = [];
  private heteroReprs: ReprRef[] = [];
  private representation: Representation = 'cartoon';
  private colouring: Colouring = 'chain';
  private detail: Detail = 'full';
  private bFactorDomain: [number, number] = [0, 100];
  /** The direction that lays the structure along its longest side; "reset view" comes back to it (see homeRotation). */
  private lying: Mat3 = Mat3.identity();
  /** The colours the structure is drawn in; null = Mol*'s own. */
  private palette: StructurePalette | null;
  /** Where a sample of the structure's atoms is (x, y, z of each, Å), to fit it beside the text in the corner. */
  private outline: Float32Array = new Float32Array(0);
  /** The part of the top left corner that text lies over, CSS px (see setCoveredCorner). */
  private covered: Size = { width: 0, height: 0 };
  /**
   * Where the last fit put the camera: the point it looks at, its distance from it, where it stood, and
   * whether that was the starting direction (`home`; false once the visitor has turned the structure).
   * null until a structure has been fitted.
   */
  private fitted: FittedView | null = null;
  private readonly host: HTMLElement;
  private spinning = false;
  private pausedByCaller = false;
  /** How many pieces of queued work are running (0 or 1): drawing waits for them. */
  private busy = 0;
  private disposed = false;
  /** The methods that redraw run one after another through this chain. */
  private queue: Promise<unknown> = Promise.resolve();
  private readonly cleanups: (() => void)[] = [];

  private constructor(plugin: PluginContext, host: HTMLElement, options: MoleculeViewerOptions) {
    this.plugin = plugin;
    this.host = host;
    this.options = options;
    this.palette = options.palette ?? null;
  }

  /**
   * Makes a viewer inside `host`. The host must have a size and be positioned
   * (position: relative or absolute): Mol* fills it with its own canvas.
   * Rejects with a NoWebglError if the browser has no WebGL.
   */
  static async create(host: HTMLElement, options: MoleculeViewerOptions = {}): Promise<MoleculeViewer> {
    const ratio = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
    const spec: PluginSpec = {
      // No actions and no animations: they belong to Mol*'s own panels, which are not used.
      actions: [],
      animations: [],
      behaviors: [
        // The residue under the pointer lights up, and the camera follows mouse and touch. Nothing else.
        { transformer: PluginBehaviors.Representation.HighlightLoci, defaultParams: {} },
        { transformer: PluginBehaviors.CustomProps.SecondaryStructure, defaultParams: {} },
      ],
      config: [
        [PluginConfig.VolumeStreaming.Enabled, false],
        // Without this, computers that draw WebGL in software (some office PCs, virtual machines) get no viewer at all.
        [PluginConfig.General.AllowMajorPerformanceCaveat, true],
        [PluginConfig.General.PixelScale, Math.min(1, MAX_PIXEL_RATIO / ratio)],
      ],
      canvas3d: {
        renderer: {
          backgroundColor: Color(options.background ?? 0xffffff),
          ...(options.highlight === undefined ? {} : { highlightColor: Color(options.highlight) }),
          // How strongly the residue under the pointer is tinted. Mol*'s 0.3 hardly shows on a chain whose own colour is close to the accent.
          highlightStrength: HIGHLIGHT_STRENGTH,
        },
        // The outline around the residue under the pointer: the site's accent too (Mol*'s own is pink).
        ...(options.highlight === undefined ? {} : { marking: { highlightEdgeColor: Color(options.highlight) } }),
        // manualReset: Mol* would otherwise re-fit the camera by itself when the drawing style changes, and throw
        // away the visitor's zoom. Here the camera only moves on load, on "reset view" and when the visitor moves it.
        camera: { helper: { axes: { name: 'off', params: {} } }, manualReset: true },
      },
    };
    // Asked here, because Mol* reports a missing WebGL as an uncaught error on the page.
    if (!webglAvailable()) throw new NoWebglError();
    const plugin = new PluginContext(spec);
    await plugin.init();
    const mounted = await plugin.mountAsync(host);
    if (!mounted || !plugin.canvas3d) {
      plugin.dispose();
      throw new NoWebglError();
    }
    plugin.canvas3d.setAttribs({ trackball: { bindings: pointerOnlyBindings() } });
    // Two fingers: Mol*'s own pinch zoom is switched off (a factor of 0) and done in listen() instead, so
    // that the picture grows exactly as much as the fingers move apart. Mol*'s sum (camera distance *=
    // 1 + zoomSpeed * gestureScaleFactor * change of the fingers' distance ratio) is far too fast at its
    // default factor, and at no factor does a pinch out and back end where it began (see ../pinch.ts).
    // Moving the structure with two fingers stays Mol*'s.
    plugin.canvas3d.setProps({ trackball: { gestureScaleFactor: 0 } });
    const viewer = new MoleculeViewer(plugin, host, options);
    viewer.listen();
    return viewer;
  }

  private listen(): void {
    const { plugin } = this;
    // Report the residue under the pointer.
    let last = '';
    const hover = plugin.behaviors.interaction.hover.subscribe((event) => {
      if (!this.options.onHover) return;
      const loci = event.current.loci;
      let atom: HoveredAtom | null = null;
      if (StructureElement.Loci.is(loci)) {
        const location = StructureElement.Loci.getFirstLocation(loci);
        if (location) {
          atom = {
            residue: StructureProperties.atom.auth_comp_id(location),
            number: `${StructureProperties.residue.auth_seq_id(location)}${StructureProperties.residue.pdbx_PDB_ins_code(location)}`,
            chain: StructureProperties.chain.auth_asym_id(location),
          };
        }
      }
      const key = atom ? `${atom.chain}|${atom.number}|${atom.residue}` : '';
      if (key === last) return;
      last = key;
      this.options.onHover(atom);
    });
    this.cleanups.push(() => hover.unsubscribe());

    const canvas = plugin.canvas3d;
    if (canvas) {
      // Two fingers moving apart or together: zoom by exactly that much.
      const pinch = canvas.input.pinch.subscribe((event) => {
        if (!event.isStart) this.zoomBy(pinchDistanceFactor(event.fraction, event.fractionDelta));
      });
      // The 3D area changed size (a column was dragged, the window resized, a phone turned): fit again.
      const resized = canvas.resized.subscribe(() => this.refit());
      this.cleanups.push(() => pinch.unsubscribe(), () => resized.unsubscribe());
    }

    // A tab in the background draws nothing.
    if (typeof document !== 'undefined') {
      const onVisibility = (): void => this.applyPause();
      document.addEventListener('visibilitychange', onVisibility);
      this.cleanups.push(() => document.removeEventListener('visibilitychange', onVisibility));
    }
  }

  /**
   * Run `work` after everything asked for before it has finished. A failure
   * does not block what comes next.
   *
   * Nothing is drawn while `work` runs. Mol* does long calculations (a
   * surface) in small steps and lets the browser draw a frame between steps;
   * where a frame is slow (a phone, a computer without a graphics card) and
   * the molecule is spinning, those frames took 60 times longer than the
   * calculation itself (measured: 65 s instead of 1 s).
   */
  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const quiet = async (): Promise<T> => {
      this.busy++;
      this.applyPause();
      try {
        return await work();
      } finally {
        this.busy--;
        this.applyPause();
      }
    };
    const run = this.queue.then(quiet, quiet);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /* ------------------------------------------------------------ loading */

  /**
   * Shows a structure from the text of its mmCIF file, replacing what was
   * shown. Rejects with an UnreadableStructureError if Mol* cannot read the
   * text, or an AbortError if `signal` fired; the canvas is then empty.
   */
  load(cifText: string, id: string, options: LoadOptions = {}): Promise<StructureFacts> {
    return this.enqueue(async () => {
      const { plugin } = this;
      const { signal } = options;
      const check = (): void => {
        if (this.disposed || signal?.aborted) throw abortError();
      };
      check();
      await this.clearNow();
      if (options.representation) this.representation = options.representation;
      if (options.colouring) this.colouring = options.colouring;

      try {
        const b = plugin.builders.structure;
        const mark = plugin.log.entries.size;
        const data: DataRef = await plugin.builders.data.rawData({ data: cifText, label: id }, { state: { isGhost: true } });
        check();
        // Mol*'s builders do not reject when a step fails: they resolve with nothing and write to the log.
        const trajectory = await b.parseTrajectory(data, 'mmcif');
        if (!trajectory?.isOk || !trajectory.data) throw new UnreadableStructureError(this.lastLogError(mark));
        check();
        const model = await b.createModel(trajectory);
        // 'model' = the coordinates as deposited. (Mol*'s default would build biological assembly 1.)
        const structureRef = await b.createStructure(model, { name: 'model', params: {} });
        const structure = structureRef?.data;
        if (!structure || structure.elementCount === 0) throw new UnreadableStructureError(this.lastLogError(mark) || 'The file has no atoms.');
        check();

        this.detail = structure.elementCount > (options.simplifyAbove ?? Infinity) ? 'simplified' : 'full';
        const facts = readFacts(structure, trajectory.data.frameCount, this.detail);
        this.bFactorDomain = bFactorDomain(structure);
        this.structure = structure;
        const polymer = await b.tryCreateComponentStatic(structureRef, 'polymer');
        check();
        if (polymer) {
          this.mainReprs.push(await b.representation.addRepresentation(polymer, this.mainProps()));
          check();
          if (this.detail === 'full') {
            for (const kind of HETERO_COMPONENTS) {
              const component = await b.tryCreateComponentStatic(structureRef, kind);
              if (component) this.heteroReprs.push(await b.representation.addRepresentation(component, this.heteroProps()));
              check();
            }
          }
        } else {
          // No protein, DNA or RNA chain at all: show whatever there is (except water) as balls and sticks.
          for (const kind of HETERO_COMPONENTS) {
            const component = await b.tryCreateComponentStatic(structureRef, kind);
            if (component) this.heteroReprs.push(await b.representation.addRepresentation(component, this.heteroProps()));
            check();
          }
          if (this.heteroReprs.length === 0) {
            const all = await b.tryCreateComponentStatic(structureRef, 'all');
            if (all) this.heteroReprs.push(await b.representation.addRepresentation(all, this.heteroProps()));
          }
        }
        this.mainReprs = this.mainReprs.filter((r) => r?.isOk);
        this.heteroReprs = this.heteroReprs.filter((r) => r?.isOk);
        if (this.mainReprs.length + this.heteroReprs.length === 0) {
          throw new UnreadableStructureError(this.lastLogError(mark) || 'Nothing in the file could be drawn.');
        }
        this.lying = layingRotation(structure);
        this.outline = sampleAtoms(structure, FIT_SAMPLES);
        this.goHome(0);
        return facts;
      } catch (error) {
        await this.clearNow().catch(() => undefined);
        throw error;
      }
    });
  }

  /** Empties the canvas. */
  clear(): Promise<void> {
    return this.enqueue(() => this.clearNow());
  }

  private async clearNow(): Promise<void> {
    this.structure = null;
    this.fitted = null;
    this.outline = new Float32Array(0);
    this.mainReprs = [];
    this.heteroReprs = [];
    if (!this.disposed) await this.plugin.clear();
  }

  private lastLogError(mark: number): string {
    const entry = this.plugin.log.entries.skip(mark).findLast((e) => e.type === 'error');
    return entry ? String(entry.message).replace(/^Error: /, '') : '';
  }

  /* ------------------------------------------------------- how it looks */

  private mainProps() {
    // A very large structure: a cartoon of the backbone trace only, at Mol*'s coarsest setting.
    const simplified = this.detail === 'simplified';
    const type = simplified ? 'cartoon' : MOLSTAR_REPRESENTATION[this.representation];
    const typeParams = simplified ? { quality: 'lowest' as const, visuals: ['polymer-trace' as const] } : {};
    const palette = this.palette;
    if (this.colouring === 'b-factor') {
      return palette === null
        ? { type, typeParams, color: 'uncertainty' as const, colorParams: { domain: this.bFactorDomain } }
        : { type, typeParams, color: 'uncertainty' as const, colorParams: { domain: this.bFactorDomain, list: scaleList(palette) } };
    }
    // Atoms drawn one by one keep their element colours (oxygen red, nitrogen blue); carbon takes the chain's colour.
    if (this.colouring === 'chain' && this.representation === 'ball-and-stick') {
      return palette === null
        ? { type, typeParams, color: 'element-symbol' as const }
        : { type, typeParams, color: 'element-symbol' as const, colorParams: { carbonColor: carbonByChain(palette) } };
    }
    if (this.colouring === 'secondary-structure' && palette !== null) {
      // Helices in the site's accent; strands and everything else in two greys made from its text colour,
      // chosen in ../colour.ts so that the helices stand out in either theme. (Mol*'s own coil colour is
      // white, which cannot be seen on the white page of the light theme.)
      const { helix, strand, coil, other } = palette;
      const params = {
        ...SecondaryStructureColors,
        alphaHelix: Color(helix),
        threeTenHelix: Color(helix),
        piHelix: Color(helix),
        betaStrand: Color(strand),
        betaTurn: Color(coil),
        bend: Color(coil),
        turn: Color(coil),
        coil: Color(coil),
        dna: Color(other),
        rna: Color(other),
        carbohydrate: Color(other),
      };
      return { type, typeParams, color: 'secondary-structure' as const, colorParams: { colors: { name: 'custom' as const, params } } };
    }
    // "By chain": one colour of the site's palette per chain, in turn.
    if (this.colouring === 'chain' && palette !== null) return { type, typeParams, color: 'chain-id' as const, colorParams: { palette: chainList(palette) } };
    return { type, typeParams, color: MOLSTAR_COLOUR[this.colouring] };
  }

  private heteroProps() {
    // Ligands keep the familiar element colours (carbon takes the chain's colour), except under B-factor colouring.
    const palette = this.palette;
    if (this.colouring === 'b-factor') {
      return palette === null
        ? { type: 'ball-and-stick' as const, color: 'uncertainty' as const, colorParams: { domain: this.bFactorDomain } }
        : { type: 'ball-and-stick' as const, color: 'uncertainty' as const, colorParams: { domain: this.bFactorDomain, list: scaleList(palette) } };
    }
    return palette === null
      ? { type: 'ball-and-stick' as const, color: 'element-symbol' as const }
      : { type: 'ball-and-stick' as const, color: 'element-symbol' as const, colorParams: { carbonColor: carbonByChain(palette) } };
  }

  private async redraw(): Promise<void> {
    const { plugin, structure } = this;
    if (!structure || this.disposed) return;
    const update = plugin.build();
    if (this.mainReprs.length > 0) {
      const params = createStructureRepresentationParams(plugin, structure, this.mainProps());
      for (const ref of this.mainReprs) update.to(ref).update(params);
    }
    if (this.heteroReprs.length > 0) {
      const params = createStructureRepresentationParams(plugin, structure, this.heteroProps());
      for (const ref of this.heteroReprs) update.to(ref).update(params);
    }
    await update.commit();
    this.keepView();
  }

  /**
   * After the drawing changed: leave the camera exactly where the visitor put
   * it, and only tell it how far the drawing now reaches (a surface is a
   * little larger than a cartoon), so that nothing is cut off at the edges.
   */
  private keepView(): void {
    const canvas = this.plugin.canvas3d;
    if (!canvas || this.disposed) return;
    canvas.requestCameraReset({
      durationMs: 0,
      snapshot: (scene, camera) => {
        const now = camera.getSnapshot();
        const { center, radius } = scene.boundingSphereVisible;
        return { ...now, radius: radius + Vec3.distance(now.target, center) };
      },
    });
  }

  /**
   * Cartoon, surface, or ball and stick. Remembered for the next load too.
   * A simplified drawing is always a cartoon: the choice is kept for the next
   * structure, but what is on screen does not change.
   */
  setRepresentation(kind: Representation): Promise<void> {
    return this.enqueue(async () => {
      if (this.representation === kind) return;
      this.representation = kind;
      if (this.detail === 'simplified') return;
      await this.redraw();
    });
  }

  /** Colour by chain, by secondary structure, or by B-factor. Remembered for the next load too. */
  setColouring(kind: Colouring): Promise<void> {
    return this.enqueue(async () => {
      if (this.colouring === kind) return;
      this.colouring = kind;
      await this.redraw();
    });
  }

  /** Turn slowly around the upright axis, or stop. */
  setSpin(on: boolean): void {
    this.spinning = on;
    this.plugin.canvas3d?.setProps({
      trackball: {
        animate: on ? { name: 'spin', params: { speed: 1 / SPIN_SECONDS_PER_TURN, axis: Vec3.create(0, -1, 0) } } : { name: 'off', params: {} },
      },
    });
  }

  /** The whole structure back in the middle, seen from where it started. */
  resetView(): void {
    this.goHome(this.options.reducedMotion ? 0 : RESET_MS);
  }

  private goHome(durationMs: number): void {
    const canvas = this.plugin.canvas3d;
    if (!canvas || this.disposed) return;
    canvas.requestCameraReset({ durationMs, snapshot: (scene, camera) => this.fit(scene, camera, true) });
  }

  /**
   * Where the camera must be for the whole structure to be seen, clear of the text in the corner.
   * `fromHome`: seen from the starting direction; otherwise from the direction the camera has now.
   * Remembers the answer, so that refit() can tell whether the visitor has zoomed or moved since.
   */
  private fit(scene: { boundingSphereVisible: { center: Vec3; radius: number } }, camera: Camera, fromHome: boolean): Camera.Snapshot {
    const { center, radius } = scene.boundingSphereVisible;
    // Mol* fits the camera to what is drawn and keeps the direction it had; for "home", put the starting direction back.
    const whole: Camera.Snapshot = { ...camera.getSnapshot(), ...camera.getFocus(center, radius) };
    const turned = fromHome ? changeCameraRotation(whole, homeRotation(this.lying, this.host)) : whole;
    // Further back where the text in the corner would otherwise lie over the structure (a low area).
    const back = this.pullBack(turned);
    const eye = Vec3.scale(Vec3(), Vec3.sub(Vec3(), turned.position, turned.target), back);
    const position = Vec3.add(Vec3(), turned.target, eye);
    this.fitted = { target: Vec3.clone(turned.target), distance: Vec3.magnitude(eye), position, up: Vec3.clone(turned.up), home: fromHome };
    return { ...turned, position };
  }

  /** How much further back than "the whole ball fits" the camera must be for the text in the corner to stay clear. */
  private pullBack(view: Camera.Snapshot): number {
    const area = { width: this.host.clientWidth, height: this.host.clientHeight };
    if (this.covered.width === 0 || this.covered.height === 0) return 1;
    const { outline } = this;
    if (outline.length === 0 || view.mode !== 'perspective') return pullBackFor(area, this.covered);
    // The atoms as this camera sees them: x to the right, y up, z towards the camera.
    const towards = Vec3.normalize(Vec3(), Vec3.sub(Vec3(), view.position, view.target));
    const right = Vec3.normalize(Vec3(), Vec3.cross(Vec3(), view.up, towards));
    const up = Vec3.cross(Vec3(), towards, right);
    const seen = new Float32Array(outline.length);
    const [tx, ty, tz] = view.target;
    for (let i = 0; i < outline.length; i += 3) {
      const x = outline[i] - tx;
      const y = outline[i + 1] - ty;
      const z = outline[i + 2] - tz;
      seen[i] = x * right[0] + y * right[1] + z * right[2];
      seen[i + 1] = x * up[0] + y * up[1] + z * up[2];
      seen[i + 2] = x * towards[0] + y * towards[1] + z * towards[2];
    }
    const distance = Vec3.distance(view.position, view.target);
    return pullBackForPoints(seen, { ...area, distance, tanHalfFov: Math.tan(view.fov / 2) }, this.covered, DRAWING_MARGIN);
  }

  /**
   * The 3D area, or the text over its corner, changed size. A structure the visitor has zoomed or moved
   * is left exactly as they put it. One that is still as it was fitted is fitted to the new size: from
   * the starting direction if nobody has turned it either (a phone turned on its side lays the structure
   * along the new long side), otherwise from the direction it was turned to.
   */
  private refit(): void {
    const canvas = this.plugin.canvas3d;
    const { fitted } = this;
    if (!canvas || this.disposed || !this.structure || !fitted) return;
    // Out of sight (Fold mode is shown): no size to fit to. It is fitted when it is shown again.
    if (this.host.clientWidth < 2 || this.host.clientHeight < 2) return;
    const choice = refitChoice(fitted, canvas.camera.getSnapshot(), this.spinning);
    if (choice === 'leave') return;
    canvas.requestCameraReset({ durationMs: 0, snapshot: (scene, camera) => this.fit(scene, camera, choice === 'home') });
  }

  /**
   * Text lies over the top left corner of the 3D area, this wide and this tall (CSS px, measured from
   * that corner; 0 and 0 for none). The structure is fitted clear of it. Call again when the text changes.
   */
  setCoveredCorner(width: number, height: number): void {
    const next = { width: Math.max(0, Math.round(width)), height: Math.max(0, Math.round(height)) };
    if (next.width === this.covered.width && next.height === this.covered.height) return;
    this.covered = next;
    this.refit();
  }

  /** Move the camera closer to the point it looks at (below 1) or further away (above 1). */
  private zoomBy(distanceFactor: number): void {
    const canvas = this.plugin.canvas3d;
    if (!canvas || this.disposed || !this.structure || distanceFactor === 1 || !(distanceFactor > 0)) return;
    const snapshot = canvas.camera.getSnapshot();
    const eye = Vec3.scale(Vec3(), Vec3.sub(Vec3(), snapshot.position, snapshot.target), distanceFactor);
    // (Mol*'s own limits on how near and how far the camera may be are applied by its next frame.)
    canvas.camera.setState({ position: Vec3.add(Vec3(), snapshot.target, eye) }, 0);
    canvas.requestDraw();
  }

  /** People can change their motion setting while the page is open. */
  setReducedMotion(reduced: boolean): void {
    this.options.reducedMotion = reduced;
  }

  /**
   * For the keyboard: turn the view by these angles (radians; right and up are
   * positive) and move the camera closer (zoom > 1) or further away (zoom < 1).
   */
  nudge(turnRight: number, turnUp: number, zoom = 1): void {
    const canvas = this.plugin.canvas3d;
    if (!canvas || this.disposed) return;
    const snapshot = canvas.camera.getSnapshot();
    const eye = Vec3.sub(Vec3(), snapshot.position, snapshot.target);
    const up = Vec3.normalize(Vec3(), snapshot.up);
    // Turn right/left: around the camera's up axis. Turn up/down: around its right axis.
    const yaw = rotationAround(up, -turnRight);
    rotate(eye, yaw);
    const right = Vec3.normalize(Vec3(), Vec3.cross(Vec3(), up, eye));
    const pitch = rotationAround(right, -turnUp);
    rotate(eye, pitch);
    rotate(up, pitch);
    if (zoom > 0 && Number.isFinite(zoom)) Vec3.scale(eye, eye, 1 / zoom);
    const position = Vec3.add(Vec3(), snapshot.target, eye);
    canvas.camera.setState({ ...snapshot, position, up }, 0);
    canvas.requestDraw();
  }

  /** Canvas background, 0xRRGGBB. Call again whenever the site's theme changes. */
  setBackground(rgb: number): void {
    this.plugin.canvas3d?.setProps({ renderer: { backgroundColor: Color(rgb) } });
  }

  /**
   * The colours the structure is drawn in (../colour.ts, structurePalette).
   * Call again whenever the site's theme changes; the structure is redrawn if the colours really changed.
   */
  setPalette(palette: StructurePalette): Promise<void> {
    return this.enqueue(async () => {
      if (samePalette(this.palette, palette)) return;
      this.palette = palette;
      await this.redraw();
    });
  }

  /** Colour of the residue under the pointer (its tint and the outline around it), 0xRRGGBB. */
  setHighlight(rgb: number): void {
    this.plugin.canvas3d?.setProps({ renderer: { highlightColor: Color(rgb) }, marking: { highlightEdgeColor: Color(rgb) } });
  }

  /* ---------------------------------------------------------- pictures */

  /** The view as it is now, as a PNG picture with the current background. */
  screenshot(): Promise<Blob> {
    // Queued like the other work: the picture is taken of a view that is not being redrawn at the same time.
    return this.enqueue(async () => {
      const helper = this.plugin.helpers.viewportScreenshot;
      if (!helper || this.disposed) throw new Error('The viewer is not running.');
      const uri = await helper.getImageDataUri();
      const comma = uri.indexOf(',');
      const binary = atob(uri.substring(comma + 1));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return new Blob([bytes], { type: 'image/png' });
    });
  }

  /* ------------------------------------------------------ pause, dispose */

  /**
   * Stop drawing (the viewer is hidden behind Fold mode) or start again.
   * Drawing also stops by itself while the browser tab is in the background.
   */
  setPaused(paused: boolean): void {
    this.pausedByCaller = paused;
    this.applyPause();
  }

  get paused(): boolean {
    return this.pausedByCaller;
  }

  /**
   * Three states, and one frame loop in all of them (Mol*'s own,
   * plugin.animationLoop; canvas3d.animate() would start a second one next to
   * it, and every frame would then be worked out and drawn twice):
   *  - busy (a structure, a style or a picture is being worked out): the loop
   *    runs, because Mol* finishes its work in it, but draws nothing.
   *  - out of sight (Fold mode, or the tab is in the background) and not
   *    busy: the loop is stopped. Nothing runs, not even an empty callback
   *    per frame.
   *  - shown: the loop runs and draws.
   */
  private applyPause(): void {
    const canvas = this.plugin.canvas3d;
    if (!canvas || this.disposed) return;
    const loop = this.plugin.animationLoop;
    const hidden = typeof document !== 'undefined' && document.hidden;
    if (this.busy > 0) {
      // Also when out of sight: work that was started is finished, so it is done when the viewer is shown again.
      if (!loop.isAnimating) loop.start();
      canvas.pause(true);
      return;
    }
    if (this.pausedByCaller || hidden) {
      loop.stop({ noDraw: true });
      return;
    }
    // Starting the loop is the one way to let Mol* draw again without a second loop. It also starts Mol*'s
    // clock again at zero (Mol* does the same after each picture), so a camera glide that is under way
    // ("Reset view" a moment ago) is taken to its end first; on the new clock it would never arrive.
    const glide = canvas.camera.transition;
    if (glide.inTransition) glide.tick(Number.MAX_SAFE_INTEGER);
    glide.tick(0);
    loop.stop();
    loop.start();
    // The host may have changed size while nothing was drawn.
    canvas.requestResize();
    canvas.requestDraw();
  }

  get isSpinning(): boolean {
    return this.spinning;
  }

  /** Takes the canvas out of the host and frees the graphics memory. The viewer cannot be used afterwards. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    this.structure = null;
    this.mainReprs = [];
    this.heteroReprs = [];
    this.plugin.dispose();
  }
}

/* ------------------------------------------------------------------ facts */

function readFacts(structure: Structure, models: number, detail: Detail): StructureFacts {
  const chains = new Map<string, 'protein' | 'nucleic' | 'other'>();
  const ligands = new Map<string, number>();
  let waters = 0;
  let kind: 'polymer' | 'water' | 'other' = 'other';
  let polymerKind: 'protein' | 'nucleic' | 'other' = 'other';
  let chainKey = '';
  const SP = StructureProperties;
  Structure.eachAtomicHierarchyElement(structure, {
    chain: (l) => {
      const type = SP.entity.type(l);
      kind = type === 'polymer' ? 'polymer' : type === 'water' ? 'water' : 'other';
      if (kind !== 'polymer') return;
      const subtype = String(SP.entity.subtype(l));
      polymerKind = subtype.startsWith('polypeptide') ? 'protein' : subtype.includes('nucleotide') ? 'nucleic' : 'other';
      chainKey = SP.chain.label_asym_id(l);
      if (!chains.has(chainKey)) chains.set(chainKey, polymerKind);
    },
    residue: (l) => {
      if (kind === 'water') waters++;
      else if (kind === 'other') {
        const name = SP.atom.label_comp_id(l);
        ligands.set(name, (ligands.get(name) ?? 0) + 1);
      }
    },
  });
  let proteinChains = 0;
  let nucleicChains = 0;
  for (const k of chains.values()) {
    if (k === 'protein') proteinChains++;
    else if (k === 'nucleic') nucleicChains++;
  }
  let ligandCount = 0;
  for (const n of ligands.values()) ligandCount += n;
  const ligandNames = [...ligands.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, 8)
    .map(([name]) => name);
  const domain = bFactorDomain(structure, true);
  return {
    atoms: structure.elementCount,
    chains: chains.size,
    proteinChains,
    nucleicChains,
    residues: structure.polymerResidueCount,
    ligands: ligandCount,
    ligandNames,
    waters,
    models,
    hasBFactors: domain[1] > domain[0],
    detail,
  };
}

/**
 * The range of B-factors to spread the colours over: from the 5th to the 95th
 * percentile, so a few extreme atoms do not flatten the scale. (Mol*'s own
 * default is a fixed 0 to 100, which paints most crystal structures one colour.)
 * With `exact`, the true smallest and largest value (to see whether they differ at all).
 */
function bFactorDomain(structure: Structure, exact = false): [number, number] {
  // At most about 20,000 samples: plenty for percentiles, and quick for a ribosome.
  const stride = Math.max(1, Math.floor(structure.elementCount / 20000));
  const values: number[] = [];
  for (const unit of structure.units) {
    if (!Unit.isAtomic(unit)) continue;
    const b = unit.model.atomicConformation.B_iso_or_equiv;
    if (!b.isDefined) continue;
    const { elements } = unit;
    for (let i = 0; i < elements.length; i += stride) values.push(b.value(elements[i]));
  }
  if (values.length === 0) return exact ? [0, 0] : [0, 100];
  values.sort((x, y) => x - y);
  if (exact) return [values[0], values[values.length - 1]];
  const lo = values[Math.floor(values.length * 0.05)];
  const hi = values[Math.floor(values.length * 0.95)];
  return hi > lo ? [lo, hi] : [lo, lo + 1];
}

/**
 * Where the atoms are: x, y, z of at most `limit` of them, spread evenly through the structure. Water is
 * left out (it is not drawn).
 */
function sampleAtoms(structure: Structure, limit: number): Float32Array {
  const stride = Math.max(1, Math.ceil(structure.elementCount / limit));
  const points: number[] = [];
  const location = StructureElement.Location.create(structure);
  const position = Vec3();
  for (const unit of structure.units) {
    if (!Unit.isAtomic(unit) || unit.elements.length === 0) continue;
    location.unit = unit;
    location.element = unit.elements[0];
    if (StructureProperties.entity.type(location) === 'water') continue;
    const { elements } = unit;
    for (let i = 0; i < elements.length; i += stride) {
      unit.conformation.position(elements[i], position);
      points.push(position[0], position[1], position[2]);
    }
  }
  return Float32Array.from(points);
}

/* ------------------------------------------------------------- bindings */

/** Mol*'s mouse and touch controls for turning, moving and zooming; none of its keyboard or special ones. */
function pointerOnlyBindings(): typeof DefaultTrackballBindings {
  const bindings = { ...DefaultTrackballBindings };
  const keep = new Set<string>(['dragRotate', 'dragRotateZ', 'dragPan', 'dragZoom', 'scrollZoom']);
  for (const name of Object.keys(bindings) as (keyof typeof DefaultTrackballBindings)[]) {
    if (!keep.has(name)) bindings[name] = Binding.Empty;
  }
  return bindings;
}

/* ------------------------------------------------------------------ WebGL */

function webglAvailable(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!gl) return false;
    // Give the test context back straight away: browsers allow only a handful at a time.
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/* -------------------------------------------------------------- rotations */

/**
 * The direction that shows a structure with its longest side across and its
 * second longest side up. This depends only on the structure, so the same
 * entry always starts the same way.
 */
function layingRotation(structure: Structure): Mat3 {
  let rotation: Mat3;
  try {
    rotation = structureLayingTransform([structure]).rotation;
  } catch {
    return Mat3.identity();
  }
  for (let i = 0; i < 9; i++) if (!Number.isFinite(rotation[i])) return Mat3.identity();
  return rotation;
}

/**
 * The direction a structure is first shown from, and comes back to on "reset
 * view": lying along its longest side; on an upright canvas (a phone) turned
 * a quarter, so that the longest side stands up.
 */
function homeRotation(lying: Mat3, host: HTMLElement): Mat3 {
  const upright = host.clientHeight > host.clientWidth * 1.15;
  return upright ? Mat3.mul(Mat3(), ROTATION_MATRICES.rotZ90, lying) : lying;
}

/** A rotation by `angle` radians around the unit vector `axis`, as the nine numbers of a matrix (row by row). */
function rotationAround(axis: Vec3, angle: number): number[] {
  const [x, y, z] = axis;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}

function rotate(v: Vec3, m: number[]): void {
  const x = v[0];
  const y = v[1];
  const z = v[2];
  v[0] = m[0] * x + m[1] * y + m[2] * z;
  v[1] = m[3] * x + m[4] * y + m[5] * z;
  v[2] = m[6] * x + m[7] * y + m[8] * z;
}
