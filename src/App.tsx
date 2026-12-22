// App: the whole site. It hands the address to the parts and shows the Shell
// (menu column, protein, content column).
// Farrel: you do not need to open this file.
//
//   <App />                          in the browser (see main.tsx)
//   <App initialPath="/igem/" />     while prerendering: the address to show,
//                                    without the site's base path
//
// Rendering it needs no browser: renderToString(<App initialPath="…" />) gives
// the name, the bio, the menu and that address's content.
import type { JSX } from 'react';
import { proteinNames, settings } from './content';
import { Shell } from './parts/Shell/Shell';
import { RouterProvider } from './routing';
import { configureProteinDefaults } from './state/proteinStore';

// The protein starts with what my-site/settings.yml asks for. This runs once,
// when the site's code is loaded, before anything is shown.
configureProteinDefaults({
  proteinId: settings.protein.default,
  heat: settings.protein.heat,
  challengeOffered: settings.protein.challenge,
  // What the proteins are called on screen (my-site/wording.yml, group "proteins").
  names: proteinNames(),
});

export interface AppProps {
  /** The address to show first, without the base path: "/", "/igem/", "/igem/igem-2025/". */
  initialPath?: string;
}

export function App({ initialPath = '/' }: AppProps): JSX.Element {
  return (
    <RouterProvider initialPath={initialPath}>
      <Shell />
    </RouterProvider>
  );
}
