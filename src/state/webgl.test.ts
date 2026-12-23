import { afterEach, describe, expect, it, vi } from 'vitest';
import { forgetWebglAnswers, webglMissing } from './webgl';

function pageWith(contexts: Record<string, unknown>): { asked: string[]; lost: number } {
  const seen = { asked: [] as string[], lost: 0 };
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: (kind: string) => {
        seen.asked.push(kind);
        return contexts[kind] ?? null;
      },
    }),
  });
  return seen;
}

describe('webglMissing: asked before any 3D code is fetched', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    forgetWebglAnswers();
  });

  it('where there is no page to ask (tests, the build), WebGL is not said to be missing', () => {
    expect(webglMissing('webgl2')).toBe(false);
    expect(webglMissing('any')).toBe(false);
  });

  it('a browser that refuses every 3D canvas: missing, and asked only once', () => {
    const page = pageWith({});
    expect(webglMissing('webgl2')).toBe(true);
    expect(webglMissing('webgl2')).toBe(true);
    expect(page.asked).toEqual(['webgl2']);
    expect(webglMissing('any')).toBe(true);
  });

  it('a browser with only the older WebGL: enough for the molecule viewer, not for the folding view', () => {
    pageWith({ webgl: { getExtension: () => null } });
    expect(webglMissing('webgl2')).toBe(true);
    expect(webglMissing('any')).toBe(false);
  });

  it('a browser with WebGL 2: nothing is missing, and the test canvas is given back', () => {
    let lost = 0;
    pageWith({ webgl2: { getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext: () => void lost++ } : null) } });
    expect(webglMissing('webgl2')).toBe(false);
    expect(webglMissing('any')).toBe(false);
    expect(lost).toBe(2);
  });
});
