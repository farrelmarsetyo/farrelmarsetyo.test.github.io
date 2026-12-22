/** The heat slider as a temperature, for the four bundled proteins. */
import { describe, expect, it } from 'vitest';
import { loadBundledModel } from '../../simulation/data';
import { BUNDLED_MODELS } from '../../simulation/data';
import type { Calibration } from '../../simulation/types';
import { DEFAULT_HEAT } from '../../state/proteinStore';
import { COLDEST_FRACTION, HEAT_MELT, HEAT_NATIVE, HEAT_UNFOLD, heatIsCold, heatToTemperature, temperatureToHeat } from './heat';

async function calibrations(): Promise<[string, Calibration][]> {
  return Promise.all(BUNDLED_MODELS.map(async (m) => [m.id, (await loadBundledModel(m.id)).calibration] as [string, Calibration]));
}

describe('heat slider', () => {
  it('hits the calibrated temperatures at the documented positions: 15 native, 50 melting, 100 unfold', async () => {
    expect([HEAT_NATIVE, HEAT_MELT, HEAT_UNFOLD]).toEqual([15, 50, 100]);
    for (const [, c] of await calibrations()) {
      expect(heatToTemperature(0, c)).toBeCloseTo(COLDEST_FRACTION * c.tNative, 12);
      expect(heatToTemperature(15, c)).toBeCloseTo(c.tNative, 12);
      expect(heatToTemperature(50, c)).toBeCloseTo(c.tMelt, 12);
      expect(heatToTemperature(100, c)).toBeCloseTo(c.tUnfold, 12);
    }
  });

  it('the slider starts at the native temperature', async () => {
    expect(DEFAULT_HEAT).toBe(HEAT_NATIVE);
    for (const [, c] of await calibrations()) expect(heatToTemperature(DEFAULT_HEAT, c)).toBeCloseTo(c.tNative, 12);
  });

  it('rises strictly over the whole slider and is clamped outside it', async () => {
    for (const [id, c] of await calibrations()) {
      let previous = -Infinity;
      for (let h = 0; h <= 100; h += 0.5) {
        const t = heatToTemperature(h, c);
        expect(t, `${id} at ${h}`).toBeGreaterThan(previous);
        previous = t;
      }
      expect(heatToTemperature(-5, c)).toBe(heatToTemperature(0, c));
      expect(heatToTemperature(140, c)).toBe(c.tUnfold);
      expect(heatToTemperature(Number.NaN, c)).toBe(heatToTemperature(0, c));
    }
  });

  it('the lower fifth stays safely folded (not above the fold temperature, far below melting); the middle crosses melting', async () => {
    for (const [id, c] of await calibrations()) {
      expect(heatToTemperature(20, c), id).toBeLessThanOrEqual(c.tFold);
      expect(heatToTemperature(20, c), id).toBeLessThan(0.75 * c.tMelt);
      expect(heatToTemperature(45, c), id).toBeLessThan(c.tMelt);
      expect(heatToTemperature(55, c), id).toBeGreaterThan(c.tMelt);
      expect(heatIsCold(49, c)).toBe(true);
      expect(heatIsCold(50, c)).toBe(false);
    }
  });

  it('temperatureToHeat is the inverse', async () => {
    for (const [, c] of await calibrations()) {
      for (const h of [0, 7, 15, 20, 33, 50, 62.5, 88, 100]) expect(temperatureToHeat(heatToTemperature(h, c), c)).toBeCloseTo(h, 9);
      expect(temperatureToHeat(0, c)).toBe(0);
      expect(temperatureToHeat(99, c)).toBe(100);
    }
  });

  it('does not return nonsense for a calibration that is out of order or incomplete', () => {
    const odd = { dt: 0.02, friction: 0.1, tNative: 0.6, tFold: 0.5, tMelt: 0.4, tUnfold: Number.NaN } as Calibration;
    let previous = -Infinity;
    for (let h = 0; h <= 100; h += 5) {
      const t = heatToTemperature(h, odd);
      expect(Number.isFinite(t) && t > 0).toBe(true);
      expect(t).toBeGreaterThanOrEqual(previous);
      previous = t;
    }
  });
});
