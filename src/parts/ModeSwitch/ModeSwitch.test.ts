import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wording } from '../../content';
import { proteinStore } from '../../state/proteinStore';
import type { ProteinState } from '../../state/proteinStore';
import { ModeSwitch } from './ModeSwitch';

// On the server the real hook always shows the starting state. Here the part
// reads the store as it is, so both positions of the switch can be looked at.
vi.mock('../../state/useProteinStore', () => ({
  useProteinStore: <T>(selector: (state: ProteinState) => T): T => selector(proteinStore.getState()),
}));

const words = wording.viewer;
const render = (): string => renderToString(createElement(ModeSwitch));

function option(html: string, label: string): string {
  const found = new RegExp(`<button[^>]*>${label}</button>`).exec(html);
  if (!found) throw new Error(`no option "${label}" in ${html}`);
  return found[0];
}

describe('the switch between Fold and View', () => {
  beforeEach(() => proteinStore.reset());
  afterEach(() => proteinStore.reset());

  it('has exactly two options, named for screen readers as one group', () => {
    const html = render();
    expect(html).toContain(`role="group" aria-label="${words.modeLabel}"`);
    expect(html.match(/<button/g)).toHaveLength(2);
  });

  it('marks Fold as the one that is showing when the site opens', () => {
    const html = render();
    expect(option(html, words.modeFold)).toContain('aria-pressed="true"');
    expect(option(html, words.modeView)).toContain('aria-pressed="false"');
  });

  it('marks View while the molecule viewer is shown', () => {
    proteinStore.setState({ mode: 'view' });
    const html = render();
    expect(option(html, words.modeFold)).toContain('aria-pressed="false"');
    expect(option(html, words.modeView)).toContain('aria-pressed="true"');
  });
});
