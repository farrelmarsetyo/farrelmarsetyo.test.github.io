import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wording } from '../../content';
import { proteinStore } from '../../state/proteinStore';
import type { ProteinState } from '../../state/proteinStore';
import { layoutStore } from '../../state/layoutStore';
import { viewerStore } from '../../state/viewerStore';
import { MoleculeView } from './MoleculeView';
import { UBIQUITIN_FACTS, errorState, readyState } from './testStates';

// On the server the real hooks always show the starting state. Here the part
// reads the stores as they are, so each state can be rendered and looked at.
// (Effects do not run on the server: the viewer's code is never asked for here.)
vi.mock('../../state/useStore', () => ({
  useStore: <T, R>(store: { getState(): T }, selector: (state: T) => R): R => selector(store.getState()),
}));
vi.mock('../../state/useProteinStore', () => ({
  useProteinStore: <T>(selector: (state: ProteinState) => T): T => selector(proteinStore.getState()),
}));

const breakpoint = vi.hoisted(() => ({ now: 'unknown' as 'unknown' | 'phone' | 'desktop' }));
vi.mock('../../state/breakpoint', async (original) => ({ ...(await original<typeof import('../../state/breakpoint')>()), useBreakpoint: () => breakpoint.now }));

const words = wording.viewer;
const render = (shown = true): string => renderToString(createElement(MoleculeView, { shown }));

/** What is inside the polite status region. */
function status(html: string): string {
  return /<div class="molecule-view__status" role="status">(.*)<\/div><\/div>$/s.exec(html)?.[1] ?? '';
}

/** React writes text with these characters escaped. */
const escaped = (text: string): string => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');

beforeEach(() => {
  viewerStore.reset();
  proteinStore.reset();
  layoutStore.reset();
  breakpoint.now = 'unknown';
});
afterEach(() => {
  viewerStore.reset();
  proteinStore.reset();
  layoutStore.reset();
});

describe('MoleculeView before anything is loaded', () => {
  it('says how to get the id field back while the side columns are hidden (wide screens)', () => {
    layoutStore.setState({ sidebarsHidden: true });
    // Not known to be a wide screen (the first render, a phone): the ordinary sentence.
    expect(status(render())).toContain(escaped(words.empty));
    breakpoint.now = 'desktop';
    const said = status(render());
    expect(said).toContain(escaped(words.emptySidebarsHidden.replace('{button}', wording.toolbar.showSidebars)));
    expect(said).not.toContain(escaped(words.empty));
  });

  it('asks for a PDB id, with an example, and shows no entry', () => {
    const html = render();
    expect(status(html)).toContain(escaped(words.empty));
    expect(words.empty).toContain('1UBQ');
    expect(html).not.toContain('molecule-view__entry');
    expect(html).toContain('data-status="idle"');
  });

  it('keeps the keyboard off the empty 3D area', () => {
    expect(render()).toMatch(/class="molecule-view__host"[^>]*tabindex="-1"/);
  });

  it('is on the page but hidden while Fold mode is shown', () => {
    expect(render(false)).toMatch(/^<div class="molecule-view" hidden=""/);
    expect(render(true)).not.toMatch(/^<div class="molecule-view" hidden/);
  });
});

