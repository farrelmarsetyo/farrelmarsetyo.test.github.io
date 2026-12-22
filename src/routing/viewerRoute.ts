/**
 * viewerRoute: the molecule viewer and the address bar, kept in step.
 * Farrel: you do not need to open this folder.
 *
 * The address decides what the middle of the site shows:
 *   no "view" in it     Fold mode (the folding simulation)
 *   ?view               the molecule viewer, waiting for an id
 *   ?view=1UBQ          the molecule viewer with that PDB entry
 * So every way of opening a structure (the id field, "Show structure" on an
 * item, the command window, a link someone was sent) changes the address, and
 * the browser's Back button undoes it. This file holds the three moves that
 * change the address, and the one function that carries out what the address
 * says (followViewAddress, called by the Shell whenever the address changes).
 */
import { viewerCommands, viewerStore, viewerUiStore } from '../state/viewerStore';
import { parsePdbId, pickPdbId } from '../viewer/pdbId';
import { router } from './router';
import { EMPTY_VIEW, cleanViewId } from './routes';

/**
 * A structure this small stays in memory (paused) while Fold mode is shown, so
 * that switching back to it is instant. Anything larger is let go and fetched
 * again when asked for: a large structure takes hundreds of megabytes.
 */
export const KEEP_WHILE_FOLDING_ATOMS = 30_000;

/**
 * Show a PDB entry in the viewer: what was typed into the id field, or the id
 * of a command. Adds a step to the browser's Back button, unless the entry is
 * the one the address already names (then it is simply loaded again).
 * Text that cannot be an id is still handed to the viewer, which explains
 * what an id looks like.
 */
export function showInViewer(rawId: string): void {
  const typed = rawId.trim();
  if (typed === '') return;
  // Read generously: the entry's address at the Protein Data Bank, or a file name, is as good as its id.
  const entry = pickPdbId(typed);
  const wanted = entry ? entry.id : cleanViewId(typed);
  const current = router.getLocation().view;
  if (wanted === null) {
    // Cannot be written into an address at all (strange characters, far too long): say so in the viewer.
    // The address goes to the empty viewer, so that it (and the tab's title) no longer names the
    // structure that was shown before; the Back button returns to that structure.
    viewerCommands.show(typed);
    if (current !== EMPTY_VIEW) router.navigate({ view: EMPTY_VIEW });
    return;
  }
  if (current !== null && current.toUpperCase() === wanted.toUpperCase()) {
    // (A pasted address is handed on as the id it contains.)
    viewerCommands.show(parsePdbId(typed) || !entry ? typed : entry.id);
    return;
  }
  router.navigate({ view: wanted });
}

/** Switch the middle of the site to the molecule viewer: back to the structure that was last shown, or empty. */
export function openViewer(): void {
  if (router.getLocation().view !== null) return;
  router.navigate({ view: viewerUiStore.getState().lastId ?? EMPTY_VIEW });
}

/** Switch the middle of the site back to the folding simulation. */
export function leaveViewer(): void {
  if (router.getLocation().view === null) return;
  router.navigate({ view: null });
}

/**
 * Carry out what the address says about the viewer. `view` is
 * SiteLocation.view: null, EMPTY_VIEW or an id as typed.
 */
export function followViewAddress(view: string | null): void {
  const state = viewerStore.getState();
  if (view === null) {
    // Fold mode. A small structure waits (the viewer part pauses it); anything else is let go.
    const small = state.status === 'ready' && state.facts !== null && state.facts.detail === 'full' && state.facts.atoms <= KEEP_WHILE_FOLDING_ATOMS;
    if (!small && state.status !== 'idle') viewerCommands.close();
    return;
  }
  if (view === EMPTY_VIEW) {
    // A message about something that was typed stays; a structure does not belong to this address.
    if (state.status === 'ready' || state.status === 'loading') viewerCommands.close();
    return;
  }
  const entry = parsePdbId(view);
  const already = entry !== null && state.id === entry.id && (state.status === 'ready' || state.status === 'loading');
  if (!already) viewerCommands.show(view);
  // "pdb_00001ubq" is 1UBQ: the address says it the short way.
  if (entry !== null && entry.id.toUpperCase() !== view.toUpperCase()) router.navigate({ view: entry.id }, { replace: true });
}
