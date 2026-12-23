/**
 * ViewerSession: everything View mode does, in one object without React.
 * Farrel: you do not need to open this folder.
 *
 *   const session = new ViewerSession(hostElement, { onChange: (patch) => store.setState(patch) });
 *   session.show('1UBQ');                    fetch it and draw it
 *   session.setRepresentation('surface');    our own controls call these
 *   session.dispose();                       when the part goes away
 *
 * It fetches the structure file and the viewer's code at the same time, hands
 * the file to Mol*, works out whether the structure could be folded, and
 * reports every change through onChange() as a piece of ViewerSnapshot. A part
 * only has to show that state and call the methods.
 *
 * Things it takes care of so the parts need not:
 *  - A newer show() cancels an older one, wherever that one is (downloading,
 *    waiting for the viewer's code, drawing). Late answers are dropped.
 *  - Nothing blocks the page silently: before any slow step the state says so
 *    (status 'loading' with a phase, or working: true) and the browser gets a
 *    chance to paint that first.
 *  - The canvas background, the highlight colour and the grey of the parts
 *    that are neither helix nor strand follow the site's theme (--bg,
 *    --accent and --muted), live.
 *  - The heavy code is only fetched by the first show(), never before. If it has
 *    not arrived after a while the state says so (`slow`), and the structure is
 *    usable as soon as it is drawn: the question "can it be folded?" is answered
 *    afterwards and never holds the picture back.
 *
 * No Mol* import here (types only), and the code that reads a structure for
 * folding is fetched on first use too, so this file is small and may be
 * imported from anywhere.
 */
import type { FoldableVerdict } from '../simulation/model/foldableMmcif';
import { readViewerColours, structurePalette } from './colour';
import type { MoleculeViewer } from './engine/MoleculeViewer';
import { fetchStructure, isAbortError } from './fetchStructure';
import type { FetchStructureResult } from './fetchStructure';
import { FOLD_CHECK_SLOW_MS, VIEWER_CODE_SLOW_MS, limitsForThisDevice } from './limits';
import type { ViewerLimits } from './limits';
import { webglMissing } from '../state/webgl';
import { loadEngine } from './loadEngine';
import type { ViewerEngine } from './loadEngine';
import { parsePdbId } from './pdbId';
import { initialViewerSnapshot } from './types';
import type { Colouring, Representation, StructureFacts, ViewerError, ViewerErrorKind, ViewerSnapshot } from './types';

export { initialViewerSnapshot } from './types';
export type { ViewerPhase, ViewerSnapshot, ViewerStatus } from './types';

export interface ViewerSessionOptions {
  /** Called with the fields to take over, every time something changes. */
  onChange?: (patch: Partial<ViewerSnapshot>) => void;
  /** Choices made before the viewer existed (drawing style, colouring, spin). */
  initial?: Partial<Pick<ViewerSnapshot, 'representation' | 'colouring' | 'spin'>>;
  /** People who asked their device for less motion: the camera jumps instead of gliding. (Spin is off unless asked for, always.) */
  reducedMotion?: boolean;
  /** Where to read --bg and --accent from. Default: the host element. */
  themeElement?: Element;
  /** Default: the limits for this device (limits.ts). */
  limits?: Readonly<ViewerLimits>;
  /** For tests: replace the network, the heavy code, or the pause that lets the browser paint. */
  fetchStructure?: typeof fetchStructure;
  loadEngine?: () => Promise<Pick<ViewerEngine, 'MoleculeViewer' | 'NoWebglError' | 'UnreadableStructureError'>>;
  assessFoldable?: (cifText: string) => FoldableVerdict | Promise<FoldableVerdict>;
  nextPaint?: () => Promise<void>;
  /** For tests: other patience with the viewer's own code, and with the "can it be folded" code, ms (see limits.ts). */
  viewerCodeSlowMs?: number;
  foldCheckSlowMs?: number;
}

export interface ShowOptions {
  /** The visitor chose "show anyway" for a very large entry. */
  allowLarge?: boolean;
}

/**
 * "Could this be folded here?" The code that answers (the site's own mmCIF
 * reader and the folding model's checks, about 8 KB) is fetched on first use.
 */
