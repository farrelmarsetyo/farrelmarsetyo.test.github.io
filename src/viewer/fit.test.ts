import { describe, expect, it } from 'vitest';
import { SMALLEST_FIT, pullBackFor, pullBackForPoints, refitChoice, stillAsFitted } from './fit';
import type { FittedView } from './fit';

/** How near the ball (as drawn after the pull-back) comes to the covered corner, px. Negative = it lies under the text. */
function gap(area: { width: number; height: number }, covered: { width: number; height: number }): number {
  const radius = Math.min(area.width, area.height) / 2 / pullBackFor(area, covered);
  const across = Math.max(0, area.width / 2 - covered.width);
  const down = Math.max(0, area.height / 2 - covered.height);
  return Math.hypot(across, down) - radius;
}

describe('fitting a structure beside the text in the corner of the viewer', () => {
  it('changes nothing when there is no text, or no area yet', () => {
    expect(pullBackFor({ width: 760, height: 900 }, { width: 0, height: 0 })).toBe(1);
    expect(pullBackFor({ width: 760, height: 900 }, { width: 300, height: 0 })).toBe(1);
    expect(pullBackFor({ width: 0, height: 0 }, { width: 300, height: 80 })).toBe(1);
    expect(pullBackFor({ width: Number.NaN, height: 400 }, { width: 300, height: 80 })).toBe(1);
  });

  it('changes nothing on an upright area, where the text is above the ball anyway (a phone held upright, a narrow middle column)', () => {
    expect(pullBackFor({ width: 390, height: 686 }, { width: 258, height: 92 })).toBe(1);
    expect(pullBackFor({ width: 320, height: 800 }, { width: 304, height: 150 })).toBe(1);
  });

  it('changes next to nothing on a wide area, where the text stays in its corner', () => {
    // 1440 x 900 with the side columns hidden: three lines of text.
    expect(pullBackFor({ width: 1440, height: 900 }, { width: 300, height: 76 })).toBe(1);
    // The same with a title that fills its 486 px: the ball just reaches the text's corner.
    const back = pullBackFor({ width: 1440, height: 900 }, { width: 486, height: 76 });
    expect(back).toBeGreaterThan(1);
    expect(back).toBeLessThan(1.03);
    // The three columns at 1440 x 900: the middle is 760 wide.
    expect(pullBackFor({ width: 760, height: 900 }, { width: 484, height: 76 })).toBeLessThan(1.02);
  });

  it('moves the camera back on a low area, just far enough for the ball to clear the text', () => {
    // A phone on its side: the text reaches past the middle, so the ball must end below it.
    const area = { width: 844, height: 329 };
    const covered = { width: 480, height: 50 };
    const back = pullBackFor(area, covered);
    expect(back).toBeGreaterThan(1);
    expect(back).toBeCloseTo(164.5 / 114.5, 6);
    expect(gap(area, covered)).toBeCloseTo(0, 6);
    // Text that stops short of the middle leaves more room: the ball may come nearer.
    const shorter = pullBackFor(area, { width: 340, height: 50 });
    expect(shorter).toBeGreaterThan(1);
    expect(shorter).toBeLessThan(back);
    expect(gap(area, { width: 340, height: 50 })).toBeCloseTo(0, 6);
  });

  it('never makes the structure smaller than six tenths of what would fit, however much text there is', () => {
    expect(SMALLEST_FIT).toBe(0.6);
    expect(pullBackFor({ width: 844, height: 329 }, { width: 480, height: 150 })).toBeCloseTo(1 / 0.6, 9);
    expect(pullBackFor({ width: 844, height: 329 }, { width: 844, height: 329 })).toBeCloseTo(1 / 0.6, 9);
  });

  it('more text never brings the camera closer', () => {
    const area = { width: 900, height: 400 };
    let last = 1;
    for (let height = 0; height <= 200; height += 10) {
      const back = pullBackFor(area, { width: 500, height });
      expect(back).toBeGreaterThanOrEqual(last);
      last = back;
    }
  });
});

