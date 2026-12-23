import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wording } from '../../content';
import { viewerStore, viewerUiStore } from '../../state/viewerStore';
import { UBIQUITIN_FACTS, cannotFold, errorState, readyState } from '../MoleculeView/testStates';
import { FoldOffer, StyleNotes } from './FoldOffer';
import { ViewerControls } from './ViewerControls';

// On the server the real hook always shows the starting state. Here the parts
// read the stores as they are, so each state can be rendered and looked at.
vi.mock('../../state/useStore', () => ({
  useStore: <T, R>(store: { getState(): T }, selector: (state: T) => R): R => selector(store.getState()),
}));
vi.mock('../ProteinStage/ProteinStage', () => ({ prepareProteinStage: async () => undefined }));

const words = wording.viewer;

function panel(): string {
  return renderToString(createElement(ViewerControls, { variant: 'panel' }));
}

/** "Fold this one" or the reason why not: shown in the viewer's corner on wide screens, behind "More" on phones. */
function offer(): string {
  return renderToString(createElement(FoldOffer));
}

/** The notes about how the structure is drawn: shown in the same two places. */
function notes(): string {
  return renderToString(createElement(StyleNotes));
}

function button(html: string, label: string): string {
  const found = new RegExp(`<button[^>]*>${label}</button>`).exec(html);
  if (!found) throw new Error(`no button "${label}" in ${html}`);
  return found[0];
}

/** The <select> under a label, with its options. */
function select(html: string, label: string): string {
  const found = new RegExp(`>${label}</label>.*?<select[^>]*>.*?</select>`, 's').exec(html);
  if (!found) throw new Error(`no choice "${label}" in ${html}`);
  return found[0].slice(found[0].indexOf('<select'));
}

function chosen(selectHtml: string): string {
  return /<option[^>]*selected=""[^>]*>([^<]*)</.exec(selectHtml)?.[1] ?? '';
}

beforeEach(() => {
  viewerStore.reset();
  viewerUiStore.reset();
});
afterEach(() => {
  viewerStore.reset();
  viewerUiStore.reset();
});

describe('ViewerControls before anything is loaded', () => {
  it('shows the id field with an example and a Load button, and loads nothing by itself', () => {
    const html = panel();
    expect(html).toContain(`>${words.pdbIdLabel}</label>`);
    expect(html).toMatch(new RegExp(`<input[^>]*placeholder="${words.pdbIdPlaceholder}"[^>]*value=""`));
    expect(button(html, words.load)).toContain('type="submit"');
    expect(viewerStore.getState().status).toBe('idle');
  });

  it('lets the style, the colouring and spin be chosen in advance, but not Reset view or Save picture', () => {
    const html = panel();
    expect(select(html, words.representation)).not.toContain('disabled');
    expect(select(html, words.colouring)).not.toContain('disabled');
    expect(button(html, words.spin)).not.toContain('disabled');
    expect(button(html, words.reset)).toContain('disabled=""');
    expect(button(html, words.screenshot)).toContain('disabled=""');
  });

  it('does not mention folding', () => {
    const html = panel();
    expect(html).not.toContain(words.foldThisOne);
    expect(html).not.toContain('cannot be folded');
  });

  it('names the group for screen readers', () => {
    expect(panel()).toContain(`aria-label="${words.controlsLabel}"`);
  });
});