async function assessFoldable(cifText: string): Promise<FoldableVerdict> {
  const { assessFoldableMmcif } = await import('../simulation/model/foldableMmcif');
  return assessFoldableMmcif(cifText);
}

/** Wait until the browser has had the chance to paint what was just put on the page. */
function browserPaint(): Promise<void> {
  if (typeof requestAnimationFrame !== 'function') return Promise.resolve();
  return new Promise((resolve) => {
    // A frame, then a task: the frame that shows the message has been drawn by then.
    // The timer is a safety net for a tab in the background, where frames do not happen.
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      resolve();
    };
    requestAnimationFrame(() => setTimeout(finish, 0));
    setTimeout(finish, 250);
  });
}

export class ViewerSession {
  private readonly host: HTMLElement;
  private readonly options: ViewerSessionOptions;
  private readonly limits: Readonly<ViewerLimits>;
  private state: ViewerSnapshot = initialViewerSnapshot();
  private viewer: MoleculeViewer | null = null;
  private viewerPromise: Promise<MoleculeViewer> | null = null;
  private engine: Awaited<ReturnType<NonNullable<ViewerSessionOptions['loadEngine']>>> | null = null;
  /** Counts show() and close() calls: anything that finishes for an older number is dropped. */
  private generation = 0;
  private abort: AbortController | null = null;
  private text: { id: string; text: string } | null = null;
  /** The file of the structure on screen while "can it be folded?" has no answer yet (asked, or could not be asked). */
  private unchecked: { id: string; text: string } | null = null;
  private slowTimer: ReturnType<typeof setTimeout> | null = null;
  private paused = false;
  /** The part of the 3D area's top left corner that text lies over, CSS px (see setCoveredCorner). */
  private covered = { width: 0, height: 0 };
  private disposed = false;
  private reducedMotion: boolean;
  private readonly cleanups: (() => void)[] = [];

  constructor(host: HTMLElement, options: ViewerSessionOptions = {}) {
    this.host = host;
    this.options = options;
    this.limits = options.limits ?? limitsForThisDevice();
    this.reducedMotion = options.reducedMotion ?? false;
    this.state = { ...this.state, ...options.initial };
    this.watchTheme();
  }

  /** The state as it is now. */
  get snapshot(): ViewerSnapshot {
    return this.state;
  }

  private publish(patch: Partial<ViewerSnapshot>): void {
    if (this.disposed) return;
    this.state = { ...this.state, ...patch };
    // Passed on even if nothing changed here: the listener (a store) may hold something older and compares for itself.
    this.options.onChange?.(patch);
  }

  /* ------------------------------------------------------------- theme */

  private watchTheme(): void {
    if (typeof document === 'undefined' || typeof MutationObserver !== 'function') return;
    // The theme is an attribute on <html>; "same as device" follows the device's own setting.
    const observer = new MutationObserver(() => this.syncTheme());
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
    this.cleanups.push(() => observer.disconnect());
    if (typeof window.matchMedia === 'function') {
      const query = window.matchMedia('(prefers-color-scheme: dark)');
      const onChange = (): void => this.syncTheme();
      query.addEventListener('change', onChange);
      this.cleanups.push(() => query.removeEventListener('change', onChange));
    }
  }

  /** Read the site's colours again and give them to the canvas. Called by itself when the theme changes. */
  syncTheme(): void {
    if (!this.viewer || this.disposed) return;
    const colours = readViewerColours(this.options.themeElement ?? this.host);
    this.viewer.setBackground(colours.background);
    this.viewer.setHighlight(colours.highlight);
    // The structure's own colours come from the same variables. (Redrawn only if they really changed.)
    void this.viewer.setPalette(structurePalette(colours)).catch(() => undefined);
  }

  /* ------------------------------------------------------------ viewer */

