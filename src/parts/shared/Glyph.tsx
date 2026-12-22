// Glyph: one of the site's character signs ([+], [-], ×, …), hidden from
// screen readers. The site has no icons: where a sign is needed it is made of
// plain characters in the site's own typeface, and it is always decoration.
// The words that say what it means must be next to it (visible, in aria-label
// or in <VisuallyHidden>).
// Safe to change: the characters, in my-site/wording.yml (group "signs"); the
// colour, in shared.css (.ui-glyph).
import type { JSX } from 'react';
import { wording } from '../../content';
import type { Wording } from '../../content';
import './shared.css';

/**
 * The signs of wording.yml, and 'leaf': the empty place in front of a menu row
 * without a branch, as wide as the [+] of the rows that have one.
 */
export type GlyphName = keyof Wording['signs'] | 'leaf';

/** The characters of a sign. */
export function glyphText(name: GlyphName): string {
  // Spaces, one for each character of the sign it stands in for (counted as a reader would, not in bytes).
  if (name === 'leaf') return ' '.repeat([...wording.signs.collapsed].length);
  return wording.signs[name];
}

export function Glyph({ name, className }: { name: GlyphName; className?: string }): JSX.Element {
  return (
    <span className={className ? `ui-glyph ${className}` : 'ui-glyph'} aria-hidden="true">
      {glyphText(name)}
    </span>
  );
}