describe('ViewerControls with a structure on screen', () => {
  beforeEach(() => viewerStore.setState(readyState()));

  it('shows the entry in the id field', () => {
    expect(panel()).toMatch(/<input[^>]*value="1UBQ"/);
  });

  it('offers the three drawing styles and the three colourings, with the current ones chosen', () => {
    viewerStore.setState({ representation: 'surface', colouring: 'b-factor' });
    const html = panel();
    const style = select(html, words.representation);
    for (const name of [words.cartoon, words.surface, words.ballAndStick]) expect(style).toContain(`>${name}</option>`);
    expect(chosen(style)).toBe(words.surface);
    const colour = select(html, words.colouring);
    for (const name of [words.colourByChain, words.colourBySecondaryStructure, words.colourByBFactor]) expect(colour).toContain(`>${name}</option>`);
    expect(chosen(colour)).toBe(words.colourByBFactor);
  });

  it('shows Spin as pressed while spinning', () => {
    expect(button(panel(), words.spin)).toContain('aria-pressed="false"');
    viewerStore.setState({ spin: true });
    expect(button(panel(), words.spin)).toContain('aria-pressed="true"');
  });

  it('switches Reset view and Save picture on', () => {
    const html = panel();
    expect(button(html, words.reset)).not.toContain('disabled');
    expect(button(html, words.screenshot)).not.toContain('disabled');
  });

  it('keeps Save picture reachable but waiting while a picture is being made', () => {
    viewerStore.setState({ working: true });
    const save = button(panel(), words.screenshot);
    expect(save).toContain('aria-disabled="true"');
    expect(save).not.toContain('disabled=""');
  });

  it('says that a very large structure is drawn as an outline, and holds the style at Cartoon', () => {
    viewerStore.setState({ representation: 'surface', facts: { ...UBIQUITIN_FACTS, detail: 'simplified' }, foldable: cannotFold('TOO_LARGE_TO_CHECK') });
    const html = panel();
    const style = select(html, words.representation);
    expect(style).toContain('disabled=""');
    expect(chosen(style)).toBe(words.cartoon);
    expect(notes()).toContain(words.simplifiedNote);
    expect(select(html, words.colouring)).not.toContain('disabled');
  });

  it('explains one flat colour when the entry has no B-factors, only while that colouring is chosen', () => {
    viewerStore.setState({ facts: { ...UBIQUITIN_FACTS, hasBFactors: false } });
    expect(notes()).not.toContain(words.noBFactorsNote);
    viewerStore.setState({ colouring: 'b-factor' });
    expect(notes()).toContain(words.noBFactorsNote);
  });

  it('is the same block whatever the structure: notes and "Fold this one" are not in the panel, so the content above it does not jump', () => {
    const plain = panel();
    const strip = (html: string): string => html.replace(/value="[^"]*"/g, '').replace(/ selected=""/g, '').replace(/ disabled=""/g, '');
    for (const state of [
      readyState({ id: '1CRN' }),
      readyState({ id: '4HHB', foldable: cannotFold('MULTIPLE_CHAINS', { proteinChains: 4 }) }),
      readyState({ id: '4V9D', facts: { ...UBIQUITIN_FACTS, detail: 'simplified' }, foldable: cannotFold('TOO_LARGE_TO_CHECK') }),
      readyState({ id: '2K39', colouring: 'b-factor', facts: { ...UBIQUITIN_FACTS, hasBFactors: false } }),
      readyState({ foldable: null, foldCheckFailed: true }),
    ]) {
      viewerStore.setState(state);
      const html = panel();
      expect(strip(html), state.id ?? '').toBe(strip(plain));
      expect(html).not.toContain(words.foldThisOne);
      expect(html).not.toContain('cannot be folded');
    }
  });
});

