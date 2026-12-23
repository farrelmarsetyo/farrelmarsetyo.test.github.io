// ViewerSession with a stand-in for the network and for Mol*: no browser, no network.
import { describe, expect, it, vi } from 'vitest';
import type { FoldableVerdict } from '../simulation/model/foldableMmcif';
import type { FetchStructureResult } from './fetchStructure';
import { mixRgb, structurePalette } from './colour';
import type { StructurePalette } from './colour';
import { forgetWebglAnswers } from '../state/webgl';
import { ViewerSession } from './session';
import type { ViewerSessionOptions } from './session';
import { initialViewerSnapshot } from './types';
import type { StructureFacts, ViewerSnapshot } from './types';

class NoWebglError extends Error {}
class UnreadableStructureError extends Error {}

const FACTS: StructureFacts = { atoms: 660, chains: 1, proteinChains: 1, nucleicChains: 0, residues: 76, ligands: 0, ligandNames: [], waters: 58, models: 1, hasBFactors: true, detail: 'full' };
const FOLDABLE: FoldableVerdict = { ok: true, proteinChains: 1, residues: 76, chain: 'A', limit: 120 };
const NOT_FOLDABLE: FoldableVerdict = { ok: false, code: 'MULTIPLE_CHAINS', reason: 'two chains', proteinChains: 2, residues: 76, chain: 'A', limit: 120 };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const fetched = (id: string, title = `TITLE OF ${id}`): FetchStructureResult => ({ ok: true, id, text: `data_${id}`, title, bytes: 1000, pageUrl: `https://www.rcsb.org/structure/${id}` });