  /** The Mol* viewer, made on first use. Rejects if the code cannot be fetched or there is no WebGL. */
  private ensureViewer(): Promise<MoleculeViewer> {
    this.viewerPromise ??= (async () => {
      const engine = await (this.options.loadEngine ?? loadEngine)();
      this.engine = engine;
      if (this.disposed) throw new DOMException('The viewer was closed.', 'AbortError');
      const colours = readViewerColours(this.options.themeElement ?? this.host);
      const viewer = await engine.MoleculeViewer.create(this.host, {
        background: colours.background,
        highlight: colours.highlight,
        palette: structurePalette(colours),
        reducedMotion: this.reducedMotion,
        onHover: (hovered) => this.publish({ hovered }),
      });
      if (this.disposed) {
        viewer.dispose();
        throw new DOMException('The viewer was closed.', 'AbortError');
      }
      this.viewer = viewer;
      viewer.setCoveredCorner(this.covered.width, this.covered.height);
      if (this.paused) viewer.setPaused(true);
      if (this.state.spin) viewer.setSpin(true);
      return viewer;
    })();
    // A failed start (the code did not arrive) may be tried again by the next show().
    this.viewerPromise.catch(() => {
      if (!this.viewer) this.viewerPromise = null;
    });
    return this.viewerPromise;
  }

  private stopSlowTimer(): void {
    if (this.slowTimer !== null) clearTimeout(this.slowTimer);
    this.slowTimer = null;
  }

  private fail(kind: ViewerErrorKind, id: string, detail: string, more: Partial<ViewerError> = {}): void {
    this.text = null;
    this.unchecked = null;
    this.stopSlowTimer();
    this.publish({
      status: 'error',
      phase: null,
      slow: false,
      working: false,
      facts: null,
      foldable: null,
      foldCheckFailed: false,
      hovered: null,
      error: { kind, id, canShowAnyway: false, megabytes: 0, detail, ...more },
    });
  }

  /* -------------------------------------------------------------- show */

  /**
   * Fetch a PDB entry and draw it, replacing what is shown. Never rejects:
   * the outcome is in the state (status 'ready' or 'error'). Resolves when
   * this call is finished, or straight away once a newer call has replaced it.
   */
  async show(rawId: string, options: ShowOptions = {}): Promise<void> {
    if (this.disposed) return;
    const generation = ++this.generation;
    this.abort?.abort();
    const abort = new AbortController();
    this.abort = abort;
    const stale = (): boolean => this.disposed || generation !== this.generation;

    const entry = parsePdbId(rawId);
    this.text = null;
    this.unchecked = null;
    this.stopSlowTimer();
    if (entry === null) {
      const id = String(rawId ?? '').trim();
      this.publish({ id: id === '' ? null : id, title: '', pageUrl: '' });
      this.fail('invalid-id', id, 'not a PDB id');
      void this.viewer?.clear();
      return;
    }
    const { id } = entry;
    this.publish({ id, status: 'loading', phase: 'downloading', slow: false, error: null, title: '', pageUrl: entry.pageUrl, facts: null, foldable: null, foldCheckFailed: false, hovered: null, working: false });

    // A browser that cannot draw 3D: say so now, before the entry and the viewer's own code (about 3 MB)
    // are fetched for nothing.
    if (this.viewer === null && webglMissing('any')) {
      this.fail('no-webgl', id, 'WebGL is not available.');
      return;
    }

    // The file and the viewer's code are fetched side by side.
    const viewerReady = this.ensureViewer();
    viewerReady.catch(() => undefined); // looked at below; this only keeps the console quiet
    let fetched: FetchStructureResult;
    try {
      fetched = await (this.options.fetchStructure ?? fetchStructure)(id, { signal: abort.signal, allowLarge: options.allowLarge, limits: this.limits });
    } catch (error) {
      if (stale() || isAbortError(error)) return;
      this.fail('network', id, String(error));
      return;
    }
    if (stale()) return;
    if (!fetched.ok) {
      void this.viewer?.clear();
      this.fail(fetched.kind, id, fetched.detail, { canShowAnyway: fetched.canShowAnyway, megabytes: Math.round(fetched.estimatedBytes / 1048576) });
      return;
    }
    this.publish({ title: fetched.title });

    let viewer: MoleculeViewer;
    if (this.viewer === null) {
      // The file is here before the viewer's own code (the first structure of a visit, usually): say what is
      // being waited for. That code is one large download which the browser can neither report on nor repeat,
      // so after a while the state says that it is taking long (`slow`); nothing is given up.
      this.publish({ phase: 'starting' });
      this.slowTimer = setTimeout(() => {
        this.slowTimer = null;
        if (!stale() && this.state.status === 'loading' && this.state.phase === 'starting') this.publish({ slow: true });
      }, this.options.viewerCodeSlowMs ?? VIEWER_CODE_SLOW_MS);
    }
    try {
      viewer = await viewerReady;
    } catch (error) {
      if (!stale()) this.stopSlowTimer();
      if (stale() || isAbortError(error)) return;
      const noWebgl = this.engine !== null && error instanceof this.engine.NoWebglError;
      this.fail(noWebgl ? 'no-webgl' : 'viewer-failed', id, String(error));
      return;
    }
    if (stale()) return;
    this.stopSlowTimer();

    // Say "drawing" and let the browser show it before the page is busy.
    this.publish({ phase: 'drawing', slow: false });
    await (this.options.nextPaint ?? browserPaint)();
    if (stale()) return;

    let facts: StructureFacts;
    try {
      facts = await viewer.load(fetched.text, id, {
        simplifyAbove: this.limits.simplifyAboveAtoms,
        representation: this.state.representation,
        colouring: this.state.colouring,
        signal: abort.signal,
      });
    } catch (error) {
      if (stale() || isAbortError(error)) return;
      const unreadable = this.engine !== null && error instanceof this.engine.UnreadableStructureError;
      this.fail(unreadable ? 'not-a-structure' : 'viewer-failed', id, String(error));
      return;
    }
    if (stale()) return;

    // The structure is on screen and can be used from here on. Whether it can be folded is a separate
    // question, answered by a small piece of code of its own: the picture does not wait for it.
    this.unchecked = { id, text: fetched.text };
    this.publish({ status: 'ready', phase: null, error: null, facts, foldable: null, foldCheckFailed: false });
    await this.checkFoldable(generation);
  }

