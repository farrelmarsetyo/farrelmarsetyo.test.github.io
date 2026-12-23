// main.tsx: where the site starts in the browser.
// Farrel: you do not need to open this file. To change what the site says or
// how it looks, edit the files in my-site/.
//
// It picks up what the visitor's browser remembers (theme, column width),
// starts following the address bar, and puts the App on the page.
//
// The build writes every page as HTML (tools/prerender/), so normally the
// page is already there when this runs and React only attaches to it
// ("hydrates"). Some files are written with nothing drawn in them: the
// molecule viewer's pages (/view/1UBQ/) and 404.html, which a static host
// sends for an address that has no file of its own (the viewer with any other
// PDB id, a mistyped address). There the App is drawn here, from the address
// in the address bar.
import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { App } from './App';
import { peekMoleculeViewer } from './parts/MoleculeView/MoleculeView';
import { peekProteinStage } from './parts/ProteinStage/ProteinStage';
import { router, routes } from './routing';
import { layoutCommands, layoutStore } from './state/layoutStore';
import { proteinCommands, proteinStore } from './state/proteinStore';
import { themeCommands, themeStore } from './state/themeStore';
import { viewerCommands, viewerStore, viewerUiStore } from './state/viewerStore';

// What the automatic browser checks read and drive. The site itself never uses
// it, and visitors do not get it: it is there while developing (npm run dev)
// and when the address is opened with ?debug (the checks do that).
declare global {
  interface Window {
    siteDebug?: {
      protein: typeof proteinStore;
      proteinCommands: typeof proteinCommands;
      layout: typeof layoutStore;
      layoutCommands: typeof layoutCommands;
      theme: typeof themeStore;
      themeCommands: typeof themeCommands;
      router: typeof router;
      routes: typeof routes;
      stage: typeof peekProteinStage;
      viewer: typeof viewerStore;
      viewerUi: typeof viewerUiStore;
      viewerCommands: typeof viewerCommands;
      moleculeViewer: typeof peekMoleculeViewer;
    };
  }
}
if (import.meta.env.DEV || new URLSearchParams(window.location.search).has('debug')) {
  window.siteDebug = { protein: proteinStore, proteinCommands, layout: layoutStore, layoutCommands, theme: themeStore, themeCommands, router, routes, stage: peekProteinStage, viewer: viewerStore, viewerUi: viewerUiStore, viewerCommands, moleculeViewer: peekMoleculeViewer };
}

const root = document.getElementById('root');
if (root) {
  themeCommands.start();
  layoutCommands.start();
  router.start();
  // The address may ask for the molecule viewer. Known here, before anything is drawn,
  // so the folding simulation is not started only to be put away at once.
  proteinStore.setState({ mode: router.getLocation().view === null ? 'fold' : 'view' });
  const { route, view, hash } = router.getLocation();
  if (root.childElementCount > 0) {
    // Prerendered: the first render must equal the HTML that was written for this
    // path, which knew neither ?view= nor #heading. They take effect right after.
    hydrateRoot(
      root,
      <StrictMode>
        <App initialPath={routes.sitePathFor({ path: route.path })} />
      </StrictMode>,
    );
  } else {
    createRoot(root).render(
      <StrictMode>
        <App initialPath={routes.sitePathFor({ path: route.path, view, hash })} />
      </StrictMode>,
    );
  }
}
