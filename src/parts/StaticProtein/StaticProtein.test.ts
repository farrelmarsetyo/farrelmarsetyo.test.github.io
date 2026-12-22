import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import trpCage from '../../simulation/data/1L2Y.json';
import proteinG from '../../simulation/data/1PGB.json';
import ubiquitin from '../../simulation/data/1UBQ.json';
import villin from '../../simulation/data/1YRF.json';
import { StaticProtein } from './StaticProtein';
import { prepareStaticProtein } from './staticProteinPicture';

const MODELS = [trpCage, villin, proteinG, ubiquitin];

/** All numbers of a path, in order. */
function numbers(d: string): number[] {
  return (d.match(/-?\d+/g) ?? []).map(Number);
}

describe('prepareStaticProtein', () => {
  it.each(MODELS)('draws every residue-to-residue piece of $id exactly once', (model) => {
    const picture = prepareStaticProtein(model);
    expect(picture.strokes.length).toBeGreaterThan(0);
    let pieces = 0;
    for (const stroke of picture.strokes) {
      // "M x y C x1 y1 x2 y2 x y" followed by any number of "S x2 y2 x y", whole numbers only.
      expect(stroke.d).toMatch(/^M\d+ \d+C\d+ \d+ \d+ \d+ \d+ \d+(S\d+ \d+ \d+ \d+)*$/);
      pieces += (stroke.d.match(/[CS]/g) ?? []).length;
      expect(stroke.w).toBeGreaterThanOrEqual(1);
    }
    expect(pieces).toBe(model.n - 1);
  });

  it.each(MODELS)('keeps $id inside its viewBox', (model) => {
    const picture = prepareStaticProtein(model);
    expect(Math.max(picture.width, picture.height)).toBe(1000);
    for (const stroke of picture.strokes) {
      const values = numbers(stroke.d);
      for (let i = 0; i < values.length; i += 2) {
        // End points and control points; a stroke's half width still fits in the margin.
        expect(values[i]).toBeGreaterThanOrEqual(0);
        expect(values[i]).toBeLessThanOrEqual(picture.width);
        expect(values[i + 1]).toBeGreaterThanOrEqual(0);
        expect(values[i + 1]).toBeLessThanOrEqual(picture.height);
      }
    }
  });

  it('draws helices thicker than loops', () => {
    // Villin headpiece is three helices joined by short loops.
    const widths = new Set(prepareStaticProtein(villin).strokes.map((s) => s.w));
    expect(widths.size).toBeGreaterThanOrEqual(2);
    expect(Math.max(...widths)).toBeGreaterThan(2 * Math.min(...widths));
  });

  it('leaves a gap where the chain passes in front of itself', () => {
    expect(prepareStaticProtein(ubiquitin).strokes.some((s) => s.halo)).toBe(true);
    expect(prepareStaticProtein(ubiquitin).haloWidth).toBeGreaterThan(0);
  });

  it('gives the same picture every time', () => {
    expect(prepareStaticProtein(villin)).toEqual(prepareStaticProtein(villin));
  });

  it('does not depend on how the molecule happens to be turned in the file', () => {
    // Swap the axes (x -> y -> z -> x): a rotation, so the picture must stay the same size.
    const native: number[] = [];
    for (let i = 0; i < villin.n; i++) native.push(villin.native[3 * i + 2], villin.native[3 * i], villin.native[3 * i + 1]);
    const turned = prepareStaticProtein({ n: villin.n, ss: villin.ss, native });
    const straight = prepareStaticProtein(villin);
    expect(turned.width).toBe(straight.width);
    expect(turned.height).toBe(straight.height);
  });

  it('gives an empty picture, not an error, for a model it cannot draw', () => {
    expect(prepareStaticProtein({ n: 1, ss: 'C', native: [0, 0, 0] }).strokes).toEqual([]);
    expect(prepareStaticProtein({ n: 0, ss: '', native: [] }).strokes).toEqual([]);
    expect(prepareStaticProtein({ n: 3, ss: 'CCC', native: [0, 0, 0, NaN, 0, 0, 2, 0, 0] }).strokes).toEqual([]);
    // More residues claimed than coordinates given: draw what is there.
    expect(prepareStaticProtein({ n: 9, ss: 'CCCCCCCCC', native: [0, 0, 0, 3.8, 0, 0, 7.6, 0, 0] }).strokes.length).toBeGreaterThan(0);
  });

  it('copes with a perfectly straight chain', () => {
    const picture = prepareStaticProtein({ n: 4, ss: 'CCCC', native: [0, 0, 0, 3.8, 0, 0, 7.6, 0, 0, 11.4, 0, 0] });
    expect(picture.strokes.length).toBe(1);
    expect(picture.strokes[0].d).not.toMatch(/NaN/);
  });
});

describe('StaticProtein', () => {
  it('renders on the server as a small labelled picture', () => {
    expect(typeof window).toBe('undefined');
    const html = renderToString(createElement(StaticProtein, { model: villin, label: 'Drawing of Villin headpiece' }));
    expect(html).toMatch(/^<svg/);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Drawing of Villin headpiece"');
    expect(html).toMatch(/viewBox="0 0 \d+ \d+"/);
    expect(html).toContain('stroke="currentColor"');
    // No colour is written into the picture: it follows the theme.
    expect(html).not.toMatch(/#[0-9a-f]{3,6}|rgb\(/i);
  });

  it('stays small', () => {
    for (const model of MODELS) {
      const html = renderToString(createElement(StaticProtein, { model, label: model.name }));
      expect(html.length).toBeLessThan(8000);
    }
  });

  it('accepts a picture prepared earlier (at build time)', () => {
    const picture = prepareStaticProtein(trpCage);
    const html = renderToString(createElement(StaticProtein, { picture, label: 'Trp-cage' }));
    expect(html).toContain(picture.strokes[0].d);
  });

  it('renders nothing when there is nothing to draw', () => {
    expect(renderToString(createElement(StaticProtein, { label: 'x' }))).toBe('');
    expect(renderToString(createElement(StaticProtein, { label: 'x', model: { n: 1, ss: 'C', native: [0, 0, 0] } }))).toBe('');
  });
});
