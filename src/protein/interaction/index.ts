/**
 * interaction/: camera control, picking a residue, pulling it, keyboard and touch.
 * Farrel: you do not need to open this folder.
 *
 * FoldStage only uses createInteraction() and the Interaction interface (../contracts.ts).
 *
 *   FoldInteraction.ts  the browser's events: pointers, wheel, keys; hover, cursor, pull
 *   CameraRig.ts        how the camera moves: trackball turning, coasting, zoom, calm auto-fit, reset
 *   maths.ts            screen <-> world geometry, picking, the elastic limit of a pull, pinch and wheel zoom
 */
import type { CreateInteraction } from '../contracts';
import { FoldInteraction } from './FoldInteraction';

export const createInteraction: CreateInteraction = (host) => new FoldInteraction(host);
