/**
 * foldWording.ts: the words Fold mode shows or reads aloud.
 *
 * Farrel: the words themselves are in my-site/wording.yml, in the groups
 * protein, controls, readout, phase, challenge and simulation-info. The text
 * of the "About this simulation" window is the page
 * my-site/pages/about-this-simulation.md. Nothing here needs editing.
 *
 * This file only gathers those groups under the names Fold mode's parts use.
 * No file in src/protein, src/parts or src/state may contain interface text.
 * It lives in src/content (not in src/protein) because the parts that are on
 * the page from the start read it, while src/protein is loaded later.
 */
import { fill, wording } from './index';
import type { Wording } from './types';

export interface FoldWording {
  /** The protein's area: its names for screen readers and its messages. */
  stage: Wording['protein'];
  controls: Wording['controls'];
  readout: Wording['readout'];
  /** One short word or two for what the chain is doing. */
  phase: Wording['phase'];
  challenge: Wording['challenge'];
  about: Wording['simulationInfo'] & {
    /** The button that opens the window, and the window's heading when the page has no title. */
    title: string;
  };
}

export const foldWording: FoldWording = {
  stage: wording.protein,
  controls: wording.controls,
  readout: wording.readout,
  phase: wording.phase,
  challenge: wording.challenge,
  about: { ...wording.simulationInfo, title: wording.menu.aboutThisSimulation },
};

/** Fill the {placeholders} of a wording string: fillWording('{percent}% folded', { percent: 87 }). */
export const fillWording: (template: string, values: Readonly<Record<string, string | number>>) => string = fill;

/** 67000 ms -> "1:07". */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const seconds = total % 60;
  return `${Math.floor(total / 60)}:${seconds < 10 ? '0' : ''}${seconds}`;
}
