// What the build loads to turn an address into HTML: the same <App /> the
// browser runs, drawn once as text. src/main.tsx then attaches to that HTML
// instead of drawing the page again.
// Farrel: you do not need to open this file.
import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { App } from '../../src/App';

// The site's own table of addresses: the list of pages to write is made from it (pages.ts).
export { routes } from '../../src/routing';

/** The HTML that belongs inside <div id="root"> for an address without the base path ("/igem/"). */
export function render(initialPath: string): string {
  return renderToString(
    <StrictMode>
      <App initialPath={initialPath} />
    </StrictMode>,
  );
}
