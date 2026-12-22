/**
 * testStates: states of the molecule viewer for the tests of the parts that
 * show it (MoleculeView, ViewerControls). Not part of the site.
 */
import type { FoldableVerdict, StructureFacts, ViewerError, ViewerSnapshot } from '../../viewer';
import { initialViewerSnapshot } from '../../viewer/types';

export const UBIQUITIN_FACTS: StructureFacts = {
  atoms: 660,
  chains: 1,
  proteinChains: 1,
  nucleicChains: 0,
  residues: 76,
  ligands: 0,
  ligandNames: [],
  waters: 58,
  models: 1,
  hasBFactors: true,
  detail: 'full',
};

export const CAN_FOLD: FoldableVerdict = { ok: true, proteinChains: 1, residues: 76, chain: 'A', limit: 120, nucleicChains: 0 };

export function cannotFold(code: NonNullable<FoldableVerdict['code']>, more: Partial<FoldableVerdict> = {}): FoldableVerdict {
  return { ok: false, code, reason: 'for developers', proteinChains: 1, residues: 76, chain: 'A', limit: 120, ...more };
}

/** 1UBQ on screen. */
export function readyState(more: Partial<ViewerSnapshot> = {}): ViewerSnapshot {
  return {
    ...initialViewerSnapshot(),
    id: '1UBQ',
    status: 'ready',
    title: 'STRUCTURE OF UBIQUITIN REFINED AT 1.8 ANGSTROMS RESOLUTION',
    pageUrl: 'https://www.rcsb.org/structure/1UBQ',
    facts: UBIQUITIN_FACTS,
    foldable: CAN_FOLD,
    ...more,
  };
}

export function viewerError(kind: ViewerError['kind'], more: Partial<ViewerError> = {}): ViewerError {
  return { kind, id: '1UBQ', canShowAnyway: false, megabytes: 0, detail: 'for developers only', ...more };
}

/** The viewer saying that an entry could not be shown. */
export function errorState(kind: ViewerError['kind'], more: Partial<ViewerError> = {}): ViewerSnapshot {
  const error = viewerError(kind, more);
  return { ...initialViewerSnapshot(), id: error.id, status: 'error', error, pageUrl: kind === 'invalid-id' ? '' : `https://www.rcsb.org/structure/${error.id}` };
}
