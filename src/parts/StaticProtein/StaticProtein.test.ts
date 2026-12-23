import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import trpCage from '../../simulation/data/1L2Y.json';
import proteinG from '../../simulation/data/1PGB.json';
import ubiquitin from '../../simulation/data/1UBQ.json';
import villin from '../../simulation/data/1YRF.json';
import { StaticProtein } from './StaticProtein';
import { DRAWING_SHADES, outlineOf, prepareProteinDrawing } from './proteinDrawing';
import type { ProteinDrawing } from './proteinDrawing';

const MODELS = [trpCage, villin, proteinG, ubiquitin];

/** All numbers of a path, in order. */
function numbers(d: string): number[] {
  return (d.match(/-?\d+/g) ?? []).map(Number);
}

/** Area of a closed outline given as path data (shoelace formula). */
function area(d: string): number {
  const v = numbers(d);
  let sum = 0;
  for (let i = 0; i < v.length; i += 2) {
    const j = (i + 2) % v.length;
    sum += v[i] * v[j + 1] - v[j] * v[i + 1];
  }
  return Math.abs(sum) / 2;
}

function tones(drawing: ProteinDrawing): Set<string> {
  return new Set(drawing.pieces.map((piece) => piece.kind));
}

describe('outlineOf', () => {
  it('keeps the corners and drops what lies inside or on an edge', () => {
    // A square with its centre, the middle of one side, and one corner twice.
    expect(outlineOf([0, 0, 10, 0, 10, 10, 0, 10, 5, 5, 5, 0, 10, 10])).toEqual([0, 0, 10, 0, 10, 10, 0, 10]);
  });

  it('gives back fewer than three points when there is no area to outline', () => {
    expect(outlineOf([0, 0, 5, 5, 10, 10]).length).toBeLessThan(6);
    expect(outlineOf([3, 3, 3, 3, 3, 3]).length).toBeLessThan(6);
  });
});

