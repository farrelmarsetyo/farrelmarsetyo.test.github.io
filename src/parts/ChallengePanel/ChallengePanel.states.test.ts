import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { foldWording } from '../../content/foldWording';
import { proteinStore } from '../../state/proteinStore';
import type { ProteinState } from '../../state/proteinStore';
import { ChallengePanel } from './ChallengePanel';

// The parts read the store as it is (see FoldControls.states.test.ts).
vi.mock('../../state/useProteinStore', () => ({
  useProteinStore: <T>(selector: (state: ProteinState) => T): T => selector(proteinStore.getState()),
}));

function render(variant: 'panel' | 'strip' = 'panel'): string {
  return renderToString(createElement(ChallengePanel, { variant }));
}

describe('ChallengePanel in each state', () => {
  beforeEach(() => {
    proteinStore.reset();
    proteinStore.setState({ capability: 'webgl', phase: 'folded', proteinId: '1L2Y' });
  });

  it('shows the best time for this protein next to the start button', () => {
    proteinStore.setState({ challenge: { active: false, elapsedMs: 0, won: false, score: 0, locked: 0, best: { '1L2Y': 67_400, '1UBQ': 5000 } } });
    const html = render();
    expect(html).toContain('>Fold it yourself</button>');
    expect(html).toContain('Best 1:07');
    proteinStore.setState({ proteinId: '1PGB' });
    expect(render()).not.toContain('Best');
  });

  it('during a game: the game\'s own score with the 90% goal, pairs locked, time as m:ss, Stop', () => {
    // The bar shows the game's smoothed score, not the live reading (q), which flickers and can pass the goal without a win.
    proteinStore.setState({ phase: 'challenge', q: 0.93, challenge: { active: true, elapsedMs: 83_900, won: false, score: 0.624, locked: 4, best: {} } });
    for (const variant of ['panel', 'strip'] as const) {
      const html = render(variant);
      expect(html).toContain(`challenge-panel--${variant}`);
      expect(html).toContain('Pairs locked: 4');
      // Once a pair has locked the player knows what to do: the instruction makes room.
      expect(html).not.toContain(foldWording.challenge.instruction);
      expect(html).toContain('Time 1:23');
      // The game's own count has its own word: it is not the live "% folded" shown over the protein.
      expect(html).toContain('Score 62%');
      expect(html).not.toContain('62% folded');
      expect(html).toContain('Goal 90%');
      expect(html).toMatch(/role="progressbar"[^>]*aria-valuenow="62"/);
      expect(html).toContain('width:62%');
      expect(html).toContain('left:90%');
      expect(html).toContain('>Stop</button>');
      expect(html).not.toContain('challenge-panel--won');
    }
  });

  it('before the first pair locks: says what to do', () => {
    proteinStore.setState({ phase: 'challenge', challenge: { active: true, elapsedMs: 0, won: false, score: 0.1, locked: 0, best: {} } });
    for (const variant of ['panel', 'strip'] as const) expect(render(variant)).toContain(foldWording.challenge.instruction);
  });

  it('after a win: the time, the bar where it was at the win, a quiet "new best", and another go', () => {
    proteinStore.setState({ phase: 'challenge', q: 0.99, challenge: { active: true, elapsedMs: 58_200, won: true, score: 0.91, locked: 12, best: { '1L2Y': 58_200 } } });
    const html = render();
    expect(html).toContain('width:91%');
    expect(html).not.toContain('Pairs locked');
    expect(html).toContain('challenge-panel--won');
    expect(html).toContain('Folded in 0:58');
    expect(html).toContain('New best');
    expect(html).toContain('Best 0:58');
    expect(html).toContain('>Try again</button>');
    expect(html).toContain('>Done</button>');
    expect(html).not.toContain('>Stop</button>');
    // Read aloud once.
    expect(html).toMatch(/role="status"[^>]*>Folded in 0:58</);
  });

  it('after a win that did not beat the best time: no "new best"', () => {
    proteinStore.setState({ phase: 'challenge', q: 0.93, challenge: { active: true, elapsedMs: 95_000, won: true, score: 0.9, locked: 12, best: { '1L2Y': 58_200 } } });
    const html = render();
    expect(html).toContain('Folded in 1:35');
    expect(html).not.toContain('New best');
    expect(html).toContain('Best 0:58');
  });

  it('keeps the bar inside its track whatever the score says', () => {
    proteinStore.setState({ phase: 'challenge', challenge: { active: true, elapsedMs: 0, won: false, score: 1.4, locked: 0, best: {} } });
    expect(render()).toContain('width:100%');
    proteinStore.setState({ phase: 'challenge', challenge: { active: true, elapsedMs: 0, won: false, score: -0.2, locked: 0, best: {} } });
    expect(render()).toContain('width:0%');
  });
});
