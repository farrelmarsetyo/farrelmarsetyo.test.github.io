import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { proteinStore } from '../../state/proteinStore';
import type { ProteinState } from '../../state/proteinStore';
import { ANNOUNCE_AFTER_MS, ANNOUNCE_FOR_MS, FOLD_PERCENT_ID, FOLD_PHASE_ID, FoldReadout, announcementFor } from './FoldReadout';

// The parts read the store as it is (see FoldControls.states.test.ts).
vi.mock('../../state/useProteinStore', () => ({
  useProteinStore: <T>(selector: (state: ProteinState) => T): T => selector(proteinStore.getState()),
}));

function text(testId: string): string {
  const html = renderToString(createElement(FoldReadout));
  const found = new RegExp(`data-testid="${testId}"[^>]*>([^<]*)<`).exec(html);
  if (!found) throw new Error(`no ${testId} in ${html}`);
  return found[1];
}

describe('FoldReadout in each state', () => {
  beforeEach(() => {
    proteinStore.reset();
    proteinStore.setState({ capability: 'webgl', phase: 'folding' });
  });

  it('shows Q as a whole percentage', () => {
    proteinStore.setState({ q: 0.874 });
    expect(text('percent')).toBe('87% folded');
    proteinStore.setState({ q: 1 });
    expect(text('percent')).toBe('100% folded');
    proteinStore.setState({ q: 0 });
    expect(text('percent')).toBe('0% folded');
  });

  it('shows RMSD in Å with one decimal, in a field that does not change width', () => {
    proteinStore.setState({ rmsd: 2.14 });
    expect(text('rmsd')).toBe('RMSD \u20072.1 Å');
    proteinStore.setState({ rmsd: 31.26 });
    expect(text('rmsd')).toBe('RMSD 31.3 Å');
  });

  it('names what the chain is doing', () => {
    proteinStore.setState({ phase: 'folded' });
    expect(text('phase')).toBe('Folded');
    proteinStore.setState({ phase: 'challenge' });
    expect(text('phase')).toBe('Your turn');
  });

  it('shows no numbers when the simulation is not running (the sentence that says why is ProteinStage\'s)', () => {
    proteinStore.setState({ phase: 'error', error: 'This protein could not be loaded.', q: 0.23 });
    const html = renderToString(createElement(FoldReadout));
    expect(html).not.toContain('This protein could not be loaded.');
    expect(text('percent')).toBe('–% folded');
    expect(text('phase')).toBe('Not running');
  });

  it('says "Not running", not "Loading", when the 3D code itself did not arrive', () => {
    proteinStore.setState({ capability: 'none', phase: 'loading', q: 0 });
    expect(text('phase')).toBe('Not running');
    expect(text('percent')).toBe('–% folded');
    expect(text('rmsd')).toBe('RMSD – Å');
  });

  it('the sentence for screen readers carries the percentage that is on screen', () => {
    // A still, folded protein (reduced motion) is 100% folded, not 0%.
    expect(announcementFor('still', 1)).toBe('Folded. 100% folded.');
    expect(announcementFor('folding', 0.204)).toBe('Folding. 20% folded.');
    expect(announcementFor('error', 0.5)).toBe('Not running');
    // Said a moment after the change (the store then holds the new protein's numbers), and not left in the page.
    expect(ANNOUNCE_AFTER_MS).toBeGreaterThanOrEqual(500);
    expect(ANNOUNCE_FOR_MS).toBeGreaterThan(ANNOUNCE_AFTER_MS);
  });

  it('shows nothing next to the still drawing of a browser without WebGL: no numbers are made up for a picture', () => {
    proteinStore.setState({ capability: 'static', phase: 'still', q: 1, rmsd: 0 });
    expect(renderToString(createElement(FoldReadout))).toBe('');
  });

  it('gives the lines that say what the chain is doing the ids the canvas is described by', () => {
    proteinStore.setState({ q: 0.62 });
    const html = renderToString(createElement(FoldReadout));
    expect(html).toMatch(new RegExp(`id="${FOLD_PERCENT_ID}"[^>]*>62% folded<`));
    expect(html).toMatch(new RegExp(`id="${FOLD_PHASE_ID}"[^>]*>Folding<`));
  });
});
