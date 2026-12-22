/**
 * ribbon/: the chain itself.
 * Farrel: you do not need to open this folder.
 *
 * FoldStage only uses createRibbon() and the Ribbon interface (../contracts.ts).
 *   CartoonRibbon.ts   the Three.js mesh and its colours
 *   ribbonShape.ts     the arithmetic (curve, flat side, cross-section, normals), tested in Node
 */
import type { CreateRibbon } from '../contracts';
import { CartoonRibbon } from './CartoonRibbon';

export const createRibbon: CreateRibbon = (theme) => new CartoonRibbon(theme);