describe('MoleculeView while an entry is on its way', () => {
  it('says which entry is being fetched, in one line, with a link to its page already', () => {
    viewerStore.setState({ id: '4HHB', status: 'loading', phase: 'downloading', pageUrl: 'https://www.rcsb.org/structure/4HHB' });
    const html = render();
    expect(status(html)).toContain('4HHB');
    expect(status(html)).not.toContain('<button');
    expect(html).toContain('href="https://www.rcsb.org/structure/4HHB"');
    expect(html).toContain('data-status="loading"');
  });

  it('then says that it is being drawn', () => {
    viewerStore.setState({ id: '4HHB', status: 'loading', phase: 'downloading' });
    const fetching = status(render());
    viewerStore.setState({ phase: 'drawing' });
    expect(status(render())).not.toBe(fetching);
  });

  it('says that the viewer itself is being got ready when the file is here first, not that the file is still being fetched', () => {
    viewerStore.setState({ id: '4HHB', status: 'loading', phase: 'starting' });
    const said = status(render());
    expect(said).toContain(escaped(words.starting.replace('{id}', '4HHB')));
    expect(said).not.toContain('Protein Data Bank');
    expect(said).not.toContain('<button');
  });

  it('says so when the viewer has not arrived after a long wait, and offers to reload the page', () => {
    viewerStore.setState({ id: '4HHB', status: 'loading', phase: 'starting', slow: true });
    const said = status(render());
    expect(said).toContain(escaped(words.viewerSlow));
    expect(said).toContain(`>${words.reload}</button>`);
  });
});

describe('MoleculeView with a structure on screen', () => {
  beforeEach(() => viewerStore.setState(readyState()));

  it('shows the id as a link to the entry at the Protein Data Bank, in a new tab, and says so', () => {
    const html = render();
    expect(html).toMatch(/<a class="molecule-view__id" href="https:\/\/www\.rcsb\.org\/structure\/1UBQ" target="_blank" rel="noopener noreferrer">/);
    expect(html.replace(/<!-- -->/g, '')).toContain(`(${wording.accessibility.externalLink})`);
  });

  it('shows the title and the three numbers', () => {
    const html = render();
    expect(html).toContain('STRUCTURE OF UBIQUITIN REFINED AT 1.8 ANGSTROMS RESOLUTION');
    expect(html).toContain('Chains 1 · Residues 76 · Atoms 660');
  });

  it('lets the keyboard reach the 3D area and describes it in words', () => {
    const html = render();
    const host = /<div class="molecule-view__host"[^>]*>/.exec(html)?.[0] ?? '';
    expect(host).toContain('role="application"');
    expect(host).toContain('tabindex="0"');
    expect(host).toContain('1UBQ');
    const describedBy = /aria-describedby="([^"]+)"/.exec(host)?.[1];
    expect(describedBy).toBeDefined();
    const description = new RegExp(`<p class="visually-hidden" id="${describedBy}">([^<]*)</p>`).exec(html)?.[1] ?? '';
    expect(description).toContain('76');
    expect(description).toContain(escaped(words.keyboardHelp));
  });

  it('tells a screen reader that the structure has arrived, and shows nothing in the middle of the picture', () => {
    const said = status(render());
    expect(said).toBe(`<p class="visually-hidden">${words.shown.replace('{id}', '1UBQ')}</p>`);
  });

  it('says "working" while a style is being worked out or a picture is being made: read out once, and shown under the entry', () => {
    viewerStore.setState({ working: true });
    const html = render();
    expect(status(html)).toBe(`<p class="visually-hidden">${escaped(words.working)}</p>`);
    expect(html).toContain(`<p class="molecule-view__working" aria-hidden="true">${escaped(words.working)}</p>`);
    viewerStore.setState({ working: false });
    expect(render()).not.toContain('molecule-view__working');
  });

  it('offers "Fold this one" in its corner for a small single protein, and the reason for one that cannot be folded', () => {
    const corner = (html: string): string => /<div class="molecule-view__corner">(.*?)<\/div><div class="molecule-view__status"/s.exec(html)?.[1] ?? '';
    expect(corner(render())).toContain(`>${words.foldThisOne}</button>`);
    viewerStore.setState({ id: '4HHB', foldable: { ok: false, code: 'MULTIPLE_CHAINS', reason: 'x', proteinChains: 4, residues: 146, chain: 'A', limit: 120 } });
    expect(corner(render())).toContain('4 protein chains');
    expect(corner(render())).not.toContain('<button');
    // A very large structure: the note that only an outline is drawn sits there too.
    viewerStore.setState({ facts: { ...UBIQUITIN_FACTS, detail: 'simplified' } });
    expect(corner(render())).toContain(escaped(words.simplifiedNote));
  });

  it('says when only the first of several models is shown', () => {
    viewerStore.setState({ facts: { ...UBIQUITIN_FACTS, models: 38 } });
    expect(render()).toContain('38');
  });

  it('shows the residue under the pointer to the eye only', () => {
    viewerStore.setState({ hovered: { residue: 'LYS', number: '48', chain: 'A' } });
    const html = render();
    const line = /<p class="molecule-view__hovered"[^>]*>[^<]*<\/p>/.exec(html)?.[0] ?? '';
    expect(line).toContain('aria-hidden="true"');
    expect(line).toContain('LYS');
    expect(line).toContain('48');
  });

  it('shows an entry without a title without an empty line', () => {
    viewerStore.setState({ title: '' });
    expect(render()).not.toContain('molecule-view__title');
  });
});

