/**
 * colour.ts: turns a CSS colour (as written in the site's theme variables,
 * e.g. the value of --bg) into the number 0xRRGGBB that Mol* wants, and reads
 * the three colours the viewer takes from the theme (--bg, --accent, --muted).
 * Farrel: you do not need to open this folder. Colours are set in settings.yml.
 *
 * Any CSS colour syntax works (hex, rgb(), hsl(), oklch(), names): the value
 * is painted on a 1×1 canvas and read back. The same method as src/protein/theme.ts.
 */

let probe: CanvasRenderingContext2D | null = null;

/** "#fbfaf7" -> 0xfbfaf7. Returns null if the text is not a colour or there is no browser. */
export function cssColourToRgb(value: string): number | null {
  const text = value.trim();
  if (text === '' || typeof document === 'undefined') return null;
  const hex = /^#([0-9a-f]{6})$/i.exec(text);
  if (hex) return parseInt(hex[1], 16);
  if (!probe) {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    probe = canvas.getContext('2d', { willReadFrequently: true });
  }
  if (!probe) return null;
  // An invalid value leaves fillStyle unchanged: detect that with two different starting values.
  probe.fillStyle = '#000000';
  probe.fillStyle = text;
  const first = probe.fillStyle;
  probe.fillStyle = '#ffffff';
  probe.fillStyle = text;
  if (first !== probe.fillStyle) return null;
  probe.clearRect(0, 0, 1, 1);
  probe.fillRect(0, 0, 1, 1);
  const d = probe.getImageData(0, 0, 1, 1).data;
  if (d[3] === 0) return null;
  return (d[0] << 16) | (d[1] << 8) | d[2];
}

/** The colours the viewer takes from the site's theme. */
export interface ViewerColours {
  /** --bg: behind the molecule. */
  background: number;
  /** --accent: the residue under the pointer. */
  highlight: number;
  /** --muted: under "By secondary structure", the parts that are neither helix nor strand. */
  muted: number;
}

/** Used only if a variable is missing or unreadable: white, a neutral blue, and a mid grey. */
const FALLBACK: ViewerColours = { background: 0xffffff, highlight: 0x3366cc, muted: 0x767676 };

/** Read --bg, --accent and --muted as they apply to `element`. */
export function readViewerColours(element: Element): ViewerColours {
  if (typeof getComputedStyle !== 'function') return FALLBACK;
  const style = getComputedStyle(element);
  return {
    background: cssColourToRgb(style.getPropertyValue('--bg')) ?? FALLBACK.background,
    highlight: cssColourToRgb(style.getPropertyValue('--accent')) ?? FALLBACK.highlight,
    muted: cssColourToRgb(style.getPropertyValue('--muted')) ?? FALLBACK.muted,
  };
}
