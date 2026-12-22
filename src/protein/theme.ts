/**
 * theme.ts: reads the site's colours for the 3D view.
 * Farrel: you do not need to open this folder. To change colours, edit
 * settings.yml: the canvas follows the same CSS variables as the rest of the site.
 *
 * Any CSS colour syntax works (hex, rgb(), hsl(), oklch(), named colours): the
 * value is painted on a 1×1 canvas and read back as sRGB.
 */
import { settings } from '../content';
import type { Rgb, StageTheme } from './contracts';

const VARIABLES = { bg: '--bg', text: '--text', muted: '--muted', line: '--line', accent: '--accent' } as const;

/** "#rrggbb" (how the content loader hands colours on) as three numbers from 0 to 1. */
function fromHex(hex: string): Rgb {
  const channel = (at: number): number => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    // Not a colour after all: a middle grey shows on any background.
    return Number.isFinite(value) ? value : 0.5;
  };
  return [channel(1), channel(3), channel(5)];
}

/**
 * Used only if a variable is missing or unreadable, so the view is never
 * invisible: the light colours of my-site/settings.yml (colours-light).
 */
const light = settings.colours.light;
const FALLBACK: StageTheme = {
  bg: fromHex(light.background),
  text: fromHex(light.text),
  muted: fromHex(light.muted),
  line: fromHex(light.line),
  accent: fromHex(light.accent),
};

let probe: CanvasRenderingContext2D | null = null;

function parseColour(value: string, fallback: Rgb): Rgb {
  const text = value.trim();
  if (text === '') return fallback;
  if (!probe) {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    probe = canvas.getContext('2d', { willReadFrequently: true });
  }
  if (!probe) return fallback;
  // An invalid value leaves fillStyle unchanged: detect that with two different starting values.
  // (The two values are never shown; they only have to differ.)
  probe.fillStyle = '#000000';
  probe.fillStyle = text;
  const first = probe.fillStyle;
  probe.fillStyle = '#ffffff';
  probe.fillStyle = text;
  if (first !== probe.fillStyle) return fallback;
  probe.clearRect(0, 0, 1, 1);
  probe.fillRect(0, 0, 1, 1);
  const d = probe.getImageData(0, 0, 1, 1).data;
  if (d[3] === 0) return fallback;
  return [d[0] / 255, d[1] / 255, d[2] / 255];
}

/** Read --bg, --text, --muted, --line and --accent as they apply to `element`. */
export function readTheme(element: Element): StageTheme {
  const style = getComputedStyle(element);
  return {
    bg: parseColour(style.getPropertyValue(VARIABLES.bg), FALLBACK.bg),
    text: parseColour(style.getPropertyValue(VARIABLES.text), FALLBACK.text),
    muted: parseColour(style.getPropertyValue(VARIABLES.muted), FALLBACK.muted),
    line: parseColour(style.getPropertyValue(VARIABLES.line), FALLBACK.line),
    accent: parseColour(style.getPropertyValue(VARIABLES.accent), FALLBACK.accent),
  };
}

/** Do two themes hold the same colours? */
export function sameTheme(a: StageTheme, b: StageTheme): boolean {
  for (const key of Object.keys(VARIABLES) as (keyof StageTheme)[]) {
    for (let k = 0; k < 3; k++) if (a[key][k] !== b[key][k]) return false;
  }
  return true;
}

/** One sRGB channel (0..1) to linear light, as Three.js wants vertex colours. */
export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
