/**
 * colour.ts: turns a CSS colour (as written in the site's theme variables,
 * e.g. the value of --bg) into the number 0xRRGGBB that Mol* wants, and reads
 * the colours the viewer takes from the theme (--bg, --accent, --muted, --text)
 * and works out the colours a structure is drawn in from them.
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
  /** --accent: the residue under the pointer; helices under "By secondary structure". */
  highlight: number;
  /** --muted: DNA, RNA and sugars when colouring by secondary structure. */
  muted: number;
  /** --text: the chains are tones of it, like the protein of the folding view. */
  text: number;
}

/** Used only if a variable is missing or unreadable: white, a neutral blue, a mid grey and near-black. */
const FALLBACK: ViewerColours = { background: 0xffffff, highlight: 0x3366cc, muted: 0x767676, text: 0x1a1a1a };

/** Read --bg, --accent, --muted and --text as they apply to `element`. */
export function readViewerColours(element: Element): ViewerColours {
  if (typeof getComputedStyle !== 'function') return FALLBACK;
  const style = getComputedStyle(element);
  return {
    background: cssColourToRgb(style.getPropertyValue('--bg')) ?? FALLBACK.background,
    highlight: cssColourToRgb(style.getPropertyValue('--accent')) ?? FALLBACK.highlight,
    muted: cssColourToRgb(style.getPropertyValue('--muted')) ?? FALLBACK.muted,
    text: cssColourToRgb(style.getPropertyValue('--text')) ?? FALLBACK.text,
  };
}

/**
 * The colours a structure is drawn in, all worked out from the site's theme
 * (settings.yml: colours-light and colours-dark), so that the molecule viewer
 * and the folding view look like one object. Each is 0xRRGGBB.
 */
export interface StructurePalette {
  /** "By chain": the first chain, the second, …; a fifth chain starts again at the first. */
  chains: number[];
  /** "By secondary structure". */
  helix: number;
  strand: number;
  /** Neither helix nor strand. */
  coil: number;
  /** DNA, RNA and sugars. */
  other: number;
  /** "By B-factor": from the stillest parts to the most mobile. */
  scale: number[];
}

/** A colour part of the way from `a` (t = 0) to `b` (t = 1). */
export function mixRgb(a: number, b: number, t: number): number {
  const channel = (shift: number): number => {
    const from = (a >> shift) & 0xff;
    const to = (b >> shift) & 0xff;
    return Math.round(from + (to - from) * t) & 0xff;
  };
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

/**
 * How far each chain's colour is taken from the text colour towards the page:
 * the first chain a little (the tone the folding view draws its protein in,
 * and light enough for the 3D shading to show), the next ones further apart,
 * ordered so that chains next to each other in the entry differ clearly.
 */
const CHAIN_TONES = [0.2, 0.6, 0, 0.4] as const;

/** How light a colour is, from 0 (black) to 1 (white): the "relative luminance" of WCAG. */
export function lightness(rgb: number): number {
  const channel = (shift: number): number => {
    const c = ((rgb >> shift) & 0xff) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0);
}

/**
 * "By secondary structure": how far the strands and the rest are taken from
 * the text colour towards the page. The helices are the accent, and they must
 * be the part that stands out.
 *  - On a light page the accent is a dark colour, and next to a dark grey it
 *    reads as one more dark grey once the 3D shading is on it. So the strands
 *    are pale and the rest a middle grey: the helices are the darkest thing.
 *  - On a dark page the accent is a bright colour: light grey strands and a
 *    dark grey for the rest leave it the only thing with colour.
 */
const STRUCTURE_TONES = {
  lightPage: { strand: 0.6, coil: 0.4 },
  darkPage: { strand: 0.2, coil: 0.6 },
} as const;

/**
 * The structure's colours for one theme. Chains are tones of the text colour.
 * The accent is kept for what it means everywhere else on the site, "this
 * one": the residue under the pointer, the helices when colouring by
 * secondary structure, and the most mobile parts when colouring by B-factor.
 */
export function structurePalette(colours: ViewerColours): StructurePalette {
  const { text, muted, background, highlight } = colours;
  const tone = (towardsPage: number): number => mixRgb(text, background, towardsPage);
  const tones = lightness(background) > lightness(text) ? STRUCTURE_TONES.lightPage : STRUCTURE_TONES.darkPage;
  return {
    chains: CHAIN_TONES.map(tone),
    helix: highlight,
    strand: tone(tones.strand),
    coil: tone(tones.coil),
    other: muted,
    scale: [tone(CHAIN_TONES[1]), tone(CHAIN_TONES[0]), highlight],
  };
}

/** Do two palettes hold the same colours? */
export function samePalette(a: StructurePalette | null, b: StructurePalette | null): boolean {
  if (a === null || b === null) return a === b;
  const list = (p: StructurePalette): number[] => [...p.chains, p.helix, p.strand, p.coil, p.other, ...p.scale];
  const x = list(a);
  const y = list(b);
  return x.length === y.length && x.every((value, i) => value === y[i]);
}