  /**
   * Ask "can the structure on screen be folded?" and publish the answer. If the code that answers does
   * not arrive (offline since the page opened, or a stalled connection), the state says that the
   * question could not be asked (foldCheckFailed) and the file is kept for recheckFoldable(). The
   * structure's file is never blamed for that.
   */
  private async checkFoldable(generation: number): Promise<void> {
    const source = this.unchecked;
    if (source === null) return;
    const current = (): boolean => !this.disposed && generation === this.generation && this.unchecked === source;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tooLong = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('the code that checks whether a structure can be folded did not arrive in time')), this.options.foldCheckSlowMs ?? FOLD_CHECK_SLOW_MS);
    });
    let foldable: FoldableVerdict;
    try {
      // (Wrapped: the stand-in of a test may throw at once instead of rejecting.)
      const answer = (async () => (this.options.assessFoldable ?? assessFoldable)(source.text))();
      answer.catch(() => undefined);
      foldable = await Promise.race([answer, tooLong]);
    } catch {
      if (current()) this.publish({ foldable: null, foldCheckFailed: true });
      return;
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
    if (!current()) return;
    // The text is only needed again for "Fold this one": a ribosome's 36 MB are not kept around.
    this.unchecked = null;
    this.text = foldable.ok ? source : null;
    this.publish({ foldable, foldCheckFailed: false });
  }

  /** Ask again whether the structure on screen can be folded, after the first try could not be made (foldCheckFailed). */
  async recheckFoldable(): Promise<void> {
    if (this.disposed || this.state.status !== 'ready' || this.unchecked === null) return;
    this.publish({ foldCheckFailed: false });
    await this.checkFoldable(this.generation);
  }

  /** Empty the viewer (View mode was left). Cancels a load that is under way. */
  close(): void {
    if (this.disposed) return;
    this.generation++;
    this.abort?.abort();
    this.abort = null;
    this.text = null;
    this.unchecked = null;
    this.stopSlowTimer();
    void this.viewer?.clear();
    this.publish({ id: null, status: 'idle', phase: null, slow: false, error: null, title: '', pageUrl: '', facts: null, foldable: null, foldCheckFailed: false, hovered: null, working: false });
  }

  /**
   * The mmCIF text of the structure on screen, for "Fold this one"
   * (mmcifToGoModel in src/simulation/model/). null unless the state says
   * foldable.ok.
   */
  structureText(): { id: string; text: string } | null {
    return this.state.status === 'ready' ? this.text : null;
  }

  /* ---------------------------------------------------------- controls */

  private async restyle(patch: Partial<ViewerSnapshot>, apply: (viewer: MoleculeViewer) => Promise<void>): Promise<void> {
    if (this.disposed) return;
    this.publish(patch);
    const viewer = this.viewer;
    if (!viewer || this.state.status !== 'ready') {
      // Nothing on screen: the choice is used by the next load. Tell a waiting viewer anyway, so it stays in step.
      if (viewer) await apply(viewer).catch(() => undefined);
      return;
    }
    const generation = this.generation;
    this.publish({ working: true });
    await (this.options.nextPaint ?? browserPaint)();
    try {
      await apply(viewer);
    } catch {
      // The picture stays as it was; the next change tries again.
    }
    if (!this.disposed && generation === this.generation) this.publish({ working: false });
  }

  /** Cartoon, surface, or ball and stick. Kept for the following structures too. */
  setRepresentation(representation: Representation): Promise<void> {
    return this.restyle({ representation }, (viewer) => viewer.setRepresentation(representation));
  }

  /** Colour by chain, secondary structure or B-factor. Kept for the following structures too. */
  setColouring(colouring: Colouring): Promise<void> {
    return this.restyle({ colouring }, (viewer) => viewer.setColouring(colouring));
  }

  /** Turn slowly, or stop. Off until someone asks for it. */
  setSpin(spin: boolean): void {
    if (this.disposed) return;
    this.publish({ spin });
    this.viewer?.setSpin(spin);
  }

  resetView(): void {
    this.viewer?.resetView();
  }

  /** For the keyboard: turn by these angles in radians, and zoom (above 1 = closer). */
  nudge(turnRight: number, turnUp: number, zoom = 1): void {
    this.viewer?.nudge(turnRight, turnUp, zoom);
  }

  /**
   * A picture of the view as it is now. null if nothing is on screen.
   * `fileName` is a suggestion, e.g. "1UBQ.png". The state says `working`
   * while the picture is made. Rejects if the picture could not be made.
   */
  async screenshot(): Promise<{ blob: Blob; fileName: string } | null> {
    const viewer = this.viewer;
    if (!viewer || this.state.status !== 'ready' || this.state.id === null) return null;
    const id = this.state.id;
    const generation = this.generation;
    // Mol* draws the picture several times over to smooth its edges: instant with a graphics card, seconds without one.
    this.publish({ working: true });
    await (this.options.nextPaint ?? browserPaint)();
    try {
      const blob = await viewer.screenshot();
      return { blob, fileName: `${id}.png` };
    } finally {
      if (!this.disposed && generation === this.generation) this.publish({ working: false });
    }
  }

  /**
   * The entry's id, title and numbers lie over the top left corner of the 3D area, this wide and this
   * tall (CSS px from that corner; 0 and 0 when there is no such text). A structure is fitted clear of
   * it. Remembered for a viewer that does not exist yet.
   */
  setCoveredCorner(width: number, height: number): void {
    this.covered = { width, height };
    this.viewer?.setCoveredCorner(width, height);
  }

  /** Stop drawing while the viewer is hidden (Fold mode is shown), start again when it is back. */
  setPaused(paused: boolean): void {
    this.paused = paused;
    this.viewer?.setPaused(paused);
    if (!paused) this.syncTheme();
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    this.viewer?.setReducedMotion(reduced);
  }

  /** Stop everything and take the canvas out of the host. The session cannot be used afterwards. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.generation++;
    this.abort?.abort();
    this.abort = null;
    this.text = null;
    this.unchecked = null;
    this.stopSlowTimer();
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    this.viewer?.dispose();
    this.viewer = null;
  }
}
