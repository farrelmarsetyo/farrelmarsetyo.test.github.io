/**
 * viewer/: the molecule viewer (View mode).
 * Farrel: you do not need to open this folder. The words it shows are in
 * my-site/wording.yml; its colours follow settings.yml.
 *
 * This file is what the rest of the site imports. Nothing exported here pulls
 * in Mol*: the heavy code sits behind loadEngine() (loadEngine.ts) and is
 * fetched by the first ViewerSession.show(). Only src/viewer/engine/ imports
 * molstar.
 *
 *   mountViewer      viewer + viewerStore + viewerCommands, connected (mountViewer.ts)
 *   ViewerSession    fetch + draw + state, without React (session.ts)
 *   fetchStructure   the file of a PDB entry, with typed failures (fetchStructure.ts)
 *   parsePdbId       is this a PDB id, and where are its file and its page (pdbId.ts)
 *   limits           what "very large" means, with the measurements (limits.ts)
 */
export { mountViewer } from './mountViewer';
export type { MountViewerOptions, MountedViewer } from './mountViewer';
export { ViewerSession } from './session';
export type { ShowOptions, ViewerSessionOptions } from './session';
export { initialViewerSnapshot } from './types';
export type { ViewerPhase, ViewerSnapshot, ViewerStatus } from './types';
export { fetchStructure, isAbortError } from './fetchStructure';
export type { FetchFailure, FetchFailureKind, FetchStructureOptions, FetchStructureResult, FetchedStructure } from './fetchStructure';
export { isValidPdbId, parsePdbId, pickPdbId } from './pdbId';
export type { PdbEntryRef } from './pdbId';
export { DESKTOP_LIMITS, PHONE_LIMITS, isLowMemoryDevice, limitsForThisDevice } from './limits';
export type { ViewerLimits } from './limits';
export { loadEngine } from './loadEngine';
export type { ViewerEngine } from './loadEngine';
export { saveBlob } from './saveFile';
export { cssColourToRgb, mixRgb, readViewerColours, samePalette, structurePalette } from './colour';
export type { StructurePalette } from './colour';
export type { ViewerColours } from './colour';
export { COLOURINGS, REPRESENTATIONS } from './types';
export type { Colouring, Detail, HoveredAtom, Representation, StructureFacts, ViewerError, ViewerErrorKind } from './types';
export type { FoldableCode, FoldableVerdict } from '../simulation/model/foldableMmcif';
export type { LoadOptions, MoleculeViewer, MoleculeViewerOptions } from './engine/MoleculeViewer';
