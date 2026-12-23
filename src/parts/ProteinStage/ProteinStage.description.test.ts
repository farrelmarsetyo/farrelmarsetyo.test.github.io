// What a screen reader is told about the protein's canvas, and what a keyboard user is shown.
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { foldWording } from '../../content/foldWording';
import { proteinStore } from '../../state/proteinStore';
import type { ProteinState } from '../../state/proteinStore';
import { ProteinStage } from './ProteinStage';

// The part reads the store as it is (see FoldControls.states.test.ts).
vi.mock('../../state/useProteinStore', () => ({
  useProteinStore: <T>(selector: (state: ProteinState) => T): T => selector(proteinStore.getState()),
}));

describe('ProteinStage: the words around the canvas', () => {
  beforeEach(() => {
    proteinStore.reset();
  });

  it('says what the canvas shows, and keeps the keys in a line of their own that can be shown', () => {
    proteinStore.setState({ capability: 'webgl', phase: 'folding' });
    const html = renderToString(createElement(ProteinStage));
    expect(html).toMatch(/<p class="protein-stage__description" id="[^"]+">A live simulation of Villin headpiece: a chain of 35 beads/);
    expect(html).toMatch(new RegExp(`<p class="protein-stage__help" id="[^"]+">${foldWording.stage.keyboardHelp.replace(/[[\]]/g, '\\$&')}</p>`));
  });

  it('tells keyboard users how to pull a residue: the keys in the help are the keys the canvas listens to', () => {
    // FoldInteraction.ts: [ and ] choose, Shift + arrow pulls, letting go of Shift lets go.
    for (const key of ['[', ']', 'Shift', 'arrow']) expect(foldWording.stage.keyboardHelp).toContain(key);
  });

  it('without WebGL shows the sentence that says so, and neither the canvas text nor "Play folding"', () => {
    proteinStore.setState({ capability: 'static', phase: 'still', q: 1, rmsd: 0 });
    const html = renderToString(createElement(ProteinStage));
    expect(html).toContain('protein-stage__still');
    expect(html).toMatch(new RegExp(`<p class="protein-stage__message protein-stage__message--below" role="status">${foldWording.stage.noWebgl}</p>`));
    expect(foldWording.stage.noWebgl).toContain('WebGL');
    expect(foldWording.stage.noWebgl).toMatch(/[Ee]verything else on the site works/);
    expect(html).not.toContain('protein-stage__help');
    expect(html).not.toContain('protein-stage__play');
  });

  it('carries a sentence for a browser with JavaScript switched off, where "Loading" would never end', () => {
    // As the build writes the page: nothing has loaded yet.
    const html = renderToString(createElement(ProteinStage));
    expect(html).toContain(`<noscript><p class="protein-stage__message protein-stage__noscript">${foldWording.stage.noScript}</p></noscript>`);
    expect(html).toContain(foldWording.stage.loading);
    expect(foldWording.stage.noScript).toContain('JavaScript');
  });

  it('for someone who asked for less motion shows "Play folding" over the folded still', () => {
    proteinStore.setState({ capability: 'webgl', phase: 'still', q: 1, rmsd: 0, reducedMotion: true });
    const html = renderToString(createElement(ProteinStage));
    expect(html).toContain(`<button class="protein-stage__play" type="button">${foldWording.stage.playFolding}</button>`);
  });
});
