/**
 * protein/: the live 3D view of the folding protein (Fold mode).
 * Farrel: you do not need to open this folder. The words it shows are in
 * my-site/wording.yml (src/content/foldWording.ts only gathers them); its colours come from
 * settings.yml.
 *
 * This file is the door to the heavy code (Three.js). It is loaded only when
 * the page asks for it: `await import('../protein')` in parts/ProteinStage.
 * Nothing outside this folder imports anything else from here, except the
 * plain text in src/content/foldWording.ts.
 */
export { FoldStage } from './FoldStage';
export type { FoldStageOptions, FoldStageStats } from './FoldStage';
