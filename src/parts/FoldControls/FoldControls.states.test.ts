import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { proteinStore } from '../../state/proteinStore';
import type { ProteinState } from '../../state/proteinStore';
import { FoldControls } from './FoldControls';

// On the server the real hook always shows the starting state. Here the parts
// read the store as it is, so each state can be rendered and looked at.
vi.mock('../../state/useProteinStore', () => ({
  useProteinStore: <T>(selector: (state: ProteinState) => T): T => selector(proteinStore.getState()),
}));

function panel(): string {
  return renderToString(createElement(FoldControls, { variant: 'panel' }));
}

function button(html: string, label: string): string {
  const found = new RegExp(`<button[^>]*>${label}</button>`).exec(html);
  if (!found) throw new Error(`no button "${label}" in ${html}`);
  return found[0];
}

describe('FoldControls in each state', () => {
  beforeEach(() => {
    proteinStore.reset();
    proteinStore.setState({ capability: 'webgl', phase: 'folded' });
  });

  it('shows Pause, not pressed, while running', () => {
    const pause = button(panel(), 'Pause');
    expect(pause).toContain('data-on="false"');
    expect(pause).not.toContain('disabled');
  });

  it('shows Resume, pressed, while paused', () => {
    proteinStore.setState({ paused: true });
    expect(button(panel(), 'Resume')).toContain('data-on="true"');
  });

  it('offers "Fold again" once the chain is open', () => {
    proteinStore.setState({ phase: 'unfolding' });
    expect(panel()).toContain('>Fold again</button>');
    proteinStore.setState({ phase: 'unfolded' });
    expect(panel()).toContain('>Fold again</button>');
    proteinStore.setState({ phase: 'folding' });
    expect(panel()).toContain('>Unfold</button>');
  });

  it('shows the heat as a whole number', () => {
    proteinStore.setState({ heat: 61.7 });
    const html = panel();
    expect(html).toMatch(/<input[^>]*value="62"/);
    expect(html).toContain('aria-valuetext="62 out of 100"');
  });

  it('shows the chosen protein', () => {
    proteinStore.setState({ proteinId: '1UBQ' });
    const html = panel();
    expect(html).toContain('Ubiquitin');
    expect(html).toContain('aria-label="Ubiquitin 1UBQ, 76 residues. Choose a protein"');
  });

  it('switches off Unfold and the heat slider while "Fold it yourself" runs (the game has its own temperature)', () => {
    proteinStore.setState({ phase: 'challenge', challenge: { active: true, elapsedMs: 3000, won: false, score: 0.2, locked: 1, best: {} } });
    const html = panel();
    expect(button(html, 'Unfold')).toContain('disabled');
    expect(html).toMatch(/<input[^>]*disabled/);
    expect(button(html, 'Pause')).not.toContain('disabled');
    expect(html).toContain('>Stop</button>');
  });

  it('switches off what needs the live view when there is none', () => {
    for (const patch of [{ capability: 'static' }, { capability: 'none' }, { phase: 'error' }] as Partial<ProteinState>[]) {
      proteinStore.reset();
      proteinStore.setState({ capability: 'webgl', phase: 'folded', ...patch });
      const html = panel();
      for (const label of ['Unfold', 'Pause', 'Reset view', 'Fold it yourself']) expect(button(html, label)).toContain('disabled');
      expect(html).toMatch(/<input[^>]*disabled/);
      // Reading about the simulation and choosing a protein still work.
      expect(button(html, 'About this simulation')).not.toContain('disabled');
      expect(html).not.toMatch(/<button[^>]*aria-haspopup="listbox"[^>]*disabled/);
    }
  });

  it('holds back what would be lost while the protein is still loading', () => {
    proteinStore.setState({ capability: 'pending', phase: 'loading' });
    const html = panel();
    for (const label of ['Unfold', 'Pause', 'Reset view', 'Fold it yourself']) expect(button(html, label)).toContain('disabled');
    // The heat is remembered and the protein starts from it; choosing a protein works too.
    expect(html).not.toMatch(/<input[^>]*disabled/);
    expect(html).not.toMatch(/<button[^>]*aria-haspopup="listbox"[^>]*disabled/);
    const bar = renderToString(createElement(FoldControls, { variant: 'bar' }));
    expect(button(bar, 'Unfold')).toContain('disabled');
    expect(button(bar, 'More')).not.toContain('disabled');
  });

  it('cannot pause a protein that is held still (reduced motion)', () => {
    proteinStore.setState({ phase: 'still' });
    const html = panel();
    expect(button(html, 'Pause')).toContain('disabled');
    expect(button(html, 'Unfold')).not.toContain('disabled');
  });

  it('shows the game above the bar on small screens', () => {
    proteinStore.setState({ phase: 'challenge', challenge: { active: true, elapsedMs: 3000, won: false, score: 0.2, locked: 1, best: {} } });
    const html = renderToString(createElement(FoldControls, { variant: 'bar' }));
    expect(html).toContain('challenge-panel--strip');
    expect(html).toContain('>Stop</button>');
  });
});
