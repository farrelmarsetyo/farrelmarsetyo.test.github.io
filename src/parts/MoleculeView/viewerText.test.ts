import { describe, expect, it } from 'vitest';
import { wording } from '../../content';
import type { ViewerErrorKind } from '../../viewer';
import { CAN_FOLD, UBIQUITIN_FACTS, cannotFold, readyState, viewerError } from './testStates';
import { cannotFoldReason, colouringName, describeStructure, errorActions, errorMessage, factsLine, formatCount, loadingMessage, representationName } from './viewerText';

const PAGE = 'https://www.rcsb.org/structure/1UBQ';
const KINDS: ViewerErrorKind[] = ['invalid-id', 'not-found', 'network', 'too-large', 'not-a-structure', 'no-webgl', 'viewer-failed'];

describe('what the viewer says when a structure cannot be shown', () => {
  it('has a sentence for every kind of trouble, with nothing left to fill in and nothing meant for developers', () => {
    for (const kind of KINDS) {
      for (const canShowAnyway of [false, true]) {
        const message = errorMessage(viewerError(kind, { canShowAnyway, megabytes: 212, detail: 'TypeError: failed to fetch' }));
        expect(message.length, kind).toBeGreaterThan(20);
        expect(message, kind).not.toMatch(/[{}]/);
        expect(message, kind).not.toContain('TypeError');
        expect(message, kind).not.toContain('undefined');
      }
    }
  });

  it('names what was typed when it cannot be a PDB id, and says what one looks like', () => {
    const message = errorMessage(viewerError('invalid-id', { id: 'hello world' }));
    expect(message).toContain('"hello world"');
    expect(message).toContain('1UBQ');
  });

  it('names the entry the Protein Data Bank does not have', () => {
    expect(errorMessage(viewerError('not-found', { id: '9ZZZ' }))).toContain('9ZZZ');
  });

  it('tells a large entry that can be drawn as an outline from one that cannot be shown at all', () => {
    const outline = errorMessage(viewerError('too-large', { id: '4V9D', canShowAnyway: true, megabytes: 212 }));
    const refused = errorMessage(viewerError('too-large', { id: '4V9D', canShowAnyway: false, megabytes: 900 }));
    expect(outline).not.toBe(refused);
    expect(outline).toContain('212');
    expect(refused).not.toContain('900');
    // Without a size from the server, no "about 0 MB".
    expect(errorMessage(viewerError('too-large', { canShowAnyway: true, megabytes: 0 }))).not.toMatch(/\b0\b/);
  });

  it('offers a way forward that fits the trouble', () => {
    expect(errorActions(viewerError('network'), PAGE)).toEqual({ tryAgain: true, showAnyway: false, entryLink: false });
    expect(errorActions(viewerError('viewer-failed'), PAGE)).toEqual({ tryAgain: true, showAnyway: false, entryLink: false });
    expect(errorActions(viewerError('not-a-structure'), PAGE)).toEqual({ tryAgain: true, showAnyway: false, entryLink: true });
    expect(errorActions(viewerError('too-large', { canShowAnyway: true }), PAGE)).toEqual({ tryAgain: false, showAnyway: true, entryLink: true });
    expect(errorActions(viewerError('too-large', { canShowAnyway: false }), PAGE)).toEqual({ tryAgain: false, showAnyway: false, entryLink: true });
    // No WebGL: the structure can still be looked at on the Protein Data Bank's own page.
    expect(errorActions(viewerError('no-webgl'), PAGE)).toEqual({ tryAgain: false, showAnyway: false, entryLink: true });
    // Nothing to retry and no page to link to: the sentence itself says to check the id.
    expect(errorActions(viewerError('invalid-id'), '')).toEqual({ tryAgain: false, showAnyway: false, entryLink: false });
    expect(errorActions(viewerError('not-found'), PAGE)).toEqual({ tryAgain: false, showAnyway: false, entryLink: false });
  });

  it('never offers a link without an address', () => {
    for (const kind of KINDS) expect(errorActions(viewerError(kind, { canShowAnyway: true }), '').entryLink, kind).toBe(false);
  });
});

describe('the loading line', () => {
  it('says which entry is being fetched, then that it is being drawn', () => {
    const fetching = loadingMessage({ status: 'loading', phase: 'downloading', id: '4HHB' });
    const drawing = loadingMessage({ status: 'loading', phase: 'drawing', id: '4HHB' });
    expect(fetching).toContain('4HHB');
    expect(drawing).toContain('4HHB');
    expect(fetching).not.toBe(drawing);
  });

  it('is empty when nothing is on its way', () => {
    expect(loadingMessage({ status: 'idle', phase: null, id: null })).toBe('');
    expect(loadingMessage({ status: 'ready', phase: null, id: '4HHB' })).toBe('');
    expect(loadingMessage({ status: 'error', phase: null, id: '4HHB' })).toBe('');
  });
});

