/**
 * director/: decides what the simulation should be doing.
 * Farrel: you do not need to open this folder.
 *
 * FoldStage only uses createDirector() and the Director interface (../contracts.ts).
 *
 *   FoldDirector.ts         fold on load, breathe, unfold and refold when idle, heat, pause,
 *                           protein switching, reduced motion (numbers: DIRECTOR)
 *   heat.ts                 the heat slider as a temperature
 *   challengeRules.ts       "Fold it yourself": the rules and their tuned numbers (CHALLENGE)
 *   challengeExperiment.ts  the experiment behind those numbers (npx tsx; not part of the site)
 *   newcomerBot.ts          the bot that plays like an unskilled visitor (experiment and tests)
 *   testRig.ts              the director on the real simulation host with a virtual clock (tests, experiment)
 */
import type { CreateDirector } from '../contracts';
import { FoldDirector } from './FoldDirector';

export const createDirector: CreateDirector = (host, options) => new FoldDirector(host, options);
export { DIRECTOR, FoldDirector } from './FoldDirector';
export type { FoldDirectorOptions } from './FoldDirector';
export { CHALLENGE, ChallengeGame } from './challengeRules';
export type { ChallengeTuning } from './challengeRules';
export { HEAT_MELT, HEAT_NATIVE, HEAT_UNFOLD, heatIsCold, heatToTemperature, temperatureToHeat } from './heat';
