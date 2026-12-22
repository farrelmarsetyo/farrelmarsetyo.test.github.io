import { describe, expect, it } from 'vitest';
import { cannotFoldDetail, customFoldWords, endsLeftOutNote, estimatedNote, foldCustomFailure, fromViewerDetail } from './customFoldWording';

describe('the words of "Fold this one"', () => {
  it('names the residues that are missing', () => {
    expect(cannotFoldDetail({ ok: false, code: 'CHAIN_BREAK', gap: { after: 22, before: 28 } })).toBe(
      'This one cannot be folded here, because residues 23 to 27 are missing in this entry and the simulation needs a chain without gaps.',
    );
    expect(cannotFoldDetail({ ok: false, code: 'CHAIN_BREAK', gap: { after: 22, before: 24 } })).toBe(
      'This one cannot be folded here, because residue 23 is missing in this entry and the simulation needs a chain without gaps.',
    );
  });

  it('has no sentence of its own when the numbers do not say which residues are missing', () => {
    // Numbering that runs on across the hole, or backwards: leave it to the general sentence.
    expect(cannotFoldDetail({ ok: false, code: 'CHAIN_BREAK', gap: { after: 22, before: 23 } })).toBeNull();
    expect(cannotFoldDetail({ ok: false, code: 'CHAIN_BREAK', gap: { after: 40, before: 3 } })).toBeNull();
    expect(cannotFoldDetail({ ok: false, code: 'CHAIN_BREAK' })).toBeNull();
  });

  it('says so when a residue is there but has no alpha carbon atom', () => {
    expect(cannotFoldDetail({ ok: false, code: 'MISSING_CA' })).toMatch(/no position for its alpha carbon atom/);
  });

  it('says so when the protein comes with DNA or RNA', () => {
    expect(cannotFoldDetail({ ok: false, code: 'NUCLEIC_ACID', nucleicChains: 2 })).toMatch(/comes together with DNA or RNA/);
  });

  it('has nothing to add for a structure that can be folded, or for the other reasons', () => {
    expect(cannotFoldDetail({ ok: true })).toBeNull();
    expect(cannotFoldDetail(null)).toBeNull();
    expect(cannotFoldDetail(undefined)).toBeNull();
    for (const code of ['NO_PROTEIN', 'MULTIPLE_CHAINS', 'TOO_MANY_RESIDUES', 'TOO_FEW_RESIDUES', 'TOO_LARGE_TO_CHECK', 'UNREADABLE']) {
      expect(cannotFoldDetail({ ok: false, code })).toBeNull();
    }
  });

  it('explains a failure that is not about the structure', () => {
    expect(foldCustomFailure({ ok: false, code: 'NO_STAGE' })).toMatch(/simulation is not running in this browser/);
    expect(foldCustomFailure({ ok: false, code: 'FAILED' })).toBeNull();
    expect(foldCustomFailure({ ok: true })).toBeNull();
  });

  it('says which end residues the model leaves out, and that the two residue counts differ because of it', () => {
    expect(endsLeftOutNote(['ARG 802'])).toBe(
      'One residue at an end of the chain (ARG 802) has no position for its alpha carbon atom in this entry, so the folding model leaves it out. That is why the fold view counts one residue fewer than the viewer.',
    );
    expect(endsLeftOutNote(['GLY 1', 'GLY 30'])).toBe(
      '2 residues at the ends of the chain (GLY 1, GLY 30) have no position for their alpha carbon atom in this entry, so the folding model leaves them out. That is why the fold view counts 2 residues fewer than the viewer.',
    );
    // Nothing left out: nothing to say.
    expect(endsLeftOutNote([])).toBeNull();
    expect(endsLeftOutNote(undefined)).toBeNull();
  });

  it('fills in the id and the number of residues', () => {
    // The protein is listed under its id, so the small line does not repeat it.
    expect(fromViewerDetail('1CRN', 46)).toBe('46 residues · from the viewer');
    expect(estimatedNote('1CRN')).toBe('Settings for 1CRN were estimated automatically, not checked by hand.');
    expect(customFoldWords.notFoldedYet).toBe('This one has not folded yet. Automatic settings do not suit every protein. Try again or pick another.');
    expect(customFoldWords.tryAgain).toBe('Try again');
    expect(customFoldWords.aboutEstimated).toMatch(/Nobody has measured them or checked them by hand/);
  });
});
