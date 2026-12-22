/**
 * viewerText: the sentences the molecule viewer shows or reads aloud, put
 * together from the viewer's state and the labels in my-site/wording.yml
 * (group "viewer"). No sentence is written here: this file only chooses the
 * label and fills in its {curly} words.
 * Farrel: to change any of these texts, edit my-site/wording.yml.
 */
import { fill, wording } from '../../content';
import { cannotFoldDetail } from '../../content/customFoldWording';
import type { Colouring, FoldableVerdict, Representation, StructureFacts, ViewerError, ViewerSnapshot } from '../../viewer';

/** 292354 -> "292,354". */
export function formatCount(count: number): string {
  return Math.round(count).toLocaleString('en-US');
}

/** The name of a drawing style, as the controls show it. */
export function representationName(kind: Representation): string {
  const words = wording.viewer;
  return kind === 'cartoon' ? words.cartoon : kind === 'surface' ? words.surface : words.ballAndStick;
}

/** The name of a colouring, as the controls show it. */
export function colouringName(kind: Colouring): string {
  const words = wording.viewer;
  return kind === 'chain' ? words.colourByChain : kind === 'secondary-structure' ? words.colourBySecondaryStructure : words.colourByBFactor;
}

/** The longest piece of typed text that is quoted back in a message (a pasted address can be hundreds of characters long). */
const QUOTE_MAX = 40;

/** What the visitor is told when a structure cannot be shown: what happened and what to do next. */
export function errorMessage(error: ViewerError): string {
  const words = wording.viewer;
  const values = { id: error.id.length > QUOTE_MAX ? `${error.id.slice(0, QUOTE_MAX)}…` : error.id };
  switch (error.kind) {
    case 'invalid-id':
      return fill(words.errorInvalidId, values);
    case 'not-found':
      return fill(words.errorNotFound, values);
    case 'network':
      return fill(words.errorNetwork, values);
    case 'too-large': {
      if (!error.canShowAnyway) return fill(words.errorTooLargeRefused, values);
      const size = error.megabytes > 0 ? ` ${fill(words.errorTooLargeSize, { megabytes: formatCount(error.megabytes) })}` : '';
      return `${fill(words.errorTooLargeCanShow, values)}${size}`;
    }
    case 'not-a-structure':
      return fill(words.errorNotAStructure, values);
    case 'no-webgl':
      return fill(words.errorNoWebgl, values);
    case 'viewer-failed':
      return fill(words.errorViewerFailed, values);
  }
}

/** Which ways forward are offered under an error message. */
export interface ErrorActions {
  /** "Try again": the same entry once more. */
  tryAgain: boolean;
  /** "Show the outline": a very large entry, drawn simplified. */
  showAnyway: boolean;
  /** A link to the entry's page at the Protein Data Bank. */
  entryLink: boolean;
}

export function errorActions(error: ViewerError, pageUrl: string): ErrorActions {
  const hasPage = pageUrl !== '';
  switch (error.kind) {
    case 'network':
    case 'viewer-failed':
      return { tryAgain: true, showAnyway: false, entryLink: false };
    case 'not-a-structure':
      return { tryAgain: true, showAnyway: false, entryLink: hasPage };
    case 'too-large':
      return { tryAgain: false, showAnyway: error.canShowAnyway, entryLink: hasPage };
    case 'no-webgl':
      return { tryAgain: false, showAnyway: false, entryLink: hasPage };
    case 'invalid-id':
    case 'not-found':
      return { tryAgain: false, showAnyway: false, entryLink: false };
  }
}

/**
 * The one line shown while an entry is on its way: its file is being fetched,
 * the viewer itself is being loaded (the first time), or the picture is being
 * drawn. '' when nothing is loading.
 */
export function loadingMessage(state: Pick<ViewerSnapshot, 'status' | 'phase' | 'id'> & { slow?: boolean }): string {
  if (state.status !== 'loading' || state.id === null) return '';
  const words = wording.viewer;
  if (state.phase === 'starting') return state.slow ? words.viewerSlow : fill(words.starting, { id: state.id });
  return fill(state.phase === 'drawing' ? words.drawing : words.downloading, { id: state.id });
}

/** The small line under the entry's title: "Chains 1 · Residues 76 · Atoms 660". */
export function factsLine(facts: StructureFacts): string {
  return fill(wording.viewer.facts, { chains: formatCount(facts.chains), residues: formatCount(facts.residues), atoms: formatCount(facts.atoms) });
}

/**
 * What the 3D view shows, in words, for people who cannot see it: the entry,
 * its size, how it is drawn, the other molecules in it, and the keys that move it.
 * '' while no structure is on screen.
 */
export function describeStructure(state: Pick<ViewerSnapshot, 'status' | 'id' | 'title' | 'facts' | 'representation' | 'colouring'>): string {
  const { facts, id } = state;
  if (state.status !== 'ready' || facts === null || id === null) return '';
  const words = wording.viewer;
  const parts = [
    fill(words.description, {
      id,
      // An entry without a title is described by its id alone.
      title: state.title.trim() === '' ? id : state.title.trim().replace(/\.+$/, ''),
      chains: formatCount(facts.chains),
      residues: formatCount(facts.residues),
      atoms: formatCount(facts.atoms),
      // A very large structure is always drawn as a cartoon outline, whatever the control says.
      style: representationName(facts.detail === 'simplified' ? 'cartoon' : state.representation),
      colouring: colouringName(state.colouring),
    }),
  ];
  if (facts.detail === 'full' && facts.ligandNames.length > 0) parts.push(fill(words.descriptionLigands, { names: facts.ligandNames.join(', ') }));
  if (facts.models > 1) parts.push(fill(words.modelOneOf, { models: formatCount(facts.models) }));
  if (facts.detail === 'simplified') parts.push(words.simplifiedNote);
  parts.push(words.keyboardHelp);
  return parts.join(' ');
}

/**
 * Why "Fold this one" is not offered for the structure on screen, in one
 * sentence. null when it is offered (or nothing is known yet).
 */
export function cannotFoldReason(verdict: FoldableVerdict | null): string | null {
  if (verdict === null || verdict.ok) return null;
  // Some cases have a more exact sentence (DNA or RNA next to the protein; which residues are missing; a residue without its alpha carbon).
  const detail = cannotFoldDetail(verdict);
  if (detail !== null) return detail;
  const words = wording.viewer;
  const values = { chains: formatCount(verdict.proteinChains), residues: formatCount(verdict.residues), limit: formatCount(verdict.limit) };
  switch (verdict.code) {
    case 'NO_PROTEIN':
      return words.cannotFoldNoProtein;
    case 'MULTIPLE_CHAINS':
      return fill(words.cannotFoldMultipleChains, values);
    case 'TOO_MANY_RESIDUES':
      return fill(words.cannotFoldTooLong, values);
    case 'TOO_FEW_RESIDUES':
      return fill(words.cannotFoldTooShort, values);
    case 'CHAIN_BREAK':
      return words.cannotFoldGap;
    case 'TOO_LARGE_TO_CHECK':
      return fill(words.cannotFoldTooLarge, values);
    default:
      return words.cannotFoldOther;
  }
}
