/**
 * types.ts: the words the molecule viewer (View mode) is described in.
 * Farrel: you do not need to open this folder.
 *
 * Nothing here imports Mol*, so any part of the site may import these types.
 */
import type { FoldableVerdict } from '../simulation/model/foldableMmcif';

/** How the molecule is drawn. */
export type Representation = 'cartoon' | 'surface' | 'ball-and-stick';
export const REPRESENTATIONS: readonly Representation[] = ['cartoon', 'surface', 'ball-and-stick'];

/** What the colours mean. */
export type Colouring = 'chain' | 'secondary-structure' | 'b-factor';
export const COLOURINGS: readonly Colouring[] = ['chain', 'secondary-structure', 'b-factor'];

/**
 * How much is drawn.
 * - full:       chains in the chosen style, ligands and ions as balls and sticks.
 * - simplified: chains as a thin, coarse cartoon and nothing else. For very large
 *               structures; the other drawing styles are not offered (see limits.ts).
 */
export type Detail = 'full' | 'simplified';

/** Numbers about the structure on screen, for the text that describes the canvas and for the readout. */
export interface StructureFacts {
  /** Atoms in the model shown (hydrogens, water and ligands included). */
  atoms: number;
  /** Chains of protein or nucleic acid in the model shown. */
  chains: number;
  proteinChains: number;
  nucleicChains: number;
  /** Residues in those chains (amino acids plus nucleotides). */
  residues: number;
  /** Ligands and ions: how many molecules, and their names (at most 8, most frequent first), e.g. ["HEM", "PO4"]. */
  ligands: number;
  ligandNames: string[];
  /** Water molecules in the file. They are not drawn. */
  waters: number;
  /** Models in the entry (1 for a crystal structure, e.g. 38 for an NMR ensemble). Only the first is shown. */
  models: number;
  /** False when every atom has the same B-factor (NMR entries): "B-factor" colouring then shows one colour. */
  hasBFactors: boolean;
  /** How it was drawn. */
  detail: Detail;
}

/** The residue under the pointer. */
export interface HoveredAtom {
  /** Three-letter (or shorter) residue name, e.g. "LYS", "HEM", "DA". */
  residue: string;
  /** Author residue number, with insertion code if any, e.g. "48" or "184A". */
  number: string;
  /** Author chain id, e.g. "A". */
  chain: string;
}

/**
 * Why a structure is not on screen.
 * - invalid-id:      what was typed cannot be a PDB id
 * - not-found:       the Protein Data Bank has no such entry
 * - network:         the Protein Data Bank could not be reached (offline, blocked, server trouble, timeout)
 * - too-large:       the entry is very large; `canShowAnyway` says whether a simplified drawing is on offer
 * - not-a-structure: what came back is not a structure file, or Mol* could not read it
 * - no-webgl:        this browser cannot draw 3D (WebGL is missing or switched off)
 * - viewer-failed:   the viewer's own code could not be loaded or started
 */
export type ViewerErrorKind = 'invalid-id' | 'not-found' | 'network' | 'too-large' | 'not-a-structure' | 'no-webgl' | 'viewer-failed';

export interface ViewerError {
  kind: ViewerErrorKind;
  /** The id as it was asked for (cleaned up if it could be). */
  id: string;
  /** too-large: true if "show anyway" (a simplified drawing) can be offered, false if it is beyond what a browser can hold. */
  canShowAnyway: boolean;
  /** too-large: the size of the whole file in megabytes, estimated from what the server said (0 if it did not say). */
  megabytes: number;
  /** For developers only (console): the underlying message. Never show it to visitors. */
  detail: string;
}

/* ------------------------------------------------------------ the state */

export type ViewerStatus = 'idle' | 'loading' | 'ready' | 'error';

/**
 * What a loading viewer is busy with.
 * - downloading: the entry's file is on its way from the Protein Data Bank
 * - starting:    the file is here; the viewer's own code (a large download the first time) is not ready yet
 * - drawing:     the viewer is reading the file and building the picture
 */
export type ViewerPhase = 'downloading' | 'starting' | 'drawing';

/** The whole state of the viewer, as the parts see it. */
export interface ViewerSnapshot {
  /** The entry on screen, being loaded, or that failed: cleaned up ("1UBQ"). null when the viewer is empty. */
  id: string | null;
  status: ViewerStatus;
  /** While status is 'loading': what is going on. Otherwise null. */
  phase: ViewerPhase | null;
  /**
   * True while status is 'loading' and the viewer's own code has still not arrived long after it was
   * asked for (a stalled or very slow connection). Nothing has failed yet: if the code arrives the
   * structure is drawn. The interface says so and offers to reload the page.
   */
  slow: boolean;
  /** While status is 'error': what went wrong. Otherwise null. */
  error: ViewerError | null;
  /** The entry's title, as soon as the file has arrived. "" before, and for an entry without one. */
  title: string;
  /** The entry's page at the Protein Data Bank ("" when there is no valid id). */
  pageUrl: string;
  representation: Representation;
  colouring: Colouring;
  spin: boolean;
  /**
   * True while a change of drawing style or colouring is being worked out, or a
   * picture is being made (seconds for a big structure or without a graphics card).
   */
  working: boolean;
  /** Numbers about the structure on screen; null unless status is 'ready'. */
  facts: StructureFacts | null;
  /**
   * Can "Fold this one" be offered? null unless status is 'ready', and for a moment after that:
   * the structure is shown first and the answer follows.
   */
  foldable: FoldableVerdict | null;
  /**
   * True when the question "can it be folded?" could not be asked, because the small piece of code
   * that answers it did not load (`foldable` stays null). recheckFoldable() asks again.
   */
  foldCheckFailed: boolean;
  /** The residue under the pointer, or null. */
  hovered: HoveredAtom | null;
}

export function initialViewerSnapshot(): ViewerSnapshot {
  return {
    id: null,
    status: 'idle',
    phase: null,
    slow: false,
    error: null,
    title: '',
    pageUrl: '',
    representation: 'cartoon',
    colouring: 'chain',
    spin: false,
    working: false,
    facts: null,
    foldable: null,
    foldCheckFailed: false,
    hovered: null,
  };
}
