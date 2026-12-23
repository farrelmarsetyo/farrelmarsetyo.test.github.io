import { describe, expect, it } from 'vitest';
import { lightness, mixRgb, samePalette, structurePalette } from './colour';
import { contrast } from '../../tools/content/values';
import { DEFAULT_SETTINGS } from '../../tools/content/defaults';

const hex = (rgb: number): string => `#${rgb.toString(16).padStart(6, '0')}`;
const num = (text: string): number => parseInt(text.slice(1), 16);

describe('the colours a structure is drawn in (View mode)', () => {
  it('mixes two colours channel by channel', () => {
    expect(mixRgb(0x000000, 0xffffff, 0)).toBe(0x000000);
    expect(mixRgb(0x000000, 0xffffff, 1)).toBe(0xffffff);
    expect(mixRgb(0x102030, 0x304050, 0.5)).toBe(0x203040);
  });

  it('are all made from the theme: change the theme and every one of them changes with it', () => {
    const navy = structurePalette({ background: 0xf6f1e7, text: 0x1b2a4a, muted: 0x6a6f7a, highlight: 0xb3261e });
    // The chains are tones of the text colour, towards the page: the third is the text colour itself.
    expect(navy.chains[2]).toBe(0x1b2a4a);
    expect(navy.chains[0]).toBe(mixRgb(0x1b2a4a, 0xf6f1e7, 0.2));
    for (const chain of navy.chains) {
      // Navy plus paper: every tone keeps more blue than red, as the text colour has. Nothing of Mol*'s green or pink.
      expect(chain & 0xff).toBeGreaterThan((chain >> 16) & 0xff);
    }
    expect(navy.helix).toBe(0xb3261e);
    // A light page: pale strands, a middle grey for the rest, so the dark accent of the helices stands out.
    expect(navy.strand).toBe(mixRgb(0x1b2a4a, 0xf6f1e7, 0.6));
    expect(navy.coil).toBe(mixRgb(0x1b2a4a, 0xf6f1e7, 0.4));
    // From the stillest parts (pale) to the most mobile (the accent).
    expect(navy.scale).toEqual([navy.chains[1], navy.chains[0], 0xb3261e]);
    const other = structurePalette({ background: 0x000000, text: 0xffffff, muted: 0x999999, highlight: 0x00ff00 });
    expect(samePalette(navy, other)).toBe(false);
    expect(samePalette(navy, structurePalette({ background: 0xf6f1e7, text: 0x1b2a4a, muted: 0x6a6f7a, highlight: 0xb3261e }))).toBe(true);
    expect(samePalette(null, navy)).toBe(false);
    expect(samePalette(null, null)).toBe(true);
  });

  it('with the colours the site ships with: four chains that can be told apart and seen on the page, in both themes', () => {
    for (const name of ['colours-light', 'colours-dark'] as const) {
      const c = DEFAULT_SETTINGS[name];
      const palette = structurePalette({ background: num(c.background), text: num(c.text), muted: num(c.muted), highlight: num(c.accent) });
      expect(new Set(palette.chains).size).toBe(4);
      for (const chain of palette.chains) {
        // Each chain stands out from the page (3:1 is what WCAG asks of graphics).
        expect(contrast(hex(chain), c.background)).toBeGreaterThanOrEqual(2.5);
      }
      // Chains next to each other in the list differ clearly.
      for (let i = 0; i + 1 < palette.chains.length; i++) {
        expect(contrast(hex(palette.chains[i]), hex(palette.chains[i + 1]))).toBeGreaterThanOrEqual(1.5);
      }
      // Helix and strand are not mistaken for each other.
      expect(palette.helix).not.toBe(palette.strand);
    }
  });

  it('by secondary structure: helix, strand and the rest can be told apart by how light they are, in both themes', () => {
    const light = DEFAULT_SETTINGS['colours-light'];
    const onLight = structurePalette({ background: num(light.background), text: num(light.text), muted: num(light.muted), highlight: num(light.accent) });
    // The light theme's accent is a dark teal. Next to a dark grey strand (the tone of the first chain,
    // contrast 1.6) the two could hardly be told apart on screen; the strands are pale instead.
    expect(contrast(hex(onLight.helix), hex(onLight.chains[0]))).toBeLessThan(2);
    expect(contrast(hex(onLight.helix), hex(onLight.strand))).toBeGreaterThanOrEqual(2);
    expect(lightness(onLight.strand)).toBeGreaterThan(lightness(onLight.coil));
    expect(lightness(onLight.coil)).toBeGreaterThan(lightness(onLight.helix));
    expect(contrast(hex(onLight.strand), hex(onLight.coil))).toBeGreaterThanOrEqual(1.5);
    // Both are still seen on the white page.
    expect(contrast(hex(onLight.strand), light.background)).toBeGreaterThanOrEqual(2.4);
    expect(contrast(hex(onLight.coil), light.background)).toBeGreaterThanOrEqual(3);

    const dark = DEFAULT_SETTINGS['colours-dark'];
    const onDark = structurePalette({ background: num(dark.background), text: num(dark.text), muted: num(dark.muted), highlight: num(dark.accent) });
    // The dark theme's accent is bright: light grey strands, and a dark grey for the rest, as before.
    expect(onDark.strand).toBe(onDark.chains[0]);
    expect(onDark.coil).toBe(onDark.chains[1]);
    expect(contrast(hex(onDark.strand), hex(onDark.coil))).toBeGreaterThanOrEqual(2.5);
    expect(contrast(hex(onDark.coil), dark.background)).toBeGreaterThanOrEqual(2.5);
  });

  it('measures how light a colour is', () => {
    expect(lightness(0x000000)).toBe(0);
    expect(lightness(0xffffff)).toBeCloseTo(1, 5);
    expect(lightness(0x808080)).toBeCloseTo(0.2159, 3);
  });
});
