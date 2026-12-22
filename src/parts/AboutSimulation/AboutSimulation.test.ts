import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { pages } from '../../content';
import { foldWording } from '../../content/foldWording';
import { BUNDLED_MODELS, loadBundledModel } from '../../simulation/data';
import { AboutSimulation, AboutSimulationText, loadAboutSources } from './AboutSimulation';

/** What React writes for a piece of text. */
function escaped(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
}

describe('AboutSimulation', () => {
  it('renders on the server as a button and a closed, empty window', () => {
    expect(typeof window).toBe('undefined');
    const html = renderToString(createElement(AboutSimulation));
    expect(html).toContain(`>${foldWording.about.title}</button>`);
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('<dialog');
    expect(html).not.toMatch(/<dialog[^>]* open/);
    // The text is not in the page until the window is opened.
    expect(html).not.toContain('one bead per residue');
  });
});

describe('AboutSimulationText', () => {
  it('says what the model is and is not, in the words of my-site/pages/about-this-simulation.md', () => {
    const html = renderToString(createElement(AboutSimulationText, { sources: [] }));
    // The whole page is there, as the content loader made it.
    expect(pages.aboutThisSimulation.html.length).toBeGreaterThan(500);
    expect(html).toContain(pages.aboutThisSimulation.html);
    const text = html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
    expect(text).toMatch(/simplified/);
    expect(text).toMatch(/one bead per residue/);
    expect(text).toMatch(/built from the known final structure/);
    expect(text).toMatch(/does not predict how a protein folds from its sequence/);
    expect(text).toMatch(/not real time/);
    expect(text).toMatch(/% folded/);
    expect(text).toMatch(/RMSD/);
    // What pulling and the game change in the model is said too.
    expect(text).toMatch(/pulls on that one bead with a spring/);
    expect(text).toMatch(/attractions are turned down to a tenth/);
  });

  it('cites every bundled structure with the words of its own PDB entry', async () => {
    const sources = await loadAboutSources();
    expect(sources.map((s) => s.pdbId)).toEqual(BUNDLED_MODELS.map((m) => m.id));
    const html = renderToString(createElement(AboutSimulationText, { sources }));
    for (const info of BUNDLED_MODELS) {
      const model = await loadBundledModel(info.id);
      expect(html).toContain(escaped(model.name));
      expect(html).toContain(escaped(model.source.title));
      expect(html).toContain(escaped(model.source.citation));
      expect(html).toContain(`href="https://www.rcsb.org/structure/${info.id}"`);
      expect(model.source.doi).toBeTruthy();
      expect(html).toContain(`href="https://doi.org/${model.source.doi}"`);
    }
  });

  it('leaves the DOI link out when the entry gives none', () => {
    const html = renderToString(
      createElement(AboutSimulationText, { sources: [{ pdbId: '9XYZ', title: 'A TITLE', citation: 'A.B.SOMEONE. A PAPER.' }] }),
    );
    expect(html).toContain('https://www.rcsb.org/structure/9XYZ');
    expect(html).toContain('A.B.SOMEONE. A PAPER.');
    expect(html).not.toContain('doi.org');
  });

  it('says so while the list of structures is not there yet', () => {
    const html = renderToString(createElement(AboutSimulationText, { sources: null }));
    expect(html).toContain(escaped(foldWording.about.sourcesLoading));
  });
});
