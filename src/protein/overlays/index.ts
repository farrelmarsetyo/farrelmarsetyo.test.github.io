/**
 * overlays/: lines drawn in the scene (the pull spring, the challenge's guide lines).
 * Farrel: you do not need to open this folder.
 *
 * FoldStage only uses createOverlays() and the Overlays interface (../contracts.ts).
 * FIRST VERSION: plain one-pixel lines (LineOverlays.ts).
 */
import type { CreateOverlays } from '../contracts';
import { LineOverlays } from './LineOverlays';

export const createOverlays: CreateOverlays = (theme) => new LineOverlays(theme);
