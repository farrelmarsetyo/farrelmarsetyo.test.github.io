// StaticProtein: a still drawing of the folded protein, as a small inline SVG.
// It is shown before the live 3D view has loaded, when the browser has no
// WebGL, and in the HTML the build writes for every page. It needs no browser
// to render and uses no Three.js.
// Safe to change: the colour in StaticProtein.css.
// Do not: put anything here that reads window or document.
import type { JSX } from 'react';
import { prepareStaticProtein } from './staticProteinPicture';
import type { StaticProteinModel, StaticProteinPicture } from './staticProteinPicture';
import './StaticProtein.css';

export interface StaticProteinProps {
  /** What a screen reader says for the picture (from the wording file). */
  label: string;
  /** The prepared picture (from prepareStaticProtein, possibly made at build time)... */
  picture?: StaticProteinPicture;
  /** ...or the model to prepare it from. */
  model?: StaticProteinModel;
}

export function StaticProtein({ label, picture, model }: StaticProteinProps): JSX.Element | null {
  const drawn = picture ?? (model ? prepareStaticProtein(model) : null);
  if (!drawn || drawn.strokes.length === 0) return null;
  return (
    <svg
      className="static-protein"
      viewBox={`0 0 ${drawn.width} ${drawn.height}`}
      role="img"
      aria-label={label}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {drawn.strokes.map((stroke) => (
        <g key={stroke.d}>
          {stroke.halo ? <path className="static-protein__halo" d={stroke.d} strokeWidth={stroke.w + drawn.haloWidth} /> : null}
          <path d={stroke.d} strokeWidth={stroke.w} />
        </g>
      ))}
    </svg>
  );
}
