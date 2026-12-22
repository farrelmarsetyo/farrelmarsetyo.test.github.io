import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { pages } from '../../content';
import { foldWording } from '../../content/foldWording';
import { BUNDLED_MODELS, loadBundledModel } from '../../simulation/data';
import { readFileSync } from 'node:fs';
import { customFoldWords, endsLeftOutNote } from '../../content/customFoldWording';
import { buildCustomModel } from '../../simulation/model/customModel';
import { proteinStore, withCustomProtein } from '../../state/proteinStore';
import { AboutSimulation, AboutSimulationText, customAboutSources, loadAboutSources } from './AboutSimulation';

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

  it('cites a structure from the viewer with its own entry, and says its settings were estimated and not checked by hand', async () => {
    const cifText = readFileSync(new URL('../../simulation/model/fixtures/1CRN.cif', import.meta.url), 'utf8');
    const built = buildCustomModel({ id: '1CRN', cifText, title: 'CRAMBIN' });
    if (!built.ok) throw new Error(built.reason);
    const proteins = withCustomProtein(proteinStore.getState().proteins, built.model);
    const custom = customAboutSources(proteins);
    expect(custom).toEqual([{ pdbId: '1CRN', title: built.model.source.title, citation: built.model.source.citation, doi: built.model.source.doi, estimated: true }]);
    expect(custom[0].citation).toMatch(/Teeter/);

    const bundled = await loadAboutSources();
    const html = renderToString(createElement(AboutSimulationText, { sources: [...bundled, ...custom] }));
    expect(html).toContain('href="https://www.rcsb.org/structure/1CRN"');
    expect(html).toContain(escaped(custom[0].citation));
    // Once, under the viewer's protein only: the bundled four were measured.
    expect(html.split(escaped(customFoldWords.aboutEstimated)).length - 1).toBe(1);
    expect(customFoldWords.aboutEstimated).toMatch(/estimated automatically/);
    expect(customFoldWords.aboutEstimated).toMatch(/checked them by hand/);
    // The bundled list alone never carries the sentence.
    expect(renderToString(createElement(AboutSimulationText, { sources: bundled }))).not.toContain(escaped(customFoldWords.aboutEstimated));
    expect(customAboutSources(proteinStore.getState().proteins)).toEqual([]);
  });

  it('says so under a structure whose model is shorter than its entry (an end residue without coordinates)', async () => {
    // 1UBQ with the alpha carbon of its first residue taken out, as 1TEN is deposited.
    const whole = readFileSync(new URL('../../simulation/model/fixtures/1UBQ.cif', import.meta.url), 'utf8');
    const row = /^ATOM\s+\d+\s+C\s+CA\s+\.\s+MET\s.*\n/m.exec(whole);
    if (!row) throw new Error('fixture changed');
    const built = buildCustomModel({ id: '1UBQ', cifText: whole.replace(row[0], ''), title: 'UBIQUITIN' });
    if (!built.ok) throw new Error(built.reason);
    expect(built.model.n).toBe(75);
    expect(built.model.source.endsLeftOut).toEqual(['MET 1']);
    const custom = customAboutSources(withCustomProtein(proteinStore.getState().proteins, built.model));
    expect(custom[0].endsLeftOut).toEqual(['MET 1']);
    const sentence = endsLeftOutNote(['MET 1']);
    if (sentence === null) throw new Error('no sentence');
    expect(sentence).toMatch(/\(MET 1\)/);
    expect(sentence).toMatch(/one residue fewer than the viewer/);
    const html = renderToString(createElement(AboutSimulationText, { sources: custom }));
    expect(html.split(escaped(sentence)).length - 1).toBe(1);
    // A structure with nothing left out, and the four that come with the site, never carry it.
    const bundled = await loadAboutSources();
    for (const source of bundled) expect(source.endsLeftOut ?? []).toEqual([]);
    expect(renderToString(createElement(AboutSimulationText, { sources: bundled }))).not.toContain('so the folding model leaves');
    expect(renderToString(createElement(AboutSimulationText, { sources: [{ pdbId: '9XYZ', title: 'T', citation: 'C', estimated: true, endsLeftOut: [] }] }))).not.toContain('so the folding model leaves');
  });

  it('the page explains folding a structure from the viewer, and keeps its promises about the model', () => {
    const text = pages.aboutThisSimulation.html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/\s+/g, ' ');
    expect(text).toMatch(/Folding a structure from the viewer/);
    expect(text).toMatch(/estimated automatically/);
    expect(text).toMatch(/nobody has checked them by hand/);
    expect(text).toMatch(/fold slowly here or not at all/);
    expect(text).toMatch(/"Fold it yourself" is not offered for these proteins/);
  });

  it('says so while the list of structures is not there yet', () => {
    const html = renderToString(createElement(AboutSimulationText, { sources: null }));
    expect(html).toContain(escaped(foldWording.about.sourcesLoading));
  });
});