describe('the numbers and names', () => {
  it('writes large counts with commas', () => {
    expect(formatCount(660)).toBe('660');
    expect(formatCount(292354)).toBe('292,354');
  });

  it('puts chains, residues and atoms in one line', () => {
    expect(factsLine({ ...UBIQUITIN_FACTS, atoms: 4779, chains: 4, residues: 574 })).toBe('Chains 4 · Residues 574 · Atoms 4,779');
  });

  it('names every drawing style and colouring from wording.yml', () => {
    expect(representationName('cartoon')).toBe(wording.viewer.cartoon);
    expect(representationName('surface')).toBe(wording.viewer.surface);
    expect(representationName('ball-and-stick')).toBe(wording.viewer.ballAndStick);
    expect(colouringName('chain')).toBe(wording.viewer.colourByChain);
    expect(colouringName('secondary-structure')).toBe(wording.viewer.colourBySecondaryStructure);
    expect(colouringName('b-factor')).toBe(wording.viewer.colourByBFactor);
  });
});

describe('the text a screen reader reads for the 3D view', () => {
  it('is empty while no structure is on screen', () => {
    expect(describeStructure({ ...readyState(), status: 'loading', facts: null })).toBe('');
    expect(describeStructure({ ...readyState(), status: 'idle', id: null, facts: null })).toBe('');
  });

  it('names the entry, its size, how it is drawn and the keys that move it', () => {
    const text = describeStructure(readyState({ representation: 'surface', colouring: 'secondary-structure' }));
    expect(text).toContain('1UBQ');
    expect(text).toContain('STRUCTURE OF UBIQUITIN');
    expect(text).toContain('76');
    expect(text).toContain('660');
    expect(text.toLowerCase()).toContain(wording.viewer.surface.toLowerCase());
    expect(text).toContain(wording.viewer.keyboardHelp);
    expect(text).not.toMatch(/[{}]/);
  });

  it('names the other molecules, and says when only the first of several models is shown', () => {
    const text = describeStructure(readyState({ facts: { ...UBIQUITIN_FACTS, ligands: 4, ligandNames: ['HEM', 'PO4'], models: 38 } }));
    expect(text).toContain('HEM, PO4');
    expect(text).toContain('38');
    expect(describeStructure(readyState())).not.toContain('HEM');
  });

  it('says that a very large structure is drawn as an outline, whatever style was chosen', () => {
    const text = describeStructure(readyState({ representation: 'ball-and-stick', facts: { ...UBIQUITIN_FACTS, detail: 'simplified', ligandNames: ['MG'] } }));
    expect(text).toContain(wording.viewer.simplifiedNote);
    expect(text.toLowerCase()).not.toContain(wording.viewer.ballAndStick.toLowerCase());
    // Ligands are not drawn in the outline, so they are not described.
    expect(text).not.toContain('MG');
  });

  it('describes an entry without a title by its id', () => {
    expect(describeStructure(readyState({ title: '  ' }))).not.toMatch(/\s{2,}/);
  });
});

describe('why "Fold this one" is not offered', () => {
  it('says nothing when it is offered, or when nothing is known yet', () => {
    expect(cannotFoldReason(null)).toBeNull();
    expect(cannotFoldReason(CAN_FOLD)).toBeNull();
  });

  it('gives the number that is in the way', () => {
    expect(cannotFoldReason(cannotFold('MULTIPLE_CHAINS', { proteinChains: 4 }))).toContain('4 protein chains');
    const tooLong = cannotFoldReason(cannotFold('TOO_MANY_RESIDUES', { residues: 164 }));
    expect(tooLong).toContain('164');
    expect(tooLong).toContain('120');
    expect(cannotFoldReason(cannotFold('TOO_FEW_RESIDUES', { residues: 9 }))).toContain('9');
    expect(cannotFoldReason(cannotFold('TOO_LARGE_TO_CHECK', { proteinChains: 0, residues: 0 }))).toContain('120');
  });

  it('has a sentence for a structure without protein, with DNA or RNA, or with residues missing', () => {
    expect(cannotFoldReason(cannotFold('NO_PROTEIN', { proteinChains: 0, residues: 0 }))).toBe(wording.viewer.cannotFoldNoProtein);
    expect(cannotFoldReason(cannotFold('NUCLEIC_ACID', { nucleicChains: 2 }))).toBe(wording.viewer.cannotFoldNucleicAcid);
    expect(cannotFoldReason(cannotFold('MISSING_CA'))).toBe(wording.viewer.cannotFoldMissingAtom);
    expect(cannotFoldReason(cannotFold('CHAIN_BREAK'))).toBe(wording.viewer.cannotFoldGap);
    // When the file says which residues are missing, so does the sentence.
    expect(cannotFoldReason(cannotFold('CHAIN_BREAK', { gap: { after: 22, before: 28 } }))).toContain('23 to 27');
  });

  it('falls back to one plain sentence for anything else, and never leaves a {word} unfilled', () => {
    for (const code of ['NO_CONTACTS', 'BAD_COORDINATES', 'UNREADABLE'] as const) expect(cannotFoldReason(cannotFold(code))).toBe(wording.viewer.cannotFoldOther);
    for (const code of ['NO_PROTEIN', 'MULTIPLE_CHAINS', 'TOO_MANY_RESIDUES', 'TOO_FEW_RESIDUES', 'CHAIN_BREAK', 'MISSING_CA', 'NO_CONTACTS', 'BAD_COORDINATES', 'TOO_LARGE_TO_CHECK', 'UNREADABLE', 'NUCLEIC_ACID'] as const) {
      expect(cannotFoldReason(cannotFold(code)), code).not.toMatch(/[{}]/);
    }
  });
});
