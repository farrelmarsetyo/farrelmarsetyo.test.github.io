/**
 * customFoldWording.ts: the words for "Fold this one", the folding of a
 * protein that came from the molecule viewer.
 *
 * Farrel: the words themselves are in my-site/wording.yml, at the end of the
 * group "viewer" (the lines after "After Fold this one"). Nothing here needs
 * editing: this file only chooses the label and fills in its {curly} words.
 *
 * It lives in src/content (not in src/protein or src/viewer) because parts
 * that are on the page from the start read it.
 */
import { fill, wording } from './index';

/** The part of a FoldableVerdict (src/simulation/model/foldableMmcif.ts) these sentences need. */
export interface CannotFoldFacts {
  ok: boolean;
  code?: string;
  nucleicChains?: number;
  gap?: { after: number; before: number };
}

/**
 * Why a structure cannot be folded, for the cases that have a sentence of
 * their own here: a protein that comes with DNA or RNA, a chain with residues
 * missing ("residues 23 to 27 are missing in this entry"), and a residue
 * without its alpha carbon atom. null for
 * every other case: the viewer's general "cannot-fold-" labels cover those.
 */
export function cannotFoldDetail(verdict: CannotFoldFacts | null | undefined): string | null {
  if (!verdict || verdict.ok) return null;
  const words = wording.viewer;
  if (verdict.code === 'NUCLEIC_ACID') return words.cannotFoldNucleicAcid;
  if (verdict.code === 'CHAIN_BREAK' && verdict.gap) {
    // Residues are numbered along the chain: the ones between the two sides of the hole are missing.
    const from = verdict.gap.after + 1;
    const to = verdict.gap.before - 1;
    if (to > from) return fill(words.cannotFoldGapRange, { from, to });
    if (to === from) return fill(words.cannotFoldGapOne, { number: from });
  }
  // Every residue is there, but one has no alpha carbon: not a hole in the chain, so it gets its own sentence.
  if (verdict.code === 'MISSING_CA') return words.cannotFoldMissingAtom;
  return null;
}

/**
 * What to tell the visitor when proteinCommands.foldCustom() answered "not
 * ok" for a reason that is not about the structure. null = no sentence of its
 * own (use the viewer's general "could not build a folding model" label).
 */
export function foldCustomFailure(result: { ok: boolean; code?: string }): string | null {
  if (result.ok) return null;
  return result.code === 'NO_STAGE' ? wording.viewer.foldNoSimulation : null;
}

/** The small line under a protein from the viewer in the list of proteins. */
export function fromViewerDetail(id: string, n: number): string {
  return fill(wording.viewer.fromViewerDetail, { id, n });
}

/** "Settings for 1CRN were estimated automatically, not checked by hand." */
export function estimatedNote(id: string): string {
  return fill(wording.viewer.estimatedNote, { id });
}

/**
 * The sentence for "About this simulation" when the model is shorter than the entry, because the entry
 * gives no alpha carbon position for residues at the ends of the chain (`residues`: their names and
 * numbers, e.g. ["ARG 802"]). null when nothing was left out.
 */
export function endsLeftOutNote(residues: readonly string[] | undefined): string | null {
  if (!residues || residues.length === 0) return null;
  const names = residues.join(', ');
  return residues.length === 1 ? fill(wording.viewer.aboutEndLeftOut, { residues: names }) : fill(wording.viewer.aboutEndsLeftOut, { n: residues.length, residues: names });
}

/** The words of the note over a protein from the viewer, and of its entry in "About this simulation". */
export const customFoldWords = {
  get notFoldedYet(): string {
    return wording.viewer.notFoldedYet;
  },
  get tryAgain(): string {
    return wording.viewer.foldTryAgain;
  },
  get aboutEstimated(): string {
    return wording.viewer.aboutEstimated;
  },
};