describe('prepareProteinDrawing', () => {
  it.each(MODELS)('draws $id as closed outlines of whole numbers, all inside the viewBox', (model) => {
    const drawing = prepareProteinDrawing(model);
    expect(drawing.pieces.length).toBeGreaterThan(model.n);
    expect(Math.max(drawing.width, drawing.height)).toBe(2000);
    for (const piece of drawing.pieces) {
      expect(piece.d).toMatch(/^M\d+ \d+(L\d+ \d+){2,}Z$/);
      const values = numbers(piece.d);
      for (let i = 0; i < values.length; i += 2) {
        expect(values[i]).toBeLessThanOrEqual(drawing.width);
        expect(values[i + 1]).toBeLessThanOrEqual(drawing.height);
      }
      expect(piece.shade).toBeGreaterThanOrEqual(0);
      expect(piece.shade).toBeLessThan(DRAWING_SHADES);
    }
  });

  it('draws the same three tones as the live view: helix, strand and loop', () => {
    // Villin headpiece is three helices joined by loops; protein G and ubiquitin also have strands.
    expect(tones(prepareProteinDrawing(villin))).toEqual(new Set(['helix', 'loop', 'gap']));
    expect(tones(prepareProteinDrawing(proteinG))).toEqual(new Set(['helix', 'strand', 'loop', 'gap']));
    expect(tones(prepareProteinDrawing(ubiquitin))).toEqual(new Set(['helix', 'strand', 'loop', 'gap']));
  });

  it('draws a helix as a wide tape and a loop as a thin tube', () => {
    const drawing = prepareProteinDrawing(villin);
    // The typical piece of each (the middle one by size): where a loop runs into a helix it widens.
    const typical = (kind: string): number => {
      const areas = drawing.pieces.filter((piece) => piece.kind === kind).map((piece) => area(piece.d));
      areas.sort((a, b) => a - b);
      return areas[areas.length >> 1];
    };
    expect(typical('helix')).toBeGreaterThan(2 * typical('loop'));
  });

  it('shades the pieces: not everything faces the light equally', () => {
    for (const model of MODELS) {
      const shades = new Set(prepareProteinDrawing(model).pieces.filter((piece) => piece.kind !== 'gap').map((piece) => piece.shade));
      expect(shades.size).toBeGreaterThanOrEqual(4);
    }
  });

  it('cuts a gap where the chain passes in front of itself, and draws the piece right after its gap', () => {
    for (const model of MODELS) {
      const { pieces } = prepareProteinDrawing(model);
      const gaps = pieces.filter((piece) => piece.kind === 'gap');
      expect(gaps.length).toBeGreaterThan(0);
      for (const gap of gaps) {
        // After the gap: neighbours drawn again (if any), then the piece the gap belongs to, with the same outline.
        const from = pieces.indexOf(gap);
        const next = pieces.slice(from + 1).findIndex((piece) => piece.d === gap.d);
        expect(next).toBeGreaterThanOrEqual(0);
        expect(next).toBeLessThanOrEqual(6);
        expect(pieces[from + 1 + next].kind).not.toBe('gap');
      }
    }
  });

  it('gives the same drawing every time', () => {
    expect(prepareProteinDrawing(villin)).toEqual(prepareProteinDrawing(villin));
  });

  it('does not depend on how the molecule happens to be turned in the file', () => {
    // Swap the axes (x -> y -> z -> x): a rotation, so the drawing must stay the same size.
    const native: number[] = [];
    for (let i = 0; i < villin.n; i++) native.push(villin.native[3 * i + 2], villin.native[3 * i], villin.native[3 * i + 1]);
    const turned = prepareProteinDrawing({ n: villin.n, ss: villin.ss, native });
    const straight = prepareProteinDrawing(villin);
    expect(Math.abs(turned.width - straight.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(turned.height - straight.height)).toBeLessThanOrEqual(1);
  });

  it('lays the long side across for a wide area and upright for a tall one', () => {
    for (const model of MODELS) {
      const across = prepareProteinDrawing(model, 'x');
      const upright = prepareProteinDrawing(model, 'y');
      expect(across.width).toBeGreaterThanOrEqual(across.height);
      expect(upright.height).toBeGreaterThanOrEqual(upright.width);
      // The same molecule turned a quarter: the same number of pieces.
      expect(upright.pieces.filter((piece) => piece.kind !== 'gap').length).toBeGreaterThan(model.n);
    }
  });

  it('gives an empty drawing, not an error, for a model it cannot draw', () => {
    expect(prepareProteinDrawing({ n: 1, ss: 'C', native: [0, 0, 0] }).pieces).toEqual([]);
    expect(prepareProteinDrawing({ n: 0, ss: '', native: [] }).pieces).toEqual([]);
    expect(prepareProteinDrawing({ n: 3, ss: 'CCC', native: [0, 0, 0, NaN, 0, 0, 2, 0, 0] }).pieces).toEqual([]);
    // More residues claimed than coordinates given: draw what is there.
    expect(prepareProteinDrawing({ n: 9, ss: 'CCCCCCCCC', native: [0, 0, 0, 3.8, 0, 0, 7.6, 0, 0] }).pieces.length).toBeGreaterThan(0);
  });

  it('copes with a perfectly straight chain and with a missing secondary structure', () => {
    const straight = prepareProteinDrawing({ n: 4, ss: 'CCCC', native: [0, 0, 0, 3.8, 0, 0, 7.6, 0, 0, 11.4, 0, 0] });
    expect(straight.pieces.length).toBeGreaterThan(0);
    for (const piece of straight.pieces) expect(piece.d).not.toMatch(/NaN/);
    const bare = prepareProteinDrawing({ n: villin.n, ss: '', native: villin.native });
    expect(tones(bare).has('helix')).toBe(false);
    expect(bare.pieces.length).toBeGreaterThan(0);
  });

  it('is quick enough to make on the spot', () => {
    const started = performance.now();
    prepareProteinDrawing(ubiquitin);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe('StaticProtein', () => {
  it('renders without a browser as a labelled picture', () => {
    expect(typeof window).toBe('undefined');
    const html = renderToString(createElement(StaticProtein, { model: villin, label: 'Drawing of Villin headpiece' }));
    expect(html).toMatch(/^<svg/);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Drawing of Villin headpiece"');
    expect(html).toMatch(/viewBox="0 0 \d+ \d+"/);
    // No colour is written into the picture: it follows the theme through the classes.
    expect(html).not.toMatch(/#[0-9a-f]{3,6}|rgb\(|fill=|stroke=/i);
    expect(html).toContain('static-protein__helix');
    expect(html).toContain('static-protein__gap');
  });

  it('stays a reasonable size for the largest bundled protein', () => {
    for (const model of MODELS) {
      const html = renderToString(createElement(StaticProtein, { model, label: model.name }));
      expect(html.length).toBeLessThan(200_000);
    }
  });

  it('accepts a drawing prepared earlier', () => {
    const drawing = prepareProteinDrawing(trpCage);
    const html = renderToString(createElement(StaticProtein, { drawing, label: 'Trp-cage' }));
    expect(html).toContain(drawing.pieces[0].d);
  });

  it('renders nothing when there is nothing to draw', () => {
    expect(renderToString(createElement(StaticProtein, { label: 'x' }))).toBe('');
    expect(renderToString(createElement(StaticProtein, { label: 'x', model: { n: 1, ss: 'C', native: [0, 0, 0] } }))).toBe('');
  });
});
