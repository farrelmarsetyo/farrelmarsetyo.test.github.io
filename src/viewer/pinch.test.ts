import { describe, expect, it } from 'vitest';
import { pinchDistanceFactor } from './pinch';

/** The camera's distance after the fingers went through these distances (px), the way Mol* reports a pinch. */
function distanceAfter(start: number, fingerDistances: number[]): number {
  const first = fingerDistances[0];
  let distance = start;
  let lastFraction = 1;
  for (const now of fingerDistances.slice(1)) {
    const fraction = first / now;
    distance *= pinchDistanceFactor(fraction, fraction - lastFraction);
    lastFraction = fraction;
  }
  return distance;
}

/** Finger distances from `from` to `to` in `steps` equal movements. */
function sweep(from: number, to: number, steps: number): number[] {
  return Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps);
}

describe('pinch zoom in the molecule viewer', () => {
  it('fingers twice as far apart bring the camera to half its distance, however many movements it took', () => {
    for (const steps of [1, 3, 12, 60]) expect(distanceAfter(120, sweep(120, 240, steps)), `${steps} steps`).toBeCloseTo(60, 9);
  });

  it('fingers half as far apart take the camera twice as far away', () => {
    for (const steps of [1, 3, 12, 60]) expect(distanceAfter(120, sweep(240, 120, steps)), `${steps} steps`).toBeCloseTo(240, 9);
  });

  it('a pinch out and back in leaves the structure exactly where it was', () => {
    const out = sweep(120, 240, 12);
    const back = sweep(240, 120, 12).slice(1);
    expect(distanceAfter(119.2, [...out, ...back])).toBeCloseTo(119.2, 9);
    // And in two separate pinches (the fingers were lifted in between), as the browser check does it.
    expect(distanceAfter(distanceAfter(119.2, sweep(120, 240, 12)), sweep(240, 120, 12))).toBeCloseTo(119.2, 9);
    // Uneven movements, as real fingers make them.
    expect(distanceAfter(80, [100, 103, 140, 141, 260, 90, 95, 100])).toBeCloseTo(80, 9);
  });

  it("is not what Mol*'s own sum gives, which is why it was replaced", () => {
    // Mol* multiplies by 1 + fractionDelta: out to double and back does not come home.
    let distance = 119.2;
    for (const fingers of [sweep(120, 240, 12), sweep(240, 120, 12)]) {
      let last = 1;
      for (const now of fingers.slice(1)) {
        const fraction = fingers[0] / now;
        distance *= 1 + (fraction - last);
        last = fraction;
      }
    }
    expect(distance / 119.2).toBeGreaterThan(1.4);
  });

  it('fingers that have not moved change nothing', () => {
    expect(pinchDistanceFactor(1, 0)).toBe(1);
    expect(pinchDistanceFactor(0.5, 0)).toBe(1);
  });

  it('ignores a reading it cannot use, and never jumps by more than four times in one movement', () => {
    expect(pinchDistanceFactor(Number.NaN, 0.1)).toBe(1);
    expect(pinchDistanceFactor(1, Number.NaN)).toBe(1);
    expect(pinchDistanceFactor(Number.POSITIVE_INFINITY, 1)).toBe(1);
    expect(pinchDistanceFactor(0, 0)).toBe(1);
    expect(pinchDistanceFactor(-1, -2)).toBe(1);
    expect(pinchDistanceFactor(1, 1)).toBe(1);
    expect(pinchDistanceFactor(100, 99)).toBe(4);
    expect(pinchDistanceFactor(0.01, -0.99)).toBe(0.25);
  });
});
