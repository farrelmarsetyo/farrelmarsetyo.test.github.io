// The few things of the "opentype.js" package (a reader for font files, used
// only while building the preview pictures) that this folder uses. The package
// has no type descriptions of its own.
declare module 'opentype.js' {
  export interface Path {
    /** SVG path data ("M10 20L30 40Z"). */
    toPathData(decimalPlaces?: number): string;
  }
  export interface Glyph {
    /** 0 means "this font has no such character". */
    index: number;
    advanceWidth?: number;
    getPath(x?: number, y?: number, fontSize?: number): Path;
  }
  export interface Font {
    unitsPerEm: number;
    charToGlyph(character: string): Glyph;
  }
  export function parse(buffer: ArrayBuffer): Font;
}
