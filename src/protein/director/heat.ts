/**
 * heat.ts: the heat slider (0..100) as a simulation temperature, and back.
 * Farrel: you do not need to open this folder.
 *
 * The slider passes through the protein's own measured temperatures
 * (src/simulation/calibration), with straight lines in between:
 *
 *     heat     0             15         50       100
 *     T        0.6·tNative   tNative    tMelt    tUnfold
 *
 * So, whatever the protein:
 *   0 to 20     folded, only breathing (15 is the default: the calibrated
 *               "native" temperature)
 *   around 50   the melting temperature: the chain flickers between folded
 *               and unfolded
 *   100         unfolds quickly
 */
import type { Calibration } from '../../simulation/types';

/** Slider position that is exactly the protein's tNative. The slider starts here. */
export const HEAT_NATIVE = 15;
/** Slider position that is exactly the protein's melting temperature. */
export const HEAT_MELT = 50;
/** Slider position that is exactly tUnfold. */
export const HEAT_UNFOLD = 100;
/** Temperature at slider position 0, as a fraction of tNative. */
export const COLDEST_FRACTION = 0.6;

const MARKS = 4;
const HEAT_MARKS = [0, HEAT_NATIVE, HEAT_MELT, HEAT_UNFOLD] as const;

/** The four temperatures, forced to be positive and to rise (an estimated calibration might not). */
function marks(c: Calibration, out: number[]): void {
  out[0] = COLDEST_FRACTION * c.tNative;
  out[1] = c.tNative;
  out[2] = c.tMelt;
  out[3] = c.tUnfold;
  for (let k = 0; k < MARKS; k++) {
    if (!(out[k] > 0) || !Number.isFinite(out[k])) out[k] = k === 0 ? 0.1 : out[k - 1];
    if (k > 0 && out[k] < out[k - 1]) out[k] = out[k - 1];
  }
}

const scratch = [0, 0, 0, 0];

export function heatToTemperature(heat: number, calibration: Calibration): number {
  marks(calibration, scratch);
  const h = !(heat > 0) ? 0 : heat > HEAT_UNFOLD ? HEAT_UNFOLD : heat;
  for (let k = 1; k < MARKS; k++) {
    if (h <= HEAT_MARKS[k]) {
      const f = (h - HEAT_MARKS[k - 1]) / (HEAT_MARKS[k] - HEAT_MARKS[k - 1]);
      return scratch[k - 1] + f * (scratch[k] - scratch[k - 1]);
    }
  }
  return scratch[MARKS - 1];
}

export function temperatureToHeat(temperature: number, calibration: Calibration): number {
  marks(calibration, scratch);
  if (!(temperature > scratch[0])) return 0;
  for (let k = 1; k < MARKS; k++) {
    if (temperature <= scratch[k]) {
      const span = scratch[k] - scratch[k - 1];
      const f = span > 0 ? (temperature - scratch[k - 1]) / span : 1;
      return HEAT_MARKS[k - 1] + f * (HEAT_MARKS[k] - HEAT_MARKS[k - 1]);
    }
  }
  return HEAT_UNFOLD;
}

/** Is the slider at a temperature below melting, where a fold run makes sense? */
export function heatIsCold(heat: number, calibration: Calibration): boolean {
  return heatToTemperature(heat, calibration) < calibration.tMelt;
}