describe('MoleculeView when an entry cannot be shown', () => {
  it('quotes only the start of a very long piece of text that was typed or pasted', () => {
    viewerStore.setState(errorState('invalid-id', { id: `https://example.com/${'x'.repeat(200)}` }));
    const said = status(render());
    expect(said).toContain('https://example.com/xxxx');
    expect(said).toContain('…');
    expect(said).not.toContain('x'.repeat(60));
  });

  it('explains an id that cannot be one, with nothing to press', () => {
    viewerStore.setState(errorState('invalid-id', { id: 'ABCDE' }));
    const html = render();
    expect(status(html)).toContain('ABCDE');
    expect(status(html)).not.toContain('<button');
    expect(status(html)).not.toContain('<a ');
    expect(html).not.toContain('molecule-view__entry');
    expect(html).toContain('data-status="error"');
  });

  it('says that the Protein Data Bank has no such entry', () => {
    viewerStore.setState(errorState('not-found', { id: '9ZZZ' }));
    expect(status(render())).toContain('9ZZZ');
    expect(status(render())).not.toContain('<button');
  });

  it('offers "Try again" when the Protein Data Bank could not be reached', () => {
    viewerStore.setState(errorState('network'));
    expect(status(render())).toContain(`>${words.tryAgain}</button>`);
  });

  it('offers the outline and the entry\'s own page for a very large entry', () => {
    viewerStore.setState(errorState('too-large', { id: '4V9D', canShowAnyway: true, megabytes: 212 }));
    const html = status(render());
    expect(html).toContain(`>${words.showAnyway}</button>`);
    expect(html).toContain('href="https://www.rcsb.org/structure/4V9D"');
    expect(html).toContain('212');
  });

  it('offers only the entry\'s own page for one that is beyond a browser', () => {
    viewerStore.setState(errorState('too-large', { id: '4V9D', canShowAnyway: false }));
    const html = status(render());
    expect(html).not.toContain('<button');
    expect(html).toContain('href="https://www.rcsb.org/structure/4V9D"');
  });

  it('gives the link to the Protein Data Bank when this browser cannot draw 3D', () => {
    viewerStore.setState(errorState('no-webgl'));
    const html = status(render());
    expect(html).toContain(escaped(words.errorNoWebgl.split('{id}')[0] ?? ''));
    expect(html).toContain('href="https://www.rcsb.org/structure/1UBQ"');
    expect(html).not.toContain('<button');
  });

  it('offers "Try again" when the viewer itself could not be loaded, or the file was not a structure', () => {
    viewerStore.setState(errorState('viewer-failed'));
    expect(status(render())).toContain(`>${words.tryAgain}</button>`);
    viewerStore.setState(errorState('not-a-structure'));
    expect(status(render())).toContain(`>${words.tryAgain}</button>`);
  });

  it('never shows the developer detail of an error', () => {
    for (const kind of ['invalid-id', 'not-found', 'network', 'too-large', 'not-a-structure', 'no-webgl', 'viewer-failed'] as const) {
      viewerStore.setState(errorState(kind));
      expect(render(), kind).not.toContain('for developers only');
    }
  });
});
