// StaticProtein: a still drawing of the folded protein, as an inline SVG.
// It is what a visitor sees in place of the live 3D view when their browser
// has no WebGL. It is the same ribbon as the live view, seen from the same
// side, in the site's colours, and it stays sharp at any size.
// It needs no browser to render and uses no Three.js.
// Safe to change: the colours and line widths in StaticProtein.css.
// Do not: put anything here that reads window or document.
import { useMemo } from 'react';
import type { JSX } from 'react';
import { prepareProteinDrawing } from './proteinDrawing';
import type { DrawingLongSide, ProteinDrawing, ProteinDrawingModel } from './proteinDrawing';
import './StaticProtein.css';

export interface StaticProteinProps {
  /** What a screen reader says for the picture (from the wording file). */
  label: string;
  /** The prepared drawing (from prepareProteinDrawing)... */
  drawing?: ProteinDrawing;
  /** ...or the model to prepare it from. */
  model?: ProteinDrawingModel;
  /** With `model`: lay the molecule's long side across ('x', the default) or upright ('y', for a tall area). */
  longSide?: DrawingLongSide;
}

export function StaticProtein({ label, drawing, model, longSide = 'x' }: StaticProteinProps): JSX.Element | null {
  // Worked out once per protein and orientation (a few milliseconds), not on every render.
  const drawn = useMemo(() => drawing ?? (model ? prepareProteinDrawing(model, longSide) : null), [drawing, model, longSide]);
  if (!drawn || drawn.pieces.length === 0) return null;
  return (
    <svg className="static-protein" viewBox={`0 0 ${drawn.width} ${drawn.height}`} role="img" aria-label={label}>
      {drawn.pieces.map((piece, index) => (
        // The pieces never change order: their place in the list is their identity.
        <path key={index} className={piece.kind === 'gap' ? 'static-protein__gap' : `static-protein__${piece.kind} static-protein__shade-${piece.shade}`} d={piece.d} />
      ))}
    </svg>
  );
}
