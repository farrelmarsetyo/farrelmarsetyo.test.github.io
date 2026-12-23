// webgl.ts: can this browser draw 3D at all?
//
// Asked in the small code every visitor gets, BEFORE the large 3D code is
// fetched: a browser without WebGL then never downloads the folding view
// (about 600 kB) or the molecule viewer (about 3 MB) it could not use. It gets
// the still drawing of the protein, and a sentence in View mode, straight away.
// Nothing here needs changing.

type Kind = 'webgl2' | 'any';

const answers = new Map<Kind, boolean>();

/**
 * True only when it is certain that the browser cannot give a WebGL canvas
 * ('webgl2': the folding view needs WebGL 2; 'any': the molecule viewer also
 * works with WebGL 1). Where there is no page to ask (a test, the build), the
 * answer is false: "not known to be missing".
 */
export function webglMissing(kind: Kind): boolean {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return false;
  const known = answers.get(kind);
  if (known !== undefined) return known;
  let missing = false;
  try {
    const canvas = document.createElement('canvas');
    if (typeof canvas.getContext !== 'function') return false;
    const gl = canvas.getContext('webgl2') ?? (kind === 'any' ? canvas.getContext('webgl') : null);
    if (gl === null) missing = true;
    // Give the test canvas back straight away: browsers allow only a handful of 3D canvases at a time.
    else (gl as WebGLRenderingContext).getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    missing = true;
  }
  answers.set(kind, missing);
  return missing;
}

/** For tests: forget what was found out. */
export function forgetWebglAnswers(): void {
  answers.clear();
}