/** Everything a session needs, faked, with a record of what was called. */
function world(overrides: Partial<ViewerSessionOptions> = {}) {
  const calls: string[] = [];
  const requests = new Map<string, ReturnType<typeof deferred<FetchStructureResult>>>();
  const signals = new Map<string, AbortSignal>();
  let createError: Error | null = null;
  let loadError: Error | null = null;
  let engineError: Error | null = null;
  let created = 0;
  /** What the viewer was made with, and the colours and the covered corner it was told about afterwards. */
  let createdWith: { background?: number; highlight?: number; palette?: StructurePalette } | null = null;
  const colours: StructurePalette[] = [];
  const covered: string[] = [];
  const viewer = {
    load: async (_text: string, id: string, options: { simplifyAbove?: number; representation?: string; colouring?: string }) => {
      calls.push(`load ${id} ${options.representation}/${options.colouring} simplifyAbove=${options.simplifyAbove}`);
      if (loadError) throw loadError;
      return { ...FACTS };
    },
    clear: async () => void calls.push('clear'),
    setRepresentation: async (kind: string) => void calls.push(`representation ${kind}`),
    setColouring: async (kind: string) => void calls.push(`colouring ${kind}`),
    setSpin: (on: boolean) => void calls.push(`spin ${on}`),
    resetView: () => void calls.push('reset'),
    nudge: (a: number, b: number, z: number) => void calls.push(`nudge ${a} ${b} ${z}`),
    setBackground: () => undefined,
    setHighlight: () => undefined,
    setPalette: async (palette: StructurePalette) => void colours.push(palette),
    setCoveredCorner: (width: number, height: number) => void covered.push(`${width}x${height}`),
    setPaused: (paused: boolean) => void calls.push(`paused ${paused}`),
    setReducedMotion: (reduced: boolean) => void calls.push(`reducedMotion ${reduced}`),
    screenshot: async () => new Blob(['png'], { type: 'image/png' }),
    dispose: () => void calls.push('dispose'),
  };
  let state: ViewerSnapshot = initialViewerSnapshot();
  const patches: Partial<ViewerSnapshot>[] = [];
  const session = new ViewerSession({} as HTMLElement, {
    limits: { askAboveBytes: 1000, maxBytes: 5000, simplifyAboveAtoms: 777 },
    nextPaint: () => Promise.resolve(),
    assessFoldable: () => FOLDABLE,
    fetchStructure: (id, options) => {
      calls.push(`fetch ${id}${options?.allowLarge ? ' allowLarge' : ''}`);
      const request = deferred<FetchStructureResult>();
      requests.set(id, request);
      if (options?.signal) {
        signals.set(id, options.signal);
        options.signal.addEventListener('abort', () => request.reject(new DOMException('cancelled', 'AbortError')));
      }
      return request.promise;
    },
    loadEngine: async () => {
      if (engineError) throw engineError;
      return {
        NoWebglError,
        UnreadableStructureError,
        MoleculeViewer: {
          create: async (_host: unknown, options: { background?: number; highlight?: number; palette?: StructurePalette }) => {
            created++;
            createdWith = options;
            calls.push('create');
            if (createError) throw createError;
            return viewer;
          },
        },
      } as never;
    },
    onChange: (patch) => {
      patches.push(patch);
      state = { ...state, ...patch };
    },
    ...overrides,
  });
  return {
    session,
    calls,
    patches,
    signals,
    state: () => state,
    answer: (id: string, result: FetchStructureResult = fetched(id)) => requests.get(id)?.resolve(result),
    failCreate: (error: Error | null) => void (createError = error),
    failLoad: (error: Error | null) => void (loadError = error),
    failEngine: (error: Error | null) => void (engineError = error),
    created: () => created,
    createdWith: () => createdWith,
    colours,
    covered,
  };
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

describe('ViewerSession and the site\'s theme', () => {
  it('watches the theme while it lives and stops watching when it is disposed of', () => {
    const watching = { observers: 0, queries: 0 };
    class FakeObserver {
      observe(): void {
        watching.observers++;
      }
      disconnect(): void {
        watching.observers--;
      }
    }
    const query = { matches: false, addEventListener: () => void watching.queries++, removeEventListener: () => void watching.queries-- };
    vi.stubGlobal('document', { documentElement: {} });
    vi.stubGlobal('MutationObserver', FakeObserver);
    vi.stubGlobal('window', { matchMedia: () => query });
    try {
      const w = world();
      expect(watching).toEqual({ observers: 1, queries: 1 });
      w.session.dispose();
      expect(watching).toEqual({ observers: 0, queries: 0 });
      // Twice is harmless.
      w.session.dispose();
      expect(watching).toEqual({ observers: 0, queries: 0 });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('ViewerSession', () => {
  it('nothing is fetched (not the file, not the viewer) until an entry is asked for', async () => {
    const w = world();
    await settle();
    expect(w.calls).toEqual([]);
    expect(w.session.snapshot).toEqual(initialViewerSnapshot());
  });

  it('show: downloading, title as soon as the file is there, drawing, ready', async () => {
    const w = world();
    const done = w.session.show(' 1ubq ');
    expect(w.state()).toMatchObject({ id: '1UBQ', status: 'loading', phase: 'downloading', pageUrl: 'https://www.rcsb.org/structure/1UBQ', title: '' });
    await settle();
    w.answer('1UBQ');
    await done;
    expect(w.state()).toMatchObject({ id: '1UBQ', status: 'ready', phase: null, error: null, title: 'TITLE OF 1UBQ', facts: FACTS, foldable: FOLDABLE });
    expect(w.calls).toEqual(['fetch 1UBQ', 'create', 'load 1UBQ cartoon/chain simplifyAbove=777']);
    const phases = w.patches.filter((p) => 'phase' in p).map((p) => p.phase);
    expect(phases).toEqual(['downloading', 'drawing', null]);
    // The title was published before drawing started.
    const titleAt = w.patches.findIndex((p) => p.title === 'TITLE OF 1UBQ');
    const drawingAt = w.patches.findIndex((p) => p.phase === 'drawing');
    expect(titleAt).toBeGreaterThan(-1);
    expect(titleAt).toBeLessThan(drawingAt);
    expect(w.session.structureText()).toEqual({ id: '1UBQ', text: 'data_1UBQ' });
  });

  it('the text is not kept when the structure cannot be folded', async () => {
    const w = world({ assessFoldable: () => NOT_FOLDABLE });
    const done = w.session.show('4HHB');
    await settle();
    w.answer('4HHB');
    await done;
    expect(w.state()).toMatchObject({ status: 'ready', foldable: NOT_FOLDABLE });
    expect(w.session.structureText()).toBeNull();
  });

  it('if the foldable check itself fails, the structure is still shown and folding is not offered', async () => {
    const w = world({ assessFoldable: () => Promise.reject(new Error('chunk did not load')) });
    const done = w.session.show('1UBQ');
    await settle();
    w.answer('1UBQ');
    await done;
    // Shown and usable; folding is not offered. The structure's file is not blamed: the question could not be asked.
    expect(w.state()).toMatchObject({ status: 'ready', phase: null, facts: FACTS, foldable: null, foldCheckFailed: true });
    expect(w.session.structureText()).toBeNull();
  });

  it('…and the question can be asked again without loading the entry anew', async () => {
    let broken = true;
    const w = world({ assessFoldable: () => (broken ? Promise.reject(new Error('chunk did not load')) : FOLDABLE) });
    const done = w.session.show('1UBQ');
    await settle();
    w.answer('1UBQ');
    await done;
    expect(w.state()).toMatchObject({ foldable: null, foldCheckFailed: true });
    // Still broken: the same answer, and no crash.
    await w.session.recheckFoldable();
    expect(w.state()).toMatchObject({ foldable: null, foldCheckFailed: true });
    broken = false;
    await w.session.recheckFoldable();
    expect(w.state()).toMatchObject({ status: 'ready', foldable: FOLDABLE, foldCheckFailed: false });
    expect(w.session.structureText()).toEqual({ id: '1UBQ', text: 'data_1UBQ' });
    // Only one download and one drawing happened.
    expect(w.calls).toEqual(['fetch 1UBQ', 'create', 'load 1UBQ cartoon/chain simplifyAbove=777']);
    // With an answer there is nothing left to ask.
    await w.session.recheckFoldable();
    expect(w.state()).toMatchObject({ foldable: FOLDABLE, foldCheckFailed: false });
  });

  it('the structure is ready to use before "can it be folded?" is answered, and stays so if no answer ever comes', async () => {
    const answer = deferred<FoldableVerdict>();
    const w = world({ assessFoldable: () => answer.promise, foldCheckSlowMs: 30 });
    void w.session.show('1UBQ');
    await settle();
    w.answer('1UBQ');
    await settle();
    // Drawn: Reset view, Save picture and the keyboard work from here on.
    expect(w.state()).toMatchObject({ status: 'ready', phase: null, facts: FACTS, foldable: null, foldCheckFailed: false });
    await new Promise((resolve) => setTimeout(resolve, 60));
    // The code that answers never arrived: said so, and it can be asked again.
    expect(w.state()).toMatchObject({ status: 'ready', foldable: null, foldCheckFailed: true });
    answer.resolve(FOLDABLE);
    await settle();
    // A late answer to a question that was given up is not used behind the visitor's back…
    expect(w.state()).toMatchObject({ foldable: null, foldCheckFailed: true });
    // …asking again gets it.
    await w.session.recheckFoldable();
    expect(w.state()).toMatchObject({ foldable: FOLDABLE, foldCheckFailed: false });
  });

  it('an answer to "can it be folded?" that arrives after another entry was asked for is dropped', async () => {
    const answers: ReturnType<typeof deferred<FoldableVerdict>>[] = [];
    const w = world({
      assessFoldable: () => {
        const d = deferred<FoldableVerdict>();
        answers.push(d);
        return d.promise;
      },
    });
    void w.session.show('1UBQ');
    await settle();
    w.answer('1UBQ');
    await settle();
    void w.session.show('4HHB');
    await settle();
    answers[0].resolve(FOLDABLE);
    await settle();
    expect(w.state()).toMatchObject({ id: '4HHB', status: 'loading', foldable: null });
    w.answer('4HHB');
    await settle();
    answers[1].resolve(NOT_FOLDABLE);
    await settle();
    expect(w.state()).toMatchObject({ id: '4HHB', status: 'ready', foldable: NOT_FOLDABLE });
    expect(w.session.structureText()).toBeNull();
  });

  it('says so when the file is here but the viewer\'s own code is not, and after a while that it is taking long', async () => {
    const engine = deferred<void>();
    const slowWorld = world({
      viewerCodeSlowMs: 30,
      loadEngine: async () => {
        await engine.promise;
        return {
          NoWebglError,
          UnreadableStructureError,
          MoleculeViewer: { create: async () => ({ load: async () => ({ ...FACTS }), clear: async () => undefined, setPaused: () => undefined, setSpin: () => undefined, setBackground: () => undefined, setHighlight: () => undefined, setPalette: async () => undefined, setCoveredCorner: () => undefined, dispose: () => undefined }) },
        } as never;
      },
    });
    void slowWorld.session.show('1UBQ');
    expect(slowWorld.state()).toMatchObject({ status: 'loading', phase: 'downloading', slow: false });
    slowWorld.answer('1UBQ');
    await settle();
    // Not "fetching from the Protein Data Bank" any more: the file has arrived.
    expect(slowWorld.state()).toMatchObject({ status: 'loading', phase: 'starting', slow: false, title: 'TITLE OF 1UBQ' });
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(slowWorld.state()).toMatchObject({ status: 'loading', phase: 'starting', slow: true });
    // Nothing was given up: when the code does arrive, the structure is drawn.
    engine.resolve();
    await settle();
    expect(slowWorld.state()).toMatchObject({ status: 'ready', phase: null, slow: false, facts: FACTS });
  });

  it('"taking long" is forgotten when another entry is asked for or the viewer is closed', async () => {
    const engine = deferred<void>();
    const w = world({
      viewerCodeSlowMs: 20,
      loadEngine: async () => {
        await engine.promise;
        throw new Error('never');
      },
    });
    void w.session.show('1UBQ');
    w.answer('1UBQ');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(w.state()).toMatchObject({ phase: 'starting', slow: true });
    void w.session.show('4HHB');
    expect(w.state()).toMatchObject({ id: '4HHB', phase: 'downloading', slow: false });
    w.answer('4HHB');
    await settle();
    expect(w.state()).toMatchObject({ phase: 'starting', slow: false });
    w.session.close();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(w.state()).toMatchObject({ status: 'idle', slow: false });
  });

  it('invalid id: an error at once, nothing fetched', async () => {
    const w = world();
    await w.session.show('ubiquitin');
    expect(w.state()).toMatchObject({ id: 'ubiquitin', status: 'error', error: { kind: 'invalid-id', id: 'ubiquitin', canShowAnyway: false }, pageUrl: '' });
    expect(w.calls).toEqual([]);
  });

  it('passes every kind of fetch failure on as the error', async () => {
    for (const kind of ['not-found', 'network', 'not-a-structure'] as const) {
      const w = world();
      const done = w.session.show('1AAA');
      await settle();
      w.answer('1AAA', { ok: false, kind, id: '1AAA', canShowAnyway: false, estimatedBytes: 0, detail: 'x' });
      await done;
      expect(w.state(), kind).toMatchObject({ id: '1AAA', status: 'error', phase: null, facts: null, error: { kind, id: '1AAA' } });
    }
  });

  it('too large: offers "show anyway", which asks again with allowLarge', async () => {
    const w = world();
    let done = w.session.show('4V9D');
    await settle();
    w.answer('4V9D', { ok: false, kind: 'too-large', id: '4V9D', canShowAnyway: true, estimatedBytes: 32 * 1048576, detail: 'x' });
    await done;
    expect(w.state()).toMatchObject({ status: 'error', error: { kind: 'too-large', canShowAnyway: true, megabytes: 32 } });
    done = w.session.show('4V9D', { allowLarge: true });
    await settle();
    w.answer('4V9D');
    await done;
    expect(w.state()).toMatchObject({ status: 'ready', error: null });
    expect(w.calls.filter((c) => c.startsWith('fetch'))).toEqual(['fetch 4V9D', 'fetch 4V9D allowLarge']);
  });

  it('a newer show cancels the older one and its late answer is dropped', async () => {
    const w = world();
    const first = w.session.show('4HHB');
    await settle();
    const second = w.session.show('1CRN');
    expect(w.signals.get('4HHB')?.aborted).toBe(true);
    await settle();
    w.answer('1CRN');
    await second;
    w.answer('4HHB'); // too late
    await first;
    await settle();
    expect(w.state()).toMatchObject({ id: '1CRN', status: 'ready', title: 'TITLE OF 1CRN' });
    expect(w.calls.filter((c) => c.startsWith('load'))).toEqual(['load 1CRN cartoon/chain simplifyAbove=777']);
    expect(w.created()).toBe(1);
  });

  it('a stale answer that arrives without having been cancelled is dropped too', async () => {
    const answers = new Map<string, (r: FetchStructureResult) => void>();
    const w = world({
      // A fetch that ignores cancelling.
      fetchStructure: (id) => new Promise<FetchStructureResult>((resolve) => answers.set(id, resolve)),
    });
    const first = w.session.show('4HHB');
    const second = w.session.show('1CRN');
    await settle();
    answers.get('1CRN')?.(fetched('1CRN'));
    await second;
    answers.get('4HHB')?.(fetched('4HHB'));
    await first;
    await settle();
    expect(w.state()).toMatchObject({ id: '1CRN', status: 'ready', title: 'TITLE OF 1CRN' });
    expect(w.calls.filter((c) => c.startsWith('load'))).toEqual(['load 1CRN cartoon/chain simplifyAbove=777']);
  });

  it('no WebGL: error no-webgl; the title is still known', async () => {
    const w = world();
    w.failCreate(new NoWebglError('none'));
    const done = w.session.show('1UBQ');
    await settle();
    w.answer('1UBQ');
    await done;
    expect(w.state()).toMatchObject({ status: 'error', error: { kind: 'no-webgl' }, title: 'TITLE OF 1UBQ' });
  });

  it('the viewer code does not arrive: viewer-failed, and the next show tries again', async () => {
    const w = world();
    w.failEngine(new TypeError('Failed to fetch dynamically imported module'));
    let done = w.session.show('1UBQ');
    await settle();
    w.answer('1UBQ');
    await done;
    expect(w.state()).toMatchObject({ status: 'error', error: { kind: 'viewer-failed' } });
    w.failEngine(null);
    done = w.session.show('1UBQ');
    await settle();
    w.answer('1UBQ');
    await done;
    expect(w.state()).toMatchObject({ status: 'ready', error: null });
  });

  it('Mol* cannot read the file: not-a-structure; anything else it throws: viewer-failed', async () => {
    const w = world();
    w.failLoad(new UnreadableStructureError('bad'));
    let done = w.session.show('1UBQ');
    await settle();
    w.answer('1UBQ');
    await done;
    expect(w.state()).toMatchObject({ status: 'error', error: { kind: 'not-a-structure' } });
    expect(w.session.structureText()).toBeNull();
    w.failLoad(new Error('out of memory'));
    done = w.session.show('1UBQ');
    await settle();
    w.answer('1UBQ');
    await done;
    expect(w.state()).toMatchObject({ status: 'error', error: { kind: 'viewer-failed' } });
  });

  it('style and colouring chosen before anything is shown are used by the first load', async () => {
    const w = world();
    await w.session.setRepresentation('surface');
    await w.session.setColouring('b-factor');
    expect(w.state()).toMatchObject({ representation: 'surface', colouring: 'b-factor', working: false });
    expect(w.calls).toEqual([]);
    const done = w.session.show('1UBQ');
    await settle();
    w.answer('1UBQ');
    await done;
    expect(w.calls).toContain('load 1UBQ surface/b-factor simplifyAbove=777');
  });

  it('`initial` hands over choices made before the session existed', async () => {
    const w = world({ initial: { representation: 'ball-and-stick', colouring: 'secondary-structure', spin: true } });
    expect(w.session.snapshot).toMatchObject({ representation: 'ball-and-stick', colouring: 'secondary-structure', spin: true });
    const done = w.session.show('1UBQ');
    await settle();
    w.answer('1UBQ');
    await done;
    expect(w.calls).toContain('load 1UBQ ball-and-stick/secondary-structure simplifyAbove=777');
    expect(w.calls).toContain('spin true');
  });

  it('changing the style of a shown structure says "working" while it is worked out', async () => {
    const w = world();
    const done = w.session.show('1UBQ');
    await settle();
    w.answer('1UBQ');
    await done;
    w.patches.length = 0;
    await w.session.setRepresentation('surface');
    expect(w.patches).toEqual([{ representation: 'surface' }, { working: true }, { working: false }]);
    expect(w.calls).toContain('representation surface');
    await w.session.setColouring('b-factor');
    expect(w.calls).toContain('colouring b-factor');
    expect(w.state()).toMatchObject({ working: false, status: 'ready' });
  });

  it('a browser without WebGL is told so at once: neither the entry nor the viewer\'s code is fetched', async () => {
    vi.stubGlobal('document', { documentElement: {}, createElement: () => ({ getContext: () => null }) });
    forgetWebglAnswers();
    try {
      const w = world();
      await w.session.show('1UBQ');
      expect(w.state().status).toBe('error');
      expect(w.state().error?.kind).toBe('no-webgl');
      expect(w.calls.filter((call) => call.startsWith('fetch') || call === 'create')).toEqual([]);
      expect(w.created()).toBe(0);
    } finally {
      vi.unstubAllGlobals();
      forgetWebglAnswers();
    }
  });

  it('takes every colour of the structure from the theme, when the viewer is made and whenever the theme changes', async () => {
    const theme: Record<string, string> = { '--bg': '#fbfaf7', '--accent': '#0a7a5c', '--muted': '#6b6b6b', '--text': '#1b2a4a' };
    vi.stubGlobal('document', { documentElement: {} });
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => theme[name] ?? '' }));
    try {
      const w = world();
      const done = w.session.show('1UBQ');
      await settle();
      w.answer('1UBQ');
      await done;
      // No colour is decided in the viewer's own code: all are read from the site's variables.
      expect(w.createdWith()).toMatchObject({ background: 0xfbfaf7, highlight: 0x0a7a5c });
      const palette = w.createdWith()?.palette;
      // The chains are tones of the text colour, like the protein of the folding view.
      expect(palette?.chains).toEqual(structurePalette({ background: 0xfbfaf7, highlight: 0x0a7a5c, muted: 0x6b6b6b, text: 0x1b2a4a }).chains);
      expect(palette?.chains[2]).toBe(0x1b2a4a);
      // On this light page the strands are the pale tone and the rest a middle grey, so that the dark accent of the helices stands out.
      expect(palette).toMatchObject({ helix: 0x0a7a5c, strand: palette?.chains[1], coil: mixRgb(0x1b2a4a, 0xfbfaf7, 0.4) });
      // Every colour of the palette is made of the theme's own: nothing of Mol*'s green, pink or yellow.
      const all = [...(palette?.chains ?? []), palette?.other ?? 0];
      for (const rgb of all) expect(rgb & 0xff).toBeLessThanOrEqual(0xf7);
      // The dark theme has other colours: the viewer is told.
      theme['--bg'] = '#151515';
      theme['--muted'] = '#a0a0a0';
      theme['--text'] = '#e8eaed';
      w.session.syncTheme();
      expect(w.colours).toHaveLength(1);
      expect(w.colours[0].chains[2]).toBe(0xe8eaed);
      expect(w.colours[0].coil).toBe(w.colours[0].chains[1]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('tells the viewer how much of its corner the entry\'s text covers, also when that was measured before the viewer existed', async () => {
    const w = world();
    w.session.setCoveredCorner(480, 72); // before the viewer exists: remembered
    expect(w.covered).toEqual([]);
    const done = w.session.show('1UBQ');
    await settle();
    w.answer('1UBQ');
    await done;
    expect(w.covered).toEqual(['480x72']);
    w.session.setCoveredCorner(0, 0);
    expect(w.covered).toEqual(['480x72', '0x0']);
  });

  it('spin, reset, nudge, pause and reduced motion reach the viewer', async () => {
    const w = world();
    w.session.setSpin(true); // before the viewer exists: remembered
    expect(w.state().spin).toBe(true);
    w.session.setPaused(true);
    const done = w.session.show('1UBQ');
    await settle();
    w.answer('1UBQ');
    await done;
    expect(w.calls).toContain('spin true');
    expect(w.calls).toContain('paused true');
    w.session.setSpin(false);
    w.session.resetView();
    w.session.nudge(0.1, 0.2, 1.5);
    w.session.setPaused(false);
    w.session.setReducedMotion(true);
    expect(w.calls.slice(-5)).toEqual(['spin false', 'reset', 'nudge 0.1 0.2 1.5', 'paused false', 'reducedMotion true']);
  });

  it('screenshot: nothing while empty, "<ID>.png" when a structure is shown', async () => {
    const w = world();
    expect(await w.session.screenshot()).toBeNull();
    const done = w.session.show('1ubq');
    await settle();
    w.answer('1UBQ');
    await done;
    const shot = await w.session.screenshot();
    expect(shot?.fileName).toBe('1UBQ.png');
    expect(shot?.blob.type).toBe('image/png');
  });

  it('close: cancels a load, empties the viewer, back to idle', async () => {
    const w = world();
    const done = w.session.show('1UBQ');
    await settle();
    w.session.close();
    expect(w.signals.get('1UBQ')?.aborted).toBe(true);
    w.answer('1UBQ');
    await done;
    await settle();
    expect(w.state()).toMatchObject({ id: null, status: 'idle', title: '', facts: null, error: null });
    expect(w.calls.filter((c) => c.startsWith('load'))).toEqual([]);
  });

  it('dispose: cancels, disposes the viewer, and nothing is reported afterwards', async () => {
    const w = world();
    let done = w.session.show('1UBQ');
    await settle();
    w.answer('1UBQ');
    await done;
    done = w.session.show('1CRN');
    await settle();
    const before = w.patches.length;
    w.session.dispose();
    w.session.dispose(); // twice is harmless
    w.answer('1CRN');
    await done;
    await w.session.show('4HHB');
    w.session.setSpin(true);
    await settle();
    expect(w.calls.filter((c) => c === 'dispose')).toEqual(['dispose']);
    expect(w.patches.length).toBe(before);
    expect(w.calls.filter((c) => c.startsWith('fetch'))).toEqual(['fetch 1UBQ', 'fetch 1CRN']);
  });

  it('disposed while the viewer is still being made: the viewer is disposed as soon as it exists', async () => {
    const w = world();
    const done = w.session.show('1UBQ');
    w.session.dispose();
    await done;
    await settle();
    expect(w.calls.filter((c) => c === 'create').length).toBeLessThanOrEqual(1);
    if (w.calls.includes('create')) expect(w.calls).toContain('dispose');
  });
});
