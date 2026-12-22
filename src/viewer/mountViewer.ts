/**
 * mountViewer: puts the molecule viewer into an element of the page and
 * connects it to the site: its state goes into viewerStore, and
 * viewerCommands (buttons, command palette, keyboard) are carried out by it.
 * Farrel: you do not need to open this folder.
 *
 *   const mounted = mountViewer(hostElement, { reducedMotion });
 *   mounted.session.setPaused(true);     while Fold mode is shown instead
 *   mounted.unmount();                   when the part goes away
 *
 * Safe to call, unmount and call again (React StrictMode does exactly that):
 * each call makes its own session, and unmount() removes everything the call
 * added. The heavy code (Mol*) is fetched by the first viewerCommands.show().
 */
import { registerViewer, viewerStore } from '../state/viewerStore';
import type { ViewerCommands } from '../state/viewerStore';
import { saveBlob } from './saveFile';
import { ViewerSession } from './session';
import type { ViewerSessionOptions } from './session';

export interface MountedViewer {
  session: ViewerSession;
  unmount(): void;
}

export type MountViewerOptions = Omit<ViewerSessionOptions, 'onChange' | 'initial'>;

export function mountViewer(host: HTMLElement, options: MountViewerOptions = {}): MountedViewer {
  const { representation, colouring, spin } = viewerStore.getState();
  const session = new ViewerSession(host, {
    ...options,
    initial: { representation, colouring, spin },
    onChange: (patch) => viewerStore.setState(patch),
  });
  const commands: ViewerCommands = {
    show: (id, showOptions) => void session.show(id, showOptions),
    close: () => session.close(),
    setRepresentation: (kind) => void session.setRepresentation(kind),
    setColouring: (kind) => void session.setColouring(kind),
    setSpin: (on) => session.setSpin(on),
    resetView: () => session.resetView(),
    nudge: (turnRight, turnUp, zoom) => session.nudge(turnRight, turnUp, zoom),
    structureText: () => (session.snapshot.foldable?.ok ? session.structureText() : null),
    recheckFoldable: () => void session.recheckFoldable(),
    async saveScreenshot() {
      try {
        const shot = await session.screenshot();
        if (!shot) return false;
        saveBlob(shot.blob, shot.fileName);
        return true;
      } catch {
        return false;
      }
    },
  };
  const unregister = registerViewer(commands);
  return {
    session,
    unmount() {
      unregister();
      session.dispose();
      // What was on screen is gone with the canvas: an entry that was shown is asked for again by the next mount.
      const { id, status } = viewerStore.getState();
      if (id !== null && (status === 'ready' || status === 'loading')) {
        viewerStore.setState({ status: 'loading', phase: 'downloading', slow: false, facts: null, foldable: null, foldCheckFailed: false, hovered: null, working: false });
      }
    },
  };
}
