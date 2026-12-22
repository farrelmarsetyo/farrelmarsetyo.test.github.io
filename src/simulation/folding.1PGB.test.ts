/**
 * Milestone 1 for 1PGB: stays folded when cool, unfolds when hot, and folds
 * from an extended chain. The checks themselves are in foldingSuite.ts.
 */
import { describeFolding } from './foldingSuite';

describeFolding('1PGB', { nativeSteps: 2000000 });
