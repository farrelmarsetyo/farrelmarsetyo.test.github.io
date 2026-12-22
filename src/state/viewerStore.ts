/**
 * viewerStore: the small shared state of the molecule viewer (View mode), and
 * the commands every part uses to drive it (the viewer's own controls, a
 * project's "Show structure", the command palette, the keyboard).
 * Farrel: you do not need to open this folder.
 *
 * Built like proteinStore: nothing heavy is imported here and nothing touches
 * window or document when the file is loaded, so it is safe during
 * prerendering. The viewer itself (Mol*, a lazy chunk) is NOT imported here:
 * the part that shows it calls mountViewer() (src/viewer/mountViewer.ts),
 * which registers itself with registerViewer() and from then on carries out
 * the commands. Until then a command only records what was asked for.
 *
 *   read:     viewerStore.getState(), or useStore(viewerStore, (s) => s.status) in React
 *   command:  viewerCommands.show('1UBQ'), viewerCommands.setRepresentation('surface'), ...
 *
 * What the fields mean is written next to ViewerSnapshot in src/viewer/types.ts.
 */
import { parsePdbId } from '../viewer/pdbId';
import { initialViewerSnapshot } from '../viewer/types';
import type { Colouring, Representation, ViewerSnapshot } from '../viewer/types';
import { createStore } from './createStore';

/** The state of the viewer: exactly what the viewer reports (ViewerSnapshot). */
export type ViewerState = ViewerSnapshot;

export const viewerStore = createStore<ViewerState>(initialViewerSnapshot);

/** Everything a part can ask the viewer to do. */
export interface ViewerCommands {
  /**
   * Fetch a PDB entry and show it ("1UBQ", any case). The outcome arrives in
   * the store: status 'ready', or 'error' with error.kind.
   * allowLarge: the visitor chose "show anyway" for a very large entry.
   */
  show(id: string, options?: { allowLarge?: boolean }): void;
  /** Empty the viewer and cancel a load that is under way (View mode was left). */
  close(): void;
  setRepresentation(representation: Representation): void;
  setColouring(colouring: Colouring): void;
  setSpin(spin: boolean): void;
  /** Camera back to where it started. */
  resetView(): void;
  /** For the keyboard: turn by these angles in radians, and zoom (above 1 = closer, below 1 = further away). */
  nudge(turnRight: number, turnUp: number, zoom?: number): void;
  /**
   * Save a picture of the view as "<ID>.png". Resolves to false if there was
   * nothing to take a picture of, or it failed.
   */
  saveScreenshot(): Promise<boolean>;
  /**
   * For "Fold this one": the id and the file of the structure on screen. null
   * unless a structure is shown and viewerStore says it can be folded
   * (foldable.ok); the file of every other entry is not kept.
   */
  structureText(): { id: string; text: string } | null;
  /** Ask again whether the structure on screen can be folded, after that question could not be asked (foldCheckFailed). */
  recheckFoldable(): void;
}

let handler: ViewerCommands | null = null;

/**
 * A very large entry is only fetched after the visitor has said yes ("Show
 * the outline"). That answer is remembered for the visit (viewerUiStore
 * .outlineChosen), so that coming back to the entry (the Fold / View switch,
 * the Back button) does not start the download, stop it and ask again.
 */
function withRememberedAnswer(id: string, options: { allowLarge?: boolean } | undefined): { allowLarge?: boolean } | undefined {
  const entry = parsePdbId(id);
  if (entry === null) return options;
  const chosen = viewerUiStore.getState().outlineChosen;
  if (options?.allowLarge) {
    if (!chosen.includes(entry.id)) viewerUiStore.setState({ outlineChosen: [...chosen, entry.id] });
    return options;
  }
  return chosen.includes(entry.id) ? { ...options, allowLarge: true } : options;
}

/**
 * Called by the viewer when it is mounted: from now on commands go to it.
 * If an entry was asked for before the viewer existed, it is loaded now.
 * Returns the function that unregisters. Only one viewer exists; a second
 * registration replaces the first.
 */
export function registerViewer(commands: ViewerCommands): () => void {
  handler = commands;
  const { id, status } = viewerStore.getState();
  if (status === 'loading' && id !== null) commands.show(id, withRememberedAnswer(id, undefined));
  return () => {
    if (handler === commands) handler = null;
  };
}

/** Is a viewer carrying out commands right now? */
export function hasViewer(): boolean {
  return handler !== null;
}

const EMPTY = { phase: null, slow: false, error: null, title: '', facts: null, foldable: null, foldCheckFailed: false, hovered: null, working: false } as const;

export const viewerCommands: ViewerCommands = {
  show(id, asked) {
    const options = withRememberedAnswer(id, asked);
    if (handler) {
      handler.show(id, options);
      return;
    }
    // No viewer yet: remember the wish. registerViewer() starts it.
    const entry = parsePdbId(id);
    if (entry === null) {
      const typed = id.trim();
      viewerStore.setState({
        ...EMPTY,
        id: typed === '' ? null : typed,
        status: 'error',
        pageUrl: '',
        error: { kind: 'invalid-id', id: typed, canShowAnyway: false, megabytes: 0, detail: 'not a PDB id' },
      });
      return;
    }
    viewerStore.setState({ ...EMPTY, id: entry.id, status: 'loading', phase: 'downloading', pageUrl: entry.pageUrl });
  },
  close() {
    if (handler) handler.close();
    else viewerStore.setState({ ...EMPTY, id: null, status: 'idle', pageUrl: '' });
  },
  setRepresentation(representation) {
    if (handler) handler.setRepresentation(representation);
    else viewerStore.setState({ representation });
  },
  setColouring(colouring) {
    if (handler) handler.setColouring(colouring);
    else viewerStore.setState({ colouring });
  },
  setSpin(spin) {
    if (handler) handler.setSpin(spin);
    else viewerStore.setState({ spin });
  },
  resetView() {
    handler?.resetView();
  },
  nudge(turnRight, turnUp, zoom) {
    handler?.nudge(turnRight, turnUp, zoom);
  },
  saveScreenshot() {
    return handler ? handler.saveScreenshot() : Promise.resolve(false);
  },
  structureText() {
    return handler ? handler.structureText() : null;
  },
  recheckFoldable() {
    handler?.recheckFoldable();
  },
};

/* ------------------------------------------------- around the viewer */

/**
 * What the viewer's controls remember besides the viewer's own state.
 * Nothing here is kept between visits.
 */
export interface ViewerUiState {
  /** The last entry that was shown successfully: the Fold / View switch comes back to it. */
  lastId: string | null;
  /** "Fold this one" was pressed and the folding model is being built. */
  foldBuilding: boolean;
  /** "Fold this one" did not work for this entry (its id); null when there is nothing to say. */
  foldFailedFor: string | null;
  /** The simulation's short code for why it did not work ('NO_STAGE', 'FAILED', ...); '' when there is none. */
  foldFailedCode: string;
  /** Very large entries the visitor chose "Show the outline" for, during this visit. */
  outlineChosen: readonly string[];
}

export const viewerUiStore = createStore<ViewerUiState>(() => ({ lastId: null, foldBuilding: false, foldFailedFor: null, foldFailedCode: '', outlineChosen: [] }));

// Remember what was shown, and forget an old "could not be folded" when another entry is asked for.
viewerStore.subscribe(() => {
  const { id, status } = viewerStore.getState();
  if (status === 'ready' && id !== null) viewerUiStore.setState({ lastId: id });
  const failed = viewerUiStore.getState().foldFailedFor;
  if (failed !== null && failed !== id) viewerUiStore.setState({ foldFailedFor: null, foldFailedCode: '' });
});
