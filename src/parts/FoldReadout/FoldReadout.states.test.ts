import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { proteinStore } from '../../state/proteinStore';
import type { ProteinState } from '../../state/proteinStore';
import { FoldReadout } from './FoldReadout';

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
});
