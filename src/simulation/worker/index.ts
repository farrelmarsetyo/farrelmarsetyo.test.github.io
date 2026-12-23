/**
 * Public surface of the simulation worker.
 * Farrel: you do not need to open this folder.
 */
export { SimClient, WORKER_FAILED } from './SimClient';
export type { ErrorListener, SimClientOptions, SnapshotListener, VisibilitySource, WorkerLike, WorkerTrouble } from './SimClient';
export { contactFormed } from './protocol';
export type { FoldPhase, LoadedModel, SimCommand, SimEvent, Snapshot } from './protocol';
export {
  CHECK_STEPS,
  CONFIRM_Q,
  FOLDED_Q,
  FoldController,
  LOOK_EVERY,
  MELTED_Q,
  MELT_HOLD_STEPS,
  TARGET_FOLD_SECONDS,
  WARM_FRACTION,
  WARM_STEPS_MAX,
  WARM_STEPS_MIN,
  expectedFoldSteps,
  recommendedStepsPerSecond,
  runFoldSchedule,
} from './schedule';
export type { FoldRunResult, FoldStage } from './schedule';
