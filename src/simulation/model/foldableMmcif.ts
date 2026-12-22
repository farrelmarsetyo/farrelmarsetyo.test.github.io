/**
 * "Could this structure be folded on the site?" for the text of an mmCIF file,
 * as one call: reads the file with parseMmcif() and applies
 * checkFoldableChains() (exactly one protein chain, 10 to 120 residues, no
 * gaps, with contacts to hold a fold together), and says no to a protein that
 * comes with DNA or RNA. Water, ions and small ligands are ignored. Of an NMR
 * entry with many models the first is judged, the one that would be folded.
 * Gates the "Fold this one" button of the molecule viewer.
 *
 * It never throws: a file that cannot be read gives ok: false with the code
 * 'UNREADABLE'. It is quick even for a huge entry, because reading stops as
 * soon as the structure is clearly far too big (FOLDABLE_SCAN_LIMIT).
 *
 * Pure TypeScript, no dependencies: runs in the browser, in a Web Worker and
 * in Node. Farrel: you do not need to open this folder.
 */
import { MAX_FOLDABLE_RESIDUES, checkFoldableChains, trimUntracedEnds } from './buildGoModel';
import type { ChainGap, GoModelErrorCode } from './buildGoModel';
import { MmcifTooLargeError, parseMmcif } from './parseMmcif';

/**
 * A structure with more residues than this in its chains is not read to the
 * end: it cannot be "one protein chain of at most 120 residues" in any way
 * that matters (it would have to be one small protein next to a very large
 * nucleic acid). 2000 residues are about 16,000 atom lines, a few milliseconds.
 */
export const FOLDABLE_SCAN_LIMIT = 2000;

/**
 * Why a structure cannot be folded here. The codes of buildGoModel, plus
 *   NUCLEIC_ACID        one protein chain, but with DNA or RNA chains next to it
 *   TOO_LARGE_TO_CHECK  more than FOLDABLE_SCAN_LIMIT residues: reading stopped, chains were not counted
 *   UNREADABLE          the file could not be read
 */
export type FoldableCode = GoModelErrorCode | 'NUCLEIC_ACID' | 'TOO_LARGE_TO_CHECK' | 'UNREADABLE';

export interface FoldableVerdict {
  ok: boolean;
  /** Which rule said no; absent when ok. */
  code?: FoldableCode;
  /** The same in a plain-language English sentence; absent when ok. */
  reason?: string;
  /** Protein chains in the first model (0 if none, or if the file was not read to the end). */
  proteinChains: number;
  /** Residues in the protein chain that would be folded: the only one, or the longest if there are several. 0 if none. */
  residues: number;
  /** Id of that chain (the author's, e.g. "A"). "" if none. */
  chain: string;
  /** The longest chain that can be folded here (120), for the wording. */
  limit: number;
  /** DNA or RNA chains in the first model (absent if the file was not read to the end). */
  nucleicChains?: number;
  /** CHAIN_BREAK with residues missing: the residue numbers on either side of the hole. */
  gap?: ChainGap;
}

export function assessFoldableMmcif(text: string): FoldableVerdict {
  const none = { proteinChains: 0, residues: 0, chain: '', limit: MAX_FOLDABLE_RESIDUES };
  try {
    const parsed = parseMmcif(text, { maxPolymerResidues: FOLDABLE_SCAN_LIMIT });
    const protein = parsed.chains.filter((c) => c.residues.length > 0);
    let longest = protein[0];
    for (const c of protein) if (c.residues.length > longest.residues.length) longest = c;
    const nucleicChains = parsed.report.chainsFound.filter((c) => c.nucleicResidues > 0).length;
    const counts = {
      proteinChains: protein.length,
      // Counted as the model would have them: without ends that cannot be traced.
      residues: longest ? trimUntracedEnds(longest.residues).residues.length : 0,
      chain: longest?.id ?? '',
      limit: MAX_FOLDABLE_RESIDUES,
      nucleicChains,
    };
    if (protein.length === 1 && nucleicChains > 0) {
      return {
        ok: false,
        code: 'NUCLEIC_ACID',
        reason:
          `This structure has one protein chain together with ${nucleicChains} DNA or RNA chain${nucleicChains === 1 ? '' : 's'}. ` +
          `Only a protein chain on its own can be folded here.`,
        ...counts,
      };
    }
    return { ...checkFoldableChains(parsed.chains), ...counts };
  } catch (error) {
    if (error instanceof MmcifTooLargeError) {
      return {
        ok: false,
        code: 'TOO_LARGE_TO_CHECK',
        reason:
          `This structure has more than ${FOLDABLE_SCAN_LIMIT} residues. Only a single protein chain of up to ` +
          `${MAX_FOLDABLE_RESIDUES} residues can be folded here, because larger ones are too slow to simulate in a browser.`,
        ...none,
      };
    }
    return {
      ok: false,
      code: 'UNREADABLE',
      reason: error instanceof Error ? error.message : 'The file could not be read.',
      ...none,
    };
  }
}