describe('"Fold this one" (the viewer\'s corner, or behind "More" on a phone)', () => {
  it('is offered for a small single protein, with a line saying that its settings are estimated', () => {
    viewerStore.setState(readyState({ id: '1CRN', title: 'CRAMBIN', pageUrl: 'https://www.rcsb.org/structure/1CRN' }));
    const html = offer();
    expect(button(html, words.foldThisOne)).not.toContain('disabled');
    expect(html).toContain(words.foldThisOneHint);
    expect(html).not.toContain(words.foldThisOneHintBundled);
  });

  it('says "measured", not "estimated", for a protein that comes with the site', () => {
    viewerStore.setState(readyState());
    const html = offer();
    expect(button(html, words.foldThisOne)).not.toContain('disabled');
    expect(html).toContain(words.foldThisOneHintBundled);
    expect(html).not.toContain(words.foldThisOneHint);
  });

  it('is replaced by the reason when the structure cannot be folded', () => {
    viewerStore.setState(readyState({ id: '4HHB', foldable: cannotFold('MULTIPLE_CHAINS', { proteinChains: 4 }) }));
    const html = offer();
    expect(html).not.toContain(`>${words.foldThisOne}</button>`);
    expect(html).toContain('4 protein chains');
    viewerStore.setState({ foldable: cannotFold('TOO_MANY_RESIDUES', { residues: 164 }) });
    expect(offer()).toContain('164 residues');
    viewerStore.setState({ foldable: cannotFold('NO_PROTEIN', { proteinChains: 0, residues: 0 }) });
    expect(offer()).toContain(words.cannotFoldNoProtein);
  });

  it('says that the model is being built, and waits', () => {
    viewerStore.setState(readyState());
    viewerUiStore.setState({ foldBuilding: true });
    const html = offer();
    expect(button(html, words.foldBuilding)).toContain('aria-disabled="true"');
    expect(html).not.toContain(`>${words.foldThisOne}</button>`);
  });

  it('says when the model could not be built, naming the entry, and offers the button again', () => {
    viewerStore.setState(readyState());
    viewerUiStore.setState({ foldFailedFor: '1UBQ', foldFailedCode: 'FAILED' });
    const html = offer();
    expect(html).toContain('A folding model could not be built from 1UBQ');
    expect(button(html, words.foldThisOne)).not.toContain('disabled');
    // A browser in which the simulation does not run gets that reason instead.
    viewerUiStore.setState({ foldFailedFor: '1UBQ', foldFailedCode: 'NO_STAGE' });
    expect(offer()).toContain(words.foldNoSimulation);
    // A failure of another entry is not shown here.
    viewerUiStore.setState({ foldFailedFor: '1CRN', foldFailedCode: 'FAILED' });
    expect(offer()).not.toContain('could not build');
  });

  it('is not shown while an entry is loading or failed', () => {
    viewerStore.setState({ ...readyState(), status: 'loading', facts: null, foldable: null });
    expect(offer()).toBe('');
    viewerStore.setState(errorState('not-found', { id: '9ZZZ' }));
    expect(offer()).toBe('');
    const html = panel();
    // The id that failed stays in the field, ready to be corrected.
    expect(html).toMatch(/<input[^>]*value="9ZZZ"/);
    expect(button(html, words.reset)).toContain('disabled=""');
  });

  it('says nothing for the moment between the picture and the answer to "can it be folded?"', () => {
    viewerStore.setState(readyState({ foldable: null }));
    expect(offer()).toBe('');
  });

  it('does not blame the structure when the question could not be asked: says so, and offers to check again', () => {
    viewerStore.setState(readyState({ foldable: null, foldCheckFailed: true }));
    const html = offer();
    expect(html).toContain(words.foldCheckFailed.replace(/"/g, '&quot;'));
    expect(button(html, words.foldCheckAgain)).not.toContain('disabled');
    expect(html).not.toContain(words.cannotFoldOther);
    expect(html).not.toContain(`>${words.foldThisOne}</button>`);
  });
});

describe('ViewerControls on a phone (the bar)', () => {
  it('shows the id field, Load and "More" in one row, with the rest behind "More"', () => {
    viewerStore.setState(readyState());
    const html = renderToString(createElement(ViewerControls, { variant: 'bar' }));
    expect(html).toContain('viewer-controls--bar');
    expect(html).toMatch(/<input[^>]*value="1UBQ"/);
    expect(button(html, words.load)).toContain('type="submit"');
    expect(button(html, wording.controls.more)).toContain('aria-expanded="false"');
    // The label is there for screen readers, not for the eye.
    expect(html).toMatch(new RegExp(`<label class="visually-hidden"[^>]*>${words.pdbIdLabel}</label>`));
    expect(html).not.toContain(`>${words.spin}</button>`);
    // "Fold this one" is behind "More" here, not in the row.
    expect(html).not.toContain(words.foldThisOne);
  });
});