describe('fitting the atoms themselves beside the text', () => {
  // A camera 100 away with an opening of 90 degrees over a 400 px high area: an atom in the plane of the
  // point looked at is drawn 2 px from the middle for every unit it is away from it.
  const view = { width: 400, height: 400, distance: 100, tanHalfFov: 1 };
  // Text over the whole width, 100 px tall: its lower edge is 100 px above the middle.
  const across = { width: 400, height: 100 };

  it('changes nothing when every atom is drawn below the text', () => {
    expect(pullBackForPoints([0, 40, 0, -30, 49, 0, 80, -90, 0], view, across)).toBe(1);
    // A flat structure in an area where the ball alone would have been moved back.
    expect(pullBackFor(view, across)).toBeGreaterThan(1);
  });

  it('moves the camera back just far enough for the highest atom to be drawn under the edge of the text', () => {
    // 60 up is 120 px: it must come down to 100 px.
    expect(pullBackForPoints([0, 60, 0], view, across)).toBeCloseTo(1.2, 9);
    expect(pullBackForPoints([0, 20, 0, 5, 60, 0, 0, -70, 0], view, across)).toBeCloseTo(1.2, 9);
    // The drawing reaches 5 beyond the atom's centre.
    expect(pullBackForPoints([0, 60, 0], view, across, 5)).toBeCloseTo(1.3, 9);
  });

  it('counts an atom that is nearer the camera as larger on screen', () => {
    // 45 up but 20 towards the camera: drawn at 200 * 45 / 80 = 112.5 px. At 1.1 times the distance: 200 * 45 / 90 = 100 px.
    expect(pullBackForPoints([0, 45, 20], view, across)).toBeCloseTo(1.1, 9);
    // The same atom further from the camera is under the edge already.
    expect(pullBackForPoints([0, 45, -20], view, across)).toBe(1);
  });

  it('leaves an atom alone that is drawn to the right of text which stops short of the middle', () => {
    const wide = { width: 1000, height: 400, distance: 100, tanHalfFov: 1 };
    // The text is 300 px wide: its right edge is 200 px left of the middle.
    const corner = { width: 300, height: 100 };
    // 50 to the left = 100 px left of the middle: right of the text, however high it is.
    expect(pullBackForPoints([-50, 90, 0], wide, corner)).toBe(1);
    // 150 to the left = 300 px: under the text. Coming down (x1.2) is less far than coming in from the side (x1.5).
    expect(pullBackForPoints([-150, 60, 0], wide, corner)).toBeCloseTo(1.2, 9);
    // 110 to the left and far up: coming in from the side (x1.1) is the shorter way.
    expect(pullBackForPoints([-110, 90, 0], wide, corner)).toBeCloseTo(1.1, 9);
  });

  it('never makes the structure smaller than six tenths, and copes with nothing to look at', () => {
    expect(pullBackForPoints([0, 190, 0], view, across)).toBeCloseTo(1 / 0.6, 9);
    // Text taller than half the area: no atom above the middle can be drawn below it.
    expect(pullBackForPoints([0, 10, 0], view, { width: 400, height: 250 })).toBeCloseTo(1 / 0.6, 9);
    expect(pullBackForPoints([], view, across)).toBe(1);
    expect(pullBackForPoints([0, 60, 0], view, { width: 0, height: 0 })).toBe(1);
    expect(pullBackForPoints([0, 60, 0], { ...view, distance: 0 }, across)).toBe(1);
    expect(pullBackForPoints([0, 60, 0], { ...view, height: 0 }, across)).toBe(1);
  });
});

describe('telling a structure that is still as it was fitted from one the visitor zoomed or moved', () => {
  it('as fitted: same distance, same point looked at (turning changes neither)', () => {
    expect(stillAsFitted(120, 120, 0)).toBe(true);
    expect(stillAsFitted(120, 120.3, 0.2)).toBe(true);
  });

  it('zoomed or moved: left alone', () => {
    expect(stillAsFitted(120, 96, 0)).toBe(false);
    expect(stillAsFitted(120, 150, 0)).toBe(false);
    expect(stillAsFitted(120, 120, 5)).toBe(false);
  });

  it('never fitted, or numbers that cannot be used: left alone', () => {
    expect(stillAsFitted(0, 0, 0)).toBe(false);
    expect(stillAsFitted(Number.NaN, 120, 0)).toBe(false);
    expect(stillAsFitted(120, Number.NaN, 0)).toBe(false);
    expect(stillAsFitted(120, 120, Number.NaN)).toBe(false);
  });
});

describe('what happens to the camera when the 3D area changes size', () => {
  // Fitted from the starting direction: looking at the origin from 100 away along z.
  const home: FittedView = { target: [0, 0, 0], distance: 100, position: [0, 0, 100], up: [0, 1, 0], home: true };
  const asFitted = { target: [0, 0, 0], position: [0, 0, 100], up: [0, 1, 0] };
  // Turned a quarter around the upright axis: same distance, same point looked at.
  const turned = { target: [0, 0, 0], position: [100, 0, 0], up: [0, 1, 0] };

  it('nothing was ever fitted: nothing to do', () => {
    expect(refitChoice(null, asFitted)).toBe('leave');
  });

  it('untouched: fitted again from the starting direction', () => {
    expect(refitChoice(home, asFitted)).toBe('home');
  });

  it('turned by the visitor, or spinning: fitted again from where it is seen now', () => {
    expect(refitChoice(home, turned)).toBe('keep');
    expect(refitChoice(home, { ...asFitted, up: [1, 0, 0] })).toBe('keep');
    expect(refitChoice(home, asFitted, true)).toBe('keep');
  });

  it('zoomed or moved by the visitor: left exactly as it is', () => {
    expect(refitChoice(home, { ...asFitted, position: [0, 0, 60] })).toBe('leave');
    expect(refitChoice(home, { target: [10, 0, 0], position: [10, 0, 100], up: [0, 1, 0] })).toBe('leave');
  });

  it('a view fitted from a turned direction is not taken back to the start by the next change of size', () => {
    // A column being dragged changes the size many times in a row. The first change fits the turned view
    // and records it (home: false); the second finds the camera exactly where that fit put it.
    const fittedWhileTurned: FittedView = { target: [0, 0, 0], distance: 100, position: [100, 0, 0], up: [0, 1, 0], home: false };
    expect(refitChoice(fittedWhileTurned, turned)).toBe('keep');
    // The same record with home: true would send it back: that is what the flag is for.
    expect(refitChoice({ ...fittedWhileTurned, home: true }, turned)).toBe('home');
  });
});
