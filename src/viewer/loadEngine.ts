/**
 * loadEngine.ts: THE ONE PLACE where the molecule viewer's heavy code (Mol*,
 * about 0.85 MB compressed) is fetched. Everything that needs it goes through
 * loadEngine(), so the build puts all of Mol* into one file that is downloaded
 * only when View mode is first opened.
 * Farrel: you do not need to open this folder.
 *
 * Never write `import ... from './engine/MoleculeViewer'` anywhere else, except
 * `import type` (types cost nothing): it would pull Mol* into the start page.
 */
export type ViewerEngine = typeof import('./engine/MoleculeViewer');

let loading: Promise<ViewerEngine> | null = null;

/** Fetches the engine (once; later calls get the same one). If the download fails, the next call tries again. */
export function loadEngine(): Promise<ViewerEngine> {
  loading ??= import('./engine/MoleculeViewer').catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}
